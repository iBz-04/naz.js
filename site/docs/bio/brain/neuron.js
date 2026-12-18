// One neuron, from the outside in: a real pyramidal neuron of the cortex as it was traced under the microscope, the membrane that
// holds its charge, the salt water on either side that gives it a voltage, the channels that make a spike, the spike running
// through the whole cell, the myelin that speeds it along an axon, and what becomes of an input depending on where it lands.
import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, DataTexture, FloatType, FrontSide, Group, InstancedMesh, Matrix4, Mesh, Object3D, Quaternion, RedFormat, ShaderMaterial, SphereGeometry, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, inkedInstances, inkedMesh, label, labelSize, line, mix, palette, parts, silhouette, smoothstep, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, panes, wide } from '../../computers/panes.js';
import { CABLE, Cable, Fibre, loadCell } from './cable.js';
import { Neuron } from './model.js';
import { Trace, seeded } from './plots.js';

const TAU = Math.PI * 2;

/** The colours of the parts of the neuron. */
const COLOR = { soma: '#E29A86', basal: '#E9B7A6', apical: '#E7A592', axon: '#9DB8D8', spine: '#E9B7A6' };

const _v = new Vector3();

// --- the neuron as tubes --------------------------------------------------------------------

/**
 * Tubes along every branch of the traced neuron, one continuous skin for each unbranched piece, with a ring of `around` points at
 * every traced point, and the compartment of the cable model that each vertex belongs to as the attribute `comp`.
 *
 * @param {Morphology} cell
 * @param {Object} o
 * @param {function(number, number):number} o.radius - Drawn radius from the traced radius and the part's type, µm.
 * @param {Array<number>} [o.types] - Which parts (2 axon, 3 basal, 4 apical).
 * @param {Int32Array} [o.owner] - Compartment of each point, from a `Cable`.
 * @param {function(number):boolean} [o.keep] - Whether to include a point.
 * @param {number} [o.around=7]
 * @return {BufferGeometry}
 */
function tubes( cell, { radius, types = [ 2, 3, 4 ], owner = null, keep = null, around = 7 } ) {

	const pos = [], nor = [], comp = [], index = [];
	const t = new Vector3(), a = new Vector3(), b = new Vector3(), up = new Vector3(), side = new Vector3(), p = new Vector3();
	for ( const s of cell.sections ) {

		if ( ! types.includes( s.type ) ) continue;
		const pts = s.points.filter( ( i, k ) => k === 0 || ! keep || keep( i ) );
		if ( pts.length < 2 || ( keep && ! keep( pts[ pts.length - 1 ] ) ) ) continue;
		const base = pos.length / 3;
		up.set( 0, 0, 1 );
		for ( let k = 0; k < pts.length; k ++ ) {

			const i = pts[ k ], prev = pts[ Math.max( 0, k - 1 ) ], next = pts[ Math.min( pts.length - 1, k + 1 ) ];
			t.set( cell.x[ next ] - cell.x[ prev ], cell.y[ next ] - cell.y[ prev ], cell.z[ next ] - cell.z[ prev ] ).normalize();
			if ( t.lengthSq() === 0 ) t.set( 0, 1, 0 );
			// carry the frame along the branch so that the tube does not twist
			side.crossVectors( up, t );
			if ( side.lengthSq() < 1e-6 ) side.set( 1, 0, 0 ).cross( t );
			side.normalize();
			up.crossVectors( t, side ).normalize();
			const r = k === 0 && cell.type[ i ] === 1 ? radius( cell.r[ pts[ 1 ] ], s.type ) : radius( cell.r[ i ], s.type );
			const c = owner ? owner[ k === 0 ? pts[ 1 ] : i ] : 0;
			for ( let j = 0; j < around; j ++ ) {

				const ang = j / around * TAU;
				a.copy( side ).multiplyScalar( Math.cos( ang ) );
				b.copy( up ).multiplyScalar( Math.sin( ang ) );
				a.add( b );
				p.set( cell.x[ i ], cell.y[ i ], cell.z[ i ] ).addScaledVector( a, r );
				pos.push( p.x, p.y, p.z );
				nor.push( a.x, a.y, a.z );
				comp.push( c );

			}

		}

		for ( let k = 0; k + 1 < pts.length; k ++ ) for ( let j = 0; j < around; j ++ ) {

			const i0 = base + k * around + j, i1 = base + k * around + ( j + 1 ) % around, i2 = i0 + around, i3 = i1 + around;
			index.push( i0, i2, i1, i1, i2, i3 );

		}

		// close the tip
		const tip = pts[ pts.length - 1 ], cap = pos.length / 3, last = base + ( pts.length - 1 ) * around, rt = radius( cell.r[ tip ], s.type ) * 0.6;
		pos.push( cell.x[ tip ] + t.x * rt, cell.y[ tip ] + t.y * rt, cell.z[ tip ] + t.z * rt );
		nor.push( t.x, t.y, t.z );
		comp.push( owner ? owner[ tip ] : 0 );
		for ( let j = 0; j < around; j ++ ) index.push( last + j, cap, last + ( j + 1 ) % around );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new BufferAttribute( new Float32Array( pos ), 3 ) );
	g.setAttribute( 'normal', new BufferAttribute( new Float32Array( nor ), 3 ) );
	g.setAttribute( 'comp', new BufferAttribute( new Float32Array( comp ), 1 ) );
	g.setIndex( pos.length / 3 > 65535 ? new BufferAttribute( new Uint32Array( index ), 1 ) : new BufferAttribute( new Uint16Array( index ), 1 ) );
	g.computeBoundingSphere();
	return g;

}

/** The cell body as the soma's measured sphere. */
const somaGeometry = ( cell ) => new SphereGeometry( cell.somaRadius, 28, 18 );

/**
 * How thick to draw a branch when the whole cell is in view, so that the thinnest axon still shows a colour inside its outline: never
 * under 5 µm across the radius, which draws most branches several times thicker than they are.
 */
const shown = ( r ) => Math.max( r * 1.5, 5 );

/**
 * Flat headlight shading like the other figures, coloured by the voltage of each vertex's compartment, read from a texture that is
 * refilled from the cable model on every frame.
 */
class VoltMaterial extends ShaderMaterial {

	/**
	 * @param {number} count - Compartments.
	 * @param {string} base - Colour at rest.
	 */
	constructor( count, base ) {

		const data = new Float32Array( count ).fill( - 65 ), texture = new DataTexture( data, count, 1, RedFormat, FloatType );
		texture.needsUpdate = true;
		super( {
			uniforms: { volts: { value: texture }, count: { value: count }, base: { value: new Color( base ) }, warm: { value: new Color( '#F2B23E' ) }, hot: { value: new Color( '#E2372B' ) } },
			vertexShader: /* glsl */`
				attribute float comp;
				uniform sampler2D volts;
				uniform float count;
				varying vec3 vN;
				varying float vV;
				void main() {
					vV = texture2D( volts, vec2( ( comp + 0.5 ) / count, 0.5 ) ).r;
					vN = normalize( normalMatrix * normal );
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
				}`,
			fragmentShader: /* glsl */`
				uniform vec3 base;
				uniform vec3 warm;
				uniform vec3 hot;
				varying vec3 vN;
				varying float vV;
				void main() {
					vec3 c = mix( base, warm, smoothstep( -64.0, -30.0, vV ) );
					c = mix( c, hot, smoothstep( -20.0, 25.0, vV ) );
					float shade = 1.0 - 0.25 * ( 1.0 - abs( normalize( vN ).z ) );
					gl_FragColor = vec4( c * pow( shade, 2.2 ), 1.0 );
					#include <colorspace_fragment>
				}`,
			side: FrontSide
		} );
		this.data = data;
		this.texture = texture;

	}

	/**
	 * Copies a model's voltages in.
	 *
	 * @param {Float64Array} v
	 */
	fill( v ) {

		for ( let i = 0; i < this.data.length; i ++ ) this.data[ i ] = v[ i ];
		this.texture.needsUpdate = true;

	}

}

