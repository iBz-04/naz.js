// The torch as a whole: lit in the hand, and taken apart along its length.
import { Euler, Quaternion, Vector3 } from 'naz.js';
import { Figure, Orbit, circle, font, label, labelSize, line, palette, place, reading, smoothstep, tablet, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper, shape } from '../../computers/microcontrollers/shared.js';
import { TORCH, TorchModel } from './model.js';

// the maker's published figures for the torch
const READINGS = [ '27 lumens', '10,627 candela', '206 m beam', '8 h 30 min', '674 g with cells' ];

/**
 * Lays a list of short texts out in rows as wide as the figure and writes them on tablets.
 *
 * @param {Figure} f
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<string>} texts
 * @param {number} bottom - Where the lowest row's middle goes, px.
 * @param {string} color
 * @param {boolean} [dry=false] - Only measure.
 * @return {number} The height the rows take, px.
 */
function tablets( f, ctx, texts, bottom, color, dry = false ) {

	const size = labelSize( 15 ), gap = size * 0.7, h = size * 2.1;
	ctx.font = font( size );
	const widths = texts.map( ( t ) => ctx.measureText( t ).width + size * 1.2 );
	const rows = [[]];
	let used = 0;
	widths.forEach( ( w, i ) => {

		if ( used + w > f.width - 16 && rows[ rows.length - 1 ].length > 0 ) {

			rows.push( [] );
			used = 0;

		}

		rows[ rows.length - 1 ].push( i );
		used += w + gap;

	} );
	if ( dry ) return rows.length * h;
	rows.forEach( ( row, k ) => {

		const total = row.reduce( ( s, i ) => s + widths[ i ] + gap, - gap );
		let x = ( f.width - total ) / 2;
		const y = bottom - ( rows.length - 1 - k ) * h;
		for ( const i of row ) {

			tablet( ctx, texts[ i ], x + widths[ i ] / 2, y, color );
			x += widths[ i ] + gap;

		}

	} );
	return rows.length * h;

}

/**
 * A drag that only rolls a long model about its own axis, which keeps the room it takes on the screen the same however it
 * is rolled. It is an `Orbit` whose pitch, or yaw, is read as the roll.
 *
 * @param {boolean} upright - The model stands up the screen, so a sideways drag rolls it.
 * @return {Orbit}
 */
function roller( upright ) {

	return upright ? new Orbit( { yaw: 0, pitchLimits: [ 0, 0 ] } ) : new Orbit( { pitch: 0, yawLimits: [ 0, 0 ], pitchLimits: [ - 1e9, 1e9 ] } );

}

/**
 * Names points of a long model laid across the figure in two rows, above and below it, each joined to its point by a thin
 * line; the names keep the order of their points from left to right, so that the lines never cross.
 *
 * @param {Array<Object>} items - { text, note, object, anchor } of each point; `note` is a second, smaller line.
 * @return {Function} `draw( f, ctx, camera, alpha, top, bottom )`, with the middles of the two rows in px.
 */
function rows( items ) {

	const all = items.map( ( it ) => Object.assign( { at: { x: 0, y: 0, z: 0, visible: false }, lx: 0, w: 0, above: true }, it ) );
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
				it.w = Math.max( ctx.measureText( it.text ).width, it.note ? ( ctx.font = font( small ), ctx.measureText( it.note ).width ) : 0 ) + 10;

			}

			// spread the names out from left to right, then pull them back inside the figure from the right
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
				if ( it.note ) write( ctx, it.note, it.lx, y + size * 0.6, P.muted || withAlpha( P.text, 0.6 ), small, 'center', alpha );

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
				const w = Math.max( ctx.measureText( it.text ).width, it.note ? ( ctx.font = font( small ), ctx.measureText( it.note ).width ) : 0 ) + 8;
				const lx = onLeft ? w : f.width - w, tx = onLeft ? 4 : f.width - 4;
				ctx.save();
				ctx.globalAlpha *= alpha;
				line( ctx, it.at.x, it.at.y, lx, it.ly, withAlpha( P.ink, 0.45 ), 1 );
				circle( ctx, it.at.x, it.at.y, 2.2, P.ink );
				ctx.restore();
				label( ctx, it.text, tx, it.ly - small * 0.5, { color: it.color || P.text, size, align: onLeft ? 'left' : 'right', alpha } );
				if ( it.note ) label( ctx, it.note, tx, it.ly + size * 0.55, { color: withAlpha( P.text, 0.6 ), size: small, align: onLeft ? 'left' : 'right', alpha } );

			}

		}

	};

}

/**
 * How far a cylinder of radius `rho` round a model's axis, from x0 to x1, reaches across and up the screen when the model is
 * turned by `q`; a roll about the axis does not change it.
 *
 * @param {Quaternion} q
 * @param {number} x0
 * @param {number} x1
 * @param {number} rho
 * @param {Object} out - Receives cx, cy (where the middle of the axis lands) and hx, hy (half the reach each way).
 * @return {Object} out
 */
function reach( q, x0, x1, rho, out ) {

	const a = _axis.set( 1, 0, 0 ).applyQuaternion( q ), half = ( x1 - x0 ) / 2, mid = ( x0 + x1 ) / 2;
	out.cx = a.x * mid;
	out.cy = a.y * mid;
	out.hx = Math.abs( a.x ) * half + rho * Math.sqrt( Math.max( 0, 1 - a.x * a.x ) );
	out.hy = Math.abs( a.y ) * half + rho * Math.sqrt( Math.max( 0, 1 - a.y * a.y ) );
	return out;

}

