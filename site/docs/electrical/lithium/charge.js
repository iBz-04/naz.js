// Where the charge lives: a zoom from the coated foils of the NCR18650B down to the crystals of graphite and of the
// nickel-rich oxide that hold its lithium, the lithium moving from one to the other as the cell is charged and
// discharged, and the voltage that comes from the difference between the two, each set beside the torch's alkaline cell.
import { Group, IcosahedronGeometry, CylinderGeometry, Matrix4, Quaternion, Shape, Vector3 } from 'naz.js';
import { ConvexGeometry } from 'naz.js/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'naz.js/addons/utils/BufferGeometryUtils.js';
import { Figure, Section, circle, circuit as draw2d, faded, hash, inkedInstances, labelSize, line, logLerp, mix, palette, parts, place, reading, smoothstep, write } from 'naz.js/explain';
import { stage, part, STEEL } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { CELL as E95, LIGHTING, cellModel, lookup, reacted } from '../torch/battery.js';

const TAU = Math.PI * 2;
const SEPARATOR_INK = '#9C7C10'; // the separator's yellow, darkened so that its name reads on the paper
const COPPER = '#C8875A';
const { lamp } = draw2d;

// --- the numbers, all from the cell's fact sheet ------------------------------------------------

/** The Faraday constant, C/mol, the Avogadro constant, 1/mol, and the molar mass of lithium, g/mol. */
const FARADAY = 96485.33, AVOGADRO = 6.02214076e23, LITHIUM = 6.94;

/**
 * One full discharge of the typical 3350 mAh: 12,060 C, which is 0.125 mol of lithium ions, 7.5 × 10²² of them, 0.87 g
 * (derived on the sheet from the maker's typical capacity).
 */
const FULL = { coulombs: 3.35 * 3600 };
FULL.moles = FULL.coulombs / FARADAY;
FULL.ions = FULL.moles * AVOGADRO;
FULL.grams = FULL.moles * LITHIUM;

/**
 * Voltage at rest against state of charge. From 2 to 100 % it is the sheet's pseudo open-circuit curve, the maker's
 * 0.2 C discharge with its 0.045 V resistive drop added back (derived, about 0.03 V). The 0 % point is worked out the
 * same way here from the end of that discharge at the 2.50 V cut-off, 2.50 + 0.045 V.
 */
const OCV = {
	soc: [ 0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1 ],
	volts: [ 2.545, 2.86, 3.1, 3.27, 3.43, 3.52, 3.58, 3.65, 3.74, 3.83, 3.93, 4.04, 4.09, 4.17 ]
};

/** The cell's voltage at rest at a state of charge from 0 to 1. */
const rest = ( soc ) => lookup( OCV.soc, OCV.volts, soc );

/** Thicknesses of one repeat of the winding in micrometres, all assumed on the sheet so that they add up to the measured pitch. */
const LAYERS = { copper: 10, anode: 97, separator: 16, cathode: 75, aluminium: 15 };

/** The cathode's composition, LiNi0.81Co0.14Al0.05O2, measured by others for this cell. */
const METALS = { nickel: 0.81, cobalt: 0.14, aluminium: 0.05 };

/** The torch's E95 gives 17.5 A h to 0.8 V at 25 mA (measured from its maker's chart), and the zinc that this uses up. */
const E95_AH = 17.5;

// --- one state of charge shared by every figure of the chapter -------------------------------------------

const shared = { soc: 0.7, figures: new Set(), busy: false };

/**
 * Joins a figure to the chapter's one state of charge, so that moving the slider of any of them moves the others.
 *
 * @param {Figure} fig
 * @param {HTMLElement} element - Where its slider goes.
 * @return {Figure}
 */
function socSlider( fig, element ) {

	fig.socSlider = fig.slider( element, 'soc', { label: 'State of charge', color: palette().c4, format: ( t ) => `${ Math.round( t * 100 ) } % charged` } );
	shared.figures.add( fig );
	return fig;

}

/** Passes a new state of charge from one figure to the others. */
function spread( from, value ) {

	shared.soc = value;
	if ( shared.busy ) return;
	shared.busy = true;
	for ( const other of shared.figures ) {

		if ( other === from ) continue;
		other.set( 'soc', value );
		if ( other.socSlider ) other.socSlider.set( value, true );

	}

	shared.busy = false;

}

/**
 * A number that grows as large as 10²² written as a few figures times a power of ten that stays fixed.
 *
 * @param {number} power
 * @param {number} digits
 * @return {function(number):string}
 */
function scaled( power, digits ) {

	const text = reading( `{0} × 10${ superscript( power ) }`, digits ), unit = Math.pow( 10, power );
	return ( value ) => text( value / unit );

}

/** Writes a whole number in superscript digits. */
function superscript( n ) {

	return String( n ).split( '' ).map( ( d ) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[ Number( d ) ] ).join( '' );

}

/**
 * Whole numbers with a thin gap every three figures, worked out again only when the number changes.
 *
 * @param {string} template - `{0}` stands for the number.
 * @return {function(number):string}
 */
function grouped( template ) {

	let shown = NaN, text = '';
	return ( value ) => {

		const n = Math.round( value );
		if ( n !== shown ) {

			shown = n;
			text = template.replace( '{0}', String( n ).replace( /\B(?=(\d{3})+(?!\d))/g, ',' ) );

		}

		return text;

	};

}

// --- the coated foils, in micrometres ---------------------------------------------------------------

/**
 * A grain of graphite as it lies in the coating, flat on the foil: a few plates of slightly different outline stacked
 * along x, which is how its sheets of carbon show at this size. Its sizes are not published and are assumed.
 *
 * @param {number} seed
 * @return {BufferGeometry}
 */
function flakeGeometry( seed ) {

	const plates = [], n = 4, t = 1.4;
	for ( let k = 0; k < n; k ++ ) {

		const s = new Shape(), r = 7.6 * ( 1 - 0.11 * Math.abs( k - 1.5 ) );
		for ( let i = 0; i < 11; i ++ ) {

			const a = i / 11 * TAU, rr = r * ( 0.8 + 0.3 * hash( seed * 17.3 + i * 3.1 + k * 0.37 ) ) * ( i % 2 ? 1 : 0.94 );
			const x = Math.cos( a ) * rr * 1.15, y = Math.sin( a ) * rr * 0.85;
			i === 0 ? s.moveTo( x, y ) : s.lineTo( x, y );

		}

		s.closePath();
		const g = parts.extrude( s, t, { chamfer: 0.22, curveSegments: 1 } );
		g.rotateY( Math.PI / 2 );
		g.translate( ( k - ( n - 1 ) / 2 ) * t, 0, 0 );
		plates.push( g );

	}

	const g = mergeGeometries( plates );
	g.userData.creased = true;
	return g;

}

/**
 * A grain of the oxide: a ball of small crystals pressed together, drawn as a ball whose faces are pushed in and out a
 * little. Its size is not published and is assumed.
 *
 * @param {number} seed
 * @param {number} radius
 * @return {BufferGeometry}
 */
function grainGeometry( seed, radius ) {

	const g = new IcosahedronGeometry( 1, 3 ), p = g.attributes.position;
	for ( let i = 0; i < p.count; i ++ ) {

		const x = p.getX( i ), y = p.getY( i ), z = p.getZ( i );
		const k = radius * ( 1 + 0.12 * ( hash( Math.round( x * 997 ) * 0.131 + Math.round( y * 997 ) * 0.717 + Math.round( z * 997 ) * 0.373 + seed ) - 0.5 ) );
		p.setXYZ( i, x * k, y * k, z * k );

	}

	return parts.finish( g, 14 );

}

/**
 * Places grains in a box one at a time, keeping each a set distance from the others, with some placed first.
 *
 * @param {Array<number>} box - [ x0, x1, y0, y1, z0, z1 ] for the centres.
 * @param {number} gap - The least distance between centres.
 * @param {number} tries
 * @param {Array<Array<number>>} fixed - Centres placed first.
 * @param {number} seed
 * @return {Array<Array<number>>}
 */
function pack( box, gap, tries, fixed, seed ) {

	const out = fixed.slice();
	for ( let i = 0; i < tries; i ++ ) {

		const x = box[ 0 ] + ( box[ 1 ] - box[ 0 ] ) * hash( seed + i * 1.37 ), y = box[ 2 ] + ( box[ 3 ] - box[ 2 ] ) * hash( seed + i * 2.71 + 0.5 ), z = box[ 4 ] + ( box[ 5 ] - box[ 4 ] ) * hash( seed + i * 3.97 + 0.25 );
		let free = true;
		for ( const o of out ) if ( ( o[ 0 ] - x ) ** 2 + ( o[ 1 ] - y ) ** 2 + ( o[ 2 ] - z ) ** 2 < gap * gap ) {

			free = false;
			break;

		}

		if ( free ) out.push( [ x, y, z ] );

	}

	return out;

}

/**
 * A slice of the coated foils across one repeat of the winding, copper foil, graphite coating, separator, oxide coating
 * and aluminium foil, x across the layers in micrometres, with the separator's middle at x = 0.
 *
 * @return {{root: Group, centre: Vector3, focus: Vector3, flake: Array<number>, grain: Array<number>, bounds: Object}}
 */