/** A mesh coloured by voltage, with the same ink outline as the other parts. */
function voltMesh( geometry, count, base ) {

	const material = new VoltMaterial( count, base ), mesh = new Mesh( geometry, material );
	mesh.add( silhouette( geometry, { width: 0.7, color: new Color( base ).multiplyScalar( 0.5 ) } ) );
	return mesh;

}

/** Voltages as a colour for text, on the same scale as the tubes. */
const voltColor = ( v ) => v < - 30 ? mix( COLOR.basal, '#F2B23E', smoothstep( - 64, - 30, v ) ) : mix( '#F2B23E', '#E2372B', smoothstep( - 20, 25, v ) );

const mV = ( v ) => `${ v > 0.5 ? '+' : v < - 0.5 ? '−' : '' }${ Math.abs( v ).toFixed( 0 ) } mV`;

/** Where a point of a rotated group lands in an area of a figure, in that area's pixels. */
function onScreen( s, area, x, y, z, out ) {

	_v.set( x, y, z );
	s.root.localToWorld( _v ).project( s.camera );
	out.x = ( _v.x + 1 ) / 2 * area.w;
	out.y = ( 1 - _v.y ) / 2 * area.h;
	return out;

}

// --- a patch of membrane in nanometres --------------------------------------------------------

/** A protein subunit: a rounded column that spans the membrane, as the helices of a channel's domain do. */
const column = ( r, h ) => parts.revolve( [[ 0, - h / 2 ], [ r * 0.7, - h / 2 ], [ r, - h / 2 + r * 0.5 ], [ r, h / 2 - r * 0.5 ], [ r * 0.7, h / 2 ], [ 0, h / 2 ]], 18 );

/**
 * A square of membrane `w` nanometres across: two layers of fat molecules, each a head and two tails, with holes left where proteins
 * stand, at the spacing of real lipids (a head about 0.8 nm across, the bilayer about 4 nm thick; Nagle and Tristram-Nagle, 2000).
 *
 * @param {number} w
 * @param {Array<Array<number>>} holes - [ x, z, radius ] in nanometres.
 * @return {Group}
 */
function bilayer( w, holes ) {

	const root = new Group(), step = 0.82, sites = [];
	for ( let x = - w / 2 + step / 2; x < w / 2; x += step ) for ( let z = - w / 2 + step / 2; z < w / 2; z += step ) {

		if ( holes.some( ( [ hx, hz, r ] ) => ( x - hx ) ** 2 + ( z - hz ) ** 2 < r * r ) ) continue;
		for ( const s of [ 1, - 1 ] ) sites.push( [ x, s * 1.9, z, s ] );

	}

	const heads = inkedInstances( new SphereGeometry( 0.4, 10, 7 ), sites.length, { color: '#E8C7A8', threshold: 89, width: 0.8, lineTint: 0.55 } );
	const tails = new InstancedMesh( new CylinderGeometry( 0.1, 0.1, 1.5, 5 ), new HeadlightMaterial( { color: '#F0DEC6', cap: 'none' } ), sites.length * 2 );
	const m = new Matrix4(), o = new Object3D();
	sites.forEach( ( [ x, y, z, s ], i ) => {

		m.makeTranslation( x, y, z );
		heads.setMatrixAt( i, m );
		for ( const k of [ - 1, 1 ] ) {

			o.position.set( x + k * 0.16, y - s * 1.0, z );
			o.rotation.set( 0, 0, k * s * 0.08 );
			o.updateMatrix();
			tails.setMatrixAt( i * 2 + ( k > 0 ? 1 : 0 ), o.matrix );

		}

	} );
	heads.updateInk();
	root.add( tails, heads );
	return root;

}

/**
 * A channel of four subunits around a pore, each with a voltage sensor on its outer side, as both the sodium and the potassium
 * channels are built (the potassium channel from four separate proteins, the sodium channel from four domains of one; Catterall,
 * 2000), about 10 nm across. `set( open, sensor, plug )` widens the pore, lifts the sensors, and on a sodium channel swings the
 * inactivation gate on the inside into the pore.
 */
function channel( color, sodium ) {

	const root = new Group(), subunits = [], sensors = [];
	for ( let k = 0; k < 4; k ++ ) {

		const s = inkedMesh( column( 1.25, 6.2 ), { color, cap: 'none', threshold: 70, width: 0.9 } ), v = inkedMesh( column( 0.55, 2.6 ), { color: mix( color, '#FFFFFF', 0.35 ), cap: 'none', threshold: 70, width: 0.9 } );
		root.add( s, v );
		subunits.push( s );
		sensors.push( v );

	}

	let lid = null;
	if ( sodium ) {

		lid = inkedMesh( new SphereGeometry( 0.75, 14, 10 ), { color: mix( color, '#000000', 0.15 ), cap: 'none', threshold: 80, width: 0.9 } );
		root.add( lid );

	}

	const set = ( open, sensor, plug = 0 ) => {

		for ( let k = 0; k < 4; k ++ ) {

			const a = k / 4 * TAU + TAU / 8, r = 1.55 + open * 0.75;
			subunits[ k ].position.set( Math.cos( a ) * r, 0, Math.sin( a ) * r );
			sensors[ k ].position.set( Math.cos( a ) * ( r + 1.6 ), - 1 + sensor * 2.2, Math.sin( a ) * ( r + 1.6 ) );

		}

		if ( lid ) lid.position.set( 2.6 * ( 1 - plug ), - 3.6 + plug * 0.8, 0 );

	};

	set( 0, 0, 0 );
	return { root, set };

}

/** The sodium–potassium pump, a larger protein of two parts that takes three sodium ions out for every two potassium ions in. */
function pump() {

	const root = new Group(), color = '#9CC28E';
	const a = inkedMesh( column( 2.3, 7.4 ), { color, cap: 'none', threshold: 70, width: 0.9 } ), b = inkedMesh( column( 1.5, 5.2 ), { color: mix( color, '#FFFFFF', 0.25 ), cap: 'none', threshold: 70, width: 0.9 } );
	b.position.set( 2.6, - 0.6, 0.6 );
	root.add( a, b );
	return { root, rock: ( t ) => {

		a.rotation.z = Math.sin( t ) * 0.06;
		b.position.y = - 0.6 + Math.sin( t ) * 0.5;

	} };

}

/**
 * Ions as small spheres in the water on both sides of a membrane, which jostle about and can be sent across through a pore.
 */
class Ions {

	/**
	 * @param {Array<Object>} kinds - { color, max } for each kind.
	 * @param {number} w - Width of the patch, nm.
	 */
	constructor( kinds, w ) {

		this.w = w;
		this.random = seeded( 13 );
		this.list = [];
		// one set of spheres for each kind, so that each is drawn in its own colour
		this.mesh = new Group();
		this.sets = kinds.map( ( k ) => {

			const set = new InstancedMesh( new SphereGeometry( 0.42, 10, 8 ), new HeadlightMaterial( { color: k.color, cap: 'none' } ), k.max );
			set.frustumCulled = false;
			this.mesh.add( set );
			return set;

		} );
		kinds.forEach( ( k, n ) => {

			for ( let i = 0; i < k.max; i ++ ) this.list.push( { kind: n, slot: i, x: ( this.random() - 0.5 ) * w, z: ( this.random() - 0.5 ) * w, phase: this.random() * 9, side: 1, on: true, cross: - 1, path: [ 0, 0, 0, 0, 0, false ] } );

		} );
		this.kinds = kinds;
		this.counts = kinds.map( () => [ 0, 0 ] );
		this.m = new Matrix4();

	}

	/** How many of each kind on each side: `outside[ k ]` and `inside[ k ]`. */
	arrange( outside, inside ) {

		for ( const c of this.counts ) c[ 0 ] = c[ 1 ] = 0;
		for ( const ion of this.list ) {

			if ( ion.cross >= 0 ) continue;
			const c = this.counts[ ion.kind ];
			if ( c[ 0 ] < outside[ ion.kind ] ) {

				ion.side = 1;
				ion.on = true;
				c[ 0 ] ++;

			} else if ( c[ 1 ] < inside[ ion.kind ] ) {

				ion.side = - 1;
				ion.on = true;
				c[ 1 ] ++;

			} else ion.on = false;

		}

	}

