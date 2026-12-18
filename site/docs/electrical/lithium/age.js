// Wearing out and failing: how the cell loses capacity over hundreds of cycles, what the safety parts in its cap do when
// something goes wrong, how lithium plates out as metal when the cell is charged cold, and the chain of steps that turns
// a fault into a fire. Every number comes from the cell's fact sheet; where the sheet has none the figure says so.
import { Shape, Vector3 } from 'naz.js';
import { Figure, Section, circle, faded, labelSize, line, mix, palette, parts, recolor, reading, seededRandom, smoothstep, write, circuit as draw2d, arrow, feather, place } from 'naz.js/explain';
import { stage, part, STEEL, callout } from '../../common.js';

const TAU = Math.PI * 2;
const SOLID = [], DASH = [ 6, 5 ];

// --- the maker's ageing curves ---------------------------------------------------------------

/**
 * Capacity against cycles from the maker's cycle-life chart (CC-CV 0.5 C to 4.20 V, 65 mA cut, 1 C to 2.50 V, 25 °C),
 * measured from the chart with an error of about 15 mAh.
 */
export const FADE = {
	cycles: [ 0, 25, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500 ],
	mah: [ 3290, 3178, 3112, 2990, 2862, 2743, 2651, 2559, 2474, 2388, 2322, 2257 ]
};

/** The maker's other sheet, a much flatter curve under nominally the same test, read by eye with an error of about 40 mAh. */
export const FADE_OTHER = { cycles: [ 0, 100, 200, 500 ], mah: [ 3250, 3160, 3090, 2870 ] };

/**
 * Reads a table at a point, joining its values with straight lines and holding the end values beyond it.
 *
 * @param {ArrayLike<number>} xs - Rising.
 * @param {ArrayLike<number>} ys
 * @param {number} x
 * @return {number}
 */
function lookup( xs, ys, x ) {

	const n = xs.length;
	if ( x <= xs[ 0 ] ) return ys[ 0 ];
	for ( let i = 1; i < n; i ++ ) if ( x <= xs[ i ] ) return ys[ i - 1 ] + ( ys[ i ] - ys[ i - 1 ] ) * ( x - xs[ i - 1 ] ) / ( xs[ i ] - xs[ i - 1 ] );
	return ys[ n - 1 ];

}

/** Capacity after `n` cycles on the maker's test, mAh. */
export const capacityAfter = ( n ) => lookup( FADE.cycles, FADE.mah, n );

/** Stored energy at full charge, kJ: 11.9 Wh delivered at 0.2 C, times 3600 s. */
const STORED = 11.9 * 3.6, STORED_FULL = `${ STORED.toFixed( 0 ) } kJ stored when full`, STORED_CELL = `${ STORED.toFixed( 0 ) } kJ stored in a full cell`;

// --- the layers of one turn, seen through a microscope ---------------------------------------

/**
 * One turn of the winding across its thickness, in micrometres from the middle of the copper foil: the split of the
 * measured 0.41 mm pitch into foils, coatings and separator is not published and these are the sheet's assumed values.
 */
const LAYER = { cu: 5, anode: 102, separator: 118, cathode: 193, al: 200.5, hrl: 1.6, depth: 220 };

/**
 * Grains of graphite and of the cathode oxide laid out in the coatings, each as a path in micrometres, with the places
 * where lithium sits in each. Grain sizes are not published for this cell: they are drawn only to show the idea.
 *
 * @param {number} seed
 * @return {Object}
 */
function makeGrains( seed ) {

	const rand = seededRandom( seed ), graphite = [], oxide = [];

	// graphite flakes lie with their flat faces along the foil, so their long axes run up the picture
	const tries = 4000;
	for ( let k = 0; k < tries && graphite.length < 60; k ++ ) {

		const a = 11 + rand() * 6, b = 5.5 + rand() * 3, x = LAYER.cu + 2 + b + rand() * ( LAYER.anode - LAYER.cu - LAYER.hrl - 4 - 2 * b ), y = rand() * LAYER.depth;
		const tilt = ( rand() - 0.5 ) * 0.6;
		let free = true;
		for ( const g of graphite ) if ( Math.hypot( ( g.x - x ) / ( g.b + b + 1.2 ), ( g.y - y ) / ( g.a + a + 1.2 ) ) < 1 ) {

			free = false;
			break;

		}

		if ( ! free ) continue;
		graphite.push( { x, y, a, b, tilt, n0: rand(), n1: rand() } );

	}

	for ( let k = 0; k < tries && oxide.length < 90; k ++ ) {

		const r = 4.6 + rand() * 2.6, x = LAYER.separator + 1.5 + r + rand() * ( LAYER.cathode - LAYER.separator - 3 - 2 * r ), y = rand() * LAYER.depth;
		let free = true;
		for ( const g of oxide ) if ( Math.hypot( g.x - x, g.y - y ) < g.r + r + 0.8 ) {

			free = false;
			break;

		}

		if ( ! free ) continue;
		oxide.push( { x, y, r, seed: rand() } );

	}

	// each flake as a closed outline, its graphene planes as strokes, and the edge points where film grows
	for ( const g of graphite ) {

		const c = Math.cos( g.tilt ), s = Math.sin( g.tilt ), path = new Path2D(), planes = new Path2D(), edge = [];
		for ( let i = 0; i < 40; i ++ ) {

			const t = i / 40 * TAU, bump = 1 + 0.07 * Math.sin( 3 * t + g.n0 * 6 ) + 0.05 * Math.sin( 5 * t + g.n1 * 6 );
			const sq = Math.sign( Math.cos( t ) ) * Math.pow( Math.abs( Math.cos( t ) ), 0.8 ), sn = Math.sign( Math.sin( t ) ) * Math.pow( Math.abs( Math.sin( t ) ), 0.8 );
			const u = g.b * sq * bump, v = g.a * sn * bump, x = g.x + u * c - v * s, y = g.y + u * s + v * c;
			i === 0 ? path.moveTo( x, y ) : path.lineTo( x, y );
			// the outward direction, for film and for lithium caught in it
			const nx = Math.cos( t ) / g.b, ny = Math.sin( t ) / g.a, nl = Math.hypot( nx, ny );
			edge.push( x, y, ( nx * c - ny * s ) / nl, ( nx * s + ny * c ) / nl );

		}

		path.closePath();
		for ( let u = - g.b + 1.4; u < g.b - 0.8; u += 1.5 ) {

			const half = g.a * Math.sqrt( Math.max( 0, 1 - ( u / g.b ) * ( u / g.b ) ) ) * 0.84;
			if ( half < 1 ) continue;
			planes.moveTo( g.x + u * c + half * s, g.y + u * s - half * c );
			planes.lineTo( g.x + u * c - half * s, g.y + u * s + half * c );

		}

		g.path = path;
		g.planes = planes;
		g.edge = edge;

	}

	// each oxide grain is a ball of smaller crystals
	for ( const g of oxide ) {

		const r2 = seededRandom( Math.floor( g.seed * 1e6 ) ), path = new Path2D(), inner = new Path2D();
		path.arc( g.x, g.y, g.r, 0, TAU );
		for ( let i = 0; i < 9; i ++ ) {

			const a = r2() * TAU, d = Math.sqrt( r2() ) * g.r * 0.62, rr = 1.2 + r2() * 1.1;
			inner.moveTo( g.x + d * Math.cos( a ) + rr, g.y + d * Math.sin( a ) );
			inner.arc( g.x + d * Math.cos( a ), g.y + d * Math.sin( a ), rr, 0, TAU );

		}

		g.path = path;
		g.inner = inner;

	}

	// pores through the separator
	const pores = new Path2D(), r3 = seededRandom( seed + 7 );
	for ( let y = 1; y < LAYER.depth; y += 2.2 ) for ( let x = LAYER.anode + 1.2; x < LAYER.separator - 1; x += 2.6 ) {

		const px = x + ( r3() - 0.5 ) * 1.2, py = y + ( r3() - 0.5 ) * 1.4, w = 0.5 + r3() * 0.5, h = 0.3 + r3() * 0.4;
		pores.moveTo( px + w, py );
		pores.ellipse( px, py, w, h, 0, 0, TAU );

	}

	return { graphite, oxide, pores };

}

/**
 * Where a box of micrometres lands on the figure: `x0`, `y0` the micrometre at the box's top-left and `k` pixels per micrometre.
 *
 * @typedef {{x: number, y: number, w: number, h: number, x0: number, y0: number, k: number}} Lens
 */

/**
 * Paints the layers of one turn inside a box of the figure: copper foil, graphite with its film, the heat-resistance
 * layer, the separator, the oxide and the aluminium foil.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Lens} lens
 * @param {Object} grains - From `makeGrains`.
 * @param {Object} look - `film` (µm drawn), `filmAlpha`, `pores` (0 to 1, how open the separator's pores are), `shrink`
 *     (µm the separator has pulled back), `warm` (0 to 1, how hot the picture is tinted).
 */
