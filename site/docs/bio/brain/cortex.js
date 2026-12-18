// Into the cortex: a block of the grey sheet at its real scale, its six layers of cell bodies as a stain shows them, whole neurons as the
// Golgi stain shows a few of them, where each layer sends its fibres, and a volley of activity passing down through the layers.
import { BufferAttribute, BufferGeometry, Color, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, ShaderMaterial, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, inkedMesh, label, labelSize, line, palette, place, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, narrow, panes, wide } from '../../computers/panes.js';
import { seeded } from './plots.js';

const TAU = Math.PI * 2;

/**
 * The six layers of the cortex from the surface down, with their thickness in micrometres, how crowded each is with neurons
 * compared with the average, and what is in them. The thicknesses are typical of human association cortex (von Economo and Koskinas,
 * 1925, and later measurements), the crowding is read from Nissl-stained sections and is this model's estimate, and both vary from
 * one area of the cortex to another.
 */
export const LAYERS = [
	{ name: 'I', thick: 250, crowd: 0.08, color: '#E9DCCB', what: 'almost no cell bodies, only the tufts of dendrites from below and the fibres that run along them' },
	{ name: 'II', thick: 250, crowd: 1.6, color: '#E7B9A6', what: 'small pyramidal neurons packed close' },
	{ name: 'III', thick: 800, crowd: 1, color: '#E3A893', what: 'pyramidal neurons that grow larger with depth and send their axons to other areas of cortex' },
	{ name: 'IV', thick: 250, crowd: 1.7, color: '#D88E8A', what: 'small round stellate neurons where the fibres from the thalamus arrive' },
	{ name: 'V', thick: 500, crowd: 0.7, color: '#C98A9C', what: 'the largest pyramidal neurons, whose axons leave the cortex for the brainstem and spinal cord' },
	{ name: 'VI', thick: 550, crowd: 0.9, color: '#B99BB5', what: 'pyramidal neurons that answer the thalamus back' }
];
const DEPTH = LAYERS.reduce( ( s, l ) => s + l.thick, 0 ), SIDE = 600, DENSITY = 25000e-9; // neurons per cubic micrometre, about 25,000 per cubic millimetre

/** Where each layer starts below the surface, micrometres. */
const TOP = [];
LAYERS.reduce( ( d, l, i ) => ( TOP[ i ] = d, d + l.thick ), 0 );

/** Flat shading lit from the viewer, with a colour for every instance. */
function cellMaterial() {

	return new ShaderMaterial( {
		vertexShader: /* glsl */`
			varying vec3 vColor;
			varying vec3 vNormal;
			void main() {
				vec4 p = vec4( position, 1.0 );
				vec3 n = normal;
				#ifdef USE_INSTANCING
					p = instanceMatrix * p;
					n = mat3( instanceMatrix ) * n;
				#endif
				vColor = vec3( 1.0 );
				#ifdef USE_INSTANCING_COLOR
					vColor = instanceColor;
				#endif
				vNormal = normalize( normalMatrix * n );
				gl_Position = projectionMatrix * modelViewMatrix * p;
			}`,
		fragmentShader: /* glsl */`
			varying vec3 vColor;
			varying vec3 vNormal;
			void main() {
				float shade = 0.62 + 0.38 * abs( vNormal.z );
				gl_FragColor = vec4( vColor * shade, 1.0 );
				#include <colorspace_fragment>
			}`
	} );

}

/**
 * The cell bodies of every neuron in the block, at the density and size each layer has: about 15 micrometres across in the upper
 * layers, 10 in layer IV and up to 25 in layer V.
 *
 * @return {{mesh: InstancedMesh, cells: Array<{x: number, y: number, z: number, layer: number, r: number}>}} Micrometres, with the
 *     surface at y = 0 and depth downwards, and the block centred on x and z.
 */