	/** Sends one ion of a kind across through a pore at ( x, z ), outwards if `out`. */
	send( kind, x, z, out ) {

		const ion = this.list.find( ( i ) => i.kind === kind && i.cross < 0 && i.on && i.side === ( out ? - 1 : 1 ) );
		if ( ! ion ) return;
		ion.cross = 0;
		const p = ion.path;
		p[ 0 ] = ion.x;
		p[ 1 ] = ion.side * ( 3.6 + 4.2 * ( 0.5 + 0.5 * Math.sin( ion.phase * 0.7 + ion.x ) ) );
		p[ 2 ] = ion.z;
		p[ 3 ] = x;
		p[ 4 ] = z;
		p[ 5 ] = out;

	}

	update( dt ) {

		for ( const ion of this.list ) {

			ion.phase += dt * 0.8;
			if ( ion.cross < 0 ) continue;
			ion.cross += dt * 0.9;
			if ( ion.cross >= 1 ) {

				ion.cross = - 1;
				ion.side = ion.path[ 5 ] ? 1 : - 1;
				ion.x = ion.path[ 3 ] + ( this.random() - 0.5 ) * 4;
				ion.z = ion.path[ 4 ] + ( this.random() - 0.5 ) * 4;

			}

		}

	}

	draw() {

		const m = this.m, w = this.w;
		for ( let i = 0; i < this.list.length; i ++ ) {

			const ion = this.list[ i ];
			let x, y, z;
			if ( ion.cross >= 0 ) {

				// to the mouth of the pore, through it, and away on the far side
				const [ x0, y0, z0, px, pz, out ] = ion.path, u = ion.cross, mouth = out ? - 3.4 : 3.4, far = - mouth, y1 = out ? 6 : - 6;
				if ( u < 0.35 ) {

					const k = u / 0.35;
					x = x0 + ( px - x0 ) * k;
					z = z0 + ( pz - z0 ) * k;
					y = y0 + ( mouth - y0 ) * k;

				} else {

					x = px;
					z = pz;
					y = u < 0.65 ? mouth + ( far - mouth ) * ( u - 0.35 ) / 0.3 : far + ( y1 - far ) * ( u - 0.65 ) / 0.35;

				}

			} else {

				x = ( ( ion.x + Math.sin( ion.phase * 1.3 ) * 0.6 + w / 2 ) % w + w ) % w - w / 2;
				z = ( ( ion.z + Math.cos( ion.phase * 0.9 ) * 0.6 + w / 2 ) % w + w ) % w - w / 2;
				y = ion.side * ( 3.6 + 4.2 * ( 0.5 + 0.5 * Math.sin( ion.phase * 0.7 + ion.x ) ) );

			}

			const k = ion.on || ion.cross >= 0 ? 1 : 0;
			m.makeScale( k, k, k );
			m.setPosition( x, y, z );
			this.sets[ ion.kind ].setMatrixAt( ion.slot, m );

		}

		for ( const set of this.sets ) set.instanceMatrix.needsUpdate = true;

	}

}

/** A membrane figure's stage: the patch tilted so both faces show, turnable, held whole in the frame. */
function patchStage( root ) {

	const s = stage( { euler: [ 0.42, - 0.55, 0 ] } );
	s.root.add( root );
	return { s, keep: keeper( root, new Vector3() ) };

}

