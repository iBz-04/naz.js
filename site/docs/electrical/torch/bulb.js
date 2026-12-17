// The torch's light sources as parts other chapters can use: the flanged incandescent lamp with its coiled tungsten
// filament, and the white LED emitter that stands in for the one in the LED torch. Every length is in millimetres.
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, ShaderMaterial, Shape, Vector3 } from 'naz.js';
import { inkEdges, parts } from 'naz.js/explain';
import { part, STEEL } from '../../common.js';

const TAU = Math.PI * 2;

/** Stefan and Boltzmann's constant, W / ( m² K⁴ ). */
export const SIGMA = 5.670374e-8;

/**
 * Tungsten's resistivity against temperature as measured and tabulated, [ kelvin, 10⁻⁸ Ω m ] pairs, uncorrected for
 * expansion; the metal melts at 3660 K.
 */
export const RESISTIVITY = [[ 293, 5.28 ], [ 1000, 24.43 ], [ 2000, 56.83 ], [ 2200, 63.76 ], [ 2400, 70.81 ], [ 2600, 77.98 ], [ 2800, 85.26 ], [ 3000, 92.66 ], [ 3400, 107.8 ]];

/** The fit through the same measurements, good from 750 K to 3600 K. */
const fit = ( T ) => - 1.72573 + T * ( 2.14350e-2 + T * ( 5.74811e-6 + T * ( - 1.13698e-9 + T * 1.1167e-13 ) ) );
const AT_750 = fit( 750 );

/**
 * Tungsten's resistivity at a temperature: the published fit from 750 K up, and a straight line from the value at room
 * temperature to the fit's value at 750 K below that, where tungsten's resistivity rises almost in proportion.
 *
 * @param {number} T - Kelvin.
 * @return {number} 10⁻⁸ Ω m.
 */
export function resistivity( T ) {

	return T < 750 ? RESISTIVITY[ 0 ][ 1 ] + ( T - 293 ) * ( AT_750 - RESISTIVITY[ 0 ][ 1 ] ) / ( 750 - 293 ) : fit( T );

}

/**
 * The incandescent lamp. The documented two-cell flanged lamp stands in for the torch's own, whose maker publishes no
 * electrical values or filament: its rating, glass diameter, overall length and light-centre length are its maker's, the
 * shapes of glass, bead, leads, coil and base are read from a photograph of a flanged torch lamp scaled to those, and the
 * wire is the worked example that the rating gives for an assumed temperature and emissivity.
 */
export const LAMP = ( () => {

	const volts = 2.38, amps = 0.5, temperature = 2600, emissivity = 0.3;
	const hot = volts / amps, watts = volts * amps, rho = resistivity( temperature ) * 1e-8;
	// R = rho L / ( pi d² / 4 ) and P = epsilon sigma ( pi d L ) T⁴ together fix the wire
	const d = Math.cbrt( 4 * watts * rho / ( Math.PI * Math.PI * emissivity * SIGMA * Math.pow( temperature, 4 ) * hot ) );
	const length = hot * Math.PI * d * d / ( 4 * rho );
	return {
		volts, amps, watts, // the stand-in's rating, exact
		hot, // 4.76 Ω hot, derived
		cold: hot * RESISTIVITY[ 0 ][ 1 ] / resistivity( temperature ), // about one fifteenth of the hot resistance
		lumens: 0.8 * 4 * Math.PI, // 0.8 mean spherical candlepower, derived
		life: 15, // hours, exact
		glass: 11, overall: 31.75, lightCentre: 6.35, // mm, exact; the light centre is measured from the flange
		temperature, emissivity, // assumed
		wire: d * 1e3, wireLength: length * 1e3, // mm, the worked example
		area: Math.PI * d * length, // m², the wire's surface
		volume: Math.PI * d * d / 4 * length, // m³
		turns: 14, // counted on the photograph, give or take two
		glassWall: 0.3, // assumed
		lead: 0.25 // lead-in wire diameter read off the photograph
	};

} )();

// --- building blocks --------------------------------------------------------------------

/**
 * A smooth curve through points, as a centripetal Catmull-Rom spline.
 *
 * @param {Array<Array<number>>} points - [ x, y ] or [ x, y, z ] each.
 * @param {number} [per=8] - Samples between two points.
 * @return {Array<Vector3>}
 */
