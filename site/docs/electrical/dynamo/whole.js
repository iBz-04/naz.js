// The hub dynamo as a whole: lighting a bicycle as it is ridden, the hub on its own, the hub taken apart along its axle, and,
// closing the article, the bicycle again with the inside of its front hub shown while it turns.
import { OrthographicCamera, Scene, Vector3 } from 'naz.js';
import { BicycleModel, Figure, circle, dimension, labelSize, line, palette, place, plot, reading, smoothstep, sprite, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { ALIGNED, DynamoModel, GENERATOR, SON28, fitBicycle, generator, lampPower, linkage, wheelTurns } from './model.js';

const TAU = Math.PI * 2, KMH = 40;

/** How many times slower than life the bicycles roll, so that the eye can follow the wheel and the claws. */
const SLOW = 6;

/** The wheel's radius in the bicycle model, mm, which turns a wheel angle into a distance rolled. */
const WHEEL = 336;

/** A soft round glow painted once, drawn at any size. */
const glow = sprite( ( ctx, w, h ) => {

	const g = ctx.createRadialGradient( w / 2, h / 2, 0, w / 2, h / 2, w / 2 );
	g.addColorStop( 0, 'rgba(255, 246, 214, 0.95)' );
	g.addColorStop( 0.25, 'rgba(255, 222, 140, 0.55)' );
	g.addColorStop( 1, 'rgba(255, 210, 120, 0)' );
	ctx.fillStyle = g;
	ctx.fillRect( 0, 0, w, h );

} );

/** The same for the red rear lamp. */
const redGlow = sprite( ( ctx, w, h ) => {

	const g = ctx.createRadialGradient( w / 2, h / 2, 0, w / 2, h / 2, w / 2 );
	g.addColorStop( 0, 'rgba(255, 150, 130, 0.95)' );
	g.addColorStop( 0.3, 'rgba(230, 70, 60, 0.45)' );
	g.addColorStop( 1, 'rgba(230, 70, 60, 0)' );
	ctx.fillStyle = g;
	ctx.fillRect( 0, 0, w, h );

} );

/** Readings in a column at the upper left: [ text, colour ] pairs. */
function readings( ctx, rows ) {

	const size = labelSize( 16 );
	for ( let i = 0; i < rows.length; i += 2 ) write( ctx, rows[ i ], 12, size * ( 1.1 + 0.75 * i ), rows[ i + 1 ], size, 'left' );

}

/**
 * Everything a riding bicycle needs once: the model with the hub and lamps fitted, its state, and points to project.
 *
 * @return {Object}
 */
function rider() {

	const bike = new BicycleModel(), fit = fitBicycle( bike ), state = { distance: 0 };
	const outs = [];
	for ( let i = 0; i < 40; i ++ ) outs.push( { x: 0, y: 0, z: 0, visible: false } );
	return { bike, fit, state, outs, angle: 0 };

}

/**
 * Advances a riding bicycle by `dt` seconds of the figure's slowed time at `kmh`; the wheel turns at the rate the hub's
 * assumed 2.205 m wheel gives, and the bicycle rolls by what the drawn wheel covers in that turn.
 */
function ride( r, kmh, dt ) {

	r.angle = ( r.angle + TAU * wheelTurns( kmh ) * dt / SLOW ) % ( TAU * 1000 );
	r.state.distance = r.angle * WHEEL;

}

/**
 * Strokes across the road that slide back under the wheels as the bicycle rolls, fading out towards the ends of the stretch
 * they cover, and the patch the headlamp lights ahead of the bicycle. Draw it before the scene.
 */
function road( f, ctx, r, camera, level ) {

	const P = palette(), gap = 330, middle = 500, reach = 1500, o = r.outs, chassis = r.bike.chassis;
	for ( let i = - 5; i <= 5; i ++ ) {

		const x = middle + i * gap - ( r.state.distance % gap ), fade = 1 - smoothstep( 0.45, 1, Math.abs( x - middle ) / reach );
		if ( fade <= 0 ) continue;
		const a = place( f, chassis, camera, x, 0, - 420, o[ 0 ] ), b = place( f, chassis, camera, x, 0, 420, o[ 1 ] );
		line( ctx, a.x, a.y, b.x, b.y, withAlpha( P.muted, 0.42 * fade ), 1.5 );

	}

	for ( const z of [ - 420, 420 ] ) for ( let i = 0; i < 12; i ++ ) {

		const x0 = middle + ( i / 6 - 1 ) * reach, x1 = x0 + reach / 6, fade = 1 - smoothstep( 0.45, 1, Math.abs( ( x0 + x1 ) / 2 - middle ) / reach );
		const a = place( f, chassis, camera, x0, 0, z, o[ 0 ] ), b = place( f, chassis, camera, x1, 0, z, o[ 1 ] );
		line( ctx, a.x, a.y, b.x, b.y, withAlpha( P.muted, 0.42 * fade ), 1.5 );

	}

	if ( level <= 0.01 ) return;
	// the patch on the road, as rings of light that fade towards its edge
	const L = r.bike.layout, cx = L.front[ 0 ] + patchAhead( f ), n = 24;
	ctx.save();
	ctx.fillStyle = '#FFD36B';
	for ( let k = 4; k >= 1; k -- ) {

		ctx.globalAlpha = 0.09 * level;
		ctx.beginPath();
		for ( let i = 0; i < n; i ++ ) {

			const a = i / n * TAU, p = place( f, chassis, camera, cx + Math.cos( a ) * 300 * k / 4, 0, Math.sin( a ) * 230 * k / 4, o[ 2 ] );
			i === 0 ? ctx.moveTo( p.x, p.y ) : ctx.lineTo( p.x, p.y );

		}

		ctx.fill();

	}

	ctx.restore();

}

/** How far ahead of the front axle the middle of the lit patch on the road lies, mm: nearer on a narrow figure, to stay in it. */
const patchAhead = ( f ) => f.width / f.height < 1.2 ? 380 : 620;

/** The beam from the headlamp to the patch on the road, and the glow of both lamps. Draw it after the scene. */
function lights( f, ctx, r, camera, level ) {

	if ( level <= 0.01 ) return;
	const o = r.outs, fit = r.fit, L = r.bike.layout, b = fit.beam, steering = r.bike.steering, chassis = r.bike.chassis;
	const lens = place( f, steering, camera, b.origin.x, b.origin.y, b.origin.z, o[ 3 ] ), cx = L.front[ 0 ] + patchAhead( f );
	const near = place( f, chassis, camera, cx - 300, 0, 0, o[ 4 ] ), far = place( f, chassis, camera, cx + 300, 0, 0, o[ 5 ] );
	const left = place( f, chassis, camera, cx, 0, - 230, o[ 6 ] ), right = place( f, chassis, camera, cx, 0, 230, o[ 7 ] );
	ctx.save();
	ctx.fillStyle = '#FFE08A';
	ctx.globalAlpha = 0.16 * level;
	ctx.beginPath();
	ctx.moveTo( lens.x, lens.y );
	ctx.lineTo( near.x, near.y );
	ctx.lineTo( left.x, left.y );
	ctx.lineTo( far.x, far.y );
	ctx.lineTo( right.x, right.y );
	ctx.closePath();
	ctx.fill();
	ctx.restore();
	const px = Math.abs( place( f, chassis, camera, 100, 0, 0, o[ 8 ] ).x - place( f, chassis, camera, 0, 0, 0, o[ 9 ] ).x ) / 100;
	const size = Math.max( 18, 95 * px ) * ( 0.45 + 0.75 * level ), ratio = f.pixelRatio;
	ctx.save();
	ctx.globalAlpha = Math.min( 1, level * 1.1 );
	glow( ctx, lens.x - size / 2, lens.y - size / 2, size, size, ratio );
	const back = place( f, chassis, camera, fit.rearOrigin.x, fit.rearOrigin.y, fit.rearOrigin.z, o[ 10 ] ), small = size * 0.6;
	redGlow( ctx, back.x - small / 2, back.y - small / 2, small, small, ratio );
	ctx.restore();

}

/** A pair of formatted values, remade only when either changes as shown. */
const kmhText = reading( '{0} km/h', 1 ), rpmText = reading( 'wheel {0} r/min', 0 ), lampText = reading( 'lamp {0} W', 2 );

/** Lamp power against speed, sampled once for the small plot, 0 to 40 km/h. */
const CURVE = /*@__PURE__*/ ( () => {

	const out = new Float32Array( 81 );
	for ( let i = 0; i < out.length; i ++ ) out[ i ] = lampPower( i / 2 );
	return out;

} )();

/** A speed slider from walking pace up to 40 km/h. */
function speedSlider( fig, element, color ) {

	return fig.slider( element, 'kmh', { label: 'Riding speed', map: ( t ) => t * KMH, unmap: ( v ) => v / KMH, format: ( t ) => `${ ( t * KMH ).toFixed( 1 ) } km/h`, color } );

}

/** Where the bicycle figures look from: a little ahead of the bicycle's right side and above it. */
const RIDE_VIEW = [ 0.16, - 0.5, 0 ];

/** The figure's half height and middle for a riding bicycle, wide enough on a phone for the wheels and the lit road. */
function rideFrame( f, r, shift = 0, grow = 1 ) {

	const narrow = f.width / f.height < 1.2;
	r.bike.centre.set( ( narrow ? 660 : 700 ) + shift, ( narrow ? 760 : 820 ) + ( grow - 1 ) * 900, 0 );
	return ( narrow ? 1040 : 960 ) * grow;

}

export const figures = [
	{
		id: 'dyn-ride',
		title: 'The light that comes from the wheel',
		text: 'This is the road bicycle from the bicycle article with a Schmidt SON 28 dynamo built into the hub of its front wheel and wired to <span class="naz-c0">a headlamp</span> and a rear lamp, whose shapes are not the point and are assumed, and as you raise the riding speed with the slider the lamp brightens quickly from walking pace until, at about 15 kilometres an hour, it takes the <span class="naz-c1">3 watts</span> the hub is rated for, after which it hardly brightens at all, taking only 3.75 watts at 40 kilometres an hour on the maker\'s own curve for its headlamp even though the wheel then turns nearly three times as fast, and the rest of the article sets out to explain that steadiness.',
		controls: [ 'slider' ],
		build( container, speedEl ) {

			const P = palette(), s = stage( { euler: RIDE_VIEW, drag: false } ), r = rider();
			s.root.add( r.bike.root );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				animated: true,
				label: 'A bicycle ridden at a chosen speed with a hub dynamo lighting its headlamp and rear lamp, and the lamp\'s power plotted against speed',
				params: { kmh: 15 },
				update( f, dt ) {

					ride( r, f.params.kmh, dt );

				},
				draw( f, ctx ) {

					const kmh = f.params.kmh, watts = lampPower( kmh ), level = watts / 3.75;
					r.bike.pose( r.state );
					r.fit.update();
					r.fit.light( level );
					s.frame( f, rideFrame( f, r ), r.bike.centre );
					road( f, ctx, r, s.camera, level );
					f.renderScene( s.scene, s.camera );
					lights( f, ctx, r, s.camera, level );
					readings( ctx, [ kmhText( kmh ), P.c3, rpmText( wheelTurns( kmh ) * 60 ), P.text, lampText( watts ), P.c0 ] );
					// the maker's curve of lamp power against speed, with the rated 3 W marked
					const size = labelSize( 13 ), w = Math.min( 230, f.width * 0.36 ), h = Math.min( 120, f.height * 0.22 ), x = f.width - w - 14, y = size * 2.2;
					const at3 = y + h - h * 3 / 4;
					line( ctx, x, at3, x + w, at3, withAlpha( P.c1, 0.7 ), 1, [ 4, 4 ] );
					write( ctx, '3 W', x + w, at3 - size * 0.8, P.c1, size, 'right' );
					plot( ctx, x, y, w, h, { values: CURVE, min: 0, max: 4, color: P.c0, cursor: kmh / KMH, title: 'lamp power' } );
					write( ctx, '0', x, y + h + size * 0.9, P.muted, size, 'left' );
					write( ctx, '40 km/h', x + w, y + h + size * 0.9, P.muted, size, 'right' );

				}
			} );
			fig.model = r;
			speedSlider( fig, speedEl, P.c3 );
			return fig;

		}
	},
	{
		id: 'dyn-hub',
		title: 'The hub on its own',
		text: 'Out of its wheel the SON 28 is a polished aluminium body, round like a ball in the middle and waisted at each end, between two flanges <span class="naz-c3">62 millimetres apart</span> that each carry 16 spoke holes on <span class="naz-c2">a circle 54 millimetres across</span>, the holes of one flange standing between those of the other, with a serrated end cap on each end of the 9 millimetre axle, <span class="naz-c1">100 millimetres</span> over both, two flat spade terminals on the right-hand side and the markings 6V-3W, K834 and SON 28 engraved on it, and you can turn it in your hand by dragging it, the whole of it weighing 440 grams.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ 0.32, 0.95, 0 ] } ), hub = new DynamoModel( { inside: false } );
			s.root.add( hub.root );
			const middle = new Vector3(), keep = keeper( hub.root, middle ), o = [];
			for ( let i = 0; i < 64; i ++ ) o.push( { x: 0, y: 0, z: 0, visible: false } );
			const pitch = [];
			for ( let i = 0; i < 48; i ++ ) pitch.push( [ SON28.flanges.pitch / 2 * Math.cos( i / 48 * TAU ), SON28.flanges.pitch / 2 * Math.sin( i / 48 * TAU ), SON28.flange.inner + 3.7 ] );
			const fig = new Figure( container, {
				aspect: shape( 1.25 ),
				control: s.control,
				label: 'The hub dynamo on its own with its main sizes drawn on it',
				draw( f, ctx ) {

					s.frame( f, keep( f ), middle );
					f.renderScene( s.scene, s.camera );
					const size = labelSize( 15 ), root = hub.root, cam = s.camera, mm = f.height / ( s.camera.top - s.camera.bottom );
					// a size drawn along a line of the model: it fades as the line turns towards the eye, when it would be too short to read
					const along = ( text, a, b, color, k ) => {

						const p = place( f, root, cam, a[ 0 ], a[ 1 ], a[ 2 ], o[ k ] ), q = place( f, root, cam, b[ 0 ], b[ 1 ], b[ 2 ], o[ k + 1 ] ), l = Math.hypot( q.x - p.x, q.y - p.y );
						const length = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ], b[ 2 ] - a[ 2 ] ) * mm, alpha = smoothstep( 0.45, 0.75, l / length );
						if ( alpha <= 0 ) return;
						ctx.save();
						ctx.globalAlpha = alpha;
						dimension( ctx, p.x, p.y, q.x, q.y, color );
						ctx.restore();
						const nx = - ( q.y - p.y ) / l, ny = ( q.x - p.x ) / l, side = ny > 0 ? 1 : - 1;
						write( ctx, text, ( p.x + q.x ) / 2 + nx * side * size * 0.9, ( p.y + q.y ) / 2 + ny * side * size * 0.9, color, size, 'center', alpha );

					};

					along( '100 mm', [ 0, - 40, - SON28.fork / 2 ], [ 0, - 40, SON28.fork / 2 ], P.c1, 0 );
					along( '62 mm', [ 0, 36, - SON28.flanges.spacing / 2 ], [ 0, 36, SON28.flanges.spacing / 2 ], P.c3, 2 );
					// the circle of spoke holes on the right flange, dashed, fading as the flange turns edge on
					const facing = Math.abs( hub.root.matrixWorld.elements[ 10 ] ), seen = smoothstep( 0.3, 0.55, facing );
					ctx.save();
					ctx.globalAlpha = seen;
					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 1.5;
					ctx.setLineDash( [ 5, 4 ] );
					ctx.beginPath();
					let top = o[ 10 ];
					for ( let i = 0; i <= pitch.length; i ++ ) {

						const p = pitch[ i % pitch.length ], q = place( f, root, cam, p[ 0 ], p[ 1 ], p[ 2 ], o[ 10 + i % pitch.length ] );
						i === 0 ? ctx.moveTo( q.x, q.y ) : ctx.lineTo( q.x, q.y );
						if ( q.y < top.y ) top = q;

					}

					ctx.stroke();
					ctx.restore();
					write( ctx, 'Ø54 mm, 16 holes', top.x, top.y - size * 0.9, P.c2, size, 'center', seen );
					write( ctx, '440 g', f.width - 12, size * 1.1, P.text, labelSize( 16 ), 'right' );

				}
			} );
			fig.model = hub;
			return fig;

		}
	},
	{
		id: 'dyn-apart',
		title: 'Taking it apart',
		text: 'Slide the hub apart along its axle and it comes out in the order of the maker\'s half-section drawing, from the end caps, the connector and the two sealed ball bearings, through the two halves of the shell and the ring of 26 <span class="naz-c5">north</span> and <span class="naz-c3">south</span> magnets on its steel band, to the two claw plates whose 13 claws each interleave over the coil, which stays on its laminated core on the axle with the plastic pressure tube wound round it, and the button cuts the hub in half as that drawing does, while the names mark with a star every size read off the drawing, which carries no dimensions, and with a dagger the few things no source shows, such as the bend of the claws, which are assumed.',
		controls: [ 'slider', 'segmented' ],
		build( container, sliderEl, cutEl ) {

			const phone = window.innerWidth < 600, s = stage( { euler: [ 0.3, 1.12, phone ? - 1.0 : - 0.42, 'ZYX' ] } );
			const P = palette(), hub = new DynamoModel(), G = hub.groups;
			s.root.add( hub.root );
			const middle = new Vector3(), keep = keeper( hub.root, middle );
			hub.explode( 1 );
			const far = ( hub.offset( 'capLeft', 1 ) - SON28.cap.outer + hub.offset( 'capRight', 1 ) + SON28.cap.outer ) / 2;
			const apart = keeper( hub.root, middle.set( 0, 0, far ) );
			hub.explode( 0 );
			const B = SON28.bearing.centre, names = columns( [
				[ 'end cap Ø18*', G.capLeft, 0, 8.6, - 47 ],
				[ 'bearing 629', G.bearingLeft, 0, 12.8, - B ],
				[ 'left shell*', G.shellLeft, 0, 26, - 18 ],
				[ '26 magnets*†', G.magnets, 0, 29.4, - 4 ],
				[ '13 claws*†', G.plateLeft, 0, 26.4, - 4 ],
				[ 'coil Ø32*', G.stator, 0, - 16, - 6 ],
				[ 'pressure tube*', G.stator, 0, 18.6, 3 ],
				[ 'axle Ø9*', G.axle, 0, 4.5, - 20 ],
				[ '13 claws*†', G.plateRight, 0, - 26.4, 6 ],
				[ 'right shell*', G.shellRight, 0, - 25, 18 ],
				[ 'bearing 629', G.bearingRight, 0, - 12.8, B ],
				[ 'spade terminals', G.connector, 0, SON28.terminals.top, SON28.terminals.z ],
				[ 'end cap*', G.capRight, 0, - 8.6, 48 ]
			] );
			const fig = new Figure( container, {
				aspect: phone ? 0.8 : 1.35,
				control: s.control,
				label: 'The hub dynamo taken apart along its axle, each part named, and cut in half',
				params: { t: 1, cut: 0 },
				onParam( f, key, value ) {

					if ( key === 'cut' ) hub.cut( value === 1 ? 'along' : 'none' );

				},
				draw( f, ctx ) {

					const t = f.params.t;
					hub.explode( t );
					const k = smoothstep( 0, 1, t );
					middle.set( 0, 0, far * k );
					// the names need room at the sides, which the view makes by drawing back as they appear
					const shown = smoothstep( 0.55, 0.85, t );
					s.frame( f, keep( f, 0, apart, k ) * ( 1 + ( phone ? 0.1 : 0.3 ) * shown ), middle );
					hub.update();
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, shown );

				}
			} );
			fig.model = hub;
			fig.slider( sliderEl, 't', { label: 'How far the hub is taken apart', color: P.c3 } );
			fig.segmented( cutEl, 'cut', [ 'Whole', 'Cut in half' ], { label: 'Whether the hub is cut open' } );
			return fig;

		}
	},
	{
		id: 'dyn-back',
		title: 'Back to the wheel',
		text: 'Here is the bicycle again, six times slower than life, with the front hub drawn alongside cut across its middle and turning with the wheel, so that you can watch the ring of <span class="naz-c5">north</span> and <span class="naz-c3">south</span> magnets carry each pole past the claws, 25 times a second at 15 kilometres an hour, the claws of the two plates taking the colour of the poles over them as the flux through the coil swings, and the coil turning <span class="naz-c5">red</span> or <span class="naz-c3">blue</span> with the current it drives through the two lamps, which are taken together as a 12 ohm load, while the readings give the frequency, the voltage and current at the lamps, the power they get and the power the rider pays for it.',
		controls: [ 'slider' ],
		build( container, speedEl ) {

			const P = palette(), s = stage( { euler: RIDE_VIEW, drag: false } ), r = rider();
			s.root.add( r.bike.root );
			// the hub drawn large in a lens of its own, cut across and seen from the right, as the bicycle is
			const lensScene = new Scene(), hub = new DynamoModel(), camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 400 );
			lensScene.add( hub.root );
			hub.show( { capRight: false, connector: false } );
			hub.cut( 'across', 0 );
			camera.position.set( 0, 0, 200 );
			const run = {}, kmhRow = reading( '{0} km/h, {1} Hz', 1, 1 ), volts = reading( '{0} V, {1} A', 2, 2 ), out = reading( 'lamps {0} W', 2 ), paid = reading( 'rider {0} W, {1} N', 2, 2 );
			const hubAt = { x: 0, y: 0, z: 0, visible: false };
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				animated: true,
				label: 'A bicycle being ridden, with its front hub drawn large beside it cut across its middle, the magnets turning past the claws',
				params: { kmh: 15 },
				update( f, dt ) {

					ride( r, f.params.kmh, dt );

				},
				draw( f, ctx ) {

					const kmh = f.params.kmh;
					generator( kmh, 12, run );
					const level = Math.min( 1, run.output / 3.75 );
					r.bike.pose( r.state );
					r.fit.update();
					r.fit.light( level );
					const narrow = f.width / f.height < 1.2;
					s.frame( f, rideFrame( f, r, narrow ? 330 : 190, narrow ? 1.12 : 1.04 ), r.bike.centre );
					road( f, ctx, r, s.camera, level );
					f.renderScene( s.scene, s.camera );
					lights( f, ctx, r, s.camera, level );

					// the lens: the hub turning with the wheel, the claws coloured by the flux and the coil by the current
					const angle = r.bike.frontWheel.rotation.z;
					const flux = linkage( angle ), current = Math.SQRT2 * run.current * coilShare( angle, run.phase );
					hub.turn( angle ).paint( current, { flux } );
					const lensR = Math.min( f.width * 0.18, f.height * 0.26 ), cx = f.width - lensR - 12, cy = lensR + 12;
					place( f, r.bike.steering, s.camera, r.bike.layout.forkOffset, - r.bike.layout.along, 0, hubAt );
					line( ctx, hubAt.x, hubAt.y, cx - lensR * 0.72, cy + lensR * 0.72, withAlpha( P.ink, 0.45 ), 1 );
					circle( ctx, hubAt.x, hubAt.y, 4, null, P.ink, 1.2 );
					circle( ctx, cx, cy, lensR, P.paper, withAlpha( P.ink, 0.5 ), 1.2 );
					const half = SON28.flanges.diameter / 2 + 1.5;
					camera.left = camera.bottom = - half;
					camera.right = camera.top = half;
					camera.updateProjectionMatrix();
					hub.root.updateMatrixWorld( true );
					hub.update();
					f.renderScene( lensScene, camera, cx - lensR, cy - lensR, 2 * lensR, 2 * lensR );
					readings( ctx, [ kmhRow( kmh, run.frequency ), P.c3, volts( run.volts, run.current ), P.text, out( run.output ), P.c0, paid( run.input, run.drag ), P.c1 ] );

				}
			} );
			fig.model = { rider: r, hub };
			speedSlider( fig, speedEl, P.c3 );
			return fig;

		}
	}
];

/**
 * The current in the coil as a share of its peak at a turn of the shell. The flux is cos 13( θ − θ0 ) and the shell's angle
 * falls as the bicycle rolls forward, so the voltage, which is minus the rate of change of the flux, goes as
 * −sin 13( θ − θ0 ), and the current lags it by the circuit's phase angle.
 *
 * @param {number} angle - The shell's turn, as the wheel's `rotation.z`.
 * @param {number} lag - Radians.
 * @return {number}
 */
function coilShare( angle, lag ) {

	return - Math.sin( GENERATOR.pairs * ( angle - ALIGNED ) + lag );

}
