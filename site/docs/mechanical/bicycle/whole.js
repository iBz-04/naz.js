// The bicycle as a whole: the machine and its rider, the names of its parts and the geometry of its steering.
import { BICYCLE, BicycleModel, Figure, palette, withAlpha, label, labelSize, line, circle, smoothstep } from 'naz.js/explain';
import { stage, place, callout } from '../../common.js';

const DEG = Math.PI / 180;
const GREY = { frame: '#C9CDD2', fork: '#C9CDD2' };

/**
 * Strokes across the road that slide back under the wheels as the bicycle rolls, fading out
 * towards the ends of the stretch they cover. Draw them before the scene so that it lies over them.
 *
 * @param {Figure} f
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object3D} root - The bicycle's root.
 * @param {Camera} camera
 * @param {number} distance - How far the bicycle has rolled, mm.
 */
function road( f, ctx, root, camera, distance ) {

	const P = palette(), gap = 330, middle = BICYCLE.wheelbase / 2, reach = 1500;
	for ( let i = - 5; i <= 5; i ++ ) {

		const x = middle + i * gap - ( distance % gap ), fade = 1 - smoothstep( 0.45, 1, Math.abs( x - middle ) / reach );
		if ( fade <= 0 ) continue;
		const a = place( f, root, camera, x, 0, - 420 ), b = place( f, root, camera, x, 0, 420 );
		line( ctx, a.x, a.y, b.x, b.y, withAlpha( P.muted, 0.42 * fade ), 1.5 );

	}

	for ( const z of [ - 420, 420 ] ) for ( let i = 0; i < 12; i ++ ) {

		// the two edges of the road, in short pieces so that they can fade as well
		const x0 = middle + ( i / 6 - 1 ) * reach, x1 = x0 + reach / 6, fade = 1 - smoothstep( 0.45, 1, Math.abs( ( x0 + x1 ) / 2 - middle ) / reach );
		const a = place( f, root, camera, x0, 0, z ), b = place( f, root, camera, x1, 0, z );
		line( ctx, a.x, a.y, b.x, b.y, withAlpha( P.muted, 0.42 * fade ), 1.5 );

	}

}

/**
 * A dimension line between two points on the figure, with a tick across each end.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {number} [width=1.5]
 */
function dimension( ctx, x0, y0, x1, y1, color, width = 1.5 ) {

	const l = Math.hypot( x1 - x0, y1 - y0 ) || 1, nx = - ( y1 - y0 ) / l * 5, ny = ( x1 - x0 ) / l * 5;
	line( ctx, x0, y0, x1, y1, color, width );
	line( ctx, x0 - nx, y0 - ny, x0 + nx, y0 + ny, color, width );
	line( ctx, x1 - nx, y1 - ny, x1 + nx, y1 + ny, color, width );

}

// the parts named in the second figure: [ name, the point named, where its label stands ], in millimetres
const L = /*@__PURE__*/ ( () => new BicycleModel( { rider: false } ).layout )();
const NAMES = [
	[
		[ 'saddle', [ 190, 932, 0 ], [ 110, 1235 ]], [ 'seat post', [ 226, 858, 14 ], [ 20, 1120 ]], [ 'seat tube', [ 300, 610, 14 ], [ - 80, 1005 ]],
		[ 'top tube', [ 560, 804, 13 ], [ 610, 1120 ]], [ 'head tube', [ 812, 752, 16 ], [ 860, 1010 ]], [ 'down tube', [ 650, 505, 14 ], [ 700, - 130 ]],
		[ 'seat stay', [ 120, 548, 44 ], [ - 150, 860 ]], [ 'chain stay', [ 170, 306, 48 ], [ 120, - 130 ]], [ 'bottom bracket', [ L.bb[ 0 ], L.bb[ 1 ] - 20, 34 ], [ 440, - 240 ]]
	],
	[
		[ 'handlebar', [ L.bar[ 0 ] + 60, L.bar[ 1 ] - 135, 205 ], [ 1130, 1010 ]], [ 'brake lever', [ L.bar[ 0 ] + 163, L.bar[ 1 ] - 92, 205 ], [ 960, 1235 ]], [ 'stem', [ L.bar[ 0 ] - 50, L.bar[ 1 ] + 8, 0 ], [ 700, 1130 ]],
		[ 'headset', [ L.headHigh[ 0 ] - 2, L.headHigh[ 1 ] + 10, 18 ], [ 640, 1010 ]], [ 'fork', [ 930, 470, 52 ], [ 870, - 130 ]], [ 'brake', [ L.crown[ 0 ] + 34, L.crown[ 1 ] - 30, 0 ], [ 620, 610 ]]
	],
	[
		[ 'chainring', [ L.bb[ 0 ] - 70, L.bb[ 1 ] - 62, 45 ], [ 250, - 240 ]], [ 'crank', [ L.bb[ 0 ] + 62, L.bb[ 1 ] + 50, 70 ], [ 480, - 240 ]], [ 'pedal', [ L.bb[ 0 ] + 142, L.bb[ 1 ] + 96, 120 ], [ 700, - 130 ]],
		[ 'chain', [ 190, 373, 45 ], [ - 60, 760 ]], [ 'sprocket', [ - 30, 318, 45 ], [ - 150, - 130 ]]
	],
	[
		[ 'tyre', [ 990 + 238, 336 + 238, 0 ], [ 1270, 810 ]], [ 'rim', [ 990 + 150, 336 + 264, 10 ], [ 1160, 930 ]], [ 'spoke', [ 990 + 130, 336 - 120, 8 ], [ 1090, - 130 ]],
		[ 'hub', [ 990, 336, 44 ], [ 880, - 240 ]], [ 'valve', [ 990 + 274 * Math.cos( 5.625 * DEG ), 336 + 274 * Math.sin( 5.625 * DEG ), 0 ], [ 1245, - 240 ]]
	]
];