const _axis = new Vector3();

export const figures = [
	{
		id: 'torch-whole',
		title: 'The torch in your hand',
		text: 'This is a Maglite two-cell D torch, 254 millimetres long and 57 across the head, which you can turn to look at from any side or straight into its lit face, and turning the head with the slider moves the reflector forward past the lamp, so that the narrow <span class="naz-c0">spot</span> spreads into a wide flood whose angle is worked out here by tracing rays off the mirror.',
		controls: [ 'slider', 'segmented' ],
		build( container, focusEl, lightEl ) {

			const P = palette(), torch = new TorchModel( { beam: 80 } ), middle = new Vector3( - 45, 0, 0 );
			const s = stage( { euler: [ 0.32, 0.78, 0 ] } );
			s.root.add( torch.root );
			torch.focus( 1 ).light( 1 );
			torch.root.updateMatrixWorld( true );
			const keep = keeper( torch.body, middle );
			const angle = reading( '{0}° beam', 0 ), view = { width: 0, height: 0 };
			const fig = new Figure( container, {
				aspect: shape( 1.2 ),
				control: s.control,
				label: 'A black two-cell torch, lit, which can be turned and whose head can be turned from spot to flood',
				params: { focus: 0, on: 1 },
				draw( f, ctx ) {

					torch.focus( f.params.focus ).light( f.params.on );
					// the torch above the maker's figures
					const band = tablets( f, ctx, READINGS, 0, P.text, true ) + 8;
					view.width = f.width;
					view.height = f.height - band;
					s.frame( view, keep( view ), middle );
					torch.update();
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					tablets( f, ctx, READINGS, f.height - labelSize( 15 ) * 1.3, P.text );
					write( ctx, angle( 2 * torch.beamAngle * 180 / Math.PI ), 12, labelSize( 15 ) * 1.2, P.c0, labelSize( 15 ), 'left', f.params.on );

				}
			} );
			fig.slider( focusEl, 'focus', { label: 'Head turned from spot to flood', color: P.c0 } );
			fig.segmented( lightEl, 'on', [ 'Off', 'On' ], { label: 'Lamp' } );
			return fig;

		}
	},
	{
		id: 'torch-apart',
		title: 'Taking it apart',
		text: 'Taken apart along its length in the order it was put together, the torch turns out to be an aluminium tube with a head at one end holding the lens, the mirror and the lamp, a cap with a spring at the other, two D cells in between and a switch near the head, a rubber button over a brass disc in a plastic housing, and the lamp drawn is the flanged kind in the original design, since the two-pin lamp sold today has no published sizes.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), torch = new TorchModel(), upright = window.innerWidth < 600, s = stage( { drag: false } );
			s.root.add( torch.root );
			torch.show( { beam: false, glow: false } );
			const control = roller( upright );
			// the model is turned so that its face looks a little towards the reader and is seen a little from above, then rolled
			const base = new Quaternion().setFromEuler( upright ? new Euler( 0.42, 0, - Math.PI / 2 ) : new Euler( 0.36, 0.42, 0 ) );
			const q = new Quaternion(), roll = new Quaternion(), along = new Vector3( 1, 0, 0 ), box = {}, middle = new Vector3(), view = { width: 0, height: 0 };
			const { x0, x1, top } = torch.apart, half = TORCH.length / 2;
			const shown = torch.units.filter( ( u ) => ! [ 'plunger', 'return spring', 'switch body', 'indexing member' ].includes( u.name ) );
			const names = shown.map( ( u ) => ( { text: u.name, note: u.material, object: u.object, anchor: u.anchor } ) );
			const named = upright ? sides( names ) : rows( names );
			const fig = new Figure( container, {
				aspect: upright ? 0.56 : 2.2,
				control,
				label: 'The torch taken apart along its axis into its parts, each named with its material',
				params: { t: 0.85 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t ), slide = smoothstep( 0.4, 1, t ), lift = smoothstep( 0, 0.4, t );
					torch.explode( t );
					roll.setFromAxisAngle( along, upright ? control.yaw : control.pitch );
					q.copy( base ).multiply( roll );
					// frame the length the parts reach and the height the switch rises to, which a roll does not change
					const lo = - half + ( x0 + half ) * slide, hi = half + ( x1 - half ) * slide;
					reach( q, lo, hi, TORCH.head + ( top - TORCH.head ) * lift, box );
					const band = labelSize( 14 ) * 3.2, side = labelSize( 14 ) * 8.5;
					const H = upright ? Math.max( box.hy * f.height / ( f.height - band ), box.hx * f.height / ( f.width - 2 * side ) ) : Math.max( box.hx * f.height / f.width, box.hy * f.height / ( f.height - 2 * band ) );
					middle.set( ( lo + hi ) / 2, 0, 0 );
					view.width = f.width;
					view.height = f.height;
					s.frame( view, H * 1.03, middle, q );
					torch.update();
					f.renderScene( s.scene, s.camera );
					named( f, ctx, s.camera, smoothstep( 0.55, 0.8, f.params.t ), band * 0.42, f.height - band * 0.42 );

				}
			} );
			fig.slider( sliderEl, 't', { label: 'How far the torch is taken apart', color: P.c3 } );
			return fig;

		}
	}
];