function somata() {

	const random = seeded( 31 ), cells = [];
	LAYERS.forEach( ( l, i ) => {

		const n = Math.round( SIDE * SIDE * l.thick * DENSITY * l.crowd );
		for ( let k = 0; k < n; k ++ ) {

			const r = ( i === 3 ? 5 : i === 4 ? 7 + random() * 6 : i === 1 ? 6 : 6.5 + random() * 2 ) * ( 0.85 + random() * 0.3 );
			cells.push( { x: ( random() - 0.5 ) * SIDE, y: - ( TOP[ i ] + random() * l.thick ), z: ( random() - 0.5 ) * SIDE, layer: i, r } );

		}

	} );
	const mesh = new InstancedMesh( new IcosahedronGeometry( 1, 1 ), cellMaterial(), cells.length ), m = new Matrix4(), c = new Color();
	cells.forEach( ( cell, i ) => {

		m.makeScale( cell.r, cell.r * ( cell.layer === 3 ? 1 : 1.25 ), cell.r ).setPosition( cell.x, cell.y, cell.z );
		mesh.setMatrixAt( i, m );
		mesh.setColorAt( i, c.set( LAYERS[ cell.layer ].color ) );

	} );
	return { mesh, cells };

}

// --- whole neurons ------------------------------------------------------------------------------

/**
 * Tubes along a list of segments, six sides each, closed at the joints by the next tube: cheap enough for dozens of whole neurons.
 * Every branch is drawn 1.6 times its width, and at least 1.6 micrometres, so that the finest stay visible in a block millimetres deep.
 *
 * @param {Array<Array<number>>} segments - [ x0, y0, z0, x1, y1, z1, r0, r1 ] in micrometres.
 * @return {BufferGeometry}
 */
function tubes( segments ) {

	const sides = 6, pos = [], idx = [], a = new Vector3(), b = new Vector3(), d = new Vector3(), u = new Vector3(), v = new Vector3(), up = new Vector3();
	for ( const s of segments ) {

		a.set( s[ 0 ], s[ 1 ], s[ 2 ] );
		b.set( s[ 3 ], s[ 4 ], s[ 5 ] );
		d.subVectors( b, a ).normalize();
		up.set( Math.abs( d.y ) < 0.9 ? 0 : 1, Math.abs( d.y ) < 0.9 ? 1 : 0, 0 );
		u.crossVectors( d, up ).normalize();
		v.crossVectors( d, u );
		const base = pos.length / 3;
		for ( const [ p, r0 ] of [[ a, s[ 6 ] ], [ b, s[ 7 ] ]] ) for ( let k = 0; k < sides; k ++ ) {

			const r = Math.max( 1.6, r0 * 1.6 ); // thickened so that branches less than a micrometre across stay visible at this scale

			const t = k / sides * TAU, c = Math.cos( t ) * r, sn = Math.sin( t ) * r;
			pos.push( p.x + u.x * c + v.x * sn, p.y + u.y * c + v.y * sn, p.z + u.z * c + v.z * sn );

		}

		for ( let k = 0; k < sides; k ++ ) {

			const k1 = ( k + 1 ) % sides;
			idx.push( base + k, base + k1, base + sides + k, base + k1, base + sides + k1, base + sides + k );

		}

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new BufferAttribute( new Float32Array( pos ), 3 ) );
	g.setIndex( idx );
	g.computeVertexNormals();
	return g;

}

/**
 * Grows a dendrite from a point in a direction, branching in two a few times and thinning as it goes, with every branch bending a
 * little at random, which is the shape the Golgi stain shows.
 */
function grow( out, random, from, dir, { length, radius, splits, spread = 0.5, steps = 5, bias = null } ) {

	let p = from.slice(), d = dir.slice(), r = radius;
	const each = length / steps;
	for ( let i = 0; i < steps; i ++ ) {

		for ( let k = 0; k < 3; k ++ ) d[ k ] += ( random() - 0.5 ) * 0.45 + ( bias ? bias[ k ] * 0.15 : 0 );
		const n = Math.hypot( ...d );
		d = d.map( ( x ) => x / n );
		const q = [ p[ 0 ] + d[ 0 ] * each, Math.min( - 6, p[ 1 ] + d[ 1 ] * each ), p[ 2 ] + d[ 2 ] * each ], r1 = Math.max( 0.35, r * 0.9 );
		out.push( [ ...p, ...q, r, r1 ] );
		p = q;
		r = r1;

	}

	if ( splits > 0 ) for ( const s of [ - 1, 1 ] ) {

		const side = [ d[ 1 ] * s, - d[ 0 ] * s * 0.5 + ( random() - 0.5 ), d[ 2 ] + ( random() - 0.5 ) * s ];
		const nd = d.map( ( x, k ) => x + side[ k ] * spread );
		grow( out, random, p, nd, { length: length * 0.7, radius: r * 0.75, splits: splits - 1, spread, steps: Math.max( 3, steps - 1 ), bias } );

	}

}