export const figures = [
	{
		id: 'bike-whole',
		title: 'The whole bicycle',
		text: 'This is the bicycle the article is about, a steel road machine with <span class="naz-c0">a rider</span> turning its pedals, and you can drag it to look from any side or use the buttons to send the rider away and see <span class="naz-c3">the frame</span> and everything bolted to it.',
		controls: [ 'segmented' ],
		build( container, riderEl ) {

			const { scene, root, camera, control, frame } = stage( { euler: [ 0.24, - 0.6, 0 ] } );
			const bike = new BicycleModel(), state = { distance: 0 }, view = { alone: 0 };
			root.add( bike.root );
			const fig = new Figure( container, {
				aspect: 1,
				animated: true,
				control,
				label: 'A road bicycle rolling along with its rider pedalling, or on its own',
				params: { alone: 0 },
				update( f, dt ) {

					state.distance += dt * 2150;
					view.alone += ( f.params.alone - view.alone ) * ( 1 - Math.exp( - dt * 7 ) );

				},
				draw( f, ctx ) {

					if ( ! f.playing ) view.alone = f.params.alone;
					const k = smoothstep( 0, 1, view.alone );
					bike.show( { rider: f.params.alone === 0 } );
					bike.pose( state );
					bike.centre.y = 810 - 250 * k;
					frame( f, 915 - 20 * k, bike.centre );
					road( f, ctx, bike.root, camera, state.distance );
					f.renderScene( scene, camera );

				}
			} );
			fig.segmented( riderEl, 'alone', [ 'With its rider', 'On its own' ], { label: 'Rider' } );
			return fig;

		}
	},
	{
		id: 'bike-parts',
		title: 'The names of the parts',
		text: 'A bicycle is made of few enough parts that all of them can be named, and the buttons go through them in four groups, which are the frame with the saddle it carries, the parts that steer, the parts that drive the rear wheel and the parts of a wheel.',
		controls: [ 'segmented' ],
		build( container, groupEl ) {

			const P = palette();
			const { scene, root, camera, frame } = stage( { euler: [ 0.1, - 0.3, 0 ], drag: false } );
			const bike = new BicycleModel( { rider: false } ), state = { distance: 0, crank: 1.02 }, alpha = [ 1, 0, 0, 0 ];
			root.add( bike.root );
			const fig = new Figure( container, {
				aspect: 1.15,
				simulated: true,
				label: 'A bicycle seen from its right side with its parts named',
				params: { group: 0 },
				settled: ( f ) => alpha.every( ( a, i ) => Math.abs( a - ( i === f.params.group ? 1 : 0 ) ) < 0.004 ),
				update( f, dt ) {

					for ( let i = 0; i < 4; i ++ ) alpha[ i ] += Math.sign( ( i === f.params.group ? 1 : 0 ) - alpha[ i ] ) * Math.min( dt * 3.5, Math.abs( ( i === f.params.group ? 1 : 0 ) - alpha[ i ] ) );

				},
				draw( f, ctx ) {

					bike.pose( state );
					frame( f, 880, bike.centre );
					const a = place( f, bike.root, camera, - 480, 0, 0 ), b = place( f, bike.root, camera, 1470, 0, 0 );
					line( ctx, a.x, a.y, b.x, b.y, withAlpha( P.muted, 0.5 ), 1.5 );
					f.renderScene( scene, camera );
					for ( let i = 0; i < 4; i ++ ) {

						// one group fades out before the next fades in
						const shown = smoothstep( 0.5, 1, alpha[ i ] );
						if ( shown <= 0 ) continue;
						for ( const [ name, at, to ] of NAMES[ i ] ) {

							const p = place( f, bike.root, camera, at[ 0 ], at[ 1 ], at[ 2 ] ), q = place( f, bike.root, camera, to[ 0 ], to[ 1 ], 0 );
							callout( ctx, name, p.x, p.y, q.x, q.y, P.text, shown );

						}

					}

				}
			} );
			bike.centre.y = 490;
			fig.segmented( groupEl, 'group', [ 'Frame', 'Steering', 'Drive', 'Wheel' ], { label: 'Group of parts' } );
			return fig;

		}
	},
	{
		id: 'bike-geometry',
		title: 'Wheelbase, head angle, offset and trail',
		text: 'Four measurements fix how a bicycle steers, namely the wheelbase between the two points where the tyres touch the road, <span class="naz-c3">the head angle</span> at which the steering axis leans back, <span class="naz-c0">the fork offset</span> that carries the front axle ahead of that axis, and <span class="naz-c5">the trail</span> by which the front tyre touches the road behind the point the axis aims at, and the sliders show how the first two of the steering three decide the third.',
		controls: [ 'slider', 'slider' ],
		build( container, angleEl, offsetEl ) {

			const P = palette();
			const { scene, root, camera, frame } = stage( { euler: [ 0, 0, 0 ], drag: false } );
			const bike = new BicycleModel( { rider: false, colors: GREY } ), state = { distance: 0, crank: 1.02 };
			root.add( bike.root );
			bike.centre.set( BICYCLE.wheelbase / 2, 405, 0 );
			const fig = new Figure( container, {
				aspect: 1.45,
				label: 'A bicycle from the side with its wheelbase, head angle, fork offset and trail drawn on it',
				params: { head: BICYCLE.headAngle, offset: BICYCLE.forkOffset },
				draw( f, ctx ) {

					bike.setGeometry( f.params.head, f.params.offset );
					bike.pose( state );
					frame( f, 685, bike.centre );
					f.renderScene( scene, camera );

					const G = bike.layout, at = ( x, y ) => place( f, bike.root, camera, x, y, 0 ), size = labelSize( 16 ), mm = Math.abs( at( 1, 0 ).x - at( 0, 0 ).x );
					const rear = at( 0, 0 ), front = at( BICYCLE.wheelbase, 0 ), ground = at( G.ground, 0 ), axle = at( G.front[ 0 ], G.front[ 1 ] );
					const foot = at( G.front[ 0 ] - G.forkOffset * G.normal[ 0 ], G.front[ 1 ] - G.forkOffset * G.normal[ 1 ] ), high = at( G.headHigh[ 0 ] + G.axis[ 0 ] * 170, G.headHigh[ 1 ] + G.axis[ 1 ] * 170 );
					const left = at( - 420, 0 ), right = at( 1420, 0 );

					// the road, and the wheelbase measured under it
					line( ctx, left.x, left.y, right.x, right.y, withAlpha( P.muted, 0.6 ), 1.5 );
					const row = rear.y + 20 + size;
					dimension( ctx, rear.x, rear.y + 20, front.x, front.y + 20, P.text );
					label( ctx, `wheelbase ${ BICYCLE.wheelbase } mm`, ( rear.x + front.x ) / 2, row, { color: P.text, size } );

					// the steering axis down to the road, and the angle it makes with it
					line( ctx, high.x, high.y, ground.x, ground.y, P.ink, 1.5, [ 6, 5 ] );
					const r = 150 * mm;
					ctx.beginPath();
					ctx.arc( ground.x, ground.y, r, Math.PI, Math.PI + G.headAngle );
					ctx.strokeStyle = P.c3;
					ctx.lineWidth = 3;
					ctx.stroke();
					label( ctx, `${ ( G.headAngle / DEG ).toFixed( 1 ) }°`, ground.x - ( r + size * 1.7 ) * Math.cos( G.headAngle / 2 ), ground.y - ( r + size * 1.7 ) * Math.sin( G.headAngle / 2 ), { color: P.c3, size } );

					// the offset, square to the axis from the axle
					line( ctx, axle.x, axle.y, foot.x, foot.y, P.c0, 4 );
					circle( ctx, axle.x, axle.y, 3.5, P.paper, P.c0, 2 );
					label( ctx, `${ Math.round( G.forkOffset ) } mm`, axle.x + 10, axle.y + size * 0.2, { color: P.c0, size, align: 'left' } );

					// the trail along the road
					line( ctx, front.x, front.y, ground.x, ground.y, P.c5, 5 );
					circle( ctx, front.x, front.y, 3.5, P.paper, P.c5, 2 );
					circle( ctx, ground.x, ground.y, 3.5, P.c5, P.c5, 2 );
					label( ctx, `trail ${ Math.round( G.trail ) } mm`, Math.min( f.width - 8, Math.max( front.x, ground.x ) + size * 7 ), row, { color: P.c5, size, align: 'right' } );

				}
			} );
			fig.slider( angleEl, 'head', { label: 'Head angle', map: ( t ) => ( 66 + 14 * t ) * DEG, unmap: ( a ) => ( a / DEG - 66 ) / 14, format: ( t ) => `${ ( 66 + 14 * t ).toFixed( 1 ) } degrees`, color: P.c3 } );
			fig.slider( offsetEl, 'offset', { label: 'Fork offset', map: ( t ) => 90 * t, unmap: ( o ) => o / 90, format: ( t ) => `${ Math.round( 90 * t ) } mm`, color: P.c0 } );
			return fig;

		}
	}
];
