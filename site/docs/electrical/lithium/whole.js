// The cell as a whole: in your hand beside the torch's D cell, taken apart along its axis, its winding unrolled into the
// ribbon it is made from, and, closing the article, the two cells side by side once more with what each does with its charge.
import { Euler, Quaternion, Vector3 } from 'naz.js';
import { Figure, Orbit, Section, circle, font, label, labelSize, line, palette, place, reading, smoothstep, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper, shape } from '../../computers/microcontrollers/shared.js';
import { CELL as D, cellModel, reacted } from '../torch/battery.js';
import { AMOUNTS, APART, CellModel, NCR, RATINGS, ROLL, STATIONS, WINDING } from './model.js';

/** How far apart the two cells stand, mm, between their sides. */
const GAP = 7;

/** Where the lithium cell's axis and the D cell's axis stand along X, so that the pair is centred on x = 0. */
const PAIR = ( () => {

	const r = NCR.sleeved.diameter / 2, total = 2 * r + GAP + 2 * D.radius;
	return { li: - total / 2 + r, d: total / 2 - D.radius };

} )();

/** The D cell's figures on the torch's own lighting load, from the torch article: 11.7 A h and 12.6 W h to 0.8 V, 139 g. */
const D_CELL = { amps: 11.7, energy: 12.6, mass: 139 };

/**
 * Writes lines of text in a block, the first in a colour of its own.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<string>} lines
 * @param {number} x
 * @param {number} y - The middle of the first line, px.
 * @param {string} align
 * @param {string} color - Of the first line.
 * @param {number} [alpha=1]
 * @return {number} The height used, px.
 */
function block( ctx, lines, x, y, align, color, alpha = 1 ) {

	const P = palette(), size = labelSize( 14 ), step = size * 1.35;
	for ( let i = 0; i < lines.length; i ++ ) write( ctx, lines[ i ], x, y + i * step, i === 0 ? color : P.text, size, align, alpha );
	return lines.length * step;

}

/** A pair of cells standing side by side at one scale: the NCR18650B on the left, the torch's D cell on the right. */
function pair( s, options ) {

	const cell = new CellModel( options ), d = cellModel();
	cell.root.position.x = PAIR.li;
	d.root.position.x = PAIR.d;
	s.root.add( cell.root, d.root );
	return { cell, d };

}

/**
 * A drag that only rolls a long model about its own axis, which keeps the room it takes on the screen the same however it
 * is rolled: an `Orbit` whose pitch, or yaw, is read as the roll.
 *
 * @param {boolean} upright - The model stands up the screen, so a sideways drag rolls it.
 * @return {Orbit}
 */
function roller( upright ) {

	return upright ? new Orbit( { yaw: 0, pitchLimits: [ 0, 0 ] } ) : new Orbit( { pitch: 0, yawLimits: [ 0, 0 ], pitchLimits: [ - 1e9, 1e9 ] } );

}

const _axis = new Vector3();

/**
 * How far a cylinder of radius `rho` round the model's Y axis, from y0 to y1, reaches across and up the screen when the
 * model is turned by `q`; a roll about the axis does not change it.
 *
 * @param {Quaternion} q
 * @param {number} y0
 * @param {number} y1
 * @param {number} rho
 * @param {Object} out - Receives hx and hy, half the reach each way.
 * @return {Object} out
 */
function reach( q, y0, y1, rho, out ) {

	const a = _axis.set( 0, 1, 0 ).applyQuaternion( q ), half = ( y1 - y0 ) / 2;
	out.hx = Math.abs( a.x ) * half + rho * Math.sqrt( Math.max( 0, 1 - a.x * a.x ) );
	out.hy = Math.abs( a.y ) * half + rho * Math.sqrt( Math.max( 0, 1 - a.y * a.y ) );
	return out;

}