/**
 * The kinds of neuron the figures stain, with the sizes that measurements give: the apical dendrite of a pyramidal neuron climbs to
 * layer I and spreads a tuft there, its basal dendrites reach about 150 to 200 micrometres sideways, a stellate neuron of layer IV keeps
 * its dendrites within about 100 micrometres, and a basket cell, which inhibits its neighbours, spreads a dense bush of axon around it.
 */
export const KINDS = {
	pyramidal: { color: '#C9574A', name: 'pyramidal neurons', layers: [ 1, 2, 4, 5 ] },
	stellate: { color: '#D9963D', name: 'stellate neurons', layers: [ 3 ] },
	basket: { color: '#3F86C4', name: 'basket cells', layers: [ 1, 2, 3, 4, 5 ] }
};

/** A whole neuron's tubes, its soma at `at`. */
function neuron( kind, at, layer, random ) {

	const out = [];
	if ( kind === 'pyramidal' ) {

		const big = layer >= 4, apex = [ at[ 0 ] + ( random() - 0.5 ) * 40, - 30 - random() * 60, at[ 2 ] + ( random() - 0.5 ) * 40 ];
		const trunk = big ? 2.8 : 2;
		// the apical dendrite climbs towards the surface, sending off thin oblique branches on the way
		const steps = 14;
		let p = at.slice();
		for ( let i = 1; i <= steps; i ++ ) {

			const t = i / steps, q = [ at[ 0 ] + ( apex[ 0 ] - at[ 0 ] ) * t + ( random() - 0.5 ) * 8, at[ 1 ] + ( apex[ 1 ] - at[ 1 ] ) * t, at[ 2 ] + ( apex[ 2 ] - at[ 2 ] ) * t + ( random() - 0.5 ) * 8 ];
			out.push( [ ...p, ...q, trunk * ( 1 - t * 0.6 ), trunk * ( 1 - ( t + 1 / steps ) * 0.6 ) ] );
			if ( i % 3 === 0 && t < 0.85 ) grow( out, random, q, [ random() - 0.5, 0.2, random() - 0.5 ], { length: 70 + random() * 50, radius: 0.8, splits: 1, steps: 3 } );
			p = q;

		}

		for ( let k = 0; k < 5; k ++ ) grow( out, random, p, [ random() - 0.5, 0.05, random() - 0.5 ], { length: 90, radius: 1.1, splits: 2, steps: 4, bias: [ 0, - 0.4, 0 ] } );
		for ( let k = 0; k < ( big ? 7 : 5 ); k ++ ) {

			const a = k / ( big ? 7 : 5 ) * TAU + random();
			grow( out, random, at, [ Math.cos( a ), - 0.35 - random() * 0.3, Math.sin( a ) ], { length: big ? 110 : 80, radius: big ? 1.6 : 1.2, splits: 2, steps: 4 } );

		}

		// the axon leaves from the bottom of the cell body and heads for the white matter
		grow( out, random, at, [ 0, - 1, 0 ], { length: Math.min( 600, DEPTH + at[ 1 ] + 50 ), radius: 0.6, splits: 0, steps: 8, spread: 0.1 } );

	} else if ( kind === 'stellate' ) {

		for ( let k = 0; k < 7; k ++ ) {

			const a = k / 7 * TAU + random();
			grow( out, random, at, [ Math.cos( a ), ( random() - 0.5 ) * 0.8, Math.sin( a ) ], { length: 55, radius: 1, splits: 2, steps: 3 } );

		}

		grow( out, random, at, [ 0, 1, 0 ], { length: 300, radius: 0.5, splits: 2, steps: 5, spread: 0.6 } );

	} else {

		for ( let k = 0; k < 6; k ++ ) {

			const a = k / 6 * TAU + random();
			grow( out, random, at, [ Math.cos( a ), ( random() - 0.5 ) * 1.2, Math.sin( a ) ], { length: 70, radius: 1, splits: 2, steps: 3 } );

		}

		// the axon of a basket cell branches into a dense bush that wraps the cell bodies of its neighbours
		grow( out, random, at, [ 0.3, 0.6, 0.1 ], { length: 120, radius: 0.45, splits: 4, steps: 3, spread: 0.9 } );

	}

	const soma = new IcosahedronGeometry( kind === 'pyramidal' ? ( layer >= 4 ? 11 : 8 ) : 6, 1 );
	if ( kind === 'pyramidal' ) {

		const p = soma.attributes.position;
		for ( let i = 0; i < p.count; i ++ ) if ( p.getY( i ) > 0 ) p.setX( i, p.getX( i ) * ( 1 - p.getY( i ) / 16 ) ), p.setZ( i, p.getZ( i ) * ( 1 - p.getY( i ) / 16 ) ), p.setY( i, p.getY( i ) * 1.6 );

	}

	soma.translate( ...at );
	return { tree: tubes( out ), soma };

}