function coating() {

	const P = palette(), L = LAYERS, root = new Group(), H = 40, D = 15, m = new Matrix4(), q = new Quaternion(), e = new Vector3(), v = new Vector3();
	const sep = [ - L.separator / 2, L.separator / 2 ], anode = [ sep[ 0 ] - L.anode, sep[ 0 ] ], cathode = [ sep[ 1 ], sep[ 1 ] + L.cathode ];
	const copper = [ anode[ 0 ] - L.copper, anode[ 0 ] ], aluminium = [ cathode[ 1 ], cathode[ 1 ] + L.aluminium ];
	const slab = ( [ a, b ], color ) => {

		const s = new Shape();
		s.moveTo( - D, - H );
		s.lineTo( D, - H );
		s.lineTo( D, H );
		s.lineTo( - D, H );
		s.closePath();
		const g = parts.extrude( s, b - a );
		g.rotateY( Math.PI / 2 );
		g.translate( ( a + b ) / 2, 0, 0 );
		const mesh = part( g, color );
		root.add( mesh );
		return mesh;

	};

	slab( copper, COPPER );
	slab( aluminium, STEEL );
	slab( sep, mix( P.c0, '#FFFFFF', 0.45 ) );

	// the two grains the zoom goes to, either side of the separator at the front of the slice
	const flake = [ sep[ 0 ] - 8.5, 1, 6.5 ], grain = [ sep[ 1 ] + 6, - 1, 9 ];
	const flakes = pack( [ anode[ 0 ] + 4, anode[ 1 ] - 3.5, - H + 7, H - 7, - D + 7, D - 7 ], 11.5, 5000, [ flake ], 11 );
	const grains = pack( [ cathode[ 0 ] + 5.3, cathode[ 1 ] - 5.3, - H + 5.3, H - 5.3, - D + 5.3, D - 5.3 ], 10.4, 6000, [ grain ], 29 );

	// three shapes of flake and two of grain, so that neighbours differ
	const flakeKinds = [ 0, 1, 2 ].map( ( k ) => inkedInstances( flakeGeometry( k + 1 ), flakes.filter( ( f, i ) => i % 3 === k ).length, { color: P.c2, threshold: 40, minSize: 26 } ) );
	const grainKinds = [ 0, 1 ].map( ( k ) => inkedInstances( grainGeometry( k * 5 + 2, 5 ), grains.filter( ( f, i ) => i % 2 === k ).length, { color: P.c3, threshold: 26, minSize: 26 } ) );
	const counts = [ 0, 0, 0 ];
	flakes.forEach( ( c, i ) => {

		// flakes lie nearly flat on the foil, turned any way about its normal
		e.set( ( hash( i * 5.1 ) - 0.5 ) * 0.5, ( hash( i * 7.3 ) - 0.5 ) * 0.5, 0 );
		q.setFromAxisAngle( v.set( 1, 0, 0 ), hash( i * 3.3 ) * TAU );
		const tilt = new Quaternion().setFromAxisAngle( v.set( 0, 0, 1 ), e.x ).multiply( new Quaternion().setFromAxisAngle( v.set( 0, 1, 0 ), e.y ) );
		q.premultiply( tilt );
		const s = i === 0 ? 1 : 0.8 + 0.25 * hash( i * 9.1 );
		m.compose( v.set( c[ 0 ], c[ 1 ], c[ 2 ] ), q, e.set( s, s, s ) );
		const k = i % 3;
		flakeKinds[ k ].setMatrixAt( counts[ k ] ++, m );

	} );
	counts[ 0 ] = counts[ 1 ] = 0;
	grains.forEach( ( c, i ) => {

		q.setFromAxisAngle( v.set( hash( i ) - 0.5, hash( i + 0.3 ) - 0.5, 0.4 ).normalize(), hash( i * 2.2 ) * TAU );
		const s = i === 0 ? 1 : 0.85 + 0.2 * hash( i * 4.7 );
		m.compose( v.set( c[ 0 ], c[ 1 ], c[ 2 ] ), q, e.set( s, s, s ) );
		const k = i % 2;
		grainKinds[ k ].setMatrixAt( counts[ k ] ++, m );

	} );
	for ( const mesh of [ ...flakeKinds, ...grainKinds ] ) {

		mesh.updateInk();
		root.add( mesh );

	}

	return {
		root,
		centre: new Vector3( ( copper[ 0 ] + aluminium[ 1 ] ) / 2, 0, 0 ),
		focus: new Vector3( ( flake[ 0 ] + grain[ 0 ] ) / 2, 0, ( flake[ 2 ] + grain[ 2 ] ) / 2 ),
		flake, grain,
		bounds: { copper, anode, sep, cathode, aluminium, H, D }
	};

}

// --- the two crystals, in ångströms --------------------------------------------------------------

/** Usual spacings of these crystals, not measured on this cell: graphite's carbon-carbon bond and sheet spacing empty and full, the oxide's lattice. */
const CARBON = { bond: 1.42, a: 2.46, empty: 3.35, full: 3.7 }, OXIDE = { a: 2.86, slab: 14.2 / 3, oxygen: 1.06, lithium: 2.366 };
const ATOM = { carbon: 0.34, bond: 0.12, lithium: 0.62 };

/**
 * A piece of graphite five sheets thick, its sheets of carbon flat in x and z and stacked up y, with the places between
 * them where lithium can sit, one over every third ring of carbon so that a full gap holds one lithium for six carbons.
 * The gaps fill every other one first and then the rest, and each opens a little as it fills.
 *
 * @param {number} radius - Of the piece, Å.
 * @return {{root: Group, fill: function(number):void, radius: number}}
 */
function graphiteCrystal( radius ) {

	const P = palette(), root = new Group(), sheets = 5, a = CARBON.a, ax = [ a, 0 ], bx = [ a / 2, a * Math.sqrt( 3 ) / 2 ];
	const atoms = [], sites = [], n = Math.ceil( radius / a ) + 2;
	for ( let i = - n; i <= n; i ++ ) for ( let j = - n; j <= n; j ++ ) {

		const x = i * ax[ 0 ] + j * bx[ 0 ], z = i * ax[ 1 ] + j * bx[ 1 ];
		for ( const b of [ 0, 1 ] ) {

			const px = x + b * ( ax[ 0 ] + bx[ 0 ] ) / 3, pz = z + b * ( ax[ 1 ] + bx[ 1 ] ) / 3;
			if ( Math.hypot( px, pz ) <= radius ) atoms.push( [ px, pz ] );

		}

		// the middle of a ring, one ring in three
		const cx = x + 2 * ( ax[ 0 ] + bx[ 0 ] ) / 3, cz = z + 2 * ( ax[ 1 ] + bx[ 1 ] ) / 3;
		if ( ( ( i - j ) % 3 + 3 ) % 3 === 0 && Math.hypot( cx, cz ) <= radius - 1.2 ) sites.push( [ cx, cz ] );

	}

	// a carbon at the rim joined to only one other is dropped, as a broken sheet would lose it
	const near = ( p, q ) => Math.hypot( p[ 0 ] - q[ 0 ], p[ 1 ] - q[ 1 ] ) < CARBON.bond * 1.1;
	const kept = atoms.filter( ( p ) => atoms.filter( ( q ) => q !== p && near( p, q ) ).length >= 2 );
	const bonds = [];
	for ( let i = 0; i < kept.length; i ++ ) for ( let j = i + 1; j < kept.length; j ++ ) if ( near( kept[ i ], kept[ j ] ) ) bonds.push( [ i, j ] );

	const ball = new IcosahedronGeometry( 1, 3 ), rod = new CylinderGeometry( 1, 1, 1, 10, 1, true );
	const carbon = inkedInstances( ball, kept.length * sheets, { color: P.c2, threshold: 80 } );
	const links = inkedInstances( rod, bonds.length * sheets, { color: P.c2, lineTint: 0.5, threshold: 80 } );
	const lithium = inkedInstances( ball, sites.length * ( sheets - 1 ), { color: P.c4, threshold: 80 } );
	root.add( carbon, links, lithium );

	// lithium fills gaps 0 and 2 first, then 1 and 3, in a scattered order within each
	const order = [];
	for ( let g = 0; g < sheets - 1; g ++ ) for ( let s = 0; s < sites.length; s ++ ) order.push( { g, s, key: ( g % 2 ) + hash( g * 13.7 + s * 1.91 ) * 0.99 } );
	order.sort( ( p, q ) => p.key - q.key );
	const rank = new Int16Array( order.length );
	order.forEach( ( o, i ) => rank[ o.g * sites.length + o.s ] = i );

	const heights = new Float32Array( sheets ), filled = new Float32Array( sheets - 1 ), m = new Matrix4(), q = new Quaternion(), v = new Vector3(), sc = new Vector3(), up = new Vector3( 0, 1, 0 ), d = new Vector3();
	const turns = bonds.map( ( [ i, j ] ) => new Quaternion().setFromUnitVectors( up, d.set( kept[ j ][ 0 ] - kept[ i ][ 0 ], 0, kept[ j ][ 1 ] - kept[ i ][ 1 ] ).normalize() ) );
	const ident = new Quaternion();
	let last = - 1;

	function fill( fraction ) {

		const count = Math.round( fraction * order.length );
		if ( count === last ) return;
		last = count;
		filled.fill( 0 );
		for ( let g = 0; g < sheets - 1; g ++ ) for ( let s = 0; s < sites.length; s ++ ) if ( rank[ g * sites.length + s ] < count ) filled[ g ] ++;
		// each gap opens from its empty to its full spacing as it fills
		heights[ 0 ] = 0;
		for ( let g = 0; g < sheets - 1; g ++ ) heights[ g + 1 ] = heights[ g ] + CARBON.empty + ( CARBON.full - CARBON.empty ) * filled[ g ] / sites.length;
		const mid = heights[ sheets - 1 ] / 2;
		for ( let k = 0; k < sheets; k ++ ) {

			const y = heights[ k ] - mid;
			for ( let i = 0; i < kept.length; i ++ ) carbon.setMatrixAt( k * kept.length + i, m.compose( v.set( kept[ i ][ 0 ], y, kept[ i ][ 1 ] ), ident, sc.setScalar( ATOM.carbon ) ) );
			for ( let b = 0; b < bonds.length; b ++ ) {

				const p = kept[ bonds[ b ][ 0 ] ], r = kept[ bonds[ b ][ 1 ] ];
				links.setMatrixAt( k * bonds.length + b, m.compose( v.set( ( p[ 0 ] + r[ 0 ] ) / 2, y, ( p[ 1 ] + r[ 1 ] ) / 2 ), turns[ b ], sc.set( ATOM.bond, CARBON.bond, ATOM.bond ) ) );

			}

		}

		for ( let g = 0; g < sheets - 1; g ++ ) {

			const y = ( heights[ g ] + heights[ g + 1 ] ) / 2 - mid;
			for ( let s = 0; s < sites.length; s ++ ) {

				const on = rank[ g * sites.length + s ] < count ? ATOM.lithium : 0;
				lithium.setMatrixAt( g * sites.length + s, m.compose( v.set( sites[ s ][ 0 ], y, sites[ s ][ 1 ] ), ident, sc.setScalar( on ) ) );

			}

		}

		for ( const mesh of [ carbon, links, lithium ] ) mesh.updateInk();
		q.identity();

	}

	fill( 1 );
	return { root, fill, radius: Math.hypot( radius + ATOM.carbon, 2 * CARBON.full + ATOM.lithium ) };

}