function spline( points, per = 8 ) {

	const p = points.map( ( q ) => new Vector3( q[ 0 ], q[ 1 ], q[ 2 ] || 0 ) ), n = p.length, out = [];
	const at = ( i ) => p[ Math.max( 0, Math.min( n - 1, i ) ) ];
	for ( let i = 0; i < n - 1; i ++ ) {

		const p0 = i === 0 ? p[ 0 ].clone().multiplyScalar( 2 ).sub( p[ 1 ] ) : at( i - 1 ), p1 = at( i ), p2 = at( i + 1 );
		const p3 = i + 2 >= n ? p2.clone().multiplyScalar( 2 ).sub( p1 ) : at( i + 2 );
		const t1 = Math.sqrt( p0.distanceTo( p1 ) ) || 1e-6, t2 = t1 + ( Math.sqrt( p1.distanceTo( p2 ) ) || 1e-6 ), t3 = t2 + ( Math.sqrt( p2.distanceTo( p3 ) ) || 1e-6 );
		for ( let k = 0; k < per; k ++ ) {

			const t = t1 + ( t2 - t1 ) * k / per;
			const a1 = p0.clone().multiplyScalar( ( t1 - t ) / t1 ).addScaledVector( p1, t / t1 );
			const a2 = p1.clone().multiplyScalar( ( t2 - t ) / ( t2 - t1 ) ).addScaledVector( p2, ( t - t1 ) / ( t2 - t1 ) );
			const a3 = p2.clone().multiplyScalar( ( t3 - t ) / ( t3 - t2 ) ).addScaledVector( p3, ( t - t2 ) / ( t3 - t2 ) );
			const b1 = a1.multiplyScalar( ( t2 - t ) / t2 ).addScaledVector( a2, t / t2 );
			const b2 = a2.clone().multiplyScalar( ( t3 - t ) / ( t3 - t1 ) ).addScaledVector( a3, ( t - t1 ) / ( t3 - t1 ) );
			out.push( b1.multiplyScalar( ( t2 - t ) / ( t2 - t1 ) ).addScaledVector( b2, ( t - t1 ) / ( t2 - t1 ) ) );

		}

	}

	out.push( p[ n - 1 ].clone() );
	return out;

}

/**
 * Points spaced evenly along a polyline.
 *
 * @param {Array<Vector3>} line
 * @param {number} count
 * @return {{points: Array<Vector3>, length: number}}
 */
function even( line, count ) {

	const along = [ 0 ];
	for ( let i = 1; i < line.length; i ++ ) along.push( along[ i - 1 ] + line[ i ].distanceTo( line[ i - 1 ] ) );
	const length = along[ along.length - 1 ], points = [];
	let j = 1;
	for ( let i = 0; i < count; i ++ ) {

		const s = length * i / ( count - 1 );
		while ( j < line.length - 1 && along[ j ] < s ) j ++;
		const u = ( s - along[ j - 1 ] ) / ( along[ j ] - along[ j - 1 ] || 1 );
		points.push( line[ j - 1 ].clone().lerp( line[ j ], Math.min( 1, Math.max( 0, u ) ) ) );

	}

	return { points, length };

}

/**
 * A round wire along a path, closed at both ends. Its rings are carried along the path by parallel transport, so that a
 * wire wound into a coil does not twist.
 *
 * @param {Array<Vector3>} path
 * @param {number} radius
 * @param {number} [sides=12]
 * @return {BufferGeometry}
 */