/** A few dozen whole neurons of each kind, scattered through the block where their kind lives. */
function stained( count = 34 ) {

	const random = seeded( 77 ), cells = [], plan = [[ 'pyramidal', 1 ], [ 'pyramidal', 2 ], [ 'pyramidal', 2 ], [ 'pyramidal', 4 ], [ 'pyramidal', 5 ], [ 'stellate', 3 ], [ 'basket', 2 ], [ 'basket', 4 ]];
	for ( let i = 0; i < count; i ++ ) {

		const [ kind, layer ] = plan[ i % plan.length ], depth = TOP[ layer ] + ( 0.2 + random() * 0.6 ) * LAYERS[ layer ].thick;
		const at = [ ( random() - 0.5 ) * SIDE * 0.8, - depth, ( random() - 0.5 ) * SIDE * 0.8 ];
		cells.push( { kind, layer, at, ...neuron( kind, at, layer, random ) } );

	}

	return cells;

}

// --- figures ------------------------------------------------------------------------------------

/** The names of the layers down the side of the block. */
function layerNames( f, ctx, root, camera, highlight = - 1, spot ) {

	const P = palette(), size = labelSize( 14 ), h = SIDE / 2;
	LAYERS.forEach( ( l, i ) => {

		const p = place( f, root, camera, - h, - ( TOP[ i ] + l.thick / 2 ), h, spot );
		label( ctx, l.name, p.x - 10, p.y, { color: highlight === i ? P.c5 : P.text, size, align: 'right', weight: highlight === i ? 700 : 500 } );

	} );

}

/** Draws the edges of the block and its layer borders on the overlay. */
function drawBlock( f, ctx, root, camera, spot, alpha = 0.55 ) {

	const P = palette(), h = SIDE / 2, ends = [ spot, { x: 0, y: 0, z: 0 } ];
	const seg = ( a, b, c, d, e, g, w = 1 ) => {

		const p = place( f, root, camera, a, b, c, ends[ 0 ] ), q = place( f, root, camera, d, e, g, ends[ 1 ] );
		line( ctx, p.x, p.y, q.x, q.y, withAlpha( P.ink, alpha ), w );

	};

	const c = [[ - h, - h ], [ h, - h ], [ h, h ], [ - h, h ]];
	for ( let i = 0; i < 4; i ++ ) {

		const [ x0, z0 ] = c[ i ], [ x1, z1 ] = c[ ( i + 1 ) % 4 ];
		seg( x0, 0, z0, x1, 0, z1, 1.2 );
		seg( x0, - DEPTH, z0, x1, - DEPTH, z1, 1.2 );
		seg( x0, 0, z0, x0, - DEPTH, z0, 1.2 );

	}

	// the borders between layers on the two faces nearest the reader
	for ( let i = 1; i < LAYERS.length; i ++ ) {

		seg( - h, - TOP[ i ], h, h, - TOP[ i ], h, 0.8 );
		seg( - h, - TOP[ i ], - h, - h, - TOP[ i ], h, 0.8 );

	}

}