/**
 * Names points of a long model laid across the figure in two rows, above and below it, each joined to its point by a thin
 * line; the names keep the order of their points from left to right, so that the lines never cross. Each name can carry
 * a second, smaller line.
 *
 * @param {Array<Object>} items - { text, note, object, anchor } of each point.
 * @return {Function} `draw( f, ctx, camera, alpha, top, bottom )`, with the middles of the two rows in px.
 */
function rows( items ) {

	const all = items.map( ( it ) => Object.assign( { at: { x: 0, y: 0, z: 0, visible: false }, lx: 0, w: 0 }, it ) );
	const byX = ( a, b ) => a.at.x - b.at.x, upper = [], lower = [];
	return ( f, ctx, camera, alpha, top, bottom ) => {

		if ( alpha <= 0 ) return;
		const P = palette(), size = labelSize( 14 ), small = labelSize( 12 );
		for ( const it of all ) place( f, it.object, camera, it.anchor.x, it.anchor.y, it.anchor.z, it.at );
		all.sort( byX );
		upper.length = lower.length = 0;
		all.forEach( ( it, i ) => ( i % 2 === 0 ? upper : lower ).push( it ) );
		for ( const side of [ upper, lower ] ) {

			for ( const it of side ) {

				ctx.font = font( size );
				const a = ctx.measureText( it.text ).width;
				ctx.font = font( small );
				it.w = Math.max( a, it.note ? ctx.measureText( it.note ).width : 0 ) + 10;

			}

			const last = side.length - 1;
			for ( let i = 0; i <= last; i ++ ) side[ i ].lx = Math.max( side[ i ].at.x, i > 0 ? side[ i - 1 ].lx + ( side[ i - 1 ].w + side[ i ].w ) / 2 : side[ i ].w / 2 + 2 );
			for ( let i = last; i >= 0; i -- ) side[ i ].lx = Math.min( side[ i ].lx, i < last ? side[ i + 1 ].lx - ( side[ i + 1 ].w + side[ i ].w ) / 2 : f.width - side[ i ].w / 2 - 2 );
			const y = side === upper ? top : bottom, edge = side === upper ? y + small * 1.1 : y - size * 0.95;
			for ( const it of side ) {

				ctx.save();
				ctx.globalAlpha *= alpha;
				line( ctx, it.at.x, it.at.y, it.lx, edge, withAlpha( P.ink, 0.45 ), 1 );
				circle( ctx, it.at.x, it.at.y, 2.2, P.ink );
				ctx.restore();
				write( ctx, it.text, it.lx, y - small * 0.45, it.color || P.text, size, 'center', alpha );
				if ( it.note ) write( ctx, it.note, it.lx, y + size * 0.6, P.muted, small, 'center', alpha );

			}

		}

	};

}

/**
 * Names points of a long model standing up the figure in two columns at its sides, as `rows` does across it.
 *
 * @param {Array<Object>} items
 * @return {Function} `draw( f, ctx, camera, alpha )`.
 */
function sides( items ) {

	const all = items.map( ( it ) => Object.assign( { at: { x: 0, y: 0, z: 0, visible: false }, ly: 0 }, it ) );
	const byY = ( a, b ) => a.at.y - b.at.y, left = [], right = [];
	return ( f, ctx, camera, alpha ) => {

		if ( alpha <= 0 ) return;
		const P = palette(), size = labelSize( 14 ), small = labelSize( 12 ), gap = size * 2.6;
		for ( const it of all ) place( f, it.object, camera, it.anchor.x, it.anchor.y, it.anchor.z, it.at );
		all.sort( byY );
		left.length = right.length = 0;
		all.forEach( ( it, i ) => ( i % 2 === 0 ? left : right ).push( it ) );
		for ( const side of [ left, right ] ) {

			const last = side.length - 1, low = f.height - gap * 0.5;
			for ( let i = 0; i <= last; i ++ ) side[ i ].ly = Math.max( side[ i ].at.y, i > 0 ? side[ i - 1 ].ly + gap : gap * 0.5 );
			for ( let i = last; i >= 0; i -- ) side[ i ].ly = Math.min( side[ i ].ly, i < last ? side[ i + 1 ].ly - gap : low );
			const onLeft = side === left;
			for ( const it of side ) {

				ctx.font = font( size );
				const a = ctx.measureText( it.text ).width;
				ctx.font = font( small );
				const w = Math.max( a, it.note ? ctx.measureText( it.note ).width : 0 ) + 8;
				const lx = onLeft ? w : f.width - w, tx = onLeft ? 4 : f.width - 4;
				ctx.save();
				ctx.globalAlpha *= alpha;
				line( ctx, it.at.x, it.at.y, lx, it.ly, withAlpha( P.ink, 0.45 ), 1 );
				circle( ctx, it.at.x, it.at.y, 2.2, P.ink );
				ctx.restore();
				label( ctx, it.text, tx, it.ly - small * 0.5, { color: it.color || P.text, size, align: onLeft ? 'left' : 'right', alpha } );
				if ( it.note ) label( ctx, it.note, tx, it.ly + size * 0.55, { color: P.muted, size: small, align: onLeft ? 'left' : 'right', alpha } );

			}

		}

	};

}