/**
 * A piece of the layered oxide four slabs thick: in each slab every metal atom sits in a cage of six oxygen atoms, drawn
 * as an eight-faced solid with the oxygen at its corners, sharing edges with its neighbours, and the slabs are stacked
 * so that the lithium sits in cages of oxygen too, between them. The metals are nickel, cobalt and aluminium in the
 * measured proportions, scattered at random.
 *
 * @param {number} radius - Of the piece, Å.
 * @return {{root: Group, fill: function(number):void, radius: number}}
 */
function oxideCrystal( radius ) {

	const P = palette(), root = new Group(), slabs = 4, a = OXIDE.a, ax = [ a, 0 ], bx = [ a / 2, a * Math.sqrt( 3 ) / 2 ], u = [ ( ax[ 0 ] + bx[ 0 ] ) / 3, ( ax[ 1 ] + bx[ 1 ] ) / 3 ];
	const n = Math.ceil( radius / a ) + 3, mid = ( slabs - 1 ) / 2;
	const at = ( i, j, letter ) => [ i * ax[ 0 ] + j * bx[ 0 ] + letter * u[ 0 ], i * ax[ 1 ] + j * bx[ 1 ] + letter * u[ 1 ] ];

	// the cage round a metal atom at the origin: three oxygens below, one letter on, and three above, one letter back
	const corners = [];
	for ( const [ sx, sz ] of [[ 0, 0 ], [ - ax[ 0 ], - ax[ 1 ] ], [ - bx[ 0 ], - bx[ 1 ] ]] ) {

		corners.push( new Vector3( u[ 0 ] + sx, - OXIDE.oxygen, u[ 1 ] + sz ) );
		corners.push( new Vector3( - u[ 0 ] - sx, OXIDE.oxygen, - u[ 1 ] - sz ) );

	}

	const cage = parts.finish( new ConvexGeometry( corners ), 10 );
	const metals = [[], [], []], sites = [];
	for ( let k = 0; k < slabs; k ++ ) {

		const y = ( k - mid ) * OXIDE.slab, letter = ( 2 * k + 2 ) % 3;
		for ( let i = - n; i <= n; i ++ ) for ( let j = - n; j <= n; j ++ ) {

			const [ x, z ] = at( i, j, letter );
			if ( Math.hypot( x, z ) > radius ) continue;
			const r = hash( i * 3.7 + j * 11.3 + k * 5.9 ), kind = r < METALS.nickel ? 0 : r < METALS.nickel + METALS.cobalt ? 1 : 2;
			metals[ kind ].push( [ x, y, z ] );

		}

		if ( k === slabs - 1 ) continue;
		const ly = y + OXIDE.lithium, ll = ( 2 * k ) % 3;
		for ( let i = - n; i <= n; i ++ ) for ( let j = - n; j <= n; j ++ ) {

			const [ x, z ] = at( i, j, ll );
			if ( Math.hypot( x, z ) <= radius - 0.8 ) sites.push( [ x, ly, z, hash( i * 7.1 + j * 2.3 + k * 9.7 ) ] );

		}

	}

	const tones = [ P.c3, '#2F5F96', '#B9C2CC' ], m = new Matrix4(), q = new Quaternion(), v = new Vector3(), one = new Vector3( 1, 1, 1 ), sc = new Vector3();
	metals.forEach( ( list, kind ) => {

		if ( list.length === 0 ) return;
		const mesh = inkedInstances( cage, list.length, { color: tones[ kind ], threshold: 20 } );
		list.forEach( ( p, i ) => mesh.setMatrixAt( i, m.compose( v.set( p[ 0 ], p[ 1 ], p[ 2 ] ), q, one ) ) );
		mesh.updateInk();
		root.add( mesh );

	} );
	const order = sites.map( ( s, i ) => i ).sort( ( p, r ) => sites[ p ][ 3 ] - sites[ r ][ 3 ] ), rank = new Int16Array( sites.length );
	order.forEach( ( s, i ) => rank[ s ] = i );
	const lithium = inkedInstances( new IcosahedronGeometry( 1, 3 ), sites.length, { color: P.c4, threshold: 80 } );
	root.add( lithium );
	let last = - 1;

	function fill( fraction ) {

		const count = Math.round( fraction * sites.length );
		if ( count === last ) return;
		last = count;
		for ( let s = 0; s < sites.length; s ++ ) lithium.setMatrixAt( s, m.compose( v.set( sites[ s ][ 0 ], sites[ s ][ 1 ], sites[ s ][ 2 ] ), q, sc.setScalar( rank[ s ] < count ? ATOM.lithium : 0 ) ) );
		lithium.updateInk();

	}

	fill( 0 );
	return { root, fill, radius: Math.hypot( radius + 1.7, mid * OXIDE.slab + OXIDE.oxygen + 0.3 ) };

}

/**
 * A scale bar of a round length, in the corner of a figure.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left end.
 * @param {number} y
 * @param {number} perUnit - Pixels per unit of the scene.
 * @param {number} unit - Metres per unit of the scene.
 * @param {number} alpha
 * @param {boolean} [centred=false] - Whether `x` is the middle of the bar rather than its left end.
 */
function scaleBar( ctx, x, y, perUnit, unit, alpha, centred = false ) {

	if ( alpha <= 0.01 ) return;
	const P = palette(), target = 90 / perUnit * unit; // metres that would make the bar about 90 px
	const power = Math.pow( 10, Math.floor( Math.log10( target ) ) ), step = target / power < 2 ? 1 : target / power < 5 ? 2 : 5, metres = step * power;
	const px = metres / unit * perUnit, tick = 4;
	if ( centred ) x -= px / 2;
	ctx.save();
	ctx.globalAlpha *= alpha;
	line( ctx, x, y, x + px, y, P.ink, 2 );
	line( ctx, x, y - tick, x, y + tick, P.ink, 2 );
	line( ctx, x + px, y - tick, x + px, y + tick, P.ink, 2 );
	ctx.restore();
	const text = metres >= 1e-6 ? `${ Math.round( metres * 1e6 ) } µm` : `${ Math.round( metres * 1e9 ) } nm`;
	write( ctx, text, x + px / 2, y - labelSize( 13 ) * 0.9, P.text, labelSize( 13 ), 'center', alpha );

}

// --- the lithium moving between the hosts, drawn flat --------------------------------------------

const TOKENS = 48, FLAKES = 8, GRAINS = 6, PER_FLAKE = 6, PER_GRAIN = 8, RESIDENTS = 22;
const GRAPHITE = 0, OXIDE_HOST = 1, MOVING = 2;
// where the layers lie across the drawing, as fractions of its width, in the assumed proportions 10 : 97 : 16 : 75 : 15
const ACROSS = ( () => {

	const L = LAYERS, total = L.copper + L.anode + L.separator + L.cathode + L.aluminium;
	let x = 0;
	const at = ( w ) => [ x / total, ( x += w ) / total ];
	return { copper: at( L.copper ), anode: at( L.anode ), separator: at( L.separator ), cathode: at( L.cathode ), aluminium: at( L.aluminium ) };

} )();