function paintLayers( ctx, lens, grains, look ) {

	const P = palette(), k = lens.k;
	ctx.save();
	ctx.beginPath();
	ctx.rect( lens.x, lens.y, lens.w, lens.h );
	ctx.clip();
	ctx.translate( lens.x - lens.x0 * k, lens.y - lens.y0 * k );
	ctx.scale( k, k );
	const top = lens.y0, bottom = lens.y0 + lens.h / k;

	// electrolyte everywhere, warmed when the cell heats
	ctx.fillStyle = look.warm > 0 ? mix( '#EEF1F3', '#F2C9A8', look.warm ) : '#EEF1F3';
	ctx.fillRect( lens.x0, top, lens.w / k, bottom - top );

	// the foils
	ctx.fillStyle = '#D9A27A';
	ctx.fillRect( lens.x0 - 10, top, LAYER.cu - lens.x0 + 10, bottom - top );
	ctx.fillStyle = '#CFD3D7';
	ctx.fillRect( LAYER.cathode, top, 20, bottom - top );

	// the separator, its pores closing as it melts, pulled back from the electrodes as it shrinks
	const sx0 = LAYER.anode + look.shrink, sx1 = LAYER.separator - look.shrink;
	if ( sx1 > sx0 ) {

		ctx.fillStyle = '#F6F1DF';
		ctx.fillRect( sx0, top, sx1 - sx0, bottom - top );
		if ( look.pores > 0.02 ) {

			ctx.globalAlpha = look.pores;
			ctx.fillStyle = '#FFFFFF';
			ctx.fill( grains.pores );
			ctx.globalAlpha = 1;

		}

		ctx.strokeStyle = '#C9BF9C';
		ctx.lineWidth = 0.35;
		ctx.beginPath();
		ctx.moveTo( sx0, top );
		ctx.lineTo( sx0, bottom );
		ctx.moveTo( sx1, top );
		ctx.lineTo( sx1, bottom );
		ctx.stroke();

	}

	// the heat-resistance layer on the face of the graphite coating
	ctx.fillStyle = '#E4DDCB';
	ctx.fillRect( LAYER.anode - LAYER.hrl, top, LAYER.hrl, bottom - top );
	ctx.strokeStyle = '#B9AE8E';
	ctx.lineWidth = 0.3;
	ctx.beginPath();
	ctx.moveTo( LAYER.anode - LAYER.hrl, top );
	ctx.lineTo( LAYER.anode - LAYER.hrl, bottom );
	ctx.stroke();

	// graphite flakes: film first, as a wide stroke round each, then the flake and its planes
	const g = grains.graphite;
	if ( look.film > 0 && look.filmAlpha > 0 ) {

		ctx.globalAlpha = look.filmAlpha;
		ctx.strokeStyle = faded( P.c4, 0.65 );
		ctx.lineWidth = 2 * look.film;
		ctx.lineJoin = 'round';
		for ( let i = 0; i < g.length; i ++ ) if ( g[ i ].y + g[ i ].a > top && g[ i ].y - g[ i ].a < bottom ) ctx.stroke( g[ i ].path );
		ctx.globalAlpha = 1;

	}

	for ( let i = 0; i < g.length; i ++ ) {

		if ( g[ i ].y + g[ i ].a < top || g[ i ].y - g[ i ].a > bottom ) continue;
		ctx.fillStyle = '#5F6266';
		ctx.fill( g[ i ].path );
		ctx.strokeStyle = '#8D9196';
		ctx.lineWidth = 0.35;
		ctx.stroke( g[ i ].planes );
		ctx.strokeStyle = '#3A3C3F';
		ctx.lineWidth = 0.4;
		ctx.stroke( g[ i ].path );

	}

	// oxide grains
	const o = grains.oxide;
	for ( let i = 0; i < o.length; i ++ ) {

		if ( o[ i ].y + o[ i ].r < top || o[ i ].y - o[ i ].r > bottom ) continue;
		ctx.fillStyle = '#A9B1BB';
		ctx.fill( o[ i ].path );
		ctx.strokeStyle = '#7F8893';
		ctx.lineWidth = 0.3;
		ctx.stroke( o[ i ].inner );
		ctx.strokeStyle = '#59616B';
		ctx.lineWidth = 0.4;
		ctx.stroke( o[ i ].path );

	}

	ctx.restore();

}

/** Figure pixels of a point given in micrometres. */
const lensX = ( lens, x ) => lens.x + ( x - lens.x0 ) * lens.k;
const lensY = ( lens, y ) => lens.y + ( y - lens.y0 ) * lens.k;

/**
 * Sets a lens so that a span of micrometres across fills a box.
 *
 * @param {Lens} lens
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} from - Micrometre at the left edge.
 * @param {number} to - Micrometre at the right edge.
 * @param {number} middle - Micrometre held in the middle of the box, up and down.
 */
function aim( lens, x, y, w, h, from, to, middle ) {

	lens.x = x;
	lens.y = y;
	lens.w = w;
	lens.h = h;
	lens.k = w / ( to - from );
	lens.x0 = from;
	lens.y0 = middle - h / lens.k / 2;

}

/**
 * The frame of a plot: a box with ticks and numbers along the bottom and the left, and the names of its axes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {Array<number>} xs - Ticks along the bottom, as fractions of the width.
 * @param {Array<string>} xText
 * @param {Array<number>} ys - Ticks up the side, as fractions of the height.
 * @param {Array<string>} yText
 * @param {string} xName
 * @param {string} yName
 * @param {number} size - Of the text, px.
 */
function axes( ctx, box, xs, xText, ys, yText, xName, yName, size ) {

	const P = palette(), grid = faded( P.ink, 0.1 ), ink = faded( P.ink, 0.45 ), small = Math.round( size * 0.87 );
	for ( let i = 0; i < xs.length; i ++ ) {

		const x = box.x + box.w * xs[ i ];
		line( ctx, x, box.y, x, box.y + box.h, grid, 1 );
		if ( xText[ i ] ) write( ctx, xText[ i ], x, box.y + box.h + small * 0.95, P.muted, small );

	}

	for ( let i = 0; i < ys.length; i ++ ) {

		const y = box.y + box.h * ( 1 - ys[ i ] );
		line( ctx, box.x, y, box.x + box.w, y, grid, 1 );
		if ( yText[ i ] ) write( ctx, yText[ i ], box.x - 5, y, P.muted, small, 'right' );

	}

	line( ctx, box.x, box.y + box.h, box.x + box.w, box.y + box.h, ink, 1.2 );
	line( ctx, box.x, box.y, box.x, box.y + box.h, ink, 1.2 );
	write( ctx, xName, box.x + box.w, box.y + box.h + small * 2.25, P.text, small, 'right' );
	write( ctx, yName, box.x, box.y - size * 0.85, P.text, size, 'left' );

}

/**
 * Point along a polyline of x, y pairs at a fraction of its length.
 *
 * @param {Float32Array} pts
 * @param {Float32Array} cum - Running length at each point, the last being the whole length.
 * @param {number} u - 0 to 1.
 * @param {{x: number, y: number}} out
 */
function along( pts, cum, u, out ) {

	const n = cum.length, target = Math.min( 1, Math.max( 0, u ) ) * cum[ n - 1 ];
	let i = 1;
	while ( i < n - 1 && cum[ i ] < target ) i ++;
	const span = cum[ i ] - cum[ i - 1 ] || 1, f = Math.min( 1, Math.max( 0, ( target - cum[ i - 1 ] ) / span ) );
	out.x = pts[ ( i - 1 ) * 2 ] + ( pts[ i * 2 ] - pts[ ( i - 1 ) * 2 ] ) * f;
	out.y = pts[ ( i - 1 ) * 2 + 1 ] + ( pts[ i * 2 + 1 ] - pts[ ( i - 1 ) * 2 + 1 ] ) * f;

}

/** Running lengths along a polyline of x, y pairs. */
function lengths( pts ) {

	const n = pts.length / 2, cum = new Float32Array( n );
	for ( let i = 1; i < n; i ++ ) cum[ i ] = cum[ i - 1 ] + Math.hypot( pts[ i * 2 ] - pts[ i * 2 - 2 ], pts[ i * 2 + 1 ] - pts[ i * 2 - 1 ] );
	return cum;

}

// --- the cap, cut open --------------------------------------------------------------------------

/**
 * Sizes of the top of the cell in millimetres, with y measured up from the top of the positive terminal (so the cap
 * lies below 0). Measured or exact, from the sheet: radius 9.1 (bare cell 18.2 across), terminal 7.9 across with a flat
 * top about 7.0 across standing 0.7 above the crimp, the bead pressed in 0.65 from 3.5 to 3.9 below the top, the
 * winding starting 4.9 below the top with an outer radius of 8.78, a bore of radius 1.65 and a pitch of 0.41 per turn,
 * and a hollow centre pin 2.5 across. Assumed: the can's wall of 0.2 (the scan shows about 0.16, poorly), and every
 * disc's thickness and shape, the number and size of the gas holes and of the openings in the CID disc, the tab's size
 * and the insulator's shape, since the sheet gives only the order of the parts and the height of the whole stack.
 */
const CAP = {
	radius: 9.1, wall: 0.2, terminal: 3.95, flat: 3.5, crimp: - 0.7, bead: [ - 3.5, - 3.9 ], beadDepth: 0.65,
	winding: - 4.9, outer: 8.78, bore: 1.65, pitch: 0.41, turns: 17.4, pin: 1.25, bottom: - 6.4,
	stack: 8.6, // the discs' outer radius, inside the gasket
	vent: { y: - 2.0, t: 0.3, dish: 4.4, centre: - 2.445, inverted: - 1.5, score: 2.5 },
	holes: 4
};

/** Radius at which sheets that cross the axis start: a pinhole, so that every revolved sheet is a closed ring. */
const AXIS = 0.02;

/** Points along a circular arc in the profile plane, [ radius, y ] pairs. */
function arc( cr, cy, rad, a0, a1, n = 8 ) {

	const out = [];
	for ( let i = 0; i <= n; i ++ ) {

		const a = a0 + ( a1 - a0 ) * i / n;
		out.push( [ cr + rad * Math.cos( a ), cy + rad * Math.sin( a ) ] );

	}

	return out;

}

/** Puts a closed profile in the order `parts.revolve` needs for its faces to look outwards. */
function counterClockwise( profile ) {

	let area = 0;
	for ( let i = 0; i < profile.length - 1; i ++ ) area += profile[ i ][ 0 ] * profile[ i + 1 ][ 1 ] - profile[ i + 1 ][ 0 ] * profile[ i ][ 1 ];
	return area < 0 ? profile.slice().reverse() : profile;

}

/**
 * A sheet of even thickness bent along a path in the profile plane, as the closed outline a revolved solid needs. A
 * path that starts on the axis keeps that end on the axis, so the sheet closes over it.
 *
 * @param {Array<Array<number>>} path - [ radius, y ] points along the middle of the sheet.
 * @param {number} t - Thickness.
 * @return {Array<Array<number>>}
 */