function wireGeometry( path, radius, sides = 12 ) {

	const n = path.length, pos = [], idx = [], tangent = new Vector3(), normal = new Vector3(), binormal = new Vector3(), last = new Vector3();
	for ( let i = 0; i < n; i ++ ) {

		tangent.subVectors( path[ Math.min( n - 1, i + 1 ) ], path[ Math.max( 0, i - 1 ) ] ).normalize();
		if ( i === 0 ) normal.set( tangent.y, - tangent.x, 0 ).lengthSq() > 1e-6 ? normal.set( tangent.y, - tangent.x, 0 ) : normal.set( 1, 0, 0 );
		else normal.copy( last ).addScaledVector( tangent, - last.dot( tangent ) ); // the previous ring's normal, laid square to the path
		normal.normalize();
		last.copy( normal );
		binormal.crossVectors( tangent, normal );
		for ( let j = 0; j < sides; j ++ ) {

			const a = j / sides * TAU, c = Math.cos( a ) * radius, s = Math.sin( a ) * radius;
			pos.push( path[ i ].x + normal.x * c + binormal.x * s, path[ i ].y + normal.y * c + binormal.y * s, path[ i ].z + normal.z * c + binormal.z * s );

		}

	}

	for ( let i = 0; i < n - 1; i ++ ) for ( let j = 0; j < sides; j ++ ) {

		const a = i * sides + j, b = i * sides + ( j + 1 ) % sides;
		idx.push( a, b, a + sides, b, b + sides, a + sides );

	}

	for ( const [ end, ring, flip ] of [[ path[ 0 ], 0, true ], [ path[ n - 1 ], ( n - 1 ) * sides, false ]] ) {

		const c = pos.length / 3;
		pos.push( end.x, end.y, end.z );
		for ( let j = 0; j < sides; j ++ ) idx.push( ...( flip ? [ c, ring + ( j + 1 ) % sides, ring + j ] : [ c, ring + j, ring + ( j + 1 ) % sides ] ) );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	g.setIndex( idx );
	return parts.finish( g, 60 );

}

/** A profile drawn through a few points, smoothed, as [ radius, y ] pairs. */
const smooth = ( points, per = 6 ) => spline( points, per ).map( ( v ) => [ Math.max( 0, v.x ), v.y ] );

/**
 * A rectangle with rounded corners centred on the origin.
 *
 * @param {number} w
 * @param {number} h
 * @param {number} r
 * @return {Shape}
 */
function rounded( w, h, r ) {

	const s = new Shape(), x = w / 2, y = h / 2;
	s.moveTo( - x + r, - y );
	s.lineTo( x - r, - y );
	s.absarc( x - r, - y + r, r, - Math.PI / 2, 0, false );
	s.lineTo( x, y - r );
	s.absarc( x - r, y - r, r, 0, Math.PI / 2, false );
	s.lineTo( - x + r, y );
	s.absarc( - x + r, y - r, r, Math.PI / 2, Math.PI, false );
	s.lineTo( - x, - y + r );
	s.absarc( - x + r, - y + r, r, Math.PI, Math.PI * 1.5, false );
	return s;

}

const glassVertex = /* glsl */`
varying vec3 vNormalV;
#include <common>
#include <clipping_planes_pars_vertex>
void main() {
	vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
	vNormalV = normalize( normalMatrix * normal );
	gl_Position = projectionMatrix * mvPosition;
	#include <clipping_planes_vertex>
}`;

const glassFragment = /* glsl */`
uniform vec3 color;
uniform float opacity;
varying vec3 vNormalV;
#include <common>
#include <clipping_planes_pars_fragment>
void main() {
	#include <clipping_planes_fragment>
	vec3 n = normalize( vNormalV );
	float facing = abs( n.z );
	// glass reflects more the more steeply it is seen, so its rims darken into an outline of their own
	float rim = pow( 1.0 - facing, 2.6 );
	float a = 0.035 + 0.6 * rim;
	// a window behind the viewer, up and to the left, reflected in the curved wall
	float glint = gl_FrontFacing ? smoothstep( 0.86, 0.985, dot( n, normalize( vec3( - 0.5, 0.32, 0.8 ) ) ) ) : 0.0;
	vec3 rgb = mix( color, vec3( 1.0 ), glint );
	a = max( a, glint * 0.8 );
	gl_FragColor = vec4( rgb, 1.0 );
	#include <colorspace_fragment>
	gl_FragColor.rgb *= a * opacity;
	gl_FragColor.a = a * opacity;
}`;

/**
 * Clear glass or silicone: a faint wash that thickens towards the rims, where glass is seen edge on, with the reflection of a
 * window in it. It writes no depth, so whatever is inside shows through.
 *
 * @param {Object} [o]
 * @param {Color|number|string} [o.color='#5E6E78'] - Of the rims.
 * @param {number} [o.opacity=1]
 * @return {ShaderMaterial}
 */
export function glassMaterial( { color = '#5E6E78', opacity = 1 } = {} ) {

	const m = new ShaderMaterial( {
		uniforms: { color: { value: new Color( color ) }, opacity: { value: opacity } },
		vertexShader: glassVertex,
		fragmentShader: glassFragment,
		side: DoubleSide,
		transparent: true,
		depthWrite: false,
		premultipliedAlpha: true
	} );
	m.clipping = true;
	return m;

}

// --- the incandescent lamp ----------------------------------------------------------------

// The outside of the glass, from its neck inside the base to the sealed tip, as [ radius, height above the flange ].
const GLASS = [
	[ 4.2, - 1.2 ], [ 4.32, - 0.4 ], [ 4.72, 0.05 ], [ 5.08, 0.65 ], [ 5.36, 1.6 ], [ 5.5, 2.9 ], [ 5.5, 4.2 ], [ 5.42, 5.6 ],
	[ 5.26, 7.0 ], [ 4.94, 8.5 ], [ 4.4, 9.9 ], [ 3.62, 11.1 ], [ 2.62, 12.15 ], [ 1.45, 12.95 ], [ 0.82, 13.4 ], [ 0.42, 13.8 ], [ 0, 14.05 ]
];

// The centre line of the filament in the plane of its leads, from the left lead over the arch to the right one.
const LEFT_LEG = [[ - 1.69, 4.94 ], [ - 1.47, 5.2 ], [ - 1.3, 5.5 ], [ - 1.07, 5.6 ], [ - 0.92, 5.84 ]];
const ARCH = [[ - 0.92, 5.84 ], [ - 0.68, 6.2 ], [ - 0.46, 6.6 ], [ - 0.2, 6.82 ], [ 0.05, 6.79 ], [ 0.25, 6.58 ], [ 0.41, 6.24 ], [ 0.56, 5.95 ]];
const RIGHT_LEG = [[ 0.56, 5.95 ], [ 0.82, 5.83 ], [ 1.08, 5.44 ], [ 1.27, 5.07 ], [ 1.48, 4.86 ]];

// Each lead-in wire, from where it is joined to the base up through the bead to where it is flattened round the filament.
const LEAD_TO_CONTACT = [[ 0, - 16.55 ], [ 0, - 12.5 ], [ - 0.02, - 4.5 ], [ - 0.45, - 2.2 ], [ - 0.95, - 0.9 ], [ - 0.99, 0.6 ], [ - 1.1, 2.4 ], [ - 1.32, 4.02 ]];
const LEAD_TO_SHELL = [[ 4.22, - 2.5 ], [ 3.2, - 2.05 ], [ 1.75, - 1.45 ], [ 1.12, - 0.55 ], [ 1.09, 0.6 ], [ 1.25, 2.4 ], [ 1.44, 4.02 ]];
const TABS = [[ - 1.32, 4.02, - 1.78, 5.2 ], [ 1.44, 4.02, 1.5, 5.36 ]]; // the flattened tops, from bottom to top

/**
 * The filament: a tungsten wire with a straight leg at each end and a coil of `LAMP.turns` turns between them, wound round
 * an arch. Its diameter and length are the worked example, so the coil's radius is what lets that length fit.
 *
 * @return {{geometry: BufferGeometry, line: Float32Array, radius: number, apex: Vector3, crest: Vector3}} The wire, the
 *     arch's centre line as x, y, z triples, the coil's radius to the middle of the wire, the top of the arch and the middle of
 *     the wire where it is highest.
 */
function filament() {

	const legs = [ LEFT_LEG, RIGHT_LEG ].map( ( l ) => even( spline( l, 10 ), 24 ) );
	const arch = even( spline( ARCH, 16 ), 1200 );
	const wire = LAMP.wire / 2, coiled = LAMP.wireLength - legs[ 0 ].length - legs[ 1 ].length;
	const radius = Math.sqrt( coiled * coiled - arch.length * arch.length ) / ( TAU * LAMP.turns );
	const path = legs[ 0 ].points.slice( 0, - 1 ), across = new Vector3(), tangent = new Vector3(), z = new Vector3( 0, 0, 1 );
	const steps = LAMP.turns * 80, end = 0.3; // the wire sweeps out to the coil over the first third of a turn and back in over the last
	for ( let i = 0; i <= steps; i ++ ) {

		const u = i / steps, k = Math.round( u * ( arch.points.length - 1 ) ), c = arch.points[ k ];
		tangent.subVectors( arch.points[ Math.min( k + 1, arch.points.length - 1 ) ], arch.points[ Math.max( k - 1, 0 ) ] ).normalize();
		across.set( - tangent.y, tangent.x, 0 ); // in the plane of the arch, square to it
		const turn = u * LAMP.turns, a = turn * TAU, r = radius * Math.min( 1, turn / end, ( LAMP.turns - turn ) / end );
		path.push( c.clone().addScaledVector( across, r * Math.cos( a ) ).addScaledVector( z, r * Math.sin( a ) ) );

	}

	path.push( ...legs[ 1 ].points.slice( 1 ) );
	const line = new Float32Array( 3 * 41 );
	for ( let i = 0; i <= 40; i ++ ) arch.points[ Math.round( i / 40 * ( arch.points.length - 1 ) ) ].toArray( line, 3 * i );
	let apex = arch.points[ 0 ], crest = path[ 0 ];
	for ( const p of arch.points ) if ( p.y > apex.y ) apex = p;
	for ( const p of path ) if ( p.y > crest.y ) crest = p;
	return { geometry: wireGeometry( path, wire, 16 ), line, radius, apex: apex.clone(), crest: crest.clone() };

}

/**
 * The flanged torch lamp standing on its flange, its axis along +Y and the top of the flange at y = 0, with the filament in
 * the XY plane.
 *
 * @param {Object} [o]
 * @param {string} [o.filament='#7D7A76'] - Colour of the tungsten.
 * @param {string} [o.leads='#B4774F'] - Colour of the lead-in wires.
 * @return {{root: Group, glass: Mesh, base: Mesh, insulator: Mesh, contact: Mesh, mount: Group, bead: Mesh, leads: Mesh,
 *     filament: Mesh, coil: {line: Float32Array, radius: number, apex: Vector3, crest: Vector3}, centre: Vector3}} The parts, the coil as
 *     `filament()` gives it, and the middle of the lamp.
 */
export function torchLamp( { filament: tungsten = '#7D7A76', leads: copper = '#B4774F' } = {} ) {

	const root = new Group(), mount = new Group();

	// the glass: a wall of even thickness, solid at the tip where it was sealed
	const outside = smooth( GLASS ), inside = [];
	for ( let i = outside.length - 1; i >= 0; i -- ) {

		const a = outside[ Math.max( 0, i - 1 ) ], b = outside[ Math.min( outside.length - 1, i + 1 ) ], dr = b[ 0 ] - a[ 0 ], dy = b[ 1 ] - a[ 1 ], l = Math.hypot( dr, dy );
		const r = outside[ i ][ 0 ] - dy / l * LAMP.glassWall, y = outside[ i ][ 1 ] + dr / l * LAMP.glassWall;
		if ( r > 0.05 ) inside.push( [ r, y ] );
		else if ( inside.length === 0 ) inside.push( [ 0, y ] );

	}

	const glass = new Mesh( parts.revolve( [ ...outside, ...inside, [ inside[ inside.length - 1 ][ 0 ], outside[ 0 ][ 1 ] ]], 160 ), glassMaterial() );
	glass.renderOrder = 8;

	// the base: a drawn shell with its flange, a black glass insulator and a solder contact
	const base = part( parts.revolve( [
		[ 3.0, - 13.25 ], [ 4.15, - 13.25 ], [ 4.45, - 13.05 ], [ 4.56, - 12.7 ], [ 4.56, - 0.75 ], [ 4.62, - 0.5 ], [ 4.85, - 0.36 ], [ 6.4, - 0.36 ],
		[ 6.55, - 0.29 ], [ 6.58, - 0.18 ], [ 6.55, - 0.07 ], [ 6.4, 0 ], [ 4.55, 0 ], [ 4.31, - 0.22 ], [ 4.31, - 12.8 ], [ 3.0, - 13.0 ], [ 3.0, - 13.25 ]
	], 96 ), STEEL );
	const insulator = part( parts.revolve( [[ 0, - 16.7 ], [ 1.72, - 16.7 ], [ 1.88, - 16.55 ], [ 2.95, - 13.5 ], [ 3.1, - 13.25 ], [ 3.1, - 12.6 ], [ 0, - 12.6 ]], 72 ), '#3C3C3E' );
	const contact = part( parts.revolve( [[ 0, - 17.7 ], [ 0.6, - 17.66 ], [ 1.0, - 17.52 ], [ 1.3, - 17.25 ], [ 1.42, - 16.95 ], [ 1.42, - 16.6 ], [ 0, - 16.6 ]], 48 ), '#B9BBBD' );

	// the mount: a bead of glass holding the two lead-in wires, flattened at the top round the ends of the filament
	const bead = part( parts.revolve( smooth( [[ 0, 0.06 ], [ 1.5, 0.06 ], [ 1.86, 0.3 ], [ 1.97, 0.72 ], [ 1.86, 1.16 ], [ 1.5, 1.46 ], [ 0.8, 1.58 ], [ 0, 1.6 ]], 4 ), 64 ), '#E8E4DA' );
	const wires = [ LEAD_TO_CONTACT, LEAD_TO_SHELL ].map( ( l ) => wireGeometry( spline( l, 8 ), LAMP.lead / 2, 12 ) );
	for ( const [ x0, y0, x1, y1 ] of TABS ) {

		const tab = parts.extrude( rounded( 0.56, Math.hypot( x1 - x0, y1 - y0 ) + 0.1, 0.1 ), 0.16, { chamfer: 0.03 } );
		tab.rotateZ( - Math.atan2( x1 - x0, y1 - y0 ) ).translate( ( x0 + x1 ) / 2, ( y0 + y1 ) / 2, 0 );
		wires.push( tab );

	}

	const leads = part( parts.assemble( wires ), copper, { threshold: 70 } );
	const coil = filament(), wire = part( coil.geometry, tungsten, { threshold: 70 } );
	mount.add( bead, leads, wire );
	root.add( base, insulator, contact, mount, glass );
	return { root, glass, base, insulator, contact, mount, bead, leads, filament: wire, coil, centre: new Vector3( 0, ( LAMP.overall / 2 ) - 17.7, 0 ) };

}

// --- the LED emitter ------------------------------------------------------------------------

/**
 * The white LED that stands in for the unpublished one in the LED torch, from its maker's mechanical drawing: a square
 * ceramic substrate 3.45 mm on a side, a 0.15 mm layer on its top drawn in the colour of the phosphor, a clear dome of
 * 1.53 mm radius standing 2.26 mm above the solder pads, and three pads underneath. The die's size is not published and
 * is assumed, and so are the thicknesses of the pads and the die.
 */
export const LED = {
	side: 3.45, height: 2.26, dome: 1.53, top: 0.73, layer: 0.15, // exact
	pads: { length: 3.3, outer: 0.5, centre: 1.3, gap: 2.3, thickness: 0.05 }, // exact but the thickness, which is assumed
	die: { side: 1.2, thickness: 0.1 }, // assumed
	tolerance: 0.13
};

/**
 * The LED emitter lying on its pads, centred on the Y axis with the bottom of its pads at y = 0 and the dome on top. The anode
 * pad is on the −X side.
 *
 * @param {Object} [o]
 * @param {string} [o.phosphor='#E6C04A']
 * @return {{root: Group, substrate: Mesh, pads: Mesh, phosphor: Mesh, die: Mesh, dome: Mesh, centre: Vector3}} The parts
 *     and the dome's centre, which is where the light comes from.
 */
export function ledEmitter( { phosphor: yellow = '#E6C04A' } = {} ) {

	const L = LED, P = L.pads, root = new Group(), slab = ( w, d, h, y, r = 0.08, chamfer = 0.02 ) => parts.extrude( rounded( w, d, r ), h, { chamfer } ).rotateX( - Math.PI / 2 ).translate( 0, y + h / 2, 0 );
	const substrate = part( slab( L.side, L.side, L.top - L.layer - P.thickness, P.thickness, 0.06 ), '#D9D6CE' );
	const pads = [];
	for ( const [ w, x ] of [[ P.outer, - P.gap / 2 - P.outer / 2 ], [ P.centre, 0 ], [ P.outer, P.gap / 2 + P.outer / 2 ]] ) pads.push( slab( w, P.length, P.thickness, 0, 0.04, 0.008 ).translate( x, 0, 0 ) );
	const padMesh = part( parts.assemble( pads ), '#CFB46A' );
	const layer = part( slab( L.side, L.side, L.layer, L.top - L.layer, 0.06 ), yellow );
	const die = part( slab( L.die.side, L.die.side, L.die.thickness, L.top - L.layer, 0.02, 0.01 ), '#5A6470' );
	// the dome, with the little fillet of silicone where it meets the flat top, open underneath where it lies on the layer
	const profile = [[ L.dome + 0.09, L.top ], [ L.dome + 0.02, L.top + 0.03 ], [ L.dome, L.top + 0.1 ]];
	for ( let i = 1; i <= 24; i ++ ) {

		const a = i / 24 * Math.PI / 2;
		profile.push( [ L.dome * Math.cos( a ), L.top + Math.max( 0.1, L.dome * Math.sin( a ) ) ] );

	}

	const domeG = parts.revolve( profile, 72 ), dome = new Mesh( domeG, glassMaterial( { color: '#7A7258' } ) );
	dome.add( inkEdges( domeG, { threshold: 20, color: '#8C8466', width: 1 } ) ); // the foot of the dome, where it meets the layer
	dome.renderOrder = 8;
	root.add( padMesh, substrate, layer, die, dome );
	return { root, substrate, pads: padMesh, phosphor: layer, die, dome, centre: new Vector3( 0, L.top, 0 ) };

}