/**
 * The particles in the drawing and the places in them where a lithium ion can sit, laid out again whenever the figure
 * changes size, in pixels. Graphite flakes lie flat on the copper foil with their sheets upright, and lithium enters
 * and leaves them at the ends of the gaps between the sheets; the grains of oxide show their slabs as stripes.
 */
class Hosts {

	constructor() {

		// flakes: centre u, v, tilt; grains: centre u, v, angle of the slabs
		this.flakes = new Float32Array( FLAKES * 3 );
		this.grains = new Float32Array( GRAINS * 3 );
		const A = ACROSS.anode, C = ACROSS.cathode;
		for ( let i = 0; i < FLAKES; i ++ ) {

			const col = i % 2, row = Math.floor( i / 2 );
			this.flakes[ i * 3 ] = A[ 0 ] + ( A[ 1 ] - A[ 0 ] ) * ( 0.27 + 0.47 * col + ( hash( i * 3.3 ) - 0.5 ) * 0.1 );
			this.flakes[ i * 3 + 1 ] = 0.13 + row * 0.245 + ( hash( i * 5.9 ) - 0.5 ) * 0.04;
			this.flakes[ i * 3 + 2 ] = ( hash( i * 7.7 ) - 0.5 ) * 0.35;

		}

		for ( let i = 0; i < GRAINS; i ++ ) {

			const col = i % 2, row = Math.floor( i / 2 );
			this.grains[ i * 3 ] = C[ 0 ] + ( C[ 1 ] - C[ 0 ] ) * ( 0.28 + 0.46 * col + ( hash( i * 4.1 ) - 0.5 ) * 0.06 );
			this.grains[ i * 3 + 1 ] = 0.18 + row * 0.32 + ( col - 0.5 ) * 0.05;
			this.grains[ i * 3 + 2 ] = ( hash( i * 6.7 ) - 0.5 ) * 1.2 + Math.PI / 2;

		}

		// each place: x, y, then the end of its gap where it opens, and a point just outside that end
		this.slots = [ new Float32Array( TOKENS * 6 ), new Float32Array( TOKENS * 6 ) ];
		this.residents = new Float32Array( RESIDENTS * 2 );
		this.box = { x: 0, y: 0, w: 0, h: 0 };
		this.flakeSize = { w: 0, h: 0, gap: 0 };
		this.grainSize = 0;

	}

	/** Works out every place in pixels for a drawing in `box`. */
	layout( box ) {

		Object.assign( this.box, box );
		const X = ( u ) => box.x + box.w * u, Y = ( v ) => box.y + box.h * v;
		const fh = box.h * 0.2, gap = Math.max( 4, Math.min( box.w * ( ACROSS.anode[ 1 ] - ACROSS.anode[ 0 ] ) * 0.055, 8 ) );
		this.flakeSize.w = gap * 3;
		this.flakeSize.h = fh;
		this.flakeSize.gap = gap;
		this.grainSize = Math.min( box.w * ( ACROSS.cathode[ 1 ] - ACROSS.cathode[ 0 ] ) * 0.21, box.h * 0.14 );
		const G = this.slots[ GRAPHITE ], O = this.slots[ OXIDE_HOST ];
		for ( let i = 0; i < FLAKES; i ++ ) {

			const cx = X( this.flakes[ i * 3 ] ), cy = Y( this.flakes[ i * 3 + 1 ] ), t = this.flakes[ i * 3 + 2 ], c = Math.cos( t ), s = Math.sin( t );
			for ( let k = 0; k < PER_FLAKE; k ++ ) {

				// three gaps between four sheets, two places in each; a place leaves by the end of its gap nearer to it
				const g = k % 3, half = k < 3 ? - 1 : 1, lx = ( g - 1 ) * gap, ly = half * fh * 0.2, ey = half * fh * 0.5, oy = half * ( fh * 0.5 + 7 ), o = ( i * PER_FLAKE + k ) * 6;
				G[ o ] = cx + lx * c - ly * s;
				G[ o + 1 ] = cy + lx * s + ly * c;
				G[ o + 2 ] = cx + lx * c - ey * s;
				G[ o + 3 ] = cy + lx * s + ey * c;
				G[ o + 4 ] = cx + lx * c - oy * s;
				G[ o + 5 ] = cy + lx * s + oy * c;

			}

		}

		const r = this.grainSize;
		for ( let i = 0; i < GRAINS; i ++ ) {

			const cx = X( this.grains[ i * 3 ] ), cy = Y( this.grains[ i * 3 + 1 ] ), t = this.grains[ i * 3 + 2 ], c = Math.cos( t ), s = Math.sin( t );
			for ( let k = 0; k < PER_GRAIN; k ++ ) {

				// four gaps between the slabs, across the grain, two places in each, leaving by the nearer edge
				const g = k % 4, side = k < 4 ? - 1 : 1, across = ( g - 1.5 ) * r * 0.36, along = Math.sqrt( Math.max( 0, r * r - across * across ) ), o = ( i * PER_GRAIN + k ) * 6;
				const ly = side * along * 0.45, ey = side * along, oy = side * ( along + 7 );
				O[ o ] = cx + across * c - ly * s;
				O[ o + 1 ] = cy + across * s + ly * c;
				O[ o + 2 ] = cx + across * c - ey * s;
				O[ o + 3 ] = cy + across * s + ey * c;
				O[ o + 4 ] = cx + across * c - oy * s;
				O[ o + 5 ] = cy + across * s + oy * c;

			}

		}

		// lithium ions that belong to the electrolyte and stay there, in the spaces between the particles
		let placed = 0;
		for ( let i = 0; i < 400 && placed < RESIDENTS; i ++ ) {

			const u = ACROSS.anode[ 0 ] + ( ACROSS.cathode[ 1 ] - ACROSS.anode[ 0 ] ) * hash( i * 1.71 + 0.2 ), v = 0.05 + 0.9 * hash( i * 2.93 + 0.7 ), x = X( u ), y = Y( v );
			let clear = true;
			for ( let f = 0; f < FLAKES && clear; f ++ ) if ( Math.abs( x - X( this.flakes[ f * 3 ] ) ) < this.flakeSize.w && Math.abs( y - Y( this.flakes[ f * 3 + 1 ] ) ) < fh * 0.62 ) clear = false;
			for ( let g = 0; g < GRAINS && clear; g ++ ) if ( Math.hypot( x - X( this.grains[ g * 3 ] ), y - Y( this.grains[ g * 3 + 1 ] ) ) < r + 6 ) clear = false;
			if ( ! clear ) continue;
			this.residents[ placed * 2 ] = u;
			this.residents[ placed * 2 + 1 ] = v;
			placed ++;

		}

	}

}

/**
 * Lithium ions that are each in a place in one host or on their way to a place in the other, with an electron going round
 * the outside circuit for every one that moves. Each stands for 1/48 of the lithium that moves in a full discharge.
 */
class Shuttle {

	constructor() {

		this.where = new Uint8Array( TOKENS ); // GRAPHITE, OXIDE_HOST or MOVING
		this.slot = new Int16Array( TOKENS ); // its place in the host it is in, or is going from
		this.to = new Int16Array( TOKENS ); // the place it is going to
		this.toward = new Uint8Array( TOKENS ); // the host it is going to
		this.progress = new Float32Array( TOKENS );
		this.lane = new Float32Array( TOKENS );
		this.taken = [ new Uint8Array( TOKENS ), new Uint8Array( TOKENS ) ];
		this.direction = - 1; // - 1 while it last discharged, 1 while it last charged
		this.reset( 0.7 );

	}

	/** Puts every ion straight into its place for a state of charge. */
	reset( soc ) {

		const inGraphite = Math.round( soc * TOKENS );
		this.taken[ 0 ].fill( 0 );
		this.taken[ 1 ].fill( 0 );
		for ( let i = 0; i < TOKENS; i ++ ) {

			const host = i < inGraphite ? GRAPHITE : OXIDE_HOST, s = this.free( host, i );
			this.where[ i ] = host;
			this.slot[ i ] = s;
			this.taken[ host ][ s ] = 1;

		}

	}

	/** A free place in a host, chosen from a scattered order. */
	free( host, seed ) {

		const start = Math.floor( hash( seed * 7.31 + host * 3.1 ) * TOKENS );
		for ( let k = 0; k < TOKENS; k ++ ) {

			const s = ( start + k * 7 ) % TOKENS;
			if ( ! this.taken[ host ][ s ] ) return s;

		}

		return - 1;

	}

	/** How many ions are in the graphite or on their way to it. */
	headed() {

		let n = 0;
		for ( let i = 0; i < TOKENS; i ++ ) if ( this.where[ i ] === GRAPHITE || ( this.where[ i ] === MOVING && this.toward[ i ] === GRAPHITE ) ) n ++;
		return n;

	}

