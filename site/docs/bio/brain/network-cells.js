// Neurons in three dimensions for the network and thought chapters: the shapes of a pyramidal cell and a basket cell, many copies of
// them drawn at once that light up when they fire, a column of cortex to stand them in, and places on the measured cortex to put them.
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, ShaderMaterial, Vector3 } from 'naz.js';
import { inkedMesh, parts, sculpt, silhouette, tint } from 'naz.js/explain';
import { mergeGeometries } from 'naz.js/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;

// --- the shapes of two kinds of neuron, in micrometres ------------------------------------------------

/** Points around a ring in the plane across the y axis. */
const ring = ( y, r, n = 12, squash = 1 ) => Array.from( { length: n }, ( _, i ) => [ Math.cos( - i / n * TAU ) * r, y, Math.sin( - i / n * TAU ) * r * squash ] );

/**
 * A pyramidal neuron, the excitatory cell of the cortex: a cell body shaped like a pyramid about 20 micrometres across, a thick apical
 * dendrite rising from its tip towards the surface of the cortex, and basal dendrites spreading from its base, each cut short.
 *
 * @param {number} [reach=70] - How far the apical dendrite is drawn, micrometres.
 * @return {BufferGeometry} With the cell body's base at y = 0 and the apical dendrite along +y.
 */
export function pyramidalGeometry( reach = 70 ) {

	const profile = [[ - 4, 2 ], [ - 2, 7.5 ], [ 2, 9.5 ], [ 7, 8.2 ], [ 12, 5.2 ], [ 16, 2.6 ], [ 19, 1.6 ]];
	const body = sculpt.loft( profile.map( ( [ y, r ] ) => ring( y, r, 12, 0.85 ) ), { crease: 60 } );
	const apical = sculpt.sweep( [[ 0, 17, 0 ], [ 0.6, 17 + reach * 0.35, 0.3 ], [ - 0.4, 17 + reach * 0.7, 0 ], [ 0.5, 17 + reach, - 0.4 ]], ( t ) => 1.7 - 0.9 * t, { around: 8, endRound: true } );
	const pieces = [ body, apical ];
	for ( const [ ax, az ] of [[ 1, 0.3 ], [ - 0.8, 0.6 ], [ - 0.2, - 1 ], [ 0.7, - 0.7 ]] ) {

		const l = Math.hypot( ax, az ), x = ax / l, z = az / l;
		pieces.push( sculpt.sweep( [[ x * 5, - 1.5, z * 5 ], [ x * 13, - 6, z * 13 ], [ x * 22, - 13, z * 21 ]], ( t ) => 1.15 - 0.55 * t, { around: 7, endRound: true } ) );

	}

	// the axon leaves the base and runs down towards the white matter
	pieces.push( sculpt.sweep( [[ 0, - 3, 0 ], [ 0.3, - 14, 0.2 ], [ - 0.2, - 26, 0 ]], 0.55, { around: 6, endRound: true } ) );
	return mergeGeometries( pieces.map( ( g ) => g.index ? g.toNonIndexed() : g ) );

}

/**
 * A basket cell, the commonest inhibitory neuron of the cortex: a round cell body about 15 micrometres across with dendrites that
 * leave it in every direction.
 *
 * @return {BufferGeometry} Centred on its cell body.
 */
export function basketGeometry() {

	const body = sculpt.loft( [[ - 7, 0.5 ], [ - 5.5, 4.6 ], [ - 2, 7 ], [ 2, 7 ], [ 5.5, 4.6 ], [ 7, 0.5 ]].map( ( [ y, r ] ) => ring( y, r, 12 ) ), { crease: 60 } );
	const pieces = [ body ];
	for ( let i = 0; i < 7; i ++ ) {

		const theta = i / 7 * TAU, phi = ( i % 2 ? 0.45 : - 0.4 ) + ( i === 3 ? 1 : 0 ), x = Math.cos( theta ) * Math.cos( phi ), y = Math.sin( phi ), z = Math.sin( theta ) * Math.cos( phi );
		pieces.push( sculpt.sweep( [[ x * 6, y * 6, z * 6 ], [ x * 14 + y * 2, y * 14, z * 14 ], [ x * 24, y * 22 + 2, z * 24 - x * 3 ]], ( t ) => 1.1 - 0.5 * t, { around: 7, endRound: true } ) );

	}

	return mergeGeometries( pieces.map( ( g ) => g.index ? g.toNonIndexed() : g ) );

}

// --- many neurons that light up ---------------------------------------------------------------------

const cellVertex = /* glsl */`
attribute float activity;
varying vec3 vNormalV;
varying float vActivity;
void main() {
	vec3 transformed = ( instanceMatrix * vec4( position, 1.0 ) ).xyz;
	vNormalV = normalize( normalMatrix * mat3( instanceMatrix ) * normal );
	vActivity = activity;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( transformed, 1.0 );
}`;