function sheet( path, t ) {

	const left = [], right = [], n = path.length;
	for ( let i = 0; i < n; i ++ ) {

		const a = path[ Math.max( 0, i - 1 ) ], b = path[ Math.min( n - 1, i + 1 ) ];
		const dx = b[ 0 ] - a[ 0 ], dy = b[ 1 ] - a[ 1 ], l = Math.hypot( dx, dy ) || 1, nx = - dy / l, ny = dx / l;
		const onAxis = path[ i ][ 0 ] === 0 && ( i === 0 || i === n - 1 );
		left.push( [ onAxis ? 0 : path[ i ][ 0 ] + nx * t / 2, path[ i ][ 1 ] + ny * t / 2 ] );
		right.push( [ onAxis ? 0 : path[ i ][ 0 ] - nx * t / 2, path[ i ][ 1 ] - ny * t / 2 ] );

	}

	const loop = left.concat( right.reverse() );
	if ( path[ 0 ][ 0 ] !== 0 ) loop.push( loop[ 0 ] );
	return counterClockwise( loop );

}

/**
 * A flat ring with openings through it, as posts between the openings: each post an annular sector extruded up the
 * axis. The openings are centred on angle 0 and spread evenly, so a cut along the X axis passes through two of them.
 *
 * @param {number} rIn
 * @param {number} rOut
 * @param {number} y0 - Bottom.
 * @param {number} y1 - Top.
 * @param {number} count - Openings.
 * @param {number} half - Half the angular width of each opening, radians.
 * @return {Array<BufferGeometry>}
 */
function posts( rIn, rOut, y0, y1, count, half ) {

	const out = [];
	for ( let i = 0; i < count; i ++ ) {

		const a0 = i * TAU / count + half, a1 = ( i + 1 ) * TAU / count - half;
		const g = parts.extrude( parts.sector( rIn, rOut, a0, a1 ), y1 - y0 );
		g.rotateX( Math.PI / 2 );
		g.translate( 0, ( y0 + y1 ) / 2, 0 );
		out.push( g );

	}

	return out;

}

/**
 * The vent disc's middle line at a stage of its snap upwards: flat at its rim, dished down to the CID button in the
 * middle when `s` is 0 and bulging up when `s` is 1.
 *
 * @param {number} s
 * @param {number} [from=0] - Radius it starts at.
 * @param {number} [to] - Radius it ends at.
 * @return {Array<Array<number>>}
 */
function ventPath( s, from = AXIS, to = CAP.stack ) {

	const V = CAP.vent, centre = V.centre + ( V.inverted - V.centre ) * s, out = [];
	for ( let i = 0; i <= 24; i ++ ) {

		const r = from + ( Math.min( to, V.dish ) - from ) * i / 24;
		out.push( [ r, V.y + ( centre - V.y ) * 0.5 * ( 1 + Math.cos( Math.PI * r / V.dish ) ) ] );

	}

	if ( to > V.dish ) out.push( [ to, V.y ] );
	return out;

}

/**
 * The top of the cell as closed solids, cut open along its axis: can, gasket, top cover with gas holes, PTC ring, vent
 * disc in its stages, insulating holder, CID disc, cathode tab, insulator, winding and centre pin.
 *
 * @param {Section} section
 * @return {Object}
 */
function capModel( section ) {

	const P = palette(), C = CAP, root = section.frame, m = {};
	const add = ( name, geometry, color, hatch = 45, spacing = 0.18, options ) => {

		const mesh = part( geometry, color, options );
		mesh.name = name;
		root.add( mesh );
		section.add( mesh, { angle: hatch, spacing } );
		return mesh;

	};

	// the can: the crimp rolled over the gasket, the wall, the bead pressed in below it, and on down past the cut
	const mid = C.radius - C.wall / 2;
	const canPath = [[ 7.4, - 0.8 ], [ 8.6, - 0.8 ], ...arc( 8.6, - 1.2, 0.4, Math.PI / 2, 0, 6 ).slice( 1 ), [ mid, - 3.3 ], [ mid - C.beadDepth + 0.05, - 3.62 ], [ mid - C.beadDepth + 0.05, - 3.78 ], [ mid, - 4.1 ], [ mid, C.bottom ]];
	m.can = add( 'can', parts.revolve( sheet( canPath, C.wall ), 120 ), STEEL, - 45 );

	// the gasket holds the stack inside the crimp and insulates it from the can
	const gasket = [[ 7.7, - 0.9 ], [ 8.55, - 0.9 ], [ 8.78, - 1.0 ], [ 8.9, - 1.2 ], [ 8.9, - 3.15 ], [ 8.72, - 3.3 ], [ 7.0, - 3.3 ], [ 7.0, - 3.0 ], [ 8.65, - 3.0 ], [ 8.65, - 1.15 ], [ 7.7, - 1.15 ], [ 7.7, - 0.9 ]];
	m.gasket = add( 'gasket', parts.revolve( counterClockwise( gasket ), 120 ), '#55585C', 45, 0.14 );

	// the top cover: the positive terminal's flat top, a wall with gas holes in it, and a flange on the PTC
	const capTop = sheet( [[ AXIS, - 0.15 ], [ 3.35, - 0.15 ], ...arc( 3.35, - 0.6, 0.45, Math.PI / 2, 0, 6 ).slice( 1 ), [ 3.8, - 0.62 ]], 0.3 );
	const capFoot = sheet( [[ 3.8, - 1.0 ], ...arc( 4.1, - 1.0, 0.3, Math.PI, Math.PI * 1.5, 5 ).slice( 1 ), [ C.stack, - 1.3 ]], 0.3 );
	m.cover = add( 'cover', parts.assemble( [ parts.revolve( capTop, 120 ), ...posts( 3.65, 3.95, - 1.02, - 0.6, C.holes, 0.3 ), parts.revolve( capFoot, 120 ) ], [], true ), '#E4E4E4', 45, 0.16 );

	// the PTC ring under the flange
	m.ptc = add( 'ptc', parts.revolve( counterClockwise( [[ 4.6, - 1.85 ], [ C.stack, - 1.85 ], [ C.stack, - 1.45 ], [ 4.6, - 1.45 ], [ 4.6, - 1.85 ]] ), 120 ), P.c1, - 45, 0.14 );

	// the vent disc at seven stages of its snap, and burst open: the ring outside the score and the middle torn free
	m.vents = [];
	for ( let i = 0; i < 7; i ++ ) {

		const mesh = add( 'vent', parts.revolve( sheet( ventPath( i / 6 ), C.vent.t ), 120 ), P.c2, 45, 0.14 );
		mesh.visible = i === 0;
		m.vents.push( mesh );

	}

	m.ventRing = add( 'vent ring', parts.revolve( sheet( ventPath( 1, C.vent.score + 0.12 ), C.vent.t ), 120 ), P.c2, 45, 0.14 );
	m.flaps = [];
	for ( let i = 0; i < 4; i ++ ) {

		const lift = 0.22 * i / 3, path = ventPath( 1, AXIS, C.vent.score - 0.12 ).map( ( [ r, y ] ) => [ r, y + lift ] );
		const mesh = add( 'vent middle', parts.revolve( sheet( path, C.vent.t ), 120 ), P.c2, 45, 0.14 );
		m.flaps.push( mesh );

	}

	// the insulating holder that keeps the CID disc off the vent except at the weld in the middle
	m.holder = add( 'holder', parts.revolve( counterClockwise( [[ 5.4, - 2.75 ], [ C.stack, - 2.75 ], [ C.stack, - 2.15 ], [ 5.4, - 2.15 ], [ 5.4, - 2.75 ]] ), 120 ), '#8C9096', - 45, 0.14 );

	// the CID disc: a button raised in the middle to meet the vent, openings for gas, and a rim on the gasket
	const button = sheet( [[ AXIS, - 2.72 ], [ 0.9, - 2.72 ], [ 1.25, - 2.875 ], [ 2.4, - 2.875 ]], 0.25 );
	const rim = sheet( [[ 3.9, - 2.875 ], [ 7.6, - 2.875 ]], 0.25 );
	m.cid = add( 'cid', parts.assemble( [ parts.revolve( button, 120 ), ...posts( 2.38, 3.92, - 3.0, - 2.75, 4, 0.32 ), parts.revolve( rim, 120 ) ], [], true ), P.c0, - 45, 0.14 );

	// the cathode tab, a strip folded from the winding up to the CID disc's underside (its width is assumed)
	const tabPath = [[ 5.2, - 5.4 ], [ 5.2, - 4.2 ], [ 4.85, - 3.85 ], [ 1.2, - 3.6 ], [ 0.75, - 3.35 ], [ 0.75, - 3.12 ], [ 2.4, - 3.08 ]];
	const tabShape = new Shape();
	const outline = sheet( tabPath, 0.12 );
	outline.forEach( ( [ x, y ], i ) => i === 0 ? tabShape.moveTo( x, y ) : tabShape.lineTo( x, y ) );
	m.tab = add( 'tab', parts.extrude( tabShape, 3 ), '#CFCFCF', 45, 0.1 );

	// the upper insulator on the winding, with a slot for the tab
	m.insulator = add( 'insulator', parts.assemble( [ parts.revolve( counterClockwise( [[ 1.6, - 4.75 ], [ 4.7, - 4.75 ], [ 4.7, - 4.45 ], [ 1.6, - 4.45 ], [ 1.6, - 4.75 ]] ), 120 ), ...posts( 4.68, 5.72, - 4.75, - 4.45, 1, 0.42 ), parts.revolve( counterClockwise( [[ 5.7, - 4.75 ], [ 8.75, - 4.75 ], [ 8.75, - 4.45 ], [ 5.7, - 4.45 ], [ 5.7, - 4.75 ]] ), 120 ) ], [], true ), '#B4B4B4', - 45, 0.14 );

	// the winding: one spiral band per turn of electrodes, the gap between turns standing for the separators
	const spiral = new Shape(), steps = Math.round( C.turns * 72 ), band = 0.3;
	for ( let i = 0; i <= steps; i ++ ) {

		const a = i / 72 * TAU, r = C.bore + C.pitch * a / TAU + band;
		i === 0 ? spiral.moveTo( r * Math.cos( a ), r * Math.sin( a ) ) : spiral.lineTo( r * Math.cos( a ), r * Math.sin( a ) );

	}

	for ( let i = steps; i >= 0; i -- ) {

		const a = i / 72 * TAU, r = C.bore + C.pitch * a / TAU;
		spiral.lineTo( r * Math.cos( a ), r * Math.sin( a ) );

	}

	const roll = parts.extrude( spiral, C.winding - C.bottom, { curveSegments: 1 } );
	roll.rotateX( Math.PI / 2 );
	roll.translate( 0, ( C.winding + C.bottom ) / 2, 0 );
	m.winding = add( 'winding', roll, '#7D8085', 45, 0.12, { threshold: 60 } );

	// the hollow centre pin
	m.pin = add( 'pin', parts.revolve( counterClockwise( [[ 1.0, C.bottom ], [ C.pin, C.bottom ], [ C.pin, - 4.7 ], [ 1.0, - 4.7 ], [ 1.0, C.bottom ]] ), 72 ), STEEL, - 45, 0.12 );

	return m;

}