/** A point on the side of a part that the reader faces, at radius `r` and height `y`, in the part's group. */
const facing = ( r, y, a = 0.6 ) => ( { x: - r * Math.sin( a ), y, z: r * Math.cos( a ) } );

export const figures = [
	{
		id: 'li-hand',
		title: 'The cell in your hand',
		text: 'This is a Panasonic NCR18650B, 18 millimetres across and 65 long, drawn here in the teal-green sleeve it is usually sold in, standing beside the torch\'s D cell at the same scale, and although it weighs a third as much it gives over twice the voltage and nearly the same energy, because it is a rechargeable lithium-ion cell rather than an alkaline one.',
		controls: [ 'segmented' ],
		build( container, sleeveEl ) {

			const P = palette(), s = stage( { euler: [ 0.32, - 0.55, 0 ] } ), { cell } = pair( s );
			const middle = new Vector3( 0, NCR.height / 2, 0 ), keep = keeper( s.root, middle ), view = { width: 0, height: 0 };
			const left = [
				[ 'Panasonic NCR18650B', '18.5 × 65.3 mm in its sleeve', `${ RATINGS.nominal } V, ${ RATINGS.capacity.typical } mAh`, `${ AMOUNTS.energy[ 0 ] } Wh, ${ NCR.mass } g`, 'rechargeable' ],
				[ 'Panasonic NCR18650B', '18.2 × 64.93 mm bare', `${ RATINGS.nominal } V, ${ RATINGS.capacity.typical } mAh`, `${ AMOUNTS.energy[ 0 ] } Wh in ${ NCR.mass } g, rechargeable` ]
			];
			const right = [ 'Energizer E95, a D cell', `${ ( D.radius * 2 ).toFixed( 1 ) } × ${ D.height } mm`, `1.5 V, ${ D_CELL.amps } Ah on the torch`, `${ D_CELL.energy } Wh, ${ D_CELL.mass } g`, 'used once' ];
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'A lithium-ion 18650 cell standing beside a D cell at the same scale, with the published size, voltage, charge, energy and weight of each',
				params: { bare: 0 },
				draw( f, ctx ) {

					cell.show( { sleeve: f.params.bare === 0 } );
					const size = labelSize( 14 ), band = size * 1.35 * 5 + size * 0.8;
					view.width = f.width;
					view.height = f.height - band;
					s.frame( view, keep( view ), middle );
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					const y = view.height + size * 0.7;
					block( ctx, left[ f.params.bare ], 8, y, 'left', P.c3 );
					block( ctx, right, f.width - 8, y, 'right', P.text );

				}
			} );
			fig.segmented( sleeveEl, 'bare', [ 'In its sleeve', 'Bare' ], { label: 'Sleeve' } );
			return fig;

		}
	},
	{
		id: 'li-apart',
		title: 'Taking it apart',
		text: 'Slide it apart along its axis and the can comes off the bottom while the parts of the cap lift off the top in the order they are stacked, the top cover that is the positive pole, a PTC ring that limits a short circuit, a scored vent disc, the current-interrupt disc beneath it, the gasket that seals them and an insulator over the winding, and the names carry the maker\'s part numbers where it gives one while the note under each says how its shape is known, since the scans of this cell show the stack and the maker names the parts but nobody publishes the thickness of each disc.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), cell = new CellModel(), G = cell.groups, upright = window.innerWidth < 600, s = stage( { drag: false } );
			s.root.add( cell.root );
			const control = roller( upright );
			const base = new Quaternion().setFromEuler( upright ? new Euler( 0.35, 0, 0 ) : new Euler( 0.28, - 0.5, - Math.PI / 2 ) );
			const q = new Quaternion(), roll = new Quaternion(), along = new Vector3( 0, 1, 0 ), box = {}, middle = new Vector3();
			const S = STATIONS, lo = APART.can, hi = S.top + APART.cover, rho = NCR.sleeved.diameter / 2;
			const name = ( text, note, object, anchor, color ) => ( { text, note, object, anchor, color } );
			const items = [
				name( 'sleeve', 'size printed', G.sleeve, facing( 9.2, 20 ) ),
				name( '8 can (−)', 'wall measured', G.can, facing( 9.1, 50, - 0.6 ) ),
				name( '5 insulator', 'size assumed', G.lowerInsulator, facing( 7, S.lowerInsulator[ 1 ] ) ),
				name( 'anode tab', 'place published', cell.meshes.anodeTab, cell.tabs.anode, P.c2 ),
				name( 'jelly roll', 'turns measured', G.roll, facing( 8.8, 30 ), P.c3 ),
				name( 'centre pin', 'measured', G.roll, { x: WINDING.pin.offset, y: S.winding[ 1 ] - 0.3, z: 1.25 } ),
				name( '4 cathode tab', 'place published', cell.meshes.cathodeTab, cell.tabs.cathode, P.c3 ),
				name( '5 insulator', 'size assumed', G.upperInsulator, facing( 7, S.upperInsulator[ 1 ] ) ),
				name( '3 gasket', 'shape assumed', G.gasket, facing( 8.9, 63 ) ),
				name( '10 CID disc', 'size assumed', G.cid, facing( 6.4, S.cid[ 1 ] ) ),
				name( '11 vent disc', 'size assumed', G.vent, facing( 7.5, S.vent[ 1 ] ) ),
				name( '2 PTC ring', 'size assumed', G.ptc, facing( 8.4, S.ptc[ 1 ] ) ),
				name( '1 top cover (+)', 'size printed', G.cover, { x: 0, y: S.top, z: 0 } )
			];
			const named = upright ? sides( items ) : rows( items );
			const fig = new Figure( container, {
				aspect: upright ? 0.56 : 2.2,
				control,
				label: 'The lithium-ion cell taken apart along its axis into its can, sleeve, winding, insulators and the stacked parts of its cap, each named with how its shape is known',
				params: { t: 0.85 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					cell.explode( t );
					roll.setFromAxisAngle( along, upright ? control.yaw : control.pitch );
					q.copy( base ).multiply( roll );
					// frame the length the parts reach, which a roll does not change
					const y0 = lo * t, y1 = S.top + ( hi - S.top ) * t;
					reach( q, y0, y1, rho, box );
					const band = labelSize( 14 ) * 3.2, side = labelSize( 14 ) * 9;
					const H = upright ? Math.max( box.hy * f.height / ( f.height - band ), box.hx * f.height / ( f.width - 2 * side ) ) : Math.max( box.hx * f.height / f.width, box.hy * f.height / ( f.height - 2 * band ) );
					middle.set( 0, ( y0 + y1 ) / 2, 0 );
					s.frame( f, H * 1.06, middle, q );
					f.renderScene( s.scene, s.camera );
					named( f, ctx, s.camera, smoothstep( 0.55, 0.8, f.params.t ), band * 0.42, f.height - band * 0.42 );

				}
			} );
			fig.model = cell;
			fig.slider( sliderEl, 't', { label: 'How far the cell is taken apart', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'li-unroll',
		title: 'Unrolling the jelly roll',
		text: 'Inside the can is one long ribbon of four layers rolled up tight, a <span class="naz-c3">cathode</span> coated on both sides of an aluminium foil, a thin separator, an <span class="naz-c2">anode</span> coated on both sides of a copper foil and a second separator, and unrolling it lays out about 0.57 metres of ribbon 58 millimetres wide from 17 turns, as worked out from scans of this very cell, while the thickness of each layer, which nobody publishes, is assumed so that the four add up to the measured 0.41 millimetres a turn.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), cell = new CellModel(), s = stage( { drag: false } ), done = {};
			s.root.add( cell.root );
			cell.show( { sleeve: false, can: false, lowerInsulator: false, upperInsulator: false, gasket: false, cid: false, vent: false, ptc: false, cover: false, pin: false } );
			// the ribbon is laid on a floor seen from a little above and in front, the roll's axis running into the page
			const q = new Quaternion().setFromEuler( new Euler( - Math.PI / 2 + 0.85, 0, 0 ) ).premultiply( new Quaternion().setFromEuler( new Euler( 0, - 0.3, 0 ) ) );
			const qi = q.clone().invert(), corner = new Vector3(), middle = new Vector3(), view = { width: 0, height: 0, top: 0 }, mark = new Vector3(), at = { x: 0, y: 0, z: 0, visible: false };
			const [ wy0, wy1 ] = WINDING.width.separator, spread = 7, deep = 3 * spread * 0.15 + 0.45;
			const length = reading( '{0} of {1} m laid flat', 2, 2 ), turns = reading( '{0} of {1} turns', 1, 1 ), area = reading( '{0} cm² of separator', 0 );
			const lines = [ '', '', '' ], counts = Array.from( { length: 20 }, ( _, k ) => String( k ) );
			const T = WINDING.thickness, um = ( v ) => Math.round( v * 1000 );
			const legend = [
				[ `separator ${ um( T.separator ) } µm`, P.muted ],
				[ `cathode ${ um( T.cathode ) } + ${ um( T.aluminium ) } + ${ um( T.cathode ) } µm`, P.c3 ],
				[ `separator ${ um( T.separator ) } µm`, P.muted ],
				[ `anode ${ um( T.anode ) } + ${ um( T.copper ) } + ${ um( T.anode ) } µm`, P.c2 ],
				[ 'thicknesses assumed', P.muted ]
			];
			const fig = new Figure( container, {
				aspect: shape( 1.7 ),
				label: 'The rolled electrodes of the cell unrolling into a long flat ribbon, with the length, turns and area laid out so far',
				params: { t: 0.5 },
				draw( f, ctx ) {

					const t = f.params.t;
					cell.unroll( t, spread ).progress( done );
					// frame the box the roll and the ribbon fill, as the camera sees it
					const r = done.radius + 0.45, x0 = Math.min( - r, 0 ), x1 = done.centre + r, z0 = - WINDING.outer - deep, z1 = - WINDING.outer + 2 * r;
					let ax = Infinity, bx = - Infinity, ay = Infinity, by = - Infinity;
					for ( let i = 0; i < 8; i ++ ) {

						corner.set( i & 1 ? x1 : x0, i & 2 ? wy1 : wy0 - 3 * spread * Math.min( 1, done.length / 25 ), i & 4 ? z1 : z0 ).applyQuaternion( q );
						ax = Math.min( ax, corner.x );
						bx = Math.max( bx, corner.x );
						ay = Math.min( ay, corner.y );
						by = Math.max( by, corner.y );

					}

					const size = labelSize( 14 ), band = size * 1.35 * 5 + size;
					view.width = f.width;
					view.height = f.height - band;
					view.top = band;
					middle.set( ( ax + bx ) / 2, ( ay + by ) / 2, 0 ).applyQuaternion( qi );
					const half = Math.max( ( by - ay ) / 2, ( bx - ax ) / 2 * view.height / view.width ) * 1.06;
					s.frame( view, half, middle, q );
					f.renderScene( s.scene, s.camera, 0, band, view.width, view.height );
					// a tick at every turn laid flat, counted from the outer end
					for ( let k = 1; k <= Math.floor( done.turns + 1e-6 ); k ++ ) {

						cell.windingPoint( ROLL.turns - k, WINDING.thickness.separator * 2 + WINDING.thickness.cathode * 2 + WINDING.thickness.aluminium, WINDING.width.anode[ 0 ], mark, 3 );
						place( view, cell.root, s.camera, mark.x, mark.y, mark.z, at );
						line( ctx, at.x, at.y, at.x, at.y + size * 0.6, P.ink, 1 );
						if ( k % 5 === 0 || k === 1 ) write( ctx, counts[ k ], at.x, at.y + size * 1.2, P.text, labelSize( 12 ) );

					}

					for ( let i = 0; i < legend.length; i ++ ) write( ctx, legend[ i ][ 0 ], 8, size * ( 0.9 + 1.35 * i ), legend[ i ][ 1 ], size, 'left' );
					lines[ 0 ] = length( done.length / 1000, ROLL.length / 1000 );
					lines[ 1 ] = turns( done.turns, ROLL.turns );
					lines[ 2 ] = area( done.area );
					block( ctx, lines, f.width - 8, size * 0.9, 'right', P.text );

				}
			} );
			fig.model = cell;
			fig.slider( sliderEl, 't', { label: 'How far the winding is unrolled', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'li-close',
		title: 'Used up, or only moved',
		text: 'Here are the two cells once more, cut open, and as you draw their charge the torch\'s D cell turns its <span class="naz-c2">zinc</span> into zinc oxide, about 14 grams of it by the time it is flat, which no charger can turn back, while the lithium cell only carries its 0.87 grams of lithium out of the <span class="naz-c2">graphite</span> and into the <span class="naz-c3">nickel oxide</span>, from where a charger pushes it back, which is the whole difference between a cell that is thrown away and one that is charged again some hundreds of times.',
		controls: [ 'slider' ],
		build( container, drawnEl ) {

			const P = palette(), s = stage( { euler: [ 0.25, - 0.5, 0 ] } ), { cell, d } = pair( s );
			const middle = new Vector3( 0, NCR.height / 2, 0 ), keep = keeper( s.root, middle ), view = { width: 0, height: 0 };
			cell.cut( 'along' );
			const section = new Section( d.root );
			d.cut( section );
			const zinc = reading( '{0} g of zinc used up', 1 ), lithium = reading( '{0} g of lithium moved', 2 ), out = {};
			const moved = [ 'lithium-ion', '', 'a charger moves it back' ], used = [ 'alkaline', '', 'gone for good' ];
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The lithium-ion cell and the D cell cut open side by side, the zinc of one used up and the lithium of the other moved from anode to cathode as their charge is drawn',
				params: { drawn: 0.5 },
				draw( f, ctx ) {

					const k = f.params.drawn;
					cell.state( 1 - k );
					d.use( k );
					const size = labelSize( 14 ), band = size * 1.35 * 3 + size * 0.8;
					view.width = f.width;
					view.height = f.height - band;
					s.frame( view, keep( view ), middle );
					cell.update();
					section.update();
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					reacted( k * D_CELL.amps, out );
					const y = view.height + size * 0.7;
					moved[ 1 ] = lithium( k * AMOUNTS.lithium );
					used[ 1 ] = zinc( out.zinc );
					block( ctx, moved, 8, y, 'left', P.c3 );
					block( ctx, used, f.width - 8, y, 'right', P.c2 );

				}
			} );
			fig.model = cell;
			fig.slider( drawnEl, 'drawn', { label: 'Share of each cell\'s charge drawn', format: ( t ) => `${ Math.round( t * 100 ) } %`, color: P.c3 } );
			return fig;

		}
	}
];