const cellFragment = /* glsl */`
uniform vec3 color;
uniform vec3 glow;
uniform float strength;
uniform float opacity;
varying vec3 vNormalV;
varying float vActivity;
void main() {
	float nz = abs( normalize( vNormalV ).z );
	float shade = 1.0 - strength * ( 1.0 - nz );
	float a = clamp( vActivity, 0.0, 1.0 );
	vec3 rgb = mix( color * pow( shade, 2.2 ), glow * mix( 1.0, pow( shade, 1.2 ), 0.6 ), a );
	gl_FragColor = vec4( rgb * opacity, opacity );
	#include <colorspace_fragment>
}`;

/**
 * Many copies of one neuron, each placed by its own matrix and lit by its own activity, 0 for at rest and 1 for just fired, with a
 * thin outline so that they read like the inked parts elsewhere.
 *
 * @param {BufferGeometry} geometry
 * @param {number} count
 * @param {Object} o
 * @param {string} o.color - At rest.
 * @param {string} o.glow - Just fired.
 * @return {InstancedMesh} With `activity`, a Float32Array to write into, and `refresh()` to call after writing it or the matrices.
 */
export function cells( geometry, count, { color, glow } ) {

	const activity = new Float32Array( count ), attribute = new InstancedBufferAttribute( activity, 1 );
	geometry.setAttribute( 'activity', attribute );
	const material = new ShaderMaterial( {
		uniforms: { color: { value: new Color( color ) }, glow: { value: new Color( glow ) }, strength: { value: 0.35 }, opacity: { value: 1 } },
		vertexShader: cellVertex,
		fragmentShader: cellFragment
	} );
	const mesh = new InstancedMesh( geometry, material, count );
	const edge = silhouette( geometry, { width: 0.9, color: tint( color, 0.55 ) } ), outline = new InstancedMesh( edge.geometry, edge.material, count );
	outline.instanceMatrix = mesh.instanceMatrix;
	outline.renderOrder = - 1;
	mesh.add( outline );
	mesh.frustumCulled = outline.frustumCulled = false;
	mesh.activity = activity;
	mesh.refresh = () => {

		attribute.needsUpdate = true;
		mesh.instanceMatrix.needsUpdate = true;

	};

	return mesh;

}

const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _up = new Vector3( 0, 1, 0 ), _p = new Vector3();

/** Sets copy i of a mesh to stand at `position` with its y axis along `direction`, turned by `spin` about it, at `scale`. */
export function stand( mesh, i, position, direction, scale, spin = 0 ) {

	_q.setFromUnitVectors( _up, direction );
	if ( spin ) _q.multiply( new Quaternion().setFromAxisAngle( _up, spin ) );
	_m.compose( _p.copy( position ), _q, _s.set( scale, scale, scale ) );
	mesh.setMatrixAt( i, _m );

}

// --- a column of cortex ----------------------------------------------------------------------------

/**
 * The layers of the human cortex from its surface inwards, with their thickness in micrometres, about 2.6 millimetres in all, and
 * the share of the excitatory neurons each holds; the thicknesses are typical values for association cortex and differ from region
 * to region.
 */
export const LAYERS = [
	{ name: 'I', depth: 250, share: 0 },
	{ name: 'II/III', depth: 1000, share: 0.55 },
	{ name: 'IV', depth: 350, share: 0.12 },
	{ name: 'V', depth: 500, share: 0.21 },
	{ name: 'VI', depth: 500, share: 0.12 }
];

export const DEPTH = LAYERS.reduce( ( s, l ) => s + l.depth, 0 );

/**
 * A piece of cortex 0.8 millimetres across, drawn as a veil with the borders of its layers, and where each of a network's neurons
 * stands in it.
 *
 * @param {number} excitatory
 * @param {number} inhibitory
 * @param {function} rnd - Numbers from 0 to 1.
 * @param {Object} [o]
 * @param {number} [o.radius=400] - Micrometres.
 * @param {number} [o.enlarge=1.7] - How many times larger than life the neurons are drawn, so that they can be seen.
 * @return {{root: Group, pyramids: InstancedMesh, baskets: InstancedMesh, positions: Array<Vector3>, layerOf: Array<number>}}
 *     The surface of the cortex is at y = DEPTH / 2 and the white matter below y = -DEPTH / 2.
 */