// --- the PTC under a short circuit ------------------------------------------------------------

/**
 * A short across the cell with the PTC in the path. The PTC's warmth θ is counted from where it starts (0) to where its
 * resistance takes off (1), and its resistance relative to its cold value follows a steep step there; the current is the
 * cell's voltage over the cell's resistance plus the PTC's. None of the PTC's numbers are published for this cell, so
 * these are assumed: when cold it is a fifth of the cell's resistance, its resistance can rise a thousandfold over a
 * twenty-fifth of its warming, and it is heated as the square of the current and cools in proportion to its warmth.
 */
const PTC = { share: 0.2, rise: 1000, width: 0.04, gain: 3, span: 2.4, samples: 480 };

/** The PTC's resistance relative to its cold value at warmth `theta`. */
const ptcResistance = ( theta ) => 1 + PTC.rise / ( 1 + Math.exp( - ( theta - 1 ) / PTC.width ) );

/**
 * Runs the short from the first instant, in time units of the PTC's cooling time.
 *
 * @return {{theta: Float32Array, current: Float32Array, ratio: Float32Array}} Warmth, current as a fraction of the
 *     first, and the PTC's resistance relative to cold, at `PTC.samples` even steps over `PTC.span`.
 */
function runShort() {

	const n = PTC.samples, theta = new Float32Array( n ), current = new Float32Array( n ), ratio = new Float32Array( n );
	const first = 1 + PTC.share, h = 0.0005, per = Math.round( PTC.span / ( n - 1 ) / h );
	let th = 0;
	for ( let k = 0; k < n; k ++ ) {

		const r = ptcResistance( th );
		theta[ k ] = th;
		ratio[ k ] = r;
		current[ k ] = first / ( 1 + PTC.share * r );
		for ( let s = 0; s < per; s ++ ) {

			const rr = ptcResistance( th ), i = first / ( 1 + PTC.share * rr );
			th += h * ( PTC.gain * i * i * rr / first - th ); // heat grows as I^2 R, scaled so the cold PTC heats at the gain

		}

	}

	return { theta, current, ratio };

}

/** Value of a sampled run at a fraction of its span. */
function sample( values, u ) {

	const x = Math.min( 1, Math.max( 0, u ) ) * ( values.length - 1 ), i = Math.min( values.length - 2, Math.floor( x ) );
	return values[ i ] + ( values[ i + 1 ] - values[ i ] ) * ( x - i );

}

// --- overcharge, told as a sequence -------------------------------------------------------------

/**
 * The overcharge: the charger goes on pushing 1.625 A past full and gas builds up, faster as it goes, until it reaches the
 * pressure at which the CID trips (here 1), the vent disc snaps up and the current stops. If the cell goes on making
 * gas, for instance because it is already hot, the pressure rises to the vent's burst pressure, here 1.6 times the
 * CID's, and the vent splits and lets the gas out. Neither pressure is published: they are drawn relative to each other,
 * with the vent's the higher, as it must be for the CID to act first.
 */
const OVER = { trip: 0.35, snap: 0.025, burst: 0.75, ventAt: 1.6, amps: 1.625 };

/**
 * State of the overcharge at a point of the slider.
 *
 * @param {number} t - 0 to 1.
 * @param {Object} out - Receives `pressure` (relative to the CID's trip), `snap` (0 to 1), `open` (0 to 1) and `amps`.
 * @return {Object} out
 */
function overcharge( t, out ) {

	const O = OVER;
	out.snap = smoothstep( O.trip, O.trip + O.snap, t );
	out.open = smoothstep( O.burst, O.burst + 0.03, t );
	out.amps = O.amps * ( 1 - out.snap );
	if ( t < O.trip ) out.pressure = Math.pow( t / O.trip, 2 );
	else if ( t < O.burst ) out.pressure = 1 + ( O.ventAt - 1 ) * ( t - O.trip ) / ( O.burst - O.trip );
	else out.pressure = O.ventAt * Math.exp( - ( t - O.burst ) / 0.05 );
	return out;

}

// --- lithium plating when charged cold ------------------------------------------------------------

/**
 * The cell's effective resistance at 1 C, derived from the maker's discharge curves at 500 mAh: 67 mΩ at 25 °C, 115 at
 * 0 °C, 145 at -10 °C and 190 at -20 °C.
 */
const COLD = { temps: [ - 20, - 10, 0, 25 ], ohms: [ 0.19, 0.145, 0.115, 0.067 ] };

/**
 * How fast the graphite can take lithium in, as a fraction of the rated current. Assumed: it falls as the square of the
 * cell's resistance rises on cooling, and is one rated current (1 C) at 25 °C, which puts the limit at about 0.49 C at
 * 10 °C and 0.34 C at 0 °C, so that the maker's rule of no more than 0.25 C below 10 °C is just safe.
 *
 * @param {number} celsius
 * @return {number}
 */
function intake( celsius ) {

	const r = lookup( COLD.temps, COLD.ohms, celsius );
	return Math.pow( COLD.ohms[ 3 ] / r, 2 );

}

const PLATE_TEMPS = [ 25, 0, - 10 ], PLATE_RATES = [ 0.25, 0.5 ];
const PLATE_MAX = 0.5 - intake( - 10 ); // the most excess there can be, for the length of the drawing's metal

/**
 * A branching growth of metal from a point on the graphite face towards the separator, in micrometres, as segments
 * [ x0, y0, x1, y1, from, to ]: each segment appears while the grown fraction passes from `from` to `to`.
 *
 * @param {number} x - Root on the graphite face.
 * @param {number} y
 * @param {number} reach - How far the trunk grows, µm.
 * @param {number} seed
 * @return {Float32Array}
 */
function dendrite( x, y, reach, seed ) {

	const rand = seededRandom( seed ), out = [];
	const grow = ( x0, y0, angle, length, start, span, depth ) => {

		const pieces = 6;
		let px = x0, py = y0, a = angle;
		for ( let i = 0; i < pieces; i ++ ) {

			a += ( rand() - 0.5 ) * 0.5;
			const nx = px + Math.cos( a ) * length / pieces, ny = py + Math.sin( a ) * length / pieces;
			const from = start + span * i / pieces, to = start + span * ( i + 1 ) / pieces;
			out.push( px, py, nx, ny, from, to );
			if ( depth < 2 && rand() < 0.55 ) grow( nx, ny, a + ( rand() < 0.5 ? - 1 : 1 ) * ( 0.6 + rand() * 0.5 ), length * ( 0.3 + rand() * 0.2 ), to, ( 1 - to ) * 0.8, depth + 1 );
			px = nx;
			py = ny;

		}

	};

	grow( x, y, 0, reach, 0, 1, 0 );
	return new Float32Array( out );

}

// --- thermal runaway as steps -------------------------------------------------------------------

const STEPS = [
	[ 'It starts', 'heat, overcharge or a short inside' ],
	[ 'The film breaks down', 'bare graphite meets the electrolyte' ],
	[ 'The separator melts', 'its pores close, then it shrinks' ],
	[ 'The oxide gives up oxygen', 'the nickel-rich cathode comes apart' ],
	[ 'The electrolyte burns', 'gas and heat pour out' ],
	[ 'The vent opens', 'hot gas leaves through the holes' ]
];

// --- figures --------------------------------------------------------------------------------------

const CYCLE_TICKS = [ 0, 100, 200, 300, 400, 500 ], CYCLE_AT = CYCLE_TICKS.map( ( c ) => c / 500 ), CYCLE_TEXT = CYCLE_TICKS.map( String );
const MAH_LOW = 2000, MAH_HIGH = 3400, MAH_TICKS = [ 2000, 2400, 2800, 3200 ], MAH_AT = MAH_TICKS.map( ( v ) => ( v - MAH_LOW ) / ( MAH_HIGH - MAH_LOW ) ), MAH_TEXT = MAH_TICKS.map( String );
const NEW = FADE.mah[ 0 ];
const IONS = 40;
const GOLD = '#B8901A'; // the CID disc's yellow, darkened so that it reads as text on the paper

/** Names of the cap's parts: [ text, x, y on the cut face, emphasis ], where emphasis picks the colour and when it is strong. */
const NAMES_LEFT = [[ 'terminal', - 2.2, - 0.02, 0 ], [ 'gas hole', - 3.8, - 0.8, 0 ], [ 'gasket', - 8.78, - 2.2, 0 ], [ 'insulator', - 7.2, - 4.6, 4 ], [ 'winding', - 6.0, - 5.6, 4 ]];
const NAMES_RIGHT = [[ 'PTC ring', 7.6, - 1.65, 1 ], [ 'vent disc', 6.0, - 2.0, 2 ], [ 'CID disc', 6.2, - 2.88, 3 ], [ 'tab', 5.2, - 4.3, 0 ]];