	/** Sends one ion from a host to the other, if one is there; returns whether it went. */
	send( from, clock ) {

		const host = from === GRAPHITE ? OXIDE_HOST : GRAPHITE;
		const pick = Math.floor( hash( clock * 9.13 ) * TOKENS );
		for ( let k = 0; k < TOKENS; k ++ ) {

			const i = ( pick + k ) % TOKENS;
			if ( this.where[ i ] !== from ) continue;
			const s = this.free( host, clock * 3.7 + i );
			if ( s < 0 ) return false;
			this.taken[ from ][ this.slot[ i ] ] = 0;
			this.taken[ host ][ s ] = 1;
			this.where[ i ] = MOVING;
			this.toward[ i ] = host;
			this.to[ i ] = s;
			this.progress[ i ] = 0;
			this.lane[ i ] = hash( clock * 5.3 + i );
			this.direction = host === OXIDE_HOST ? - 1 : 1;
			return true;

		}

		return false;

	}

	/** Moves the ions on; returns how many are still moving. */
	step( h ) {

		let moving = 0;
		for ( let i = 0; i < TOKENS; i ++ ) {

			if ( this.where[ i ] !== MOVING ) continue;
			this.progress[ i ] += h / 1.6;
			if ( this.progress[ i ] >= 1 ) {

				this.where[ i ] = this.toward[ i ];
				this.slot[ i ] = this.to[ i ];

			} else moving ++;

		}

		return moving;

	}

}

/**
 * Where a moving ion is now, from the place it left through the electrolyte and the separator to the place it is
 * going to, into `out` as [ x, y ].
 *
 * @param {Hosts} hosts
 * @param {Shuttle} go
 * @param {number} i
 * @param {Float32Array} path - Scratch, 16 numbers.
 * @param {Array<number>} out
 * @return {Array<number>}
 */
function along( hosts, go, i, path, out ) {

	const from = go.toward[ i ] === GRAPHITE ? hosts.slots[ OXIDE_HOST ] : hosts.slots[ GRAPHITE ], to = hosts.slots[ go.toward[ i ] ];
	const a = go.slot[ i ] * 6, b = go.to[ i ] * 6, B = hosts.box;
	const left = B.x + B.w * ACROSS.separator[ 0 ], right = B.x + B.w * ACROSS.separator[ 1 ];
	const towardGraphite = go.toward[ i ] === GRAPHITE;
	const y0 = from[ a + 5 ], y1 = to[ b + 5 ], cross = B.y + B.h * ( 0.12 + 0.76 * go.lane[ i ] );
	for ( let k = 0; k < 6; k ++ ) path[ k ] = from[ a + k ];
	path[ 6 ] = towardGraphite ? right : left;
	path[ 7 ] = ( y0 + cross ) / 2;
	path[ 8 ] = towardGraphite ? left : right;
	path[ 9 ] = ( cross + y1 ) / 2;
	path[ 10 ] = to[ b + 4 ];
	path[ 11 ] = to[ b + 5 ];
	path[ 12 ] = to[ b + 2 ];
	path[ 13 ] = to[ b + 3 ];
	path[ 14 ] = to[ b ];
	path[ 15 ] = to[ b + 1 ];
	let total = 0;
	for ( let k = 2; k < 16; k += 2 ) total += Math.hypot( path[ k ] - path[ k - 2 ], path[ k + 1 ] - path[ k - 1 ] );
	let left2 = smoothstep( 0, 1, go.progress[ i ] ) * total;
	for ( let k = 2; k < 16; k += 2 ) {

		const l = Math.hypot( path[ k ] - path[ k - 2 ], path[ k + 1 ] - path[ k - 1 ] );
		if ( left2 <= l || k === 14 ) {

			const t = l > 0 ? Math.min( 1, left2 / l ) : 1;
			out[ 0 ] = path[ k - 2 ] + ( path[ k ] - path[ k - 2 ] ) * t;
			out[ 1 ] = path[ k - 1 ] + ( path[ k + 1 ] - path[ k - 1 ] ) * t;
			return out;

		}

		left2 -= l;

	}

	return out;

}

/**
 * A flake of graphite drawn flat: its sheets as upright lines, with a light fill behind.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} tilt
 * @param {{w: number, h: number, gap: number}} size
 */
function drawFlake( ctx, x, y, tilt, size ) {

	const P = palette();
	ctx.save();
	ctx.translate( x, y );
	ctx.rotate( tilt );
	ctx.beginPath();
	ctx.roundRect( - size.gap * 2, - size.h / 2 - 2, size.gap * 4, size.h + 4, 3 );
	ctx.fillStyle = faded( P.c2, 0.22 );
	ctx.fill();
	for ( let k = 0; k < 4; k ++ ) {

		const lx = ( k - 1.5 ) * size.gap, inset = Math.abs( k - 1.5 ) > 1 ? 3 : 0;
		line( ctx, lx, - size.h / 2 + inset, lx, size.h / 2 - inset, '#1F7F74', 2 );

	}

	ctx.restore();

}

/**
 * A grain of oxide drawn flat: a disc crossed by its slabs.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} angle - Of the slabs.
 * @param {number} r
 */
function drawGrain( ctx, x, y, angle, r ) {

	const P = palette(), c = Math.cos( angle ), s = Math.sin( angle );
	circle( ctx, x, y, r, faded( P.c3, 0.2 ), faded( P.c3, 0.9 ), 1.4 );
	for ( let k = 0; k < 5; k ++ ) {

		const across = ( k - 2 ) * r * 0.36, along = Math.sqrt( Math.max( 0, r * r - across * across ) ) * 0.94;
		line( ctx, x + across * c + along * s, y + across * s - along * c, x + across * c - along * s, y + across * s + along * c, '#2F5F96', 1.8 );

	}

}