export function column( excitatory, inhibitory, rnd, { radius = 400, enlarge = 1.7 } = {} ) {

	const root = new Group(), top = DEPTH / 2;
	const wall = inkedMesh( parts.revolve( [[ 0.01, - top ], [ radius, - top ], [ radius, top ], [ 0.01, top ]], 48 ), { color: '#EADBD3', cap: 'none', ghost: 0.16, threshold: 80 } );
	root.add( wall );
	// the borders between layers, as rings round the column
	let y = top;
	const borders = [];
	for ( const layer of LAYERS ) {

		layer.top = y;
		y -= layer.depth;
		layer.bottom = y;
		borders.push( y );

	}

	for ( const b of borders.slice( 0, - 1 ) ) root.add( inkedMesh( parts.revolve( [[ radius - 0.5, b - 3 ], [ radius + 6, b - 3 ], [ radius + 6, b + 3 ], [ radius - 0.5, b + 3 ]], 64 ), { color: '#C9B3A8', cap: 'none', silhouettes: false } ) );
	const pyramids = cells( pyramidalGeometry( 50 ), excitatory, { color: '#EEDFD8', glow: '#FF9A1F' } );
	const baskets = cells( basketGeometry(), inhibitory, { color: '#D3E0F0', glow: '#2F78D0' } );
	const positions = [], layerOf = [];
	const inside = () => {

		const a = rnd() * TAU, r = Math.sqrt( rnd() ) * ( radius - 30 );
		return [ Math.cos( a ) * r, Math.sin( a ) * r ];

	};

	// excitatory neurons by the share of each layer, larger in layer V, which holds the largest pyramidal cells
	let k = 0;
	LAYERS.forEach( ( layer, li ) => {

		const count = li === LAYERS.length - 1 ? excitatory - k : Math.round( excitatory * layer.share );
		for ( let i = 0; i < count && k < excitatory; i ++, k ++ ) {

			const [ x, z ] = inside(), py = layer.bottom + 20 + rnd() * ( layer.depth - 40 ), p = new Vector3( x, py, z );
			const tilt = new Vector3( ( rnd() - 0.5 ) * 0.12, 1, ( rnd() - 0.5 ) * 0.12 ).normalize();
			stand( pyramids, k, p, tilt, enlarge * ( layer.name === 'V' ? 1.35 : layer.name === 'IV' ? 0.8 : 1 ), rnd() * TAU );
			positions.push( p );
			layerOf.push( li );

		}

	} );
	for ( let i = 0; i < inhibitory; i ++ ) {

		const [ x, z ] = inside(), py = top - 260 - rnd() * ( DEPTH - 300 ), p = new Vector3( x, py, z );
		stand( baskets, i, p, new Vector3( rnd() - 0.5, rnd() - 0.5, rnd() - 0.5 ).normalize(), enlarge );
		positions.push( p );
		layerOf.push( LAYERS.findIndex( ( l ) => py <= l.top && py > l.bottom ) );

	}

	pyramids.refresh();
	baskets.refresh();
	root.add( pyramids, baskets );
	return { root, pyramids, baskets, positions, layerOf, radius };

}

// --- places on the measured cortex -----------------------------------------------------------------

/**
 * The surface point and outward normal of a part's left half nearest a point, from its own vertices.
 *
 * @param {BufferGeometry} g
 * @param {Array<number>|Vector3} near
 * @return {{point: Vector3, normal: Vector3}}
 */
export function surfaceNear( g, near ) {

	const p = g.attributes.position, n = g.attributes.normal, [ x, y, z ] = Array.isArray( near ) ? near : [ near.x, near.y, near.z ];
	let best = 0, d = Infinity;
	for ( let i = 0; i < p.count; i ++ ) {

		const e = ( p.getX( i ) - x ) ** 2 + ( p.getY( i ) - y ) ** 2 + ( p.getZ( i ) - z ) ** 2;
		if ( e < d ) {

			d = e;
			best = i;

		}

	}

	return { point: new Vector3( p.getX( best ), p.getY( best ), p.getZ( best ) ), normal: new Vector3( n.getX( best ), n.getY( best ), n.getZ( best ) ).normalize() };

}

/**
 * Points laid round a ring on the cortex: a circle in the plane that touches the surface at `centre`, each point then moved to the
 * nearest point of the surface, with its normal.
 *
 * @param {BufferGeometry} g - The part of the cortex.
 * @param {{point: Vector3, normal: Vector3}} centre
 * @param {number} radius - Millimetres.
 * @param {number} count
 * @return {Array<{point: Vector3, normal: Vector3}>} Going counter-clockwise seen from outside, starting at the top.
 */
export function ringOnSurface( g, centre, radius, count ) {

	const n = centre.normal, up = new Vector3( 0, 1, 0 ), across = new Vector3().crossVectors( up, n ).normalize(), along = new Vector3().crossVectors( n, across ).normalize();
	const out = [];
	for ( let i = 0; i < count; i ++ ) {

		const a = i / count * TAU, q = centre.point.clone().addScaledVector( along, Math.cos( a ) * radius ).addScaledVector( across, - Math.sin( a ) * radius );
		out.push( surfaceNear( g, q ) );

	}

	return out;

}

/** Turns that bring a direction to face the viewer, with the brain's up kept up as far as it can be. */
export function facing( normal, out = new Quaternion() ) {

	const z = normal.clone().normalize(), x = new Vector3().crossVectors( new Vector3( 0, 1, 0 ), z ).normalize(), y = new Vector3().crossVectors( z, x );
	return out.setFromRotationMatrix( new Matrix4().makeBasis( x, y, z ) ).invert();

}