export const figures = [
	{
		id: 'age-fade',
		title: 'Getting old',
		text: 'Every charge and discharge leaves a little less room in the cell, from 3290 milliampere hours when new to about 2260 after 500 cycles in the maker’s test, and the usual explanation, not checked for this very cell, is a <span class="naz-c4">film</span> that keeps growing on the graphite and locks away <span class="naz-c1">lithium</span> that can then no longer travel, while another of the maker’s sheets shows a much gentler fade under the same test and an independent study of this cell found it reaches 80 percent of new after anything from 250 to 1500 cycles, mostly depending on how deeply each cycle empties it, and the grains and the film here are drawn to show the idea rather than to size.',
		controls: [ 'slider' ],
		build( container, cycleEl ) {

			const P = palette(), grains = makeGrains( 11 ), lens = { x: 0, y: 0, w: 0, h: 0, x0: 0, y0: 0, k: 1 }, box = { x: 0, y: 0, w: 0, h: 0 };

			// each ion's road: from a place in an oxide grain, across the separator, to a place between graphene planes
			const rand = seededRandom( 5 ), roads = [], cums = [], films = [], visible = grains.graphite.filter( ( g ) => g.y > 40 && g.y < 180 ), oxides = grains.oxide.filter( ( g ) => g.y > 40 && g.y < 180 );
			for ( let i = 0; i < IONS; i ++ ) {

				const g = visible[ Math.floor( rand() * visible.length ) ], o = oxides[ Math.floor( rand() * oxides.length ) ];
				const u = ( rand() - 0.5 ) * g.b, v = ( rand() - 0.5 ) * g.a * 1.1, c = Math.cos( g.tilt ), s = Math.sin( g.tilt );
				const gx = g.x + u * c - v * s, gy = g.y + u * s + v * c, oa = rand() * TAU, od = Math.sqrt( rand() ) * o.r * 0.7;
				const py = ( gy + o.y ) / 2 + ( rand() - 0.5 ) * 10;
				const pts = new Float32Array( [ o.x + od * Math.cos( oa ), o.y + od * Math.sin( oa ), LAYER.separator + 1, py, LAYER.anode - 3, py + ( rand() - 0.5 ) * 4, gx, gy ] );
				roads.push( pts );
				cums.push( lengths( pts ) );
				const e = Math.floor( rand() * 40 ) * 4;
				films.push( [ g.edge[ e ], g.edge[ e + 1 ], g.edge[ e + 2 ], g.edge[ e + 3 ] ] );

			}

			const at = { x: 0, y: 0 }, look = { film: 0, filmAlpha: 1, pores: 1, shrink: 0, warm: 0 };
			const cycleText = reading( 'cycle {0}', 0 ), mahText = reading( '{0} mAh', 0 ), percentText = reading( '{0} % of new', 0 ), lockedText = reading( '{0} mAh of lithium locked away', 0 );
			let wide = true, cycles = 0;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.6 : 1.5,
				animated: true,
				label: 'Lithium travelling between graphite and oxide grains while a film grows on the graphite, beside the cell’s capacity falling over 500 cycles',
				params: { cycles: 0 },
				resize( f ) {

					wide = f.width >= 600;

				},
				update( f, dt ) {

					cycles += dt * 22;
					if ( cycles > 560 ) cycles = 0;
					f.params.cycles = Math.min( 500, cycles );
					slider.set( f.params.cycles / 500, true );

				},
				onParam( f, key, value ) {

					if ( key === 'cycles' ) cycles = value;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), n = f.params.cycles, q = capacityAfter( n ), loss = 1 - q / NEW;

					// the zoom: one turn's layers, lithium shuttling, film thickening
					if ( wide ) aim( lens, W * 0.03, H * 0.1, W * 0.46, H * 0.66, - 2, 202, 110 );
					else aim( lens, W * 0.04, H * 0.07, W * 0.92, H * 0.33, - 2, 202, 110 );
					look.film = 0.5 + 3.5 * loss / 0.32;
					paintLayers( ctx, lens, grains, look );
					ctx.strokeStyle = faded( P.ink, 0.5 );
					ctx.lineWidth = 1;
					ctx.strokeRect( lens.x, lens.y, lens.w, lens.h );

					const level = 0.5 - 0.5 * Math.cos( f.time * TAU / 6 ), locked = IONS * loss, r = Math.max( 2.2, lens.k * 1.6 );
					for ( let i = 0; i < IONS; i ++ ) {

						const key = ( i + 0.5 ) / IONS, u = smoothstep( key - 0.2, key + 0.2, level * 1.4 - 0.2 );
						along( roads[ i ], cums[ i ], u, at );
						// the last ions to fill the graphite are the first to be caught in the film
						const caught = smoothstep( 0, 1, locked - ( IONS - 1 - i ) );
						const fl = films[ i ], fx = fl[ 0 ] + fl[ 2 ] * look.film * 0.5, fy = fl[ 1 ] + fl[ 3 ] * look.film * 0.5;
						const x = lensX( lens, at.x + ( fx - at.x ) * caught ), y = lensY( lens, at.y + ( fy - at.y ) * caught );
						if ( y < lens.y - r || y > lens.y + lens.h + r ) continue;
						circle( ctx, x, y, r, P.c1, caught > 0.5 ? P.c4 : faded( P.ink, 0.6 ), caught > 0.5 ? 2 : 0.8 );

					}

					// names of the layers along the top of the zoom
					const ny = lens.y - fs * 0.75, small = Math.round( fs * 0.85 );
					write( ctx, 'graphite', lensX( lens, 52 ), ny, P.text, small );
					write( ctx, 'separator', lensX( lens, 110 ), ny, P.muted, small, wide ? 'center' : 'center' );
					write( ctx, 'oxide', lensX( lens, 156 ), ny, P.text, small );
					write( ctx, 'copper', lens.x, lens.y + lens.h + fs * 0.8, P.muted, small, 'left' );
					write( ctx, 'aluminium', lens.x + lens.w, lens.y + lens.h + fs * 0.8, P.muted, small, 'right' );
					write( ctx, '20 µm', lensX( lens, 110 ), lens.y + lens.h + fs * 0.8, P.muted, small );
					line( ctx, lensX( lens, 100 ), lens.y + lens.h + fs * 1.55, lensX( lens, 120 ), lens.y + lens.h + fs * 1.55, P.muted, 2 );

					// the maker's curve, the other sheet's, and 80 percent of new
					if ( wide ) {

						box.x = W * 0.6;
						box.y = H * 0.1;
						box.w = W * 0.36;
						box.h = H * 0.56;

					} else {

						box.x = W * 0.15;
						box.y = H * 0.5;
						box.w = W * 0.8;
						box.h = H * 0.25;

					}

					axes( ctx, box, CYCLE_AT, CYCLE_TEXT, MAH_AT, MAH_TEXT, 'cycles', 'capacity, mAh', fs );
					const X = ( c ) => box.x + box.w * c / 500, Y = ( v ) => box.y + box.h * ( 1 - ( v - MAH_LOW ) / ( MAH_HIGH - MAH_LOW ) );
					const eighty = 0.8 * NEW;
					line( ctx, box.x, Y( eighty ), box.x + box.w, Y( eighty ), faded( P.ink, 0.45 ), 1, DASH );
					write( ctx, '80 % of new', box.x + 4, Y( eighty ) + small * 0.8, P.muted, small, 'left' );
					ctx.beginPath();
					for ( let i = 0; i < FADE_OTHER.cycles.length; i ++ ) i === 0 ? ctx.moveTo( X( FADE_OTHER.cycles[ i ] ), Y( FADE_OTHER.mah[ i ] ) ) : ctx.lineTo( X( FADE_OTHER.cycles[ i ] ), Y( FADE_OTHER.mah[ i ] ) );
					ctx.setLineDash( DASH );
					ctx.strokeStyle = faded( P.ink, 0.45 );
					ctx.lineWidth = 1.5;
					ctx.stroke();
					ctx.setLineDash( SOLID );
					for ( let i = 1; i < FADE_OTHER.cycles.length; i ++ ) circle( ctx, X( FADE_OTHER.cycles[ i ] ), Y( FADE_OTHER.mah[ i ] ), 3, P.paper, faded( P.ink, 0.5 ), 1.3 );
					write( ctx, 'the maker’s other sheet', X( 110 ), Y( 3255 ), P.muted, small, 'left' );
					ctx.beginPath();
					for ( let i = 0; i < FADE.cycles.length; i ++ ) i === 0 ? ctx.moveTo( X( FADE.cycles[ i ] ), Y( FADE.mah[ i ] ) ) : ctx.lineTo( X( FADE.cycles[ i ] ), Y( FADE.mah[ i ] ) );
					ctx.strokeStyle = faded( P.c2, 0.35 );
					ctx.lineWidth = 2;
					ctx.stroke();
					ctx.beginPath();
					for ( let i = 0; i < FADE.cycles.length && FADE.cycles[ i ] <= n; i ++ ) i === 0 ? ctx.moveTo( X( FADE.cycles[ i ] ), Y( FADE.mah[ i ] ) ) : ctx.lineTo( X( FADE.cycles[ i ] ), Y( FADE.mah[ i ] ) );
					ctx.lineTo( X( n ), Y( q ) );
					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 3;
					ctx.stroke();
					for ( let i = 1; i < FADE.cycles.length; i ++ ) circle( ctx, X( FADE.cycles[ i ] ), Y( FADE.mah[ i ] ), 2.6, P.paper, P.c2, 1.3 );
					line( ctx, X( n ), box.y, X( n ), box.y + box.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, X( n ), Y( q ), 5.5, P.c2, P.paper, 2 );
					write( ctx, 'the maker’s test', X( 12 ), Y( 2150 ), P.c2, small, 'left' );

					// the capacity bar: what is left, and what has been locked away
					const bx = wide ? W * 0.6 : W * 0.06, bw = wide ? W * 0.36 : W * 0.88, by = wide ? H * 0.79 : H * 0.84, bh = fs * 0.9;
					const left = bw * q / NEW;
					ctx.fillStyle = faded( P.c2, 0.55 );
					ctx.fillRect( bx, by, left, bh );
					ctx.fillStyle = faded( P.c4, 0.3 );
					ctx.fillRect( bx + left, by, bw - left, bh );
					ctx.strokeStyle = faded( P.ink, 0.6 );
					ctx.lineWidth = 1.2;
					ctx.strokeRect( bx, by, bw, bh );
					write( ctx, lockedText( NEW - q ), bx + bw, by + bh + fs * 0.95, P.c4, small, 'right', smoothstep( 5, 25, n ) );

					// the readings
					const ry = wide ? H * 0.93 : H * 0.95;
					write( ctx, cycleText( n ), wide ? W * 0.12 : W * 0.15, wide ? H * 0.86 : by - fs * 1.1, P.text, Math.round( fs * 1.2 ), wide ? 'left' : 'left' );
					write( ctx, mahText( q ), wide ? W * 0.6 : W * 0.3, ry, P.c2, fs, 'left' );
					write( ctx, percentText( 100 * q / NEW ), wide ? W * 0.75 : W * 0.62, ry, P.text, fs, 'left' );

				}
			} );
			const slider = fig.slider( cycleEl, 'cycles', { label: 'Charge and discharge cycles', color: P.c2, map: ( v ) => v * 500, unmap: ( c ) => c / 500, format: ( v ) => `${ Math.round( v * 500 ) } cycles` } );
			return fig;

		}
	},
	{
		id: 'age-cap',
		title: 'The safety parts in the cap',
		text: 'The cap is a stack of discs held in a gasket inside the crimped can, cut open here with each disc’s thickness assumed because only the stack’s height is measured, and under a short the current through the <span class="naz-c1">PTC ring</span> heats it until its resistance shoots up and throttles the <span class="naz-c3">current</span>, while under overcharge the gas pressure snaps the <span class="naz-c2">vent disc</span> up and tears it from the button of the <span class="naz-c0">CID disc</span> below, which breaks the circuit for good, and if the pressure still rises the vent itself splits and lets the gas out through the holes in the terminal, with the PTC’s temperature and both pressures unpublished and so shown only against each other.',
		controls: [ 'segmented', 'slider' ],
		build( container, modeEl, timeEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, - 0.55, 0 ], drag: false } ), section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 0 } );
			const model = capModel( section ), short = runShort(), state = {}, centre = new Vector3( 0, - 2.4, - 3.2 );
			const hot = [];
			for ( let i = 0; i < 16; i ++ ) hot.push( mix( P.c1, P.c5, i / 15 ) );
			const pane = { width: 0, height: 0, left: 0, top: 0 }, box = { x: 0, y: 0, w: 0, h: 0 };
			const pt = { x: 0, y: 0, z: 0, visible: true };

			// the road of the current through the cut face, from the winding up to the terminal and out to the short
			const ROAD = [ 5.2, - 5.6, 5.2, - 4.2, 4.85, - 3.85, 1.2, - 3.6, 0.75, - 3.35, 0.75, - 3.0, 0.45, - 2.72, 0.45, - 2.45, 2.6, - 2.25, 4.4, - 2.0, 6.6, - 2.0, 6.6, - 1.65, 6.6, - 1.3, 4.1, - 1.3, 3.8, - 1.0, 3.8, - 0.6, 3.35, - 0.15, 1.5, - 0.15, 1.5, 1.2 ];
			const road = new Float32Array( ROAD.length );
			// gas: dots under the vent, and after the burst along a road out through a hole
			const GAS = 26, gasSeed = new Float32Array( GAS * 3 ), r0 = seededRandom( 3 );
			for ( let i = 0; i < GAS * 3; i ++ ) gasSeed[ i ] = r0();
			const OUT = [ 2.6, - 1.95, 3.1, - 1.1, 3.6, - 0.82, 4.4, - 0.8, 6.8, 0.4 ];

			const ampsText = reading( '{0} % of the first current', 0 ), ratioText = reading( 'PTC {0} × its cold resistance', 0 ), chargeText = reading( 'charging {0} A', 2 );
			let wide = true, playing = 0;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 1.08 : 1.5,
				animated: true,
				label: 'The cap of the cell cut open, with the PTC ring heating under a short circuit or the CID and vent opening under overcharge',
				params: { mode: 0, t: 0 },
				resize( f ) {

					wide = f.width >= 600;

				},
				update( f, dt ) {

					playing += dt / ( f.params.mode === 0 ? 9 : 11 );
					if ( playing > 1.2 ) playing = 0;
					f.params.t = Math.min( 1, playing );
					slider.set( f.params.t, true );

				},
				onParam( f, key, value ) {

					if ( key === 't' ) playing = value;
					if ( key === 'mode' ) playing = 0;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.85 ), t = f.params.t, mode = f.params.mode;

					// the parts in this moment's shape
					overcharge( mode === 1 ? t : 0, state );
					const stageAt = Math.round( state.snap * 6 ), opened = state.open > 0.01;
					for ( let i = 0; i < 7; i ++ ) model.vents[ i ].visible = ! opened && i === stageAt;
					model.ventRing.visible = opened;
					const lift = Math.round( state.open * 3 );
					for ( let i = 0; i < 4; i ++ ) model.flaps[ i ].visible = opened && i === lift;
					const theta = mode === 0 ? sample( short.theta, t ) : 0, current = mode === 0 ? sample( short.current, t ) : 0, ratio = mode === 0 ? sample( short.ratio, t ) : 1;
					recolor( model.ptc, hot[ Math.round( 15 * Math.min( 1, theta ) ) ] );

					pane.left = 0;
					pane.top = 0;
					// the cell fills the middle, leaving a column for the names of the parts at each side
					const room = labelSize( 16 ) * ( wide ? 5.4 : 4.7 ), scale = Math.min( ( W - 2 * room ) / 19.4, H * 0.6 / 9.4 );
					pane.width = W;
					pane.height = Math.min( H * 0.6, scale * 11.4 );
					s.frame( pane, pane.height / ( 2 * scale ), centre );
					section.update();
					f.renderScene( s.scene, s.camera, pane.left, pane.top, pane.width, pane.height );
					feather( ctx, pane.width, pane.height, { bottom: pane.height * 0.2, x: pane.left, y: pane.top } );

					// the current through the stack while it flows
					const flowing = mode === 0 ? current : state.amps / OVER.amps;
					for ( let i = 0; i < ROAD.length; i += 2 ) {

						place( pane, s.root, s.camera, ROAD[ i ], ROAD[ i + 1 ], 0.02, pt );
						road[ i ] = pt.x;
						road[ i + 1 ] = pt.y;

					}

					if ( mode === 1 ) {

						// the charger pushes current the other way, in from the terminal
						for ( let i = 0, j = road.length - 2; i < j; i += 2, j -= 2 ) {

							const x = road[ i ], y = road[ i + 1 ];
							road[ i ] = road[ j ];
							road[ i + 1 ] = road[ j + 1 ];
							road[ j ] = x;
							road[ j + 1 ] = y;

						}

					}

					ctx.lineJoin = 'round';
					draw2d.wire( ctx, road, faded( P.c3, 0.25 + 0.35 * Math.min( 1, flowing * 3 ) ), 2 );
					draw2d.charge( ctx, road, f.time * 60 * flowing, P.c3, { gap: 14, radius: 2.6, alpha: Math.min( 1, flowing * 6 ) } );

					// the external short or the charger, above the terminal
					place( pane, s.root, s.camera, 1.5, 1.2, 0, pt );
					write( ctx, mode === 0 ? 'to the short' : 'from the charger', pt.x, pt.y - fs * 0.8, P.c3, small );

					// gas under the vent, and its escape
					if ( mode === 1 ) {

						const amount = Math.min( 1, state.pressure / OVER.ventAt );
						for ( let i = 0; i < GAS; i ++ ) {

							const a = gasSeed[ i * 3 ], b = gasSeed[ i * 3 + 1 ], c = gasSeed[ i * 3 + 2 ];
							const show = smoothstep( c * 0.9, c * 0.9 + 0.1, amount );
							if ( show <= 0 ) continue;
							const side = i % 2 === 0 ? 1 : - 1, x = side * ( 1.2 + a * 3.9 ) + 0.15 * Math.sin( f.time * 3 + c * 20 ), y = - 2.42 - b * 0.22 + 0.06 * Math.sin( f.time * 4 + a * 9 );
							place( pane, s.root, s.camera, x, y, 0.05, pt );
							circle( ctx, pt.x, pt.y, 2.6, faded( P.ink, 0.55 * show ), null );

						}

						if ( state.open > 0 ) for ( let i = 0; i < 14; i ++ ) {

							const u = ( f.time * 0.7 + i / 14 ) % 1, side = i % 2 === 0 ? 1 : - 1, k = Math.min( 3, Math.floor( u * 4 ) ), w = u * 4 - k;
							const x = OUT[ k * 2 ] + ( OUT[ k * 2 + 2 ] - OUT[ k * 2 ] ) * w, y = OUT[ k * 2 + 1 ] + ( OUT[ k * 2 + 3 ] - OUT[ k * 2 + 1 ] ) * w;
							place( pane, s.root, s.camera, side * x, y, 0.05, pt );
							circle( ctx, pt.x, pt.y, 2.6 + 3 * u, faded( P.ink, 0.5 * state.open * ( 1 - u * 0.7 ) ), null );

						}

					}

					// names of the parts, in a column at each side, kept apart from one another
					for ( let side = 0; side < 2; side ++ ) {

						const names = side === 0 ? NAMES_LEFT : NAMES_RIGHT, lx = side === 0 ? room : W - room;
						let last = - 1e9;
						for ( let i = 0; i < names.length; i ++ ) {

							const [ text, x, y, emphasis ] = names[ i ];
							place( pane, s.root, s.camera, x, y, 0, pt );
							const ly = Math.max( pt.y, last + fs * 1.4 );
							last = ly;
							const color = emphasis === 1 ? P.c1 : emphasis === 2 ? P.c2 : emphasis === 3 ? GOLD : emphasis === 4 ? P.muted : P.text;
							const strong = emphasis === 0 || emphasis === 4 || ( mode === 0 ? emphasis === 1 : emphasis > 1 );
							callout( ctx, text, pt.x, pt.y, lx, ly, color, strong ? 1 : 0.5 );

						}

					}

					// the plot under the cell, the readings beside it
					box.x = W * ( wide ? 0.13 : 0.1 );
					box.y = pane.height + fs * 2.4;
					box.w = W * ( wide ? 0.44 : 0.84 );
					box.h = H * ( wide ? 0.24 : 0.2 );
					const rx = wide ? W * 0.6 : W * 0.17, ry = wide ? box.y + fs * 0.6 : box.y + box.h + fs * 3.1;

					const X = ( u ) => box.x + box.w * u;
					axes( ctx, box, [ 0, 0.25, 0.5, 0.75, 1 ], [ '', '', '', '', '' ], [ 0, 0.5, 1 ], [ '', '', '' ], 'time, not to scale', mode === 0 ? 'current and PTC warmth' : 'pressure and current', fs );
					if ( mode === 0 ) {

						const Y = ( v ) => box.y + box.h * ( 1 - v );
						const trip = Y( 1 / 1.2 );
						line( ctx, box.x, trip, box.x + box.w, trip, faded( P.c1, 0.6 ), 1, DASH );
						write( ctx, 'trip, not published', box.x + box.w - 2, trip - small * 0.8, P.c1, small, 'right' );
						// the current as a fraction of the first, and the warmth with its trip at five sixths of the height
						for ( let curve = 0; curve < 2; curve ++ ) {

							const values = curve === 0 ? short.current : short.theta, scale = curve === 0 ? 1 : 1 / 1.2, n = Math.floor( t * ( values.length - 1 ) );
							ctx.beginPath();
							for ( let i = 0; i <= n; i ++ ) {

								const x = X( i / ( values.length - 1 ) ), y = Y( values[ i ] * scale );
								i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

							}

							ctx.strokeStyle = curve === 0 ? P.c3 : P.c1;
							ctx.lineWidth = 2.5;
							ctx.stroke();

						}

						circle( ctx, X( t ), Y( current ), 4.5, P.c3, P.paper, 2 );
						circle( ctx, X( t ), Y( theta / 1.2 ), 4.5, P.c1, P.paper, 2 );
						write( ctx, ampsText( current * 100 ), rx, ry, P.c3, fs, 'left' );
						write( ctx, ratioText( ratio ), rx, ry + fs * 1.45, P.c1, fs, 'left' );

					} else {

						const Y = ( v ) => box.y + box.h * ( 1 - v / 1.75 );
						line( ctx, box.x, Y( 1 ), box.x + box.w, Y( 1 ), faded( P.c0, 0.9 ), 1, DASH );
						write( ctx, 'CID opens', box.x + 3, Y( 1 ) - small * 0.75, GOLD, small, 'left' );
						line( ctx, box.x, Y( OVER.ventAt ), box.x + box.w, Y( OVER.ventAt ), faded( P.c2, 0.9 ), 1, DASH );
						write( ctx, 'vent opens', box.x + box.w - 3, Y( OVER.ventAt ) - small * 0.75, P.c2, small, 'right' );
						ctx.beginPath();
						for ( let i = 0; i <= 160 && i / 160 <= t; i ++ ) {

							overcharge( i / 160, state );
							i === 0 ? ctx.moveTo( X( i / 160 ), Y( state.pressure ) ) : ctx.lineTo( X( i / 160 ), Y( state.pressure ) );

						}

						ctx.strokeStyle = P.c4;
						ctx.lineWidth = 2.5;
						ctx.stroke();
						ctx.beginPath();
						for ( let i = 0; i <= 160 && i / 160 <= t; i ++ ) {

							overcharge( i / 160, state );
							i === 0 ? ctx.moveTo( X( i / 160 ), Y( 0.55 * state.amps / OVER.amps ) ) : ctx.lineTo( X( i / 160 ), Y( 0.55 * state.amps / OVER.amps ) );

						}

						ctx.strokeStyle = P.c3;
						ctx.lineWidth = 2;
						ctx.stroke();
						overcharge( t, state );
						circle( ctx, X( t ), Y( state.pressure ), 4.5, P.c4, P.paper, 2 );
						write( ctx, 'gas pressure, relative', rx, ry, P.c4, fs, 'left' );
						write( ctx, chargeText( state.amps ), rx, ry + fs * 1.45, P.c3, fs, 'left' );

					}

					write( ctx, STORED_FULL, rx, ry + fs * 2.9, P.muted, small, 'left' );

				}
			} );
			fig.segmented( modeEl, 'mode', [ 'Short circuit', 'Overcharge' ], { label: 'What goes wrong' } );
			const slider = fig.slider( timeEl, 't', { label: 'Time since it went wrong', color: P.c3, format: ( v ) => `${ Math.round( v * 100 ) } %` } );
			return fig;

		}
	},
	{
		id: 'age-plating',
		title: 'Lithium plating out when charged cold',
		text: 'Charged too fast for its temperature, the graphite cannot take the <span class="naz-c1">lithium</span> in as fast as it arrives, so the rest comes out of the electrolyte as <span class="naz-c5">metal</span> on the face of the coating and can grow, charge after charge, towards the <span class="naz-c0">separator</span> until it pierces it and shorts the cell, and here how fast graphite takes lithium in is assumed to fall with the square of the cell’s measured resistance as it cools, scaled so that the maker’s rule of at most a quarter of the rated current below 10 °C is just safe.',
		controls: [ 'segmented', 'segmented', 'slider' ],
		build( container, tempEl, rateEl, chargeEl ) {

			const P = palette(), grains = makeGrains( 23 ), lens = { x: 0, y: 0, w: 0, h: 0, x0: 0, y0: 0, k: 1 }, look = { film: 0.7, filmAlpha: 0.8, pores: 1, shrink: 0, warm: 0 };

			// the metal grows from the face of the coating in a few places, each reaching its own share of the way across
			const ROOTS = [ 88, 112, 134 ], REACH = [ 0.55, 0.85, 0.45 ], trees = ROOTS.map( ( y, i ) => dendrite( LAYER.anode, y, ( LAYER.separator - LAYER.anode ) * REACH[ i ], 9 + i * 4 ) );
			const tempText = reading( '{0} °C', 0 ), rateText = reading( 'charging at {0} C, {1} A', 2, 2 ), limitText = reading( 'graphite takes in {0} C at most', 2 ), chargedText = reading( '{0} % charged', 0 );
			const SLOTS = 22;
			let wide = true, playing = 0;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.68 : 1.6,
				animated: true,
				label: 'The face of the graphite coating beside the separator, with lithium arriving and, when charged cold and fast, plating out as metal',
				params: { temp: 1, rate: 1, charge: 0 },
				resize( f ) {

					wide = f.width >= 600;

				},
				update( f, dt ) {

					playing += dt / 12;
					if ( playing > 1.2 ) playing = 0;
					f.params.charge = Math.min( 1, playing );
					slider.set( f.params.charge, true );

				},
				onParam( f, key, value ) {

					if ( key === 'charge' ) playing = value;
					else playing = 0;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.85 );
					const celsius = PLATE_TEMPS[ f.params.temp ], rate = PLATE_RATES[ f.params.rate ], limit = intake( celsius ), excess = Math.max( 0, rate - limit );
					const grown = excess / PLATE_MAX * f.params.charge;
					if ( wide ) aim( lens, W * 0.03, H * 0.06, W * 0.5, H * 0.86, 60, 136, 110 );
					else aim( lens, W * 0.04, H * 0.04, W * 0.92, H * 0.5, 62, 134, 110 );
					paintLayers( ctx, lens, grains, look );

					// the plated metal, grown as far as this charge has taken it
					ctx.lineCap = 'round';
					for ( const tree of trees ) for ( let i = 0; i < tree.length; i += 6 ) {

						const from = tree[ i + 4 ], to = tree[ i + 5 ];
						if ( grown <= from ) continue;
						const u = Math.min( 1, ( grown - from ) / ( to - from ) ), x0 = tree[ i ], y0 = tree[ i + 1 ];
						const x1 = x0 + ( tree[ i + 2 ] - x0 ) * u, y1 = y0 + ( tree[ i + 3 ] - y0 ) * u;
						line( ctx, lensX( lens, x0 ), lensY( lens, y0 ), lensX( lens, x1 ), lensY( lens, y1 ), '#7E8A96', Math.max( 2.5, lens.k * ( 2.2 - 1.2 * from ) ) );
						line( ctx, lensX( lens, x0 ), lensY( lens, y0 ), lensX( lens, x1 ), lensY( lens, y1 ), '#D3DBE2', Math.max( 1, lens.k * ( 0.9 - 0.6 * from ) ) );

					}

					ctx.lineCap = 'butt';

					// lithium arriving through the separator: each slot carries an ion in, and some of them plate
					ctx.save();
					ctx.beginPath();
					ctx.rect( lens.x, lens.y, lens.w, lens.h );
					ctx.clip();
					const share = excess / rate, speed = rate * 1.6, r = Math.max( 2.2, lens.k * 0.9 );
					for ( let j = 0; j < SLOTS; j ++ ) {

						const phase = f.time * speed + j / SLOTS, u = phase % 1, round = Math.floor( phase );
						const lane = 70 + ( ( j * 37 ) % SLOTS ) / SLOTS * 80;
						const plates = ( ( ( j * 7919 + round * 104729 ) % 1000 ) / 1000 ) < share;
						let x, y, alpha = 1;
						if ( u < 0.6 ) {

							x = 136 - ( 136 - LAYER.anode + 1 ) * u / 0.6;
							y = lane + Math.sin( u * 20 + j ) * 1.2;

						} else if ( plates ) {

							const w = ( u - 0.6 ) / 0.4, k = lane < 100 ? 0 : lane < 123 ? 1 : 2;
							x = LAYER.anode - 1 + ( 2 + grown * REACH[ k ] * ( LAYER.separator - LAYER.anode ) ) * w;
							y = lane + ( ROOTS[ k ] - lane ) * w;
							alpha = 1 - smoothstep( 0.7, 1, w );

						} else {

							const w = ( u - 0.6 ) / 0.4;
							x = LAYER.anode - 1 - 9 * w;
							y = lane;
							alpha = 1 - smoothstep( 0.5, 1, w );

						}

						const px = lensX( lens, x ), py = lensY( lens, y );
						if ( py < lens.y || py > lens.y + lens.h ) continue;
						ctx.globalAlpha = alpha;
						circle( ctx, px, py, r, plates && u >= 0.6 ? P.c5 : P.c1, faded( P.ink, 0.6 ), 0.8 );
						ctx.globalAlpha = 1;

					}

					ctx.restore();
					ctx.strokeStyle = faded( P.ink, 0.5 );
					ctx.lineWidth = 1;
					ctx.strokeRect( lens.x, lens.y, lens.w, lens.h );
					write( ctx, 'graphite', lensX( lens, ( lens.x0 + LAYER.anode ) / 2 - 4 ), lens.y + fs * 0.9, P.text, small );
					write( ctx, 'separator', lensX( lens, 110 ), lens.y + fs * 0.9, P.text, small );
					write( ctx, 'oxide', lensX( lens, ( 118 + lens.x0 + lens.w / lens.k ) / 2 ), lens.y + fs * 0.9, P.text, small );
					write( ctx, 'heat-resistance layer', lensX( lens, LAYER.anode - 1 ), lens.y + lens.h - fs * 0.8, P.muted, small, 'right' );
					line( ctx, lensX( lens, 120 ), lens.y + lens.h - fs * 1.8, lensX( lens, 130 ), lens.y + lens.h - fs * 1.8, P.muted, 2 );
					write( ctx, '10 µm', lensX( lens, 125 ), lens.y + lens.h - fs * 0.9, P.muted, small );

					// readings
					const rx = wide ? W * 0.57 : W * 0.06, ry = wide ? H * 0.12 : H * 0.6, step = fs * 1.5;
					write( ctx, tempText( celsius ), rx, ry, P.text, Math.round( fs * 1.2 ), 'left' );
					write( ctx, rateText( rate, rate * 3.25 ), rx, ry + step, P.c1, fs, 'left' );
					write( ctx, limitText( limit ), rx, ry + step * 2, P.text, fs, 'left' );
					write( ctx, 'a limit assumed from the cell’s resistance', rx, ry + step * 2.75, P.muted, small, 'left' );
					write( ctx, excess > 0 ? 'the rest plates out as metal' : 'all of it slips in between the planes', rx, ry + step * 3.75, excess > 0 ? P.c5 : P.c2, fs, 'left' );
					write( ctx, chargedText( f.params.charge * 100 ), rx, ry + step * 4.75, P.muted, fs, 'left' );
					write( ctx, celsius < 0 ? 'the maker allows no charging' : celsius < 10 ? 'the maker’s rule below 10 °C:' : 'the maker’s standard charge:', rx, ry + step * 5.75, P.muted, small, 'left' );
					write( ctx, celsius < 0 ? 'below 0 °C' : celsius < 10 ? 'at most 0.25 C' : '0.5 C', rx, ry + step * 6.45, P.muted, small, 'left' );

				}
			} );
			fig.segmented( tempEl, 'temp', [ '25 °C', '0 °C', '−10 °C' ], { label: 'Temperature of the cell' } );
			fig.segmented( rateEl, 'rate', [ '0.25 C', '0.5 C' ], { label: 'Charging current' } );
			const slider = fig.slider( chargeEl, 'charge', { label: 'How far the charge has gone', color: P.c1, format: ( v ) => `${ Math.round( v * 100 ) } %` } );
			return fig;

		}
	},
	{
		id: 'age-runaway',
		title: 'Thermal runaway, step by step',
		text: 'Once something heats a cell far enough, each step of its breakdown gives out heat that drives the next, the <span class="naz-c4">film</span> on the graphite failing first, then the <span class="naz-c0">separator</span> melting and pulling back, the <span class="naz-c3">oxide</span> letting go of oxygen and the electrolyte burning until the vent opens, and since no open measurement of this cell’s runaway was found the steps are shown in order without temperatures, against the 43 kilojoules a full cell holds.',
		controls: [ 'slider' ],
		build( container, stepEl ) {

			const P = palette(), grains = makeGrains( 31 ), lens = { x: 0, y: 0, w: 0, h: 0, x0: 0, y0: 0, k: 1 }, look = { film: 0.8, filmAlpha: 1, pores: 1, shrink: 0, warm: 0 };
			const bubbles = new Float32Array( 60 * 3 ), r0 = seededRandom( 17 );
			for ( let i = 0; i < bubbles.length; i ++ ) bubbles[ i ] = r0();
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.5 : 1.55,
				animated: true,
				label: 'The layers of the cell breaking down in turn as it heats, beside the chain of steps of thermal runaway',
				params: { step: 0 },
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.85 ), s = f.params.step;

					// the layers, changing step by step
					look.filmAlpha = 1 - smoothstep( 0.6, 1.4, s );
					look.pores = 1 - smoothstep( 1.6, 2.1, s );
					look.shrink = 5 * smoothstep( 2.1, 2.8, s );
					look.warm = Math.min( 1, s / 5 ) * 0.85;
					if ( wide ) aim( lens, W * 0.03, H * 0.08, W * 0.45, H * 0.84, 40, 200, 110 );
					else aim( lens, W * 0.04, H * 0.03, W * 0.92, H * 0.37, 40, 200, 110 );
					paintLayers( ctx, lens, grains, look );

					// the spot where it started: a short through the separator glowing
					const glow = smoothstep( 0, 0.4, s ) * ( 1 - 0.4 * smoothstep( 4.5, 5, s ) );
					const gx = lensX( lens, 110 ), gy = lensY( lens, 110 ), gr = lens.k * ( 6 + 30 * smoothstep( 0, 5, s ) );
					if ( glow > 0 ) {

						ctx.globalAlpha = 0.35 * glow;
						circle( ctx, gx, gy, gr, P.c5, null );
						ctx.globalAlpha = 0.5 * glow;
						circle( ctx, gx, gy, gr * 0.45, P.c5, null );
						ctx.globalAlpha = 1;
						line( ctx, lensX( lens, LAYER.anode - 1 ), gy, lensX( lens, LAYER.separator + 1 ), gy, '#8E9AA6', Math.max( 2, lens.k * 1.2 ) );

					}

					// gas from the film and the electrolyte, oxygen from the oxide
					ctx.save();
					ctx.beginPath();
					ctx.rect( lens.x, lens.y, lens.w, lens.h );
					ctx.clip();
					for ( let i = 0; i < 60; i ++ ) {

						const a = bubbles[ i * 3 ], b = bubbles[ i * 3 + 1 ], c = bubbles[ i * 3 + 2 ];
						const oxygen = i < 20, show = oxygen ? smoothstep( 2.8 + c * 0.6, 3.4 + c * 0.6, s ) : smoothstep( 0.8 + c * 3.4, 1.2 + c * 3.4, s );
						if ( show <= 0 ) continue;
						const x = oxygen ? 120 + a * 70 : 44 + a * 56, rise = ( f.time * ( 8 + 10 * b ) + c * 200 ) % 220;
						const y = lens.y0 + lens.h / lens.k - rise;
						circle( ctx, lensX( lens, x ), lensY( lens, y ), lens.k * ( 1.2 + 1.6 * b ), oxygen ? faded( P.c3, 0.35 * show ) : faded( P.paper, 0.75 * show ), oxygen ? faded( P.c3, show ) : faded( P.muted, show ), 1 );

					}

					ctx.restore();

					// the vent opening: the gas rushes up and out
					const vent = smoothstep( 4.6, 5, s );
					if ( vent > 0 ) arrow( ctx, lens.x + lens.w / 2, lens.y + lens.h * 0.4, lens.x + lens.w / 2, lens.y + 6, faded( P.muted, 0.8 * vent ), { width: 6, headWidth: 22, headLength: 18 } );
					ctx.strokeStyle = faded( P.ink, 0.5 );
					ctx.lineWidth = 1;
					ctx.strokeRect( lens.x, lens.y, lens.w, lens.h );
					write( ctx, 'graphite', lensX( lens, 70 ), lens.y + lens.h - fs * 0.8, P.text, small );
					write( ctx, 'oxide', lensX( lens, 156 ), lens.y + lens.h - fs * 0.8, P.text, small );

					// the chain of steps, each lit as it comes, with heat feeding the next
					const cx = wide ? W * 0.52 : W * 0.06, cy = wide ? H * 0.07 : H * 0.45, gap = wide ? H * 0.118 : H * 0.062;
					for ( let i = 0; i < STEPS.length; i ++ ) {

						const lit = smoothstep( i - 0.5, i, s ), now = 1 - Math.min( 1, Math.abs( s - i ) * 1.5 ), y = cy + gap * i;
						circle( ctx, cx + 8, y, 7, lit > 0.5 ? mix( P.c1, P.c5, i / 5 ) : P.paper, faded( P.ink, 0.6 ), 1.2 );
						write( ctx, STEPS[ i ][ 0 ], cx + 24, y, P.text, fs, 'left', 0.35 + 0.65 * lit );
						if ( wide || now > 0 ) write( ctx, STEPS[ i ][ 1 ], cx + 24, y + fs * 1.05, P.muted, small, 'left', wide ? 0.25 + 0.75 * Math.max( now, 0.4 * lit ) : now );
						if ( i > 0 ) line( ctx, cx + 8, y - gap + 8, cx + 8, y - 8, faded( P.c5, 0.25 + 0.6 * lit ), 2 );

					}

					write( ctx, 'hotter at each step, but no measured', cx, cy + gap * STEPS.length + fs * ( wide ? 0.2 : 0.6 ), P.c5, small, 'left' );
					write( ctx, 'temperatures for this cell', cx, cy + gap * STEPS.length + fs * ( wide ? 1.2 : 1.6 ), P.c5, small, 'left' );
					write( ctx, STORED_CELL, cx, cy + gap * STEPS.length + fs * ( wide ? 2.5 : 2.9 ), P.muted, small, 'left' );

				}
			} );
			fig.slider( stepEl, 'step', { label: 'Step of the runaway', color: P.c5, map: ( v ) => v * 5, unmap: ( v ) => v / 5, format: ( v ) => STEPS[ Math.round( v * 5 ) ][ 0 ] } );
			return fig;

		}
	}
];