export const figures = [
	{
		id: 'block',
		title: 'A piece of the sheet',
		text: 'Cut out a block of cortex 0.6 millimetres square and as deep as the sheet, about 2.6 millimetres, and stain the bodies of its cells, and some 23,000 neurons show up, which is about how many there are in that much of a human cortex, and they are not scattered evenly but lie in six <span class="naz-c4">layers</span>, numbered from the surface down, each with its own crowding and its own sizes of cell, and the slider thins the block to the slice a microscope looks at, where the layers stand out as bands.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.32, - 0.62, 0 ] } ), middle = new Vector3( 0, - DEPTH / 2, 0 ), spot = { x: 0, y: 0, z: 0 };
			const { mesh, cells } = somata(), m = new Matrix4();
			s.root.add( mesh );
			const keep = keeper( blockHull(), middle );
			let shown = - 1;
			const fig = new Figure( container, {
				aspect: wide( 1.25, 0.8 ),
				control: s.control,
				label: 'A block of cortex filled with the stained bodies of its neurons, which lie in six layers, with a slider that thins it to a slice',
				params: { thin: 0 },
				draw( f, ctx ) {

					// thinning hides the cells outside a slab around the middle of the block, front to back
					const keepDepth = SIDE * ( 1 - f.params.thin * 0.92 ) / 2;
					if ( keepDepth !== shown ) {

						cells.forEach( ( c, i ) => {

							const k = Math.abs( c.z ) <= keepDepth ? 1 : 0;
							m.makeScale( c.r * k, c.r * k * ( c.layer === 3 ? 1 : 1.25 ), c.r * k ).setPosition( c.x, c.y, c.z );
							mesh.setMatrixAt( i, m );

						} );
						mesh.instanceMatrix.needsUpdate = true;
						shown = keepDepth;

					}

					s.frame( f, keep( f, 0 ), middle );
					f.renderScene( s.scene, s.camera );
					drawBlock( f, ctx, s.root, s.camera, spot );
					layerNames( f, ctx, s.root, s.camera, - 1, spot );
					const size = labelSize( 15 );
					label( ctx, `${ cells.filter( ( c ) => Math.abs( c.z ) <= keepDepth ).length.toLocaleString( 'en' ) } neurons`, f.width - 10, size, { color: P.text, size, align: 'right' } );
					label( ctx, 'surface', f.width - 10, size * 2.3, { color: P.muted, size: labelSize( 13 ), align: 'right', alpha: 0 } );

				}
			} );
			fig.slider( slider, 'thin', { label: 'Thin to a slice', color: P.c4, format: ( v ) => `${ Math.round( 600 * ( 1 - v * 0.92 ) ) } micrometres thick` } );
			return fig;

		}
	},
	{
		id: 'golgi',
		title: 'Whole neurons',
		text: 'A stain that colours every cell body hides what neurons look like, and in 1873 Camillo Golgi found one that blackens only a few cells in a hundred, but each of them whole, which let Santiago Ramón y Cajal draw their shapes, and here are the three kinds that matter most, the <span class="naz-c5">pyramidal neurons</span>, which excite and whose apical dendrite climbs to the surface while their axon leaves the cortex, the <span class="naz-c0">stellate neurons</span> of layer IV, which receive the thalamus, and the <span class="naz-c3">basket cells</span>, which inhibit the neurons around them and keep the excitation in check, and since these are grown by a simple rule to the sizes that measurements give rather than traced from one brain, and their branches are drawn thicker than they are so that the finest stay visible, the next chapter turns to a neuron that was traced cell by cell, while the buttons here show one kind at a time.',
		controls: [ 'segmented' ],
		build( container, seg ) {

			const s = stage( { euler: [ 0.25, - 0.55, 0 ] } ), middle = new Vector3( 0, - DEPTH / 2, 0 ), spot = { x: 0, y: 0, z: 0 };
			const cells = stained(), meshes = [];
			for ( const c of cells ) {

				const color = KINDS[ c.kind ].color, tree = new Mesh( c.tree, new HeadlightMaterial( { color, cap: 'none', strength: 0.4 } ) ), body = inkedMesh( c.soma, { color, cap: 'none', width: 0.8 } );
				const g = new Group();
				g.add( tree, body );
				g.userData.kind = c.kind;
				s.root.add( g );
				meshes.push( g );

			}

			const keep = keeper( blockHull(), middle ), kinds = [ null, 'pyramidal', 'stellate', 'basket' ];
			const fig = new Figure( container, {
				aspect: wide( 1.25, 0.8 ),
				control: s.control,
				label: 'Whole neurons of three kinds in a block of cortex: pyramidal neurons, stellate neurons and basket cells',
				params: { kind: 0 },
				draw( f, ctx ) {

					const want = kinds[ f.params.kind ];
					for ( const g of meshes ) g.visible = ! want || g.userData.kind === want;
					s.frame( f, keep( f, 0 ), middle );
					f.renderScene( s.scene, s.camera );
					drawBlock( f, ctx, s.root, s.camera, spot, 0.4 );
					layerNames( f, ctx, s.root, s.camera, - 1, spot );

				}
			} );
			fig.segmented( seg, 'kind', [ 'All', 'Pyramidal', 'Stellate', 'Basket' ], { label: 'Kind of neuron' } );
			return fig;

		}
	},
	{
		id: 'wiring',
		title: 'Where each layer sends',
		text: 'The layers differ because they do different jobs in the same circuit, and the fibres from the thalamus, carrying what the senses report, arrive mostly in layer IV, whose neurons pass it up to layers II and III, which talk to other areas of the cortex and to the other hemisphere, while layer V sends the cortex\'s orders out to the brainstem, the spinal cord and the deep nuclei, and layer VI answers the thalamus back and so tunes what it sends next, and the buttons pick a layer to show its cells and where their fibres go.',
		controls: [ 'segmented' ],
		build( container, seg ) {

			const P = palette(), s = stage( { euler: [ 0.22, - 0.5, 0 ] } ), middle = new Vector3( 0, - DEPTH / 2 - 250, 0 ), spot = { x: 0, y: 0, z: 0 }, ends = [ { x: 0, y: 0 }, { x: 0, y: 0 } ];
			const { mesh, cells } = somata(), base = new Color(), c = new Color();
			s.root.add( mesh );
			const keep = keeper( blockHull( 900 ), middle );
			// [ layer, where the fibres go, the end of the arrow in micrometres, colour, and whether they arrive rather than leave ]
			const routes = [
				[ 3, 'from the thalamus', [ 0, - DEPTH - 700, 0 ], P.c3, true ],
				[ 1, 'to other cortex', [ - 900, - 450, 0 ], P.c0, false ],
				[ 2, 'to other cortex', [ 900, - 900, 0 ], P.c0, false ],
				[ 4, 'to the brainstem and spinal cord', [ 250, - DEPTH - 800, 0 ], P.c5, false ],
				[ 5, 'back to the thalamus', [ - 250, - DEPTH - 800, 0 ], P.c2, false ]
			];
			let lit = - 2;
			const fig = new Figure( container, {
				aspect: wide( 1.3, 0.8 ),
				control: s.control,
				label: 'A block of cortex with one layer\'s neurons coloured and arrows for where their fibres come from or go',
				params: { layer: 3 },
				draw( f, ctx ) {

					const layer = [ 1, 2, 3, 4, 5 ][ f.params.layer ];
					if ( layer !== lit ) {

						cells.forEach( ( cell, i ) => {

							base.set( LAYERS[ cell.layer ].color );
							mesh.setColorAt( i, cell.layer === layer || ( layer === 2 && cell.layer === 1 ) ? c.set( '#B8322A' ) : base.lerp( c.set( '#F4F0EA' ), 0.65 ) );

						} );
						mesh.instanceColor.needsUpdate = true;
						lit = layer;

					}

					s.frame( f, keep( f, 0 ), middle );
					f.renderScene( s.scene, s.camera );
					drawBlock( f, ctx, s.root, s.camera, spot, 0.4 );
					layerNames( f, ctx, s.root, s.camera, layer, spot );
					const size = labelSize( 14 );
					for ( const [ l, text, end, color, arrive ] of routes ) {

						if ( l !== layer && ! ( layer === 2 && l === 1 ) ) continue;
						const from = [ 0, - ( TOP[ l ] + LAYERS[ l ].thick / 2 ), 0 ], a = place( f, s.root, s.camera, ...( arrive ? end : from ), ends[ 0 ] ), b = place( f, s.root, s.camera, ...( arrive ? from : end ), ends[ 1 ] );
						const ax = a.x, ay = a.y, bx = b.x, by = b.y;
						ctx.save();
						ctx.strokeStyle = color;
						ctx.lineWidth = 4;
						ctx.beginPath();
						ctx.moveTo( ax, ay );
						ctx.quadraticCurveTo( ( ax + bx ) / 2 + ( by - ay ) * 0.15, ( ay + by ) / 2, bx, by );
						ctx.stroke();
						const ang = Math.atan2( by - ay, bx - ( ( ax + bx ) / 2 + ( by - ay ) * 0.15 ) );
						ctx.fillStyle = color;
						ctx.beginPath();
						ctx.moveTo( bx, by );
						ctx.lineTo( bx - Math.cos( ang - 0.4 ) * 14, by - Math.sin( ang - 0.4 ) * 14 );
						ctx.lineTo( bx - Math.cos( ang + 0.4 ) * 14, by - Math.sin( ang + 0.4 ) * 14 );
						ctx.fill();
						ctx.restore();
						const tip = arrive ? a : b;
						label( ctx, text, tip.x, tip.y + ( tip.y > f.height * 0.7 ? size * 1.1 : - size * 1.1 ), { color, size } );

					}

					const size2 = labelSize( 15 );
					wrap( ctx, `Layer ${ LAYERS[ layer ].name } has ${ LAYERS[ layer ].what }.`, f.width / 2, f.height - size2 * ( narrow() ? 3.2 : 1.9 ), f.width * 0.9, P.text );

				}
			} );
			fig.segmented( seg, 'layer', [ 'II', 'III', 'IV', 'V', 'VI' ], { label: 'Layer' } );
			return fig;

		}
	},
	{
		id: 'volley',
		title: 'A volley through the layers',
		text: 'When a whisker of a rat is bent, the signal from the thalamus reaches its cortex about 8 milliseconds later, and recordings layer by layer show that it sets off layer IV and, at the same moment, the deep layers V and VI, while layers II and III follow a few milliseconds later once layer IV has passed it up, as Constantinople and Bruno showed in 2013, and this figure runs that order of events as one population of neurons per layer, each driven by those that feed it, with every neuron flashing as it fires, and the slider sets how strong the input from the thalamus is.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.28, - 0.58, 0 ] } ), middle = new Vector3( 0, - DEPTH / 2, 0 ), spot = { x: 0, y: 0, z: 0 }, two = areas();
			const { mesh, cells } = somata(), base = new Color(), hot = new Color( '#FF3B1F' ), c = new Color(), random = seeded( 5 );
			const delay = cells.map( () => random() ), keep = keeper( blockHull(), middle );
			s.root.add( mesh );
			const graph = new Graph( { x: [ 0, 40 ], y: [ 0, 1.1 ], across: 'milliseconds after the whisker moves', up: 'share of each layer firing', xs: [ 0, 10, 20, 30, 40 ], ys: [ 0.5, 1 ], yText: ( v ) => `${ v * 100 }%` } );
			const traces = LAYERS.map( () => new Float32Array( 400 ) );
			let clock = 0;
			/** Each layer's activity at time t, from the order the recordings give, scaled by the strength of the input. */
			const run = ( strength ) => {

				const a = LAYERS.map( () => 0 ), dt = 0.1;
				for ( let i = 0; i < 400; i ++ ) {

					const t = i * dt, thal = t > 8 && t < 14 ? strength : 0;
					const drive = [ 0.15 * a[ 1 ], 0.9 * a[ 3 ] + 0.3 * a[ 2 ], 0.9 * a[ 3 ] + 0.3 * a[ 1 ], thal, 0.6 * thal + 0.6 * a[ 2 ], 0.5 * thal + 0.3 * a[ 4 ] ];
					for ( let k = 0; k < 6; k ++ ) {

						const target = 1 / ( 1 + Math.exp( - 8 * ( drive[ k ] - 0.45 ) ) ) * ( drive[ k ] > 0.05 ? 1 : 0 );
						a[ k ] += ( target - a[ k ] ) * ( 1 - Math.exp( - dt / ( target > a[ k ] ? 1.5 : 4 ) ) );
						traces[ k ][ i ] = a[ k ];

					}

				}

			};

			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.6 ),
				animated: true,
				control: s.control,
				label: 'A block of cortex whose neurons flash layer by layer after an input from the thalamus, beside a graph of each layer\'s activity over 40 milliseconds',
				params: { strength: 0.8 },
				setup( f ) {

					run( f.params.strength );

				},
				onParam( f ) {

					run( f.params.strength );

				},
				update( f, dt ) {

					clock = ( clock + dt * 10 ) % 55; // 40 milliseconds of the cortex take four seconds, then a pause

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.5, 0.55 ), i = Math.min( 399, Math.floor( clock * 10 ) );
					cells.forEach( ( cell, k ) => {

						const act = traces[ cell.layer ][ i ], fire = act > delay[ k ] * 0.95 + 0.04 ? 1 : 0;
						base.set( LAYERS[ cell.layer ].color ).lerp( c.set( '#F4F0EA' ), 0.55 );
						mesh.setColorAt( k, fire ? hot : base );

					} );
					mesh.instanceColor.needsUpdate = true;
					const view = { width: a.w, height: a.h };
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					ctx.save();
					ctx.translate( a.x, a.y );
					drawBlock( view, ctx, s.root, s.camera, spot, 0.4 );
					layerNames( view, ctx, s.root, s.camera, - 1, spot );
					ctx.restore();
					graph.frame( ctx, b, 1 );
					const colors = [ P.muted, P.c0, P.c1, P.c3, P.c5, P.c2 ];
					for ( let k = 1; k < 6; k ++ ) {

						ctx.beginPath();
						for ( let j = 0; j <= i; j += 2 ) {

							const x = graph.px( j / 10 ), y = graph.py( traces[ k ][ j ] );
							j === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

						}

						ctx.strokeStyle = colors[ k ];
						ctx.lineWidth = 2.2;
						ctx.stroke();

					}

					const size = labelSize( 13 );
					[ 'II', 'III', 'IV', 'V', 'VI' ].forEach( ( n, j ) => label( ctx, n, graph.box.x + graph.box.w - ( 4 - j ) * size * 2.6, graph.box.y - size * 2.4, { color: colors[ j + 1 ], size: labelSize( 15 ), halo: 0 } ) );
					line( ctx, graph.px( 8 ), graph.box.y, graph.px( 8 ), graph.box.y + graph.box.h, withAlpha( P.c3, 0.5 ), 1, [ 4, 4 ] );
					label( ctx, 'thalamus', graph.px( 8 ) + 4, graph.box.y + size, { color: P.c3, size, align: 'left', halo: 0 } );

				}
			} );
			fig.slider( slider, 'strength', { label: 'Strength of the input', color: P.c3, format: ( v ) => v < 0.35 ? 'too weak to pass on' : v < 0.7 ? 'moderate' : 'strong' } );
			return fig;

		}
	}
];

/** Writes text centred, broken into as many lines as its width needs. */
function wrap( ctx, text, x, y, width, color ) {

	const size = labelSize( 15 ), lines = [];
	ctx.font = `500 ${ size }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
	let row = '';
	for ( const word of text.split( ' ' ) ) {

		const next = row ? `${ row } ${ word }` : word;
		if ( ctx.measureText( next ).width > width && row ) {

			lines.push( row );
			row = word;

		} else row = next;

	}

	lines.push( row );
	lines.forEach( ( l, i ) => label( ctx, l, x, y + i * size * 1.3, { color, size } ) );

}

/** An invisible box the size of the block, and of what is drawn around it, for framing. */
function blockHull( extra = 0 ) {

	const g = new BufferGeometry(), h = SIDE / 2 + extra * 0.6, pts = [];
	for ( const x of [ - h, h ] ) for ( const y of [ extra * 0.1, - DEPTH - extra ] ) for ( const z of [ - SIDE / 2, SIDE / 2 ] ) pts.push( x, y, z );
	g.setAttribute( 'position', new BufferAttribute( new Float32Array( pts ), 3 ) );
	const m = new Mesh( g );
	m.visible = false;
	const root = new Group();
	root.add( m );
	return root;

}