// --- the figures ------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'ion-zoom',
		title: 'From the coating to the crystal',
		text: 'Magnified from a slice of the coated foils, whose layer thicknesses are assumed, past one grain of <span class="naz-c2">graphite</span> and one of the <span class="naz-c3">nickel-rich oxide</span>, whose sizes are not published and are assumed too, down to the crystals themselves, the carbon lies in flat sheets with <span class="naz-c4">lithium</span> slipping in between them while the oxide is built of slabs of nickel, cobalt and aluminium in the proportions measured for this cell, each metal held in a cage of six oxygen atoms with lithium again between the slabs, drawn with the usual spacings of these crystals and with all of the oxide’s lithium free to move, which a real cell does not quite allow.',
		controls: [ 'slider', 'slider' ],
		build( container, zoomEl, socEl ) {

			const P = palette(), s = stage( { euler: [ 0.35, - 0.75, 0 ] } ), coat = coating(), keep = keeper( coat.root, coat.centre );
			s.root.add( coat.root );
			const x = stage( { drag: false } ), graphite = graphiteCrystal( 8.6 ), oxide = oxideCrystal( 8.2 ), none = new Quaternion();
			x.root.add( graphite.root, oxide.root );
			const centre = new Vector3(), B = coat.bounds;
			const coatNames = columns( [
				[ 'copper foil', coat.root, B.copper[ 0 ], 30, B.D ],
				[ 'graphite', coat.root, - 40, - 25, B.D - 3, P.c2 ],
				[ 'separator', coat.root, 0, - 34, B.D, SEPARATOR_INK ],
				[ 'nickel-rich oxide', coat.root, 40, 24, B.D - 3, P.c3 ],
				[ 'aluminium foil', coat.root, B.aluminium[ 1 ], - 30, B.D ]
			] );
			const grainNames = columns( [
				[ 'a grain of graphite, its sheets in a stack', coat.root, coat.flake[ 0 ] - 2, coat.flake[ 1 ] + 5, coat.flake[ 2 ], P.c2 ],
				[ 'a grain of oxide, made of tiny crystals', coat.root, coat.grain[ 0 ] + 2, coat.grain[ 1 ] - 3, coat.grain[ 2 ] + 4, P.c3 ]
			] );
			const spot = { x: 0, y: 0, z: 0, visible: false };
			const fig = new Figure( container, {
				aspect: shape( 1.45 ),
				control: s.control,
				label: 'A slice of the coated foils of a lithium-ion cell magnified down to a grain of graphite and a grain of oxide and then to their crystals, with lithium between the layers',
				params: { zoom: 0, soc: shared.soc },
				onParam( f, key, value ) {

					if ( key === 'soc' ) spread( f, value );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, z = f.params.zoom, fs = labelSize( W < 500 ? 13 : 15 );
					const veil = 1 - Math.abs( z - 0.6 ) / 0.05;
					if ( z < 0.6 ) {

						// the slice, drawn closer and closer, towards the two grains either side of the separator
						const t = smoothstep( 0, 0.56, z ), whole = keep( f );
						centre.lerpVectors( coat.centre, coat.focus, smoothstep( 0, 0.7, t ) );
						const half = logLerp( whole, 15.5 / Math.min( 1, W / H ) * 1.05, t );
						s.frame( f, half, centre );
						f.renderScene( s.scene, s.camera );
						coatNames( f, ctx, s.camera, 1 - smoothstep( 0.12, 0.26, z ) );
						grainNames( f, ctx, s.camera, smoothstep( 0.4, 0.52, z ) * ( 1 - smoothstep( 0.54, 0.58, z ) ) );
						scaleBar( ctx, 16, H - 18, H / ( 2 * half ), 1e-6, 1 - smoothstep( 0.54, 0.58, z ) );

					} else {

						// the two crystals, each turned about its own middle, grown from small
						graphite.fill( f.params.soc );
						oxide.fill( 1 - f.params.soc );
						graphite.root.quaternion.copy( s.control.quaternion );
						oxide.root.quaternion.copy( s.control.quaternion );
						const r = Math.max( graphite.radius, oxide.radius ), gap = 3, aspect = W / H, side = aspect >= 1.15;
						graphite.root.position.set( side ? - r - gap / 2 : 0, side ? 0 : r + gap / 2 + 1.5, 0 );
						oxide.root.position.set( side ? r + gap / 2 : 0, side ? 0 : - r - gap / 2 + 1.5, 0 );
						const fit = side ? Math.max( r * 1.3, ( 2 * r + gap / 2 ) * 1.05 / aspect ) : Math.max( ( 2 * r + gap / 2 + 1.5 ) * 1.05 + 3, r * 1.08 / aspect );
						const half = logLerp( fit * 2.6, fit, smoothstep( 0.6, 0.95, z ) );
						x.frame( f, half, null, none );
						f.renderScene( x.scene, x.camera );

						// the names under each crystal and the key along the top
						const a = smoothstep( 0.86, 0.94, z );
						for ( const [ crystal, text, color ] of [[ graphite, 'graphite: sheets of carbon', P.c2 ], [ oxide, 'oxide: slabs of metal and oxygen', P.c3 ]] ) {

							place( f, x.root, x.camera, crystal.root.position.x, crystal.root.position.y - r * 1.02, 0, spot );
							write( ctx, text, spot.x, Math.min( H - fs * 2.4, spot.y + fs * 0.5 ), color, fs, 'center', a );

						}

						const keyY = fs * 1.1;
						let kx = W / 2 - Math.min( W * 0.47, fs * 16.5 );
						const key = [[ 'lithium', P.c4 ], [ 'carbon', P.c2 ], [ 'nickel', P.c3 ], [ 'cobalt', '#2F5F96' ], [ 'aluminium', '#B9C2CC' ]];
						ctx.save();
						ctx.globalAlpha *= a;
						for ( const [ text, color ] of key ) {

							circle( ctx, kx + 5, keyY, 5, color, faded( P.ink, 0.6 ), 1 );
							write( ctx, text, kx + 14, keyY, P.text, fs, 'left' );
							ctx.font = `500 ${ fs }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
							kx += 14 + ctx.measureText( text ).width + fs * 1.1;

						}

						ctx.restore();
						write( ctx, 'oxygen at the corners of each metal’s cage', W / 2, keyY + fs * 1.4, P.muted, labelSize( 12 ), 'center', a );
						scaleBar( ctx, side ? W / 2 : 16, H - 18, H / ( 2 * half ), 1e-10, smoothstep( 0.62, 0.7, z ), side );

					}

					if ( veil > 0 ) {

						ctx.save();
						ctx.globalAlpha = smoothstep( 0, 1, veil );
						ctx.fillStyle = P.paper;
						ctx.fillRect( 0, 0, W, H );
						ctx.restore();

					}

				}
			} );
			fig.slider( zoomEl, 'zoom', { label: 'Magnification', color: P.c3, format: ( t ) => t < 0.3 ? 'the coated foils' : t < 0.6 ? 'two grains' : 'the crystals' } );
			return socSlider( fig, socEl );

		}
	},
	{
		id: 'ion-shuttle',
		title: 'Lithium moves, nothing is used up',
		text: 'Charging pulls <span class="naz-c4">lithium ions</span> out of the <span class="naz-c3">oxide</span>, through the electrolyte that soaks the separator and into the <span class="naz-c2">graphite</span>, while the charger drives as many <span class="naz-c0">electrons</span> round the outside from the aluminium foil to the copper, and discharging lets both run back, so that a full charge of 3,350 milliampere-hours moves 7.5 × 10²² ions weighing 0.87 grams to and fro without using any of them up, whereas the torch’s alkaline cell turns its zinc into zinc oxide as it gives its charge and no charger can turn it back.',
		controls: [ 'slider' ],
		build( container, socEl ) {

			const P = palette(), hosts = new Hosts(), go = new Shuttle(), path = new Float32Array( 16 ), p = [ 0, 0 ], box = { x: 0, y: 0, w: 0, h: 0 }, pane = { width: 0, height: 0 }, wire = new Float32Array( 8 );
			const e = cutAlkaline(), zincText = reading( '{0} g of zinc turned to zinc oxide', 1 ), ofText = `of the ${ reacted( E95_AH ).zinc.toFixed( 1 ) } g it holds`;
			const socText = reading( '{0} % charged', 0 ), ionsText = scaled( 22, 2 ), gramsText = reading( '{0} g of lithium moved', 3 ), coulombText = grouped( '{0} coulombs' );
			let clock = 0, moving = 0, wide = true, worst = 1 - shared.soc, paneX = 0, paneY = 0;
			go.reset( shared.soc );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.32,
				simulated: true,
				resettable: true,
				fixedStep: 1 / 60,
				label: 'The layers of a lithium-ion cell, with lithium ions moving between graphite and oxide through the separator and electrons going round an outside circuit, beside an alkaline cell whose zinc is used up',
				params: { soc: shared.soc },
				settled: () => moving === 0 && go.headed() === Math.round( fig.params.soc * TOKENS ),
				onParam( f, key, value ) {

					if ( key !== 'soc' ) return;
					worst = Math.max( worst, 1 - value );
					spread( f, value );

				},
				reset( f ) {

					worst = 1 - f.params.soc;

				},
				resize( f ) {

					wide = f.width >= 600;
					const W = f.width, H = f.height;
					box.x = wide ? W * 0.04 : W * 0.05;
					box.y = wide ? H * 0.18 : H * 0.12;
					box.w = wide ? W * 0.6 : W * 0.9;
					box.h = wide ? H * 0.44 : H * 0.3;
					hosts.layout( box );

				},
				step( f, h ) {

					clock += h;
					const want = Math.round( f.params.soc * TOKENS ), have = go.headed();
					if ( want !== have && clock * 14 % 1 < 14 * h ) go.send( want > have ? OXIDE_HOST : GRAPHITE, clock );
					moving = go.step( h );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), X = ( u ) => box.x + box.w * u, soc = f.params.soc;

					// the layers, in their assumed proportions, with the electrolyte filling the space between the particles
					ctx.fillStyle = COPPER;
					ctx.fillRect( X( ACROSS.copper[ 0 ] ), box.y, X( ACROSS.copper[ 1 ] ) - X( ACROSS.copper[ 0 ] ), box.h );
					ctx.fillStyle = STEEL;
					ctx.fillRect( X( ACROSS.aluminium[ 0 ] ), box.y, X( ACROSS.aluminium[ 1 ] ) - X( ACROSS.aluminium[ 0 ] ), box.h );
					ctx.fillStyle = faded( P.c4, 0.07 );
					ctx.fillRect( X( ACROSS.anode[ 0 ] ), box.y, X( ACROSS.cathode[ 1 ] ) - X( ACROSS.anode[ 0 ] ), box.h );
					ctx.fillStyle = faded( P.c0, 0.4 );
					ctx.fillRect( X( ACROSS.separator[ 0 ] ), box.y, X( ACROSS.separator[ 1 ] ) - X( ACROSS.separator[ 0 ] ), box.h );
					// the separator's pores
					for ( let i = 0; i < 26; i ++ ) {

						const u = ACROSS.separator[ 0 ] + ( ACROSS.separator[ 1 ] - ACROSS.separator[ 0 ] ) * ( 0.2 + 0.6 * hash( i * 3.9 ) );
						circle( ctx, X( u ), box.y + box.h * ( i + 0.5 ) / 26, 1.6, faded( SEPARATOR_INK, 0.5 ) );

					}

					ctx.strokeStyle = faded( P.ink, 0.6 );
					ctx.lineWidth = 1.2;
					ctx.strokeRect( box.x, box.y, box.w, box.h );
					for ( let i = 0; i < FLAKES; i ++ ) drawFlake( ctx, X( hosts.flakes[ i * 3 ] ), box.y + box.h * hosts.flakes[ i * 3 + 1 ], hosts.flakes[ i * 3 + 2 ], hosts.flakeSize );
					for ( let i = 0; i < GRAINS; i ++ ) drawGrain( ctx, X( hosts.grains[ i * 3 ] ), box.y + box.h * hosts.grains[ i * 3 + 1 ], hosts.grains[ i * 3 + 2 ], hosts.grainSize );

					// the electrolyte's own lithium ions, which stay in it
					for ( let i = 0; i < RESIDENTS; i ++ ) {

						const wob = 1.5 * Math.sin( clock * 2.1 + i * 1.7 );
						circle( ctx, X( hosts.residents[ i * 2 ] ) + wob, box.y + box.h * hosts.residents[ i * 2 + 1 ] + wob * 0.6, 2.4, faded( P.c4, 0.45 ) );

					}

					// the ions in their places and the ones on their way
					for ( let i = 0; i < TOKENS; i ++ ) {

						if ( go.where[ i ] === MOVING ) continue;
						const S = hosts.slots[ go.where[ i ] ], o = go.slot[ i ] * 6;
						circle( ctx, S[ o ], S[ o + 1 ], 3, P.c4, '#7A3456', 1 );

					}

					// the outside circuit over the top, from the copper foil to the aluminium foil
					const top = wide ? H * 0.07 : H * 0.045, lx = X( ACROSS.copper[ 0 ] ) + 4, rx = X( ACROSS.aluminium[ 1 ] ) - 4, mid = ( lx + rx ) / 2;
					wire[ 0 ] = lx;
					wire[ 1 ] = box.y;
					wire[ 2 ] = lx;
					wire[ 3 ] = top;
					wire[ 4 ] = rx;
					wire[ 5 ] = top;
					wire[ 6 ] = rx;
					wire[ 7 ] = box.y;
					ctx.beginPath();
					for ( let k = 0; k < 8; k += 2 ) k === 0 ? ctx.moveTo( wire[ k ], wire[ k + 1 ] ) : ctx.lineTo( wire[ k ], wire[ k + 1 ] );
					ctx.strokeStyle = P.ink;
					ctx.lineWidth = 2.2;
					ctx.stroke();
					const charging = go.direction > 0, glow = Math.min( 1, moving / 6 );
					if ( charging ) {

						ctx.beginPath();
						ctx.roundRect( mid - fs * 2.6, top - fs * 0.8, fs * 5.2, fs * 1.6, 4 );
						ctx.fillStyle = P.paper;
						ctx.fill();
						ctx.strokeStyle = glow > 0.05 ? P.c5 : P.ink;
						ctx.lineWidth = 1.6;
						ctx.stroke();
						write( ctx, 'charger', mid, top, glow > 0.05 ? P.c5 : P.text, fs );
						write( ctx, 'the charger pushes electrons from aluminium to copper', mid, top + fs * 1.5, faded( P.ink, 0.75 ), labelSize( 12 ) );

					} else {

						lamp( ctx, mid, top, fs * 0.6, glow, P.c0 );
						write( ctx, 'electrons run through the load from copper to aluminium', mid, top + fs * 1.5, faded( P.ink, 0.75 ), labelSize( 12 ) );

					}

					// an electron goes round the outside for every ion that crosses inside
					const span = ( top - box.y ) * - 2 + ( rx - lx );
					for ( let i = 0; i < TOKENS; i ++ ) {

						if ( go.where[ i ] !== MOVING ) continue;
						// discharging, electrons leave the graphite by the copper foil; charging, the charger pushes them the other way
						let d = smoothstep( 0, 1, go.progress[ i ] ) * span;
						if ( go.toward[ i ] === GRAPHITE ) d = span - d;
						const up = box.y - top;
						let ex, ey;
						if ( d < up ) {

							ex = lx;
							ey = box.y - d;

						} else if ( d < up + rx - lx ) {

							ex = lx + d - up;
							ey = top;

						} else {

							ex = rx;
							ey = top + d - up - ( rx - lx );

						}

						circle( ctx, ex, ey, 3.4, P.c0, '#7A5E00', 1.1 );
						along( hosts, go, i, path, p );
						circle( ctx, p[ 0 ], p[ 1 ], 3.6, P.c4, '#7A3456', 1.2 );

					}


					// names along the foot of the layers
					const foot = box.y + box.h + fs * 0.95;
					write( ctx, 'copper', X( ( ACROSS.copper[ 0 ] + ACROSS.copper[ 1 ] ) / 2 ) + ( wide ? 0 : 8 ), foot, P.text, fs );
					write( ctx, 'graphite', X( ( ACROSS.anode[ 0 ] + ACROSS.anode[ 1 ] ) / 2 ), foot, P.c2, fs );
					write( ctx, 'separator', X( ( ACROSS.separator[ 0 ] + ACROSS.separator[ 1 ] ) / 2 ), foot + fs * 1.3, SEPARATOR_INK, fs );
					write( ctx, 'oxide', X( ( ACROSS.cathode[ 0 ] + ACROSS.cathode[ 1 ] ) / 2 ), foot, P.c3, fs );
					write( ctx, wide ? 'aluminium' : 'Al', X( ( ACROSS.aluminium[ 0 ] + ACROSS.aluminium[ 1 ] ) / 2 ) - ( wide ? 0 : 4 ), foot, P.text, fs );
					write( ctx, 'not to scale: one dot stands for 1.6 × 10²¹ ions', box.x + 14, box.y - fs * 0.6, P.muted, labelSize( 12 ), 'left' );

					// the reactions at each side, in the direction they are going
					const eq = foot + fs * 2.8;
					write( ctx, charging ? 'at the graphite   C₆ + Li⁺ + e⁻ → LiC₆' : 'at the graphite   LiC₆ → C₆ + Li⁺ + e⁻', box.x + box.w / 2, eq, P.c2, fs );
					write( ctx, charging ? 'at the oxide   LiMO₂ → Li₁₋ₓMO₂ + x Li⁺ + x e⁻' : 'at the oxide   Li₁₋ₓMO₂ + x Li⁺ + x e⁻ → LiMO₂', box.x + box.w / 2, eq + fs * 1.4, P.c3, fs );

					// what has moved since the cell was full
					const moved = 1 - soc, rows = eq + fs * 3.1, col = wide ? box.x + box.w / 2 : W / 2;
					write( ctx, socText( soc * 100 ), col, rows, P.c4, labelSize( wide ? 18 : 15 ) );
					write( ctx, `${ ionsText( moved * FULL.ions ) } of ${ ionsText( FULL.ions ) } ions moved`, col, rows + fs * 1.5, P.text, fs );
					write( ctx, `${ gramsText( moved * FULL.grams ) }, ${ coulombText( moved * FULL.coulombs ) }`, col, rows + fs * 2.8, P.text, fs );

					// the torch's alkaline cell beside it, with the zinc it has used up
					pane.width = wide ? W * 0.28 : W * 0.34;
					pane.height = wide ? H * 0.52 : H * 0.31;
					paneX = wide ? W * 0.7 : W * 0.04;
					paneY = wide ? H * 0.12 : H * 0.665;
					e.cell.use( worst );
					e.s.frame( pane, Math.max( E95.height * 0.56, 21 * pane.height / pane.width ), null );
					e.section.update();
					f.renderScene( e.s.scene, e.s.camera, paneX, paneY, pane.width, pane.height );
					const tx = wide ? paneX + pane.width / 2 : paneX + pane.width + W * 0.03, align = wide ? 'center' : 'left', ty = wide ? paneY + pane.height + fs * 1.0 : paneY + fs;
					const zinc = reacted( worst * E95_AH ).zinc;
					write( ctx, 'the torch’s alkaline D cell', tx, ty, P.text, fs, align );
					write( ctx, zincText( zinc ), tx, ty + fs * 1.5, P.c2, labelSize( 13 ), align );
					write( ctx, ofText, tx, ty + fs * 2.7, P.muted, labelSize( 13 ), align );
					const regret = smoothstep( 0.01, 0.04, worst - ( 1 - soc ) );
					write( ctx, 'a charger cannot turn it back', tx, ty + fs * 4.1, P.c5, labelSize( 13 ), align, regret );
					write( ctx, 'press reset for a fresh one', tx, ty + fs * 5.3, P.muted, labelSize( 12 ), align, regret );

				}
			} );
			return socSlider( fig, socEl );

		}
	},
	{
		id: 'ion-height',
		title: 'The voltage is a difference in height',
		text: 'A lithium ion sits lower in the <span class="naz-c3">oxide</span> than in the <span class="naz-c2">graphite</span>, and the drop between the two hosts, counted in volts, is the <span class="naz-c5">voltage</span> the cell shows at rest, which falls from 4.17 volts when the graphite is full to about 2.5 volts when it is empty because the drop shrinks as one host empties and the other fills, drawn from the maker’s slowest discharge with its small loss inside the cell added back since no curve taken at rest is published, and since only the difference is known for this cell the oxide is drawn as the floor, while the faint curve of the torch’s alkaline cell under its load starts far lower and sags towards its end.',
		controls: [ 'slider' ],
		build( container, socEl ) {

			const P = palette(), plot = { x: 0, y: 0, w: 0, h: 0 }, art = { x: 0, y: 0, w: 0, h: 0 }, BALLS = 20;
			const voltText = reading( '{0} V', 2 ), socText = reading( '{0} % charged', 0 ), energyText = reading( '{0} electronvolts of energy', 2 );
			const lithiumCurve = new Float32Array( 202 ), alkalineCurve = new Float32Array( LIGHTING[ 1 ].hours.length * 2 );
			let wide = true, shown = Math.round( shared.soc * BALLS );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.68 : 1.7,
				simulated: true,
				fixedStep: 1 / 60,
				label: 'The voltage of a lithium-ion cell at rest drawn as the height of the graphite above the oxide, beside its curve against state of charge and the curve of an alkaline cell',
				params: { soc: shared.soc },
				settled: ( f ) => Math.abs( shown - f.params.soc * BALLS ) < 0.5 && Math.abs( shown - Math.round( shown ) ) < 1e-3,
				onParam( f, key, value ) {

					if ( key === 'soc' ) spread( f, value );

				},
				resize( f ) {

					wide = f.width >= 600;
					const W = f.width, H = f.height;
					art.x = wide ? W * 0.05 : W * 0.06;
					art.w = wide ? W * 0.36 : W * 0.88;
					art.y = wide ? H * 0.1 : H * 0.07;
					art.h = wide ? H * 0.74 : H * 0.36;
					plot.x = wide ? W * 0.53 : W * 0.15;
					plot.w = wide ? W * 0.43 : W * 0.78;
					plot.y = wide ? art.y : H * 0.56;
					plot.h = wide ? art.h : H * 0.33;

				},
				step( f, h ) {

					// the balls in the trays catch up with the state of charge one at a time
					const target = Math.round( f.params.soc * BALLS );
					if ( shown < target ) shown = Math.min( target, shown + h * 6 );
					else if ( shown > target ) shown = Math.max( target, shown - h * 6 );

				},
				draw( f, ctx ) {

					const fs = labelSize( wide ? 15 : 13 ), soc = f.params.soc, volts = rest( soc ), V = 4.6;
					const Ya = ( v ) => art.y + art.h * ( 1 - v / V ), Yp = ( v ) => plot.y + plot.h * ( 1 - v / V ), Xp = ( s ) => plot.x + plot.w * s;

					// the plot: the cell's voltage at rest against how charged it is, with the alkaline cell faint behind
					const grid = faded( P.ink, 0.1 ), ink = faded( P.ink, 0.45 ), small = labelSize( 12 );
					for ( let v = 0; v <= 4; v ++ ) {

						line( ctx, plot.x, Yp( v ), plot.x + plot.w, Yp( v ), grid, 1 );
						write( ctx, String( v ), plot.x - 6, Yp( v ), P.muted, small, 'right' );

					}

					for ( let k = 0; k <= 4; k ++ ) write( ctx, `${ k * 25 }`, Xp( k / 4 ), plot.y + plot.h + small * 1.1, P.muted, small );
					line( ctx, plot.x, plot.y + plot.h, plot.x + plot.w, plot.y + plot.h, ink, 1.2 );
					line( ctx, plot.x, plot.y, plot.x, plot.y + plot.h, ink, 1.2 );
					write( ctx, 'state of charge, %', plot.x + plot.w, plot.y + plot.h + small * 2.5, P.text, small, 'right' );
					write( ctx, 'volts', plot.x, plot.y - small * 0.9, P.text, small, 'left' );
					// the maker's limits, faintly
					line( ctx, plot.x, Yp( 4.2 ), plot.x + plot.w, Yp( 4.2 ), faded( P.ink, 0.3 ), 1, DASH );
					write( ctx, 'charged to 4.20 V', plot.x + 4, Yp( 4.2 ) - small * 0.75, P.muted, small, 'left' );
					line( ctx, plot.x, Yp( 2.5 ), plot.x + plot.w, Yp( 2.5 ), faded( P.ink, 0.3 ), 1, DASH );
					write( ctx, 'stopped at 2.50 V', plot.x + plot.w - 4, Yp( 2.5 ) + small * 0.85, P.muted, small, 'right' );
					// the alkaline cell on its 2.2 Ω test, against the share of its run still to come
					const L = LIGHTING[ 1 ], end = L.hours[ L.hours.length - 1 ];
					for ( let i = 0; i < L.hours.length; i ++ ) {

						alkalineCurve[ i * 2 ] = Xp( 1 - L.hours[ i ] / end );
						alkalineCurve[ i * 2 + 1 ] = Yp( L.volts[ i ] );

					}

					stroke( ctx, alkalineCurve, faded( P.ink, 0.35 ), 2 );
					write( ctx, wide ? 'alkaline D cell, on a 2.2 Ω load' : 'alkaline D cell, loaded', Xp( 0.52 ), Yp( 1.12 ) - small * 1.3, P.muted, small );
					for ( let i = 0; i <= 100; i ++ ) {

						lithiumCurve[ i * 2 ] = Xp( i / 100 );
						lithiumCurve[ i * 2 + 1 ] = Yp( rest( i / 100 ) );

					}

					stroke( ctx, lithiumCurve, P.c5, 2.8 );
					line( ctx, Xp( soc ), Yp( volts ), Xp( soc ), plot.y + plot.h, faded( P.c5, 0.5 ), 1.2, DASH );
					circle( ctx, Xp( soc ), Yp( volts ), 5.5, P.c5, P.paper, 2 );
					write( ctx, 'lithium-ion cell, at rest', Xp( 0.97 ), Yp( 3.55 ) + small * 1.6, P.c5, small, 'right' );

					// the two hosts: the oxide on the floor, the graphite raised by the voltage, and a ball for every twentieth of the lithium
					const floor = Ya( 0 ), high = Ya( volts ), tray = Math.min( art.w * 0.4, 170 ), r = Math.min( tray / 22.5, 7 );
					const gx = art.x + art.w * 0.04, ox = art.x + art.w * 0.96 - tray;
					// the oxide's tray on the floor and the graphite's on a column whose height is the voltage
					ctx.fillStyle = faded( P.c3, 0.18 );
					ctx.fillRect( ox, floor - r * 4.6, tray, r * 4.6 );
					ctx.strokeStyle = P.c3;
					ctx.lineWidth = 2;
					ctx.strokeRect( ox, floor - r * 4.6, tray, r * 4.6 );
					ctx.fillStyle = faded( P.c2, 0.18 );
					ctx.fillRect( gx, high - r * 4.6, tray, r * 4.6 );
					ctx.strokeStyle = P.c2;
					ctx.strokeRect( gx, high - r * 4.6, tray, r * 4.6 );
					ctx.fillStyle = faded( P.ink, 0.08 );
					ctx.fillRect( gx + tray * 0.3, high, tray * 0.4, floor - high );
					line( ctx, art.x, floor, art.x + art.w, floor, P.ink, 1.6 );
					write( ctx, 'graphite', gx + tray / 2, high - r * 4.6 - fs * 0.8, P.c2, fs );
					write( ctx, 'oxide', ox + tray / 2, floor - r * 4.6 - fs * 0.8, P.c3, fs );
					const full = Math.floor( shown ), part = shown - full;
					const ball = ( k, x0, y0, a ) => circle( ctx, x0 + r * 1.1 + ( k % 10 ) * r * 2.05, y0 - r * 1.15 - Math.floor( k / 10 ) * r * 2.1, r, faded( P.c4, a ), '#7A3456', 1 );
					for ( let k = 0; k < full; k ++ ) ball( k, gx + tray * 0.02, high, 1 );
					for ( let k = 0; k < BALLS - Math.ceil( shown ); k ++ ) ball( k, ox + tray * 0.02, floor, 1 );
					if ( part > 1e-3 ) {

						// the one on its way down or up, along the path through the electrolyte
						const t = smoothstep( 0, 1, 1 - part ), x0 = gx + tray, y0 = high - r * 2, x1 = ox, y1 = floor - r * 2;
						const bx = x0 + ( x1 - x0 ) * t, by = y0 + ( y1 - y0 ) * t * t * ( 3 - 2 * t );
						circle( ctx, bx, by, r, P.c4, '#7A3456', 1 );

					}

					// the drop between them is the voltage
					const dx = art.x + art.w * 0.5;
					ctx.save();
					ctx.setLineDash( DASH );
					line( ctx, gx + tray, high, wide ? plot.x : art.x + art.w, high, faded( P.c5, 0.45 ), 1.2 );
					ctx.restore();
					line( ctx, dx, high + 2, dx, floor - 2, P.c5, 2.4 );
					line( ctx, dx - 6, high + 2, dx + 6, high + 2, P.c5, 2.4 );
					line( ctx, dx - 6, floor - 2, dx + 6, floor - 2, P.c5, 2.4 );
					const ty = Math.min( ( high + floor ) / 2, floor - r * 4.6 - fs * 3.4 ); // clear of the oxide's name
					write( ctx, voltText( volts ), dx + 10, ty, P.c5, labelSize( wide ? 20 : 17 ), 'left' );
					write( ctx, socText( soc * 100 ), dx + 10, ty + fs * 1.5, P.c4, fs, 'left' );
					write( ctx, 'each ion that falls gives up', art.x + art.w / 2, floor + fs * 1.2, P.text, fs );
					write( ctx, energyText( volts ), art.x + art.w / 2, floor + fs * 2.5, P.text, fs );

				}
			} );
			return socSlider( fig, socEl );

		}
	}
];

const DASH = [ 5, 5 ];

/**
 * Strokes a line through points given as [ x0, y0, x1, y1, ... ].
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Float32Array} points
 * @param {string} color
 * @param {number} width
 */
function stroke( ctx, points, color, width ) {

	ctx.beginPath();
	for ( let k = 0; k < points.length; k += 2 ) k === 0 ? ctx.moveTo( points[ k ], points[ k + 1 ] ) : ctx.lineTo( points[ k ], points[ k + 1 ] );
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.stroke();

}

/**
 * The torch's alkaline cell, cut open lengthwise on a fixed stage of its own, for the side of the figure.
 *
 * @return {{s: Object, cell: Object, section: Section}}
 */
function cutAlkaline() {

	const s = stage( { euler: [ 0.12, - 0.3, 0 ], drag: false } ), cell = cellModel(), section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 0 } );
	cell.root.position.y = - E95.height / 2;
	s.root.add( cell.root );
	cell.cut( section );
	return { s, cell, section };

}