/** Writes the legend of a graph's lines on the line above it, right-aligned: [ text, colour ] pairs from the right. */
function legend( ctx, graph, items ) {

	const size = labelSize( 14 );
	let x = graph.box.x + graph.box.w;
	ctx.font = `500 ${ size }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
	for ( const [ text, color ] of items ) {

		label( ctx, text, x, graph.box.y - size * 2.3, { color, size, align: 'right', halo: 0 } );
		x -= ctx.measureText( text ).width + size * 1.2;

	}

}

const millivolts = ( v ) => v > 0 ? `+${ v }` : v < 0 ? `−${ - v }` : '0';

// --- the figures ------------------------------------------------------------------------------

export const figures = [
	{
		id: 'neuron-cell',
		title: 'A neuron',
		text: 'This is one neuron from the fifth layer of a rat\'s cortex, filled with dye through a fine glass pipette and traced point by point under the microscope, about a millimetre from the tip of its <span class="naz-c4">apical dendrite</span> to the lowest of its <span class="naz-c1">basal dendrites</span>, which together gather the inputs, while its <span class="naz-c3">axon</span>, thinner than a thousandth of a millimetre, carries its own spikes away to thousands of other neurons, and the slider moves in on a stretch of one dendrite, where the branch is studded with spines, each a little head on a neck less than two micrometres long, almost every one of them the place where an axon from another neuron makes a synapse.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.05, 0.55, 0 ] } ), whole = new Group(), close = new Group(), middle = new Vector3(), spot = new Vector3(), centre = new Vector3(), view = { width: 0, height: 0 };
			let keep = null, names = null, ready = false;
			s.root.add( whole, close );
			loadCell().then( ( cell ) => {

				const ink = ( g, color ) => inkedMesh( g, { color, cap: 'none', threshold: 80, width: 0.7 } );
				whole.add( ink( tubes( cell, { radius: shown, types: [ 3 ] } ), COLOR.basal ), ink( tubes( cell, { radius: shown, types: [ 4 ] } ), COLOR.apical ), ink( tubes( cell, { radius: shown, types: [ 2 ] } ), COLOR.axon ), ink( somaGeometry( cell ), COLOR.soma ) );
				// a stretch of basal dendrite about 95 µm from the cell body, drawn at its true thickness with spines on it
				let at = 0, best = Infinity;
				for ( let i = 0; i < cell.n; i ++ ) if ( cell.type[ i ] === 3 ) {

					const d = Math.abs( Math.hypot( cell.x[ i ], cell.y[ i ], cell.z[ i ] ) - 95 ) + Math.abs( cell.r[ i ] - 0.55 ) * 40;
					if ( d < best ) {

						best = d;
						at = i;

					}

				}

				spot.set( cell.x[ at ], cell.y[ at ], cell.z[ at ] );
				const near = ( i ) => ( cell.x[ i ] - spot.x ) ** 2 + ( cell.y[ i ] - spot.y ) ** 2 + ( cell.z[ i ] - spot.z ) ** 2 < 32 * 32;
				close.add( ink( tubes( cell, { radius: ( r ) => r, types: [ 3 ], keep: near, around: 14 } ), COLOR.basal ) );
				// spines at about 1.5 per micrometre of dendrite (Larkman, 1991), each a neck about 0.15 µm wide and 1 µm long with a head
				// about 0.6 µm across (Harris and Stevens, 1989), set at random around the branch
				const random = seeded( 4 ), places = [];
				for ( let i = 0; i < cell.n; i ++ ) {

					const p = cell.parent[ i ];
					if ( cell.type[ i ] !== 3 || p < 0 || ! near( i ) || ! near( p ) ) continue;
					const count = Math.round( cell.length( i ) * 1.5 + random() - 0.5 );
					for ( let k = 0; k < count; k ++ ) places.push( [ i, p, random(), random() * TAU, 0.75 + random() * 0.5 ] );

				}

				const spine = parts.revolve( [[ 0, 0 ], [ 0.08, 0 ], [ 0.075, 0.75 ], [ 0.2, 0.9 ], [ 0.3, 1.15 ], [ 0.28, 1.4 ], [ 0.15, 1.55 ], [ 0, 1.58 ]], 12 );
				const spines = inkedInstances( spine, places.length, { color: COLOR.spine, threshold: 80, width: 0.9 } ), m = new Matrix4(), q = new Quaternion(), axis = new Vector3( 0, 1, 0 ), out = new Vector3(), along = new Vector3(), where = new Vector3(), scale = new Vector3();
				places.forEach( ( [ i, p, u, ang, size ], k ) => {

					along.set( cell.x[ i ] - cell.x[ p ], cell.y[ i ] - cell.y[ p ], cell.z[ i ] - cell.z[ p ] ).normalize();
					out.set( 0, 0, 1 ).cross( along );
					if ( out.lengthSq() < 1e-6 ) out.set( 1, 0, 0 );
					out.normalize().applyAxisAngle( along, ang );
					q.setFromUnitVectors( axis, out );
					const r = cell.r[ i ] * 0.9;
					where.set( cell.x[ p ] + ( cell.x[ i ] - cell.x[ p ] ) * u, cell.y[ p ] + ( cell.y[ i ] - cell.y[ p ] ) * u, cell.z[ p ] + ( cell.z[ i ] - cell.z[ p ] ) * u ).addScaledVector( out, r );
					m.compose( where, q, scale.set( size, size, size ) );
					spines.setMatrixAt( k, m );

				} );
				spines.updateInk();
				close.add( spines );
				keep = keeper( whole, middle );
				const pick = ( type, test ) => {

					let b = 0, score = - Infinity;
					for ( let i = 0; i < cell.n; i ++ ) if ( cell.type[ i ] === type && test( i ) > score ) {

						score = test( i );
						b = i;

					}

					return [ cell.x[ b ], cell.y[ b ], cell.z[ b ] ];

				};

				names = columns( [
					[ 'apical dendrite', whole, ...pick( 4, ( i ) => - Math.abs( cell.y[ i ] - 420 ) - Math.abs( cell.x[ i ] ) * 2 ), P.c4 ],
					[ 'its tuft', whole, ...pick( 4, ( i ) => cell.y[ i ] ), P.c4 ],
					[ 'cell body', whole, 0, 0, 0 ],
					[ 'basal dendrites', whole, ...pick( 3, ( i ) => - cell.y[ i ] - Math.abs( cell.x[ i ] ) ), P.c1 ],
					[ 'axon', whole, ...pick( 2, ( i ) => - Math.abs( cell.y[ i ] + 420 ) - Math.abs( cell.x[ i ] + 300 ) * 0.5 ), P.c3 ]
				] );
				ready = true;
				fig.invalidate();

			} );
			const fig = new Figure( container, {
				aspect: wide( 1.25, 0.8 ),
				control: s.control,
				label: 'A traced pyramidal neuron of the rat\'s cortex in three dimensions, which can be turned, with a slider that moves in on a dendrite covered in spines',
				params: { closer: 0 },
				draw( f, ctx ) {

					if ( ! ready ) return;
					const t = smoothstep( 0, 1, f.params.closer ), size = labelSize( 15 );
					view.width = f.width;
					view.height = f.height;
					const far = keep( view, 0 ), near = 9 / Math.min( 1, f.width / f.height ), half = far * Math.pow( near / far, t );
					centre.copy( middle ).lerp( spot, smoothstep( 0, 0.6, f.params.closer ) );
					whole.visible = f.params.closer < 0.7;
					close.visible = f.params.closer > 0.45;
					s.frame( view, half, centre );
					f.renderScene( s.scene, s.camera );
					names( view, ctx, s.camera, 1 - smoothstep( 0.05, 0.25, f.params.closer ) );
					// a scale bar, its length a round number at the present zoom
					const per = f.height / ( 2 * half ), want = 100 / per, bar = [ 1, 2, 5, 10, 20, 50, 100, 200, 500 ].find( ( v ) => v >= want * 0.5 ) || 500, w = bar * per;
					line( ctx, f.width - 16 - w, f.height - size * 1.4, f.width - 16, f.height - size * 1.4, P.ink, 2 );
					write( ctx, `${ bar } µm`, f.width - 16 - w / 2, f.height - size * 2.4, P.text, size );
					write( ctx, 'spines on a dendrite', f.width / 2, size * 1.2, P.text, size, 'center', smoothstep( 0.6, 0.9, f.params.closer ) );

				}
			} );
			fig.slider( slider, 'closer', { label: 'Move in', color: P.c1, format: ( t ) => t < 0.05 ? 'the whole cell' : t > 0.95 ? 'a dendrite and its spines' : 'moving in' } );
			return fig;

		}
	},
	{
		id: 'neuron-membrane',
		title: 'A skin that holds charge',
		text: 'Everything a neuron does happens across its skin, a film of fat molecules two layers thick and about four nanometres across, which salt water cannot cross, so that charge pushed in by a current piles up against the inside with an equal charge drawn up against the outside, the way a <span class="naz-c3">capacitor</span> stores charge, while a few channels that are always open let some of it <span class="naz-c1">leak</span> away, and the two together mean that a steady current raises the voltage along a curve that levels off, reaching two thirds of the way in a time equal to the leak\'s resistance times the capacitance, about 20 milliseconds for these neurons, which is how long a neuron remembers an input, and the sliders set the current pushed in and how leaky the skin is.',
		controls: [ 'slider', 'slider' ],
		build( container, slider, slider2 ) {

			const P = palette(), W = 22, root = new Group(), leaks = [[ - 5, - 4 ], [ 6, 5 ]];
			root.add( bilayer( W, leaks.map( ( [ x, z ] ) => [ x, z, 3.2 ] ) ) );
			for ( const [ x, z ] of leaks ) {

				const c = channel( '#7FA7D6', false );
				c.root.position.set( x, 0, z );
				c.set( 0.35, 0.5 );
				root.add( c.root );

			}

			const { s, keep } = patchStage( root ), trace = new Trace( 400, 2 ), two = areas(), view = { width: 0, height: 0 }, spot = { x: 0, y: 0 };
			const graph = new Graph( { x: [ 0, 400 ], y: [ - 75, - 30 ], across: 'the last 200 milliseconds', up: 'millivolts inside', ys: [ - 70, - 60, - 50, - 40 ], yText: millivolts } );
			const random = seeded( 2 ), charges = Array.from( { length: 18 }, () => [ ( random() - 0.5 ) * W * 0.9, ( random() - 0.5 ) * W * 0.9 ] );
			let v = CABLE.rest, clock = 0;
			trace.fill( v, 0 );
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.8 ),
				animated: true,
				control: s.control,
				label: 'A patch of cell membrane made of two layers of fat molecules with two leak channels, with charges gathering on its faces as current is pushed in, beside a graph of the voltage across it',
				params: { current: 0.5, rm: 20 },
				update( f, dt ) {

					// 100 ms of the model each second, the current on for 100 ms and off for 100 ms, in steps of 0.5 ms
					const ms = Math.min( dt, 0.05 ) * 100;
					for ( let k = 0; k < ms; k += 0.5 ) {

						clock += 0.5;
						const I = clock % 200 < 100 ? f.params.current : 0, tau = f.params.rm * CABLE.cm;
						v += 0.5 / tau * ( - ( v - CABLE.rest ) + I * f.params.rm );
						trace.push( v, I );

					}

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.5, 0.52 ), size = labelSize( 15 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ) * 1.02 );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					// charges on the two faces: as many as the voltage across the membrane, plus outside and minus inside at rest
					ctx.save();
					ctx.translate( a.x, a.y );
					const count = Math.round( Math.abs( v ) / 4 ), sign = v < 0 ? 1 : - 1;
					for ( let i = 0; i < Math.min( count, charges.length ); i ++ ) for ( const face of [ 1, - 1 ] ) {

						onScreen( s, a, charges[ i ][ 0 ], face * 3.0, charges[ i ][ 1 ], spot );
						const plus = face * sign > 0;
						label( ctx, plus ? '+' : '−', spot.x, spot.y, { color: plus ? P.c5 : P.c3, size: labelSize( 17 ), weight: 700, halo: 2 } );

					}

					label( ctx, 'outside', 8, size, { color: P.text, size, align: 'left' } );
					label( ctx, 'inside', a.w - 8, a.h - size, { color: P.text, size, align: 'right' } );
					ctx.restore();
					graph.frame( ctx, b, 1 );
					// when the current is on, as a band along the foot of the graph
					ctx.fillStyle = withAlpha( P.c3, 0.25 );
					for ( let i = 0; i < trace.filled; i ++ ) if ( trace.at( 1, i ) > 0 ) ctx.fillRect( graph.px( trace.length - trace.filled + i ), graph.box.y + graph.box.h - 5, graph.box.w / trace.length + 0.5, 5 );
					trace.draw( ctx, graph, 0, P.c0 );
					const tau = f.params.rm * CABLE.cm, rise = f.params.current * f.params.rm;
					legend( ctx, graph, [[ `rises ${ rise.toFixed( 0 ) } mV`, P.c0 ], [ `time constant ${ tau.toFixed( 0 ) } ms`, P.text ]] );

				}
			} );
			fig.slider( slider, 'current', { label: 'Current pushed in', color: P.c3, map: ( t ) => t * 1.5, unmap: ( c ) => c / 1.5, format: ( t ) => `${ ( t * 1.5 ).toFixed( 2 ) } µA/cm²` } );
			fig.slider( slider2, 'rm', { label: 'Resistance of the skin', color: P.c1, map: ( t ) => 5 + t * 35, unmap: ( r ) => ( r - 5 ) / 35, format: ( t ) => `${ ( 5 + t * 35 ).toFixed( 0 ) } kΩ·cm²` } );
			return fig;

		}
	},
	{
		id: 'neuron-resting',
		title: 'Why the inside is negative',
		text: 'The water inside a neuron holds about 140 millimoles of <span class="naz-c3">potassium</span> in a litre and the water outside only about 5, while <span class="naz-c1">sodium</span> is the other way round, 145 outside and 12 inside, a difference kept up by the <span class="naz-c2">sodium–potassium pump</span>, which throws three sodium ions out for every two potassium ions it takes in and uses about half of the energy the brain spends on signalling, and because the channels open at rest are mostly potassium channels, potassium leaks out down its slope until the inside is negative enough to hold it back, which for potassium alone is about −90 millivolts, so the voltage settles near there, pulled a little upwards by the sodium that leaks in, and the sliders change the potassium outside, as failing kidneys let it rise, and how open the sodium channels are, as a spike opens them.',
		controls: [ 'slider', 'slider' ],
		build( container, slider, slider2 ) {

			const P = palette(), W = 26, root = new Group(), places = { k: [ - 6, - 4 ], na: [ 6, - 3 ], pump: [ 0, 6 ] };
			root.add( bilayer( W, [[ ...places.k, 3.3 ], [ ...places.na, 3.3 ], [ ...places.pump, 3.6 ]] ) );
			const kc = channel( '#7FA7D6', false ), nc = channel( '#E8946A', true ), pm = pump();
			kc.root.position.set( places.k[ 0 ], 0, places.k[ 1 ] );
			nc.root.position.set( places.na[ 0 ], 0, places.na[ 1 ] );
			pm.root.position.set( places.pump[ 0 ], 0, places.pump[ 1 ] );
			kc.set( 0.5, 0.6 );
			root.add( kc.root, nc.root, pm.root );
			const ions = new Ions( [ { color: '#4A90D6', max: 36 }, { color: '#E8743B', max: 36 } ], W ), random = seeded( 31 );
			root.add( ions.mesh );
			const { s, keep } = patchStage( root ), two = areas(), view = { width: 0, height: 0 }, outside = [ 2, 29 ], inside = [ 32, 3 ];
			let clock = 0, beat = 0;
			// Goldman–Hodgkin–Katz at body temperature, RT/F being 26.7 mV, with permeabilities relative to potassium's (Hodgkin and Katz, 1949)
			const ghk = ( Ko, pNa, Ki = 140, Nao = 145, Nai = 12, Clo = 116, Cli = 4, pCl = 0.45 ) => 26.7 * Math.log( ( Ko + pNa * Nao + pCl * Cli ) / ( Ki + pNa * Nai + pCl * Clo ) );
			const nernst = ( out, inn, z = 1 ) => 26.7 / z * Math.log( out / inn );
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.62 ),
				animated: true,
				control: s.control,
				label: 'A patch of membrane with potassium inside, sodium outside, a potassium channel, a sodium channel and the sodium–potassium pump, beside a scale of voltages',
				params: { ko: 5, pna: 0.04 },
				update( f, dt ) {

					clock += dt;
					outside[ 0 ] = Math.round( f.params.ko / 5 * 1.6 );
					ions.arrange( outside, inside );
					// ions cross through each protein at a rate that follows the current it carries
					if ( random() < dt * 2.2 ) ions.send( 0, places.k[ 0 ], places.k[ 1 ], true );
					if ( random() < dt * 4 * f.params.pna ) ions.send( 1, places.na[ 0 ], places.na[ 1 ], false );
					beat += dt;
					if ( beat > 1.6 ) {

						beat = 0;
						for ( let k = 0; k < 3; k ++ ) ions.send( 1, places.pump[ 0 ], places.pump[ 1 ], true );
						for ( let k = 0; k < 2; k ++ ) ions.send( 0, places.pump[ 0 ], places.pump[ 1 ], false );

					}

					const open = smoothstep( 0.04, 1, f.params.pna );
					nc.set( open, open, 0 );
					pm.rock( clock * 4 );
					ions.update( dt );

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.56, 0.5 ), size = labelSize( 15 );
					ions.draw();
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ) * 1.05 );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					label( ctx, 'outside', a.x + 8, a.y + size, { color: P.text, size, align: 'left' } );
					label( ctx, 'inside', a.x + a.w - 8, a.y + a.h - size, { color: P.text, size, align: 'right' } );
					// a scale of voltages with each ion's balance point and where the membrane settles between them
					const EK = nernst( f.params.ko, 140 ), ENa = nernst( 145, 12 ), ECl = nernst( 116, 4, - 1 ), V = ghk( f.params.ko, f.params.pna );
					const top = b.y + size * 1.5, low = b.y + b.h - size * 1.5, x = b.x + Math.max( 54, b.w * 0.22 ), y = ( mv ) => top + ( low - top ) * ( 1 - ( mv + 110 ) / 180 );
					line( ctx, x, top, x, low, withAlpha( P.ink, 0.6 ), 1.5 );
					for ( let mv = - 100; mv <= 60; mv += ( low - top ) < 260 ? 40 : 20 ) {

						line( ctx, x - 4, y( mv ), x, y( mv ), withAlpha( P.ink, 0.6 ), 1 );
						label( ctx, mV( mv ), x - 8, y( mv ), { color: P.muted, size: labelSize( 13 ), align: 'right', halo: 0 } );

					}

					for ( const [ text, mv, color ] of [[ 'potassium alone', EK, P.c3 ], [ 'sodium alone', ENa, P.c1 ], [ 'chloride alone', ECl, P.c2 ]] ) {

						line( ctx, x, y( mv ), x + 22, y( mv ), color, 2.5 );
						label( ctx, `${ text } ${ mV( mv ) }`, x + 28, y( mv ) + ( text[ 0 ] === 'c' && Math.abs( ECl - EK ) < 12 ? - size * 1.1 : 0 ), { color, size: labelSize( 13 ), align: 'left', halo: 2 } );

					}

					ctx.fillStyle = P.c0;
					ctx.beginPath();
					ctx.moveTo( x - 2, y( V ) );
					ctx.lineTo( x + 14, y( V ) - 7 );
					ctx.lineTo( x + 14, y( V ) + 7 );
					ctx.fill();
					label( ctx, `the membrane ${ mV( V ) }`, x + 28, y( V ) + ( Math.abs( V - ECl ) < 8 || Math.abs( V - EK ) < 8 ? size : 0 ), { color: P.c0, size, align: 'left', weight: 600, halo: 2 } );

				}
			} );
			fig.slider( slider, 'ko', { label: 'Potassium outside', color: P.c3, map: ( t ) => 2 + t * 38, unmap: ( k ) => ( k - 2 ) / 38, format: ( t ) => `${ ( 2 + t * 38 ).toFixed( 1 ) } mM` } );
			fig.slider( slider2, 'pna', { label: 'Sodium channels open', color: P.c1, map: ( t ) => 0.01 * Math.pow( 2000, t ), unmap: ( p ) => Math.log( p / 0.01 ) / Math.log( 2000 ), format: ( t ) => `${ ( 0.01 * Math.pow( 2000, t ) ).toFixed( 2 ) } × potassium's` } );
			return fig;

		}
	},
	{
		id: 'neuron-gates',
		title: 'Channels that open with the voltage',
		text: 'A spike is made by two kinds of channel whose four parts each carry a <span class="naz-c0">voltage sensor</span>, a stretch of the protein studded with positive charges, which the voltage holds down while the inside is negative and which lifts when the inside rises, prising the pore open, so that a push which raises the voltage far enough opens the <span class="naz-c1">sodium channels</span>, lets sodium flood in and raises the voltage further, opening more of them, until a gate on their inside swings shut and stops them a millisecond later, while the slower <span class="naz-c3">potassium channels</span> open and let potassium out, which brings the voltage back down, all as Hodgkin and Huxley\'s equations describe, and the slider sets how hard the patch is pushed every 30 milliseconds, showing that a push too weak to start the sodium running does nothing.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), W = 26, root = new Group(), na = [[ - 7, - 5 ], [ 2, 6 ], [ 8, - 4 ]], k = [[ - 6, 6 ], [ 1, - 4 ], [ 9, 6 ]];
			root.add( bilayer( W, [ ...na, ...k ].map( ( [ x, z ] ) => [ x, z, 3.4 ] ) ) );
			const put = ( [ x, z ], color, sodium ) => {

				const c = channel( color, sodium );
				c.root.position.set( x, 0, z );
				root.add( c.root );
				return c;

			};

			const sodium = na.map( ( p ) => put( p, '#E8946A', true ) ), potassium = k.map( ( p ) => put( p, '#7FA7D6', false ) );
			const ions = new Ions( [ { color: '#4A90D6', max: 30 }, { color: '#E8743B', max: 30 } ], W ), random = seeded( 17 ), outside = [ 3, 26 ], inside = [ 26, 3 ];
			ions.arrange( outside, inside );
			root.add( ions.mesh );
			const { s, keep } = patchStage( root ), cell = new Neuron(), trace = new Trace( 1200, 3 ), two = areas(), view = { width: 0, height: 0 };
			const graph = new Graph( { x: [ 0, 1200 ], y: [ 0, 1.05 ], across: 'the last 30 milliseconds', up: 'share open, and the voltage', ys: [ 0.5, 1 ], yText: ( v ) => `${ v * 100 }%` } );
			let clock = 0, sampled = 0;
			trace.fill( 0, 0, 15 / 135 );
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.86 ),
				animated: true,
				control: s.control,
				label: 'A patch of membrane with three sodium and three potassium channels whose voltage sensors lift and pores open during a spike, beside a graph of how many are open',
				params: { push: 12 },
				update( f, dt ) {

					const ms = Math.min( dt, 0.05 ) * 6;
					for ( let t = 0; t < ms; t += 0.01 ) {

						clock += 0.01;
						const phase = clock % 30;
						cell.step( 0.01, phase > 2 && phase < 3 ? f.params.push : 0 );
						if ( clock - sampled >= 0.025 ) {

							sampled = clock;
							trace.push( cell.m ** 3 * cell.h, cell.n ** 4, ( cell.v + 80 ) / 135 );

						}

					}

					const plug = 1 - cell.h;
					for ( const c of sodium ) c.set( Math.min( 1, cell.m ** 3 / 0.5 ) * cell.h, smoothstep( 0, 0.6, cell.m ), smoothstep( 0.3, 0.8, plug ) );
					for ( const c of potassium ) c.set( Math.min( 1, cell.n ** 4 / 0.5 ), smoothstep( 0.3, 0.75, cell.n ) );
					// ions through the open channels, as many as the current each kind carries
					if ( random() < cell.m ** 3 * cell.h * 6 ) {

						const [ x, z ] = na[ Math.floor( random() * 3 ) ];
						ions.send( 1, x, z, false );

					}

					if ( random() < cell.n ** 4 * 3 ) {

						const [ x, z ] = k[ Math.floor( random() * 3 ) ];
						ions.send( 0, x, z, true );

					}

					ions.update( dt * 1.6 );
					if ( random() < dt * 0.6 ) ions.arrange( outside, inside );

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.52, 0.52 ), size = labelSize( 15 );
					ions.draw();
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ) * 1.05 );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					label( ctx, 'outside', a.x + 8, a.y + size, { color: P.text, size, align: 'left' } );
					label( ctx, `inside ${ mV( cell.v ) }`, a.x + a.w - 8, a.y + a.h - size, { color: cell.v > - 40 ? voltColor( cell.v ) : P.text, size, align: 'right' } );
					graph.frame( ctx, b, 1 );
					trace.draw( ctx, graph, 2, withAlpha( P.c0, 0.8 ), 1.5 );
					trace.draw( ctx, graph, 0, P.c1 );
					trace.draw( ctx, graph, 1, P.c3 );
					legend( ctx, graph, [[ 'potassium', P.c3 ], [ 'sodium', P.c1 ], [ 'voltage', P.c0 ]] );

				}
			} );
			fig.slider( slider, 'push', { label: 'Push every 30 ms', color: P.c1, map: ( t ) => t * 30, unmap: ( v ) => v / 30, format: ( t ) => `${ ( t * 30 ).toFixed( 0 ) } µA/cm² for 1 ms` } );
			return fig;

		}
	},
	{
		id: 'neuron-travel',
		title: 'The spike runs through the cell',
		text: 'The traced neuron is cut here into 1,312 short compartments, each with the measured capacitance and leak of a cortical neuron\'s membrane and joined to the next by the resistance of the salty jelly inside the branch, with the full set of channels in the cell body and axon and a weaker share in the apical dendrite, and all of them are solved together at every step, so that when the slider pushes current into the cell body, the spike it fires runs out along the <span class="naz-c3">axon</span> towards the next neurons and also back up into the dendrites as far as the <span class="naz-c4">tuft</span>, where it arrives late and smaller, which tells the synapses out there that the cell has just fired, and the colours on the cell are the voltages the model works out, slowed down about 500 times.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.05, 0.55, 0 ] } ), root = new Group(), middle = new Vector3(), two = areas(), view = { width: 0, height: 0 };
			const trace = new Trace( 900, 3 ), graph = new Graph( { x: [ 0, 900 ], y: [ - 80, 50 ], across: 'the last 45 milliseconds', up: 'millivolts', ys: [ - 65, 0, 40 ], yText: millivolts } );
			let cable = null, keep = null, mesh = null, axon = null, soma = null, probes = null, names = null, clock = 0, sampled = 0;
			s.root.add( root );
			trace.fill( - 65, - 65, - 65 );
			loadCell().then( ( cell ) => {

				cable = new Cable( cell );
				mesh = voltMesh( tubes( cell, { radius: shown, owner: cable.owner, types: [ 3, 4 ] } ), cable.n, COLOR.basal );
				axon = voltMesh( tubes( cell, { radius: shown, owner: cable.owner, types: [ 2 ] } ), cable.n, COLOR.axon );
				root.add( axon );
				soma = new Mesh( somaGeometry( cell ), new HeadlightMaterial( { color: COLOR.soma, cap: 'none' } ) );
				soma.add( silhouette( soma.geometry, { width: 1, color: '#7A4A3E' } ) );
				root.add( mesh, soma );
				keep = keeper( root, middle );
				// where the voltage is recorded: the cell body, the far end of the axon and the top of the apical tuft
				let far = 0, tuft = 0;
				for ( let i = 1; i < cable.n; i ++ ) {

					if ( cable.type[ i ] === 2 && cable.distance( i ) > cable.distance( far ) ) far = i;
					if ( cable.type[ i ] === 4 && cell.y[ cable.comps[ i ].points[ 0 ] ] > cell.y[ cable.comps[ tuft ].points[ 0 ] ] ) tuft = i;

				}

				probes = [ 0, far, tuft ];
				const at = ( c ) => {

					const p = cable.comps[ c ].points[ 0 ];
					return [ cell.x[ p ], cell.y[ p ], cell.z[ p ] ];

				};

				names = columns( [[ 'cell body', root, 0, 0, 0, P.c0 ], [ 'end of the axon', root, ...at( far ), P.c3 ], [ 'tuft', root, ...at( tuft ), P.c4 ]] );
				fig.invalidate();

			} );
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.62 ),
				animated: true,
				control: s.control,
				label: 'The traced neuron coloured by its voltage as a spike fired in its cell body runs out along its axon and back into its dendrites, beside traces of the voltage in three places',
				params: { current: 1.2 },
				update( f, dt ) {

					if ( ! cable ) return;
					const ms = Math.min( dt, 0.05 ) * 2.2;
					for ( let t = 0; t < ms; t += 0.025 ) {

						clock += 0.025;
						cable.inject[ 0 ] = clock % 45 > 2 && clock % 45 < 6 ? f.params.current : 0;
						cable.step( 0.025 );
						if ( clock - sampled >= 0.05 ) {

							sampled = clock;
							trace.push( cable.v[ probes[ 0 ] ], cable.v[ probes[ 1 ] ], cable.v[ probes[ 2 ] ] );

						}

					}

					mesh.material.fill( cable.v );
					axon.material.fill( cable.v );
					soma.material.uniforms.color.value.set( voltColor( cable.v[ 0 ] ) );

				},
				draw( f, ctx ) {

					if ( ! cable ) return;
					const [ a, b ] = panes( two, f, 0.56, 0.6 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					ctx.save();
					ctx.translate( a.x, a.y );
					names( view, ctx, s.camera, 1 );
					ctx.restore();
					graph.frame( ctx, b, 1 );
					trace.draw( ctx, graph, 2, P.c4 );
					trace.draw( ctx, graph, 1, P.c3 );
					trace.draw( ctx, graph, 0, P.c0 );
					legend( ctx, graph, [[ 'tuft', P.c4 ], [ 'axon', P.c3 ], [ 'cell body', P.c0 ]] );

				}
			} );
			fig.slider( slider, 'current', { label: 'Current into the cell body', color: P.c0, map: ( t ) => t * 2, unmap: ( c ) => c / 2, format: ( t ) => `${ ( t * 2 ).toFixed( 2 ) } nA for 4 ms` } );
			return fig;

		}
	},
	{
		id: 'neuron-myelin',
		title: 'Myelin',
		text: 'A spike creeps along a bare axon, because every bit of membrane must be charged in turn, and on a bare axon it goes faster only as the square root of the axon\'s thickness, so the long axons of the brain are wrapped in <span class="naz-c2">myelin</span>, dozens of layers of another cell\'s membrane that cut the capacitance and leak about a hundredfold, leaving gaps about a micrometre wide every so often, the nodes of Ranvier, where the channels are packed, so that the spike jumps from node to node and its speed grows in proportion to the axon\'s thickness, and the two axons here are run by the same model with the same channels, one bare and one wrapped, with the slider setting how thick both are, the axons being drawn many times thicker than they are and the nodes wider, and because the model\'s channels are the squid\'s at 6.3 degrees, its speeds are several times lower than in a warm body.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.35, - 0.18, 0 ], drag: false } ), root = new Group(), L = 4000, D = 300 / L, two = areas(), view = { width: 0, height: 0 }; // 300 drawn units for the 4 mm of each axon
			s.root.add( root );
			let bare = null, wrapped = null, meshes = [], clock = 0;
			const curve = [];
			const build = ( d ) => {

				for ( const m of meshes ) root.remove( m );
				meshes = [];
				bare = new Fibre( { diameter: d, myelin: false, length: L } );
				wrapped = new Fibre( { diameter: d, myelin: true, length: L } );
				const thick = 4 + d * 1.2;
				for ( const [ fibre, y ] of [[ bare, 18 ], [ wrapped, - 18 ]] ) {

					const g = new CylinderGeometry( thick / 2, thick / 2, L * D, 18, Math.min( 400, fibre.n ), true ).rotateZ( Math.PI / 2 ), comp = new Float32Array( g.attributes.position.count );
					let j = 0;
					for ( let i = 0; i < comp.length; i ++ ) {

						const x = L / 2 - g.attributes.position.getX( i ) / D;
						j = 0;
						let lo = 0, hi = fibre.n - 1;
						while ( lo < hi ) {

							const mid = ( lo + hi ) >> 1;
							if ( fibre.x[ mid ] < x ) lo = mid + 1;
							else hi = mid;

						}

						j = lo;
						comp[ i ] = j;

					}

					g.setAttribute( 'comp', new BufferAttribute( comp, 1 ) );
					const m = voltMesh( g, fibre.n, '#D9C9B6' );
					m.position.y = y;
					root.add( m );
					meshes.push( m );
					fibre.mesh = m;
					if ( ! fibre.myelin ) continue;
					// a sheath over each stretch between nodes, its outside about 1.4 times the axon's width (a g-ratio near 0.7)
					for ( let i = 0; i < fibre.n; i ++ ) if ( fibre.comps[ i ].node ) {

						const start = fibre.comps[ i ].x + 1, next = fibre.comps.slice( i + 1 ).find( ( c ) => c.node ), end = next ? next.x : L, length = ( end - start ) * D - 3.2;
						if ( length < 1 ) continue;
						const profile = [[ thick / 2, - length / 2 ], [ thick * 0.62, - length / 2 ], [ thick * 0.7, - length / 2 + thick * 0.12 ], [ thick * 0.7, length / 2 - thick * 0.12 ], [ thick * 0.62, length / 2 ], [ thick / 2, length / 2 ]];
						const sheath = inkedMesh( parts.revolve( profile, 24 ).rotateZ( Math.PI / 2 ), { color: '#EFE7D6', cap: 'none', threshold: 50, width: 1 } );
						sheath.position.set( L * D / 2 - ( start + end ) / 2 * D, y, 0 );
						root.add( sheath );
						meshes.push( sheath );

					}

				}

				clock = 0;

			};

			// the model's speeds over a range of thicknesses, worked out one thickness at a time once the page is idle
			const sizes = [ 0.5, 1, 2, 4, 6, 8, 10 ];
			const measure = ( i ) => {

				if ( i >= sizes.length ) return;
				const d = sizes[ i ], out = { d };
				for ( const myelin of [ false, true ] ) {

					const fibre = new Fibre( { diameter: d, myelin, length: myelin ? 12000 : 3000 } );
					for ( let t = 0; t < 40 && fibre.speed() === 0; t += 0.01 ) fibre.step( 0.01, t < 0.5 ? 2 * d * d : 0 );
					out[ myelin ? 'wrapped' : 'bare' ] = fibre.speed();

				}

				curve.push( out );
				fig.invalidate();
				setTimeout( () => measure( i + 1 ), 30 );

			};

			const graph = new Graph( { x: [ 0, 10 ], y: [ 0, 10 ], across: 'thickness of the axon, µm', up: 'speed in the model, m/s', xs: [ 0, 2, 4, 6, 8, 10 ], ys: [ 5, 10 ] } );
			const fig = new Figure( container, {
				aspect: wide( 1.5, 0.75 ),
				animated: true,
				label: 'Two axons of the same thickness, one bare and one wrapped in myelin with nodes of Ranvier, with a spike racing along each, beside a graph of speed against thickness',
				params: { d: 2 },
				setup( f ) {

					build( f.params.d );
					setTimeout( () => measure( 0 ), 400 );

				},
				onParam( f ) {

					build( f.params.d );

				},
				update( f, dt ) {

					// 3 ms of the model each second, a new spike started at the left end every 16 ms
					const ms = Math.min( dt, 0.05 ) * 3;
					for ( let t = 0; t < ms; t += 0.01 ) {

						clock += 0.01;
						if ( clock >= 16 ) {

							clock = 0;
							bare.reset();
							wrapped.reset();

						}

						const kick = clock < 0.5 ? 2 * f.params.d * f.params.d : 0;
						bare.step( 0.01, kick );
						wrapped.step( 0.01, kick );

					}

					bare.mesh.material.fill( bare.v );
					wrapped.mesh.material.fill( wrapped.v );

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.6, 0.55 ), size = labelSize( 15 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, Math.max( 175 * a.h / a.w, 52 ) );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					const vb = bare.speed(), vw = wrapped.speed();
					label( ctx, `bare${ vb > 0 ? `, ${ vb.toFixed( 2 ) } m/s` : '' }`, a.x + 8, a.y + a.h * 0.26, { color: P.text, size, align: 'left' } );
					label( ctx, `wrapped in myelin${ vw > 0 ? `, ${ vw.toFixed( 2 ) } m/s` : '' }`, a.x + 8, a.y + a.h * 0.7, { color: P.c2, size, align: 'left' } );
					write( ctx, `${ clock.toFixed( 1 ) } ms after the spike starts`, a.x + a.w / 2, a.y + a.h - size, P.muted, labelSize( 13 ) );
					graph.frame( ctx, b, 1 );
					for ( const [ key, color ] of [[ 'bare', P.ink ], [ 'wrapped', P.c2 ]] ) {

						ctx.beginPath();
						curve.forEach( ( c, i ) => i === 0 ? ctx.moveTo( graph.px( c.d ), graph.py( c[ key ] ) ) : ctx.lineTo( graph.px( c.d ), graph.py( c[ key ] ) ) );
						ctx.strokeStyle = color;
						ctx.lineWidth = 2.5;
						ctx.stroke();
						ctx.fillStyle = color;
						for ( const c of curve ) {

							ctx.beginPath();
							ctx.arc( graph.px( c.d ), graph.py( c[ key ] ), 3.5, 0, TAU );
							ctx.fill();

						}

					}

					line( ctx, graph.px( f.params.d ), graph.box.y, graph.px( f.params.d ), graph.box.y + graph.box.h, withAlpha( P.ink, 0.3 ), 1, [ 4, 4 ] );
					legend( ctx, graph, [[ 'myelin', P.c2 ], [ 'bare', P.ink ]] );

				}
			} );
			fig.slider( slider, 'd', { label: 'Thickness of both axons', color: P.c2, map: ( t ) => 0.5 + t * 9.5, unmap: ( d ) => ( d - 0.5 ) / 9.5, format: ( t ) => `${ ( 0.5 + t * 9.5 ).toFixed( 1 ) } µm` } );
			return fig;

		}
	},
	{
		id: 'neuron-inputs',
		title: 'Where an input lands',
		text: 'An input arrives as synapses opening on the spines and letting a little current in, and what reaches the cell body depends on where they are, since an input close to the cell body arrives almost whole while one at the tip of a dendrite leaks away along the way and arrives smaller, later and spread out, so that a neuron weighs its inputs by where they land as well as by how strong they are, and the choice below moves the input while the slider sets how many synapses fire together, each opening half a nanosiemens at its peak as a synapse in the cortex does, until enough arrive at once to fire the cell, which takes a few dozen near the cell body and many more out in the tuft.',
		controls: [ 'segmented', 'slider' ],
		build( container, seg, slider ) {

			const P = palette(), s = stage( { euler: [ 0.05, 0.55, 0 ] } ), root = new Group(), middle = new Vector3(), two = areas(), view = { width: 0, height: 0 }, marker = { x: 0, y: 0 };
			const trace = new Trace( 800, 2 ), graph = new Graph( { x: [ 0, 800 ], y: [ - 70, 30 ], across: 'the last 40 milliseconds', up: 'millivolts', ys: [ - 60, - 40, - 20, 0, 20 ], yText: millivolts } );
			let cable = null, keep = null, mesh = null, sites = null, spots = null, clock = 0, last = - 100, sampled = 0;
			const peaks = [ - 65, - 65 ], best = [ - 65, - 65 ];
			const synapse = { a: 0, b: 0 }, peak = 0.5 * 3 / 2.5 * Math.log( 3 / 0.5 ), norm = 1 / ( Math.exp( - peak / 3 ) - Math.exp( - peak / 0.5 ) );
			s.root.add( root );
			trace.fill( - 65, - 65 );
			loadCell().then( ( cell ) => {

				cable = new Cable( cell );
				mesh = voltMesh( tubes( cell, { radius: shown, owner: cable.owner, types: [ 3, 4 ] } ), cable.n, COLOR.basal );
				root.add( mesh, inkedMesh( somaGeometry( cell ), { color: COLOR.soma, cap: 'none', threshold: 80, width: 1 } ) );
				keep = keeper( root, middle );
				// three places for the input: a basal dendrite near the cell body, the tip of a basal dendrite and the apical tuft
				const pick = ( type, score ) => {

					let b = 1, top = - Infinity;
					for ( let i = 1; i < cable.n; i ++ ) if ( cable.type[ i ] === type && score( i ) > top ) {

						top = score( i );
						b = i;

					}

					return b;

				};

				sites = [ pick( 3, ( i ) => - Math.abs( cable.distance( i ) - 25 ) ), pick( 3, ( i ) => cable.distance( i ) ), pick( 4, ( i ) => cell.y[ cable.comps[ i ].points[ 0 ] ] ) ];
				spots = sites.map( ( c ) => {

					const p = cable.comps[ c ].points[ cable.comps[ c ].points.length - 1 ];
					return [ cell.x[ p ], cell.y[ p ], cell.z[ p ] ];

				} );
				fig.invalidate();

			} );
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.62 ),
				animated: true,
				control: s.control,
				label: 'The traced neuron with an input at one place on its dendrites, coloured by voltage, beside traces of the voltage at the input and at the cell body',
				params: { site: 0, count: 10 },
				onParam() {

					best[ 0 ] = best[ 1 ] = - 65;

				},
				update( f, dt ) {

					if ( ! cable ) return;
					const ms = Math.min( dt, 0.05 ) * 2.2, site = sites[ f.params.site ];
					for ( let t = 0; t < ms; t += 0.025 ) {

						clock += 0.025;
						if ( clock - last > 40 ) {

							last = clock;
							synapse.a += 1;
							synapse.b += 1;
							peaks[ 0 ] = peaks[ 1 ] = - 65;

						}

						synapse.a *= Math.exp( - 0.025 / 3 );
						synapse.b *= Math.exp( - 0.025 / 0.5 );
						cable.gSyn[ 0 ] = 0;
						for ( const c of sites ) cable.gSyn[ c ] = 0;
						// each synapse opens to 0.5 nS at its peak, rising in half a millisecond and closing over three
						cable.gSyn[ site ] = f.params.count * 0.0005 * norm * Math.max( 0, synapse.a - synapse.b );
						cable.step( 0.025 );
						peaks[ 0 ] = Math.max( peaks[ 0 ], cable.v[ site ] );
						peaks[ 1 ] = Math.max( peaks[ 1 ], cable.v[ 0 ] );
						if ( clock - sampled >= 0.05 ) {

							sampled = clock;
							trace.push( cable.v[ site ], cable.v[ 0 ] );

						}

					}

					best[ 0 ] = Math.max( best[ 0 ], peaks[ 0 ] );
					best[ 1 ] = Math.max( best[ 1 ], peaks[ 1 ] );
					mesh.material.fill( cable.v );

				},
				draw( f, ctx ) {

					if ( ! cable ) return;
					const [ a, b ] = panes( two, f, 0.56, 0.6 ), size = labelSize( 15 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					const sp = spots[ f.params.site ];
					onScreen( s, a, sp[ 0 ], sp[ 1 ], sp[ 2 ], marker );
					ctx.strokeStyle = P.c4;
					ctx.lineWidth = 2.5;
					ctx.beginPath();
					ctx.arc( a.x + marker.x, a.y + marker.y, 9, 0, TAU );
					ctx.stroke();
					label( ctx, 'input', a.x + marker.x + 13, a.y + marker.y, { color: P.c4, size, align: 'left' } );
					graph.frame( ctx, b, 1 );
					trace.draw( ctx, graph, 0, P.c4 );
					trace.draw( ctx, graph, 1, P.c0 );
					legend( ctx, graph, [[ best[ 1 ] > - 20 ? 'cell body: it fires' : `cell body +${ ( best[ 1 ] + 65 ).toFixed( 1 ) } mV`, P.c0 ], [ `at the input +${ ( best[ 0 ] + 65 ).toFixed( 1 ) } mV`, P.c4 ]] );

				}
			} );
			fig.segmented( seg, 'site', [ 'Near the cell body', 'Tip of a dendrite', 'Apical tuft' ], { label: 'Where the input lands' } );
			fig.slider( slider, 'count', { label: 'Synapses firing together', color: P.c4, map: ( t ) => Math.max( 1, Math.round( t * 150 ) ), unmap: ( c ) => c / 150, format: ( t ) => `${ Math.max( 1, Math.round( t * 150 ) ) }` } );
			return fig;

		}
	}
];
