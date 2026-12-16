// The idea behind a piston engine in its simplest forms: a crank that turns, a cannon that throws,
// the two joined together, and then the same thing made of real engine parts.
import { Color, Group, Shape, Vector3 } from 'naz.js';
import { ENGINE, Figure, GasVolume, Section, palette, parts, smoothstep } from 'naz.js/explain';
import { stage, part, cycleSlider, turn, STEEL, DARK, IRON } from './common.js';
import { boltGeometry } from './crank.js';

const TAU = Math.PI * 2;
const POWDER = /*@__PURE__*/ new Color( '#3A3A3A' ), EMBER = /*@__PURE__*/ new Color( '#E0701F' ), SMOKE = /*@__PURE__*/ new Color( '#5A5A5A' ), MIXTURE = /*@__PURE__*/ new Color( '#C9A227' );

// --- parts built here ----------------------------------------------------------

/** Appends a circle of ink in the plane z = `z` to `out`. */
function inkCircle( out, r, z, n = 64 ) {

	for ( let i = 0; i < n; i ++ ) {

		const a = i / n * TAU, b = ( i + 1 ) / n * TAU;
		out.push( r * Math.cos( a ), r * Math.sin( a ), z, r * Math.cos( b ), r * Math.sin( b ), z );

	}

}

/**
 * A rectangle with rounded corners, centred on the origin.
 *
 * @param {number} w
 * @param {number} h
 * @param {number} r - Corner radius.
 * @return {Shape}
 */
function roundedRect( w, h, r ) {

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

/**
 * A bearing pedestal in the XY plane: a round housing for a shaft along Z through the origin, on a
 * column that spreads into a foot held down by two bolts.
 *
 * @param {Object} [o]
 * @param {number} [o.bore=9.2] - Radius of the hole for the shaft.
 * @param {number} [o.housing=20] - Outer radius of the housing.
 * @param {number} [o.height=70] - From the shaft's axis down to the sole of the foot.
 * @param {number} [o.neck=14] - Half width of the column.
 * @param {number} [o.foot=84] - Width of the foot.
 * @param {number} [o.sole=10] - Thickness of the foot.
 * @param {number} [o.thickness=18]
 * @return {BufferGeometry}
 */
export function pedestalGeometry( { bore = 9.2, housing = 20, height = 70, neck = 14, foot = 84, sole = 10, thickness = 18 } = {} ) {

	const y0 = - height, y1 = y0 + sole, r = Math.min( 14, ( foot / 2 - neck ) * 0.45 ), a0 = Math.atan2( - Math.sqrt( housing * housing - neck * neck ), neck );
	const s = new Shape();
	s.moveTo( - foot / 2, y0 );
	s.lineTo( foot / 2, y0 );
	s.lineTo( foot / 2, y1 );
	s.lineTo( neck + r, y1 );
	s.quadraticCurveTo( neck, y1, neck, y1 + r );
	s.absarc( 0, 0, housing, a0, Math.PI - a0, false );
	s.lineTo( - neck, y1 + r );
	s.quadraticCurveTo( - neck, y1, - neck - r, y1 );
	s.lineTo( - foot / 2, y1 );
	s.closePath();
	s.holes.push( parts.circlePath( 0, 0, bore ) );
	const pieces = [ parts.extrude( s, thickness, { chamfer: 1.2, curveSegments: 40 } ) ];
	const bx = ( neck + r + foot / 2 ) / 2, size = Math.min( 3.4, thickness * 0.17 );
	for ( const side of [ 1, - 1 ] ) pieces.push( boltGeometry( { radius: size, length: sole + 4 } ).translate( side * bx, y1, 0 ) );
	return parts.assemble( pieces );

}

/**
 * A spoked wheel in the XY plane, its straight spokes making any turn of the shaft plain to see.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=62]
 * @param {number} [o.bore=9]
 * @param {number} [o.spokes=5]
 * @param {number} [o.thickness=12]
 * @return {BufferGeometry}
 */
export function spokedWheelGeometry( { radius = 62, bore = 9, spokes = 5, thickness = 12 } = {} ) {

	const hub = bore * 2.1, rim = radius - 11, r0 = hub + 3, r1 = rim - 3, w = 9, web = thickness * 0.5;
	const plate = new Shape();
	plate.absarc( 0, 0, rim + 1, 0, TAU, false );
	plate.holes.push( parts.circlePath( 0, 0, bore ) );
	for ( let i = 0; i < spokes; i ++ ) {

		// a window between two spokes: its sides run parallel to the spokes, so they keep their width
		const a = ( i + 0.5 ) * TAU / spokes, h0 = Math.PI / spokes - Math.asin( w / 2 / r0 ), h1 = Math.PI / spokes - Math.asin( w / 2 / r1 );
		const window = new Shape();
		window.absarc( 0, 0, r1, a - h1, a + h1, false );
		window.absarc( 0, 0, r0, a + h0, a - h0, true );
		window.closePath();
		plate.holes.push( window );

	}

	const band = new Shape();
	band.absarc( 0, 0, radius, 0, TAU, false );
	band.holes.push( parts.circlePath( 0, 0, rim ) );
	const boss = new Shape();
	boss.absarc( 0, 0, hub, 0, TAU, false );
	boss.holes.push( parts.circlePath( 0, 0, bore ) );
	const ink = [];
	for ( const z of [ web / 2, - web / 2 ] ) {

		inkCircle( ink, hub, z );
		inkCircle( ink, rim, z, 96 );

	}

	return parts.assemble( [
		parts.extrude( plate, web, { curveSegments: 48 } ),
		parts.extrude( band, thickness, { chamfer: 1.2, curveSegments: 96 } ),
		parts.extrude( boss, thickness * 1.7, { chamfer: 1, curveSegments: 48 } )
	], ink );

}

/**
 * A crank arm in the XY plane: a boss for the shaft on the origin, tapering to a smaller boss for
 * the handle's pin at ( 0, length ).
 *
 * @param {Object} [o]
 * @param {number} [o.length=58]
 * @param {number} [o.bore=9] - Radius of the hole for the shaft.
 * @param {number} [o.pin=4.5] - Radius of the hole for the handle's pin.
 * @param {number} [o.thickness=10]
 * @return {BufferGeometry}
 */
export function crankArmGeometry( { length = 58, bore = 9, pin = 4.5, thickness = 10 } = {} ) {

	const ra = bore + 8, rb = pin + 6.5, a = Math.asin( ( ra - rb ) / length );
	const s = new Shape();
	s.absarc( 0, 0, ra, Math.PI - a, TAU + a, false );
	s.absarc( 0, length, rb, a, Math.PI - a, false );
	s.closePath();
	s.holes.push( parts.circlePath( 0, 0, bore ), parts.circlePath( 0, length, pin ) );
	return parts.extrude( s, thickness, { chamfer: 1.2, curveSegments: 40 } );

}

/**
 * A turned handle along +Z, its pin standing on the origin: a collar, a waist and a swelling grip.
 *
 * @param {Object} [o]
 * @param {number} [o.length=66]
 * @param {number} [o.radius=11] - Radius of the grip at its thickest.
 * @return {BufferGeometry}
 */
export function handleGeometry( { length = 66, radius = 11 } = {} ) {

	const profile = [[ 0, 0 ], [ radius * 0.75, 0 ], [ radius * 0.75, 3 ], [ radius * 0.5, 5 ], [ radius * 0.5, 8 ]];
	for ( let i = 0; i <= 14; i ++ ) {

		// the grip swells from the waist and closes in a rounded end
		const t = i / 14, y = 8 + ( length - 8 ) * t;
		profile.push( [ radius * ( 0.5 + 0.5 * Math.sin( Math.PI * Math.pow( t, 0.7 ) ) * ( 1 - 0.5 * t * t * t ) ) * ( i === 14 ? 0 : 1 ), y ] );

	}

	return parts.revolve( profile, 40 ).rotateX( Math.PI / 2 );

}

/**
 * A hand crank on its stand: a shaft along Z through the origin in two pedestals on a base, with a
 * spoked wheel at the back and a crank arm and handle at the front.
 *
 * @param {Object} P - The palette.
 * @param {number} [height=70] - From the shaft's axis down to the top of the base.
 * @return {{stand: Group, turning: Group}} The fixed parts and the ones that turn about Z; the handle
 *     stands on the arm at ( 0, 58 ) and reaches from z = 89 to z = 155.
 */
function handCrank( P, height = 70 ) {

	const stand = new Group(), turning = new Group(), along = ( g ) => g.rotateX( Math.PI / 2 );
	const at = ( mesh, x, y, z ) => {

		mesh.position.set( x, y, z );
		return mesh;

	};

	const pedestalG = pedestalGeometry( { height } );
	stand.add( at( part( pedestalG, STEEL ), 0, 0, 50 ), at( part( pedestalG, STEEL ), 0, 0, - 50 ) );
	stand.add( at( part( parts.extrude( roundedRect( 112, 150, 10 ), 10, { chamfer: 1.5 } ).rotateX( - Math.PI / 2 ), IRON ), 0, - height - 5, 0 ) );

	const collar = () => along( parts.revolve( [[ 9, - 4 ], [ 13, - 4 ], [ 14, - 3 ], [ 14, 3 ], [ 13, 4 ], [ 9, 4 ], [ 9, - 4 ]], 40 ) );
	turning.add(
		part( along( parts.revolve( [[ 0, - 108 ], [ 8, - 108 ], [ 9, - 107 ], [ 9, 95 ], [ 8, 96 ], [ 0, 96 ]], 40 ) ), P.c3 ),
		part( parts.assemble( [ collar().translate( 0, 0, 36 ), collar().translate( 0, 0, - 36 ) ] ), DARK ),
		at( part( spokedWheelGeometry(), P.c2 ), 0, 0, - 88 ),
		at( part( crankArmGeometry(), P.c5 ), 0, 0, 84 ),
		at( part( handleGeometry(), P.c0 ), 0, 58, 89 )
	);
	return { stand, turning };

}

// The cannon: bore and ball radius, where the muzzle is, how long the charge is and where the ground lies.
const BORE = 25, BALL = 24.3, MUZZLE = 440, CHARGE = 46, TRUNNION = 170, GROUND = - 150;

/**
 * A muzzle-loading cannon barrel along +X, the bottom of its bore on the origin: cascabel, base
 * ring, two reinforces, a tapering chase, a swelling muzzle and a trunnion on either side.
 *
 * @return {BufferGeometry}
 */
function cannonBarrelGeometry() {

	const barrel = parts.revolve( [
		[ 0, - 88 ], [ 6, - 88 ], [ 11, - 84 ], [ 13, - 78 ], [ 11, - 71 ], [ 7, - 67 ], [ 7, - 62 ], [ 20, - 58 ], [ 40, - 52 ], [ 56, - 46 ], [ 60, - 40 ],
		[ 63, - 40 ], [ 63, - 32 ], [ 60, - 32 ], [ 58, 60 ], [ 60, 60 ], [ 60, 66 ], [ 57, 66 ], [ 52, 196 ], [ 54, 196 ], [ 54, 202 ], [ 50, 202 ],
		[ 38, 395 ], [ 40, 395 ], [ 40, 400 ], [ 38, 400 ], [ 45, 425 ], [ 46, 432 ], [ 44, MUZZLE ], [ BORE + 2, MUZZLE ], [ BORE, MUZZLE - 2 ],
		[ BORE, 1.5 ], [ BORE - 1.5, 0 ], [ 0, 0 ]
	], 72 ).rotateZ( - Math.PI / 2 );
	const pieces = [ barrel ];
	for ( const side of [ 1, - 1 ] ) {

		// a trunnion with the shoulder that bears against the carriage
		const g = parts.revolve( [[ 0, 30 ], [ 16, 30 ], [ 16, 55 ], [ 12, 56 ], [ 12, 79 ], [ 11, 80 ], [ 0, 80 ]], 40 ).rotateX( side * Math.PI / 2 );
		pieces.push( g.translate( TRUNNION, - 6, 0 ) );

	}

	return parts.assemble( pieces );

}

/**
 * A truck carriage for the cannon: two stepped cheeks with notches for the trunnions, a bed with
 * the wedge the breech rests on, and two axletrees carrying four solid wheels.
 *
 * @return {{body: BufferGeometry, trucks: BufferGeometry}}
 */
function gunCarriageGeometry() {

	const sole = GROUND + 54, radius = 44; // underside of the cheeks, and the trucks that stand on the ground
	const cheek = new Shape();
	cheek.moveTo( - 70, sole );
	cheek.lineTo( 236, sole );
	cheek.lineTo( 236, - 44 );
	cheek.lineTo( 214, - 6 );
	cheek.absarc( TRUNNION, - 6, 12.4, 0, Math.PI, true );
	cheek.lineTo( 126, - 6 );
	cheek.lineTo( 126, - 30 );
	cheek.lineTo( 74, - 30 );
	cheek.lineTo( 74, - 52 );
	cheek.lineTo( 22, - 52 );
	cheek.lineTo( 22, - 74 );
	cheek.lineTo( - 70, - 74 );
	cheek.closePath();
	const pieces = [];
	for ( const side of [ 1, - 1 ] ) pieces.push( parts.extrude( cheek, 16, { chamfer: 1.2 } ).translate( 0, 0, side * 66 ) );
	pieces.push( parts.extrude( parts.polygon( [[ - 62, sole ], [ 150, sole ], [ 150, sole + 12 ], [ - 62, sole + 12 ]] ), 115, { chamfer: 1 } ) ); // bed
	pieces.push( parts.extrude( parts.polygon( [[ - 60, sole + 12 ], [ 50, sole + 12 ], [ 50, - 61.5 ], [ - 60, - 66.5 ]] ), 56, { chamfer: 1 } ) ); // wedge under the breech
	const trucks = [];
	for ( const x of [ 196, - 30 ] ) {

		pieces.push( parts.extrude( parts.polygon( [[ x - 14, sole - 20 ], [ x + 14, sole - 20 ], [ x + 14, sole ], [ x - 14, sole ]] ), 148, { chamfer: 1 } ) );
		for ( const side of [ 1, - 1 ] ) {

			pieces.push( parts.revolve( [[ 0, 73 ], [ 7.3, 73 ], [ 7.3, 99 ], [ 10, 99 ], [ 10, 103 ], [ 0, 103 ]], 32 ).rotateX( side * Math.PI / 2 ).translate( x, GROUND + radius, 0 ) );
			trucks.push( parts.revolve( [[ 7.6, - 9 ], [ radius - 1.5, - 9 ], [ radius, - 7.5 ], [ radius, 7.5 ], [ radius - 1.5, 9 ], [ 15, 9 ], [ 15, 11.5 ], [ 7.6, 11.5 ], [ 7.6, - 9 ]], 64 ).rotateX( side * Math.PI / 2 ).translate( x, GROUND + radius, side * 86 ) );

		}

	}

	return { body: parts.assemble( pieces ), trucks: parts.assemble( trucks ) };

}

/** A cannonball: a sphere turned from a half circle. */
function ballGeometry( radius ) {

	const profile = [];
	for ( let i = 0; i <= 24; i ++ ) profile.push( [ radius * Math.sin( i / 24 * Math.PI ), - radius * Math.cos( i / 24 * Math.PI ) ] );
	return parts.revolve( profile, 48 );

}

/**
 * Puts a cannon on `root`, its barrel cut in half along the bore and the near cheek of its carriage
 * taken away, with its ball and the gas of its charge.
 *
 * @param {Group} root
 * @param {Object} P - The palette.
 * @param {number} reach - Where the ball's centre ends up when the shot is over.
 * @return {{update: function(): void, fire: function(number): number}} `fire( t )` sets the shot's
 *     progress, 0 to 1, and returns where the ball's centre is; call `update` once the root is placed.
 */
function cannon( root, P, reach ) {

	const section = new Section( root ), near = new Section( root, { constant: 52 } ), carriageG = gunCarriageGeometry();
	const barrel = part( cannonBarrelGeometry(), IRON ), body = part( carriageG.body, STEEL ), trucks = part( carriageG.trucks, DARK );
	section.add( barrel, { angle: 45, spacing: 9 } );
	near.add( body, { angle: - 45, spacing: 6 } ).add( trucks, { outline: false } );
	const ball = part( ballGeometry( BALL ), P.c3 );
	const gas = new GasVolume( { radius: BORE - 0.3, cut: section.plane } );
	gas.rotation.z = - Math.PI / 2; // the column of gas lies along the bore
	gas.position.x = 1;
	root.add( barrel, body, trucks, ball, gas );
	const seat = CHARGE + BALL;

	function fire( t ) {

		const x = seat + ( reach - seat ) * t * t, length = Math.min( x, MUZZLE ) - 1;
		ball.position.x = x;
		gas.height = length;
		gas.charge.copy( POWDER );
		gas.burnt.copy( EMBER ).lerp( SMOKE, smoothstep( 0.15, 0.65, t ) );
		gas.flameCentre.set( 0, 3, 0 );
		// the same gas fills a longer bore as the ball moves, and thins once the ball has left
		const density = 0.09 * seat / length * ( 1 - 0.8 * smoothstep( MUZZLE, MUZZLE + 200, x ) ) + 0.003;
		gas.set( density, t > 0 ? 3 + 1100 * t : - 100, smoothstep( 0, 0.02, t ) * ( 1 - smoothstep( 0.25, 0.8, t ) ), t * 4 );
		return x;

	}

	function update() {

		section.update();
		near.update();

	}

	return { update, fire };

}

/**
 * How far a crank handle standing in the path of a ball has been pushed round, for every position of
 * the ball. While the two touch, the handle stays on the ball's surface; once the crank is turning
 * as fast as the ball can drive it, it runs on ahead under its own momentum and slowly comes to rest.
 *
 * @param {number} x0 - Where the ball starts.
 * @param {number} x1 - Where it ends.
 * @param {number} cx - The crank's axis, along the ball's path.
 * @param {number} depth - How far the axis lies below the path.
 * @param {number} arm - Radius of the handle's circle.
 * @param {number} touch - Distance between the centres of ball and handle when they touch.
 * @param {number} rest - Angle of the handle before the ball arrives, from straight up, positive along the path.
 * @return {Float32Array} Handle angles for evenly spaced ball positions from `x0` to `x1`.
 */
function pushedCrank( x0, x1, cx, depth, arm, touch, rest ) {

	const n = 600, table = new Float32Array( n + 1 ), step = ( x1 - x0 ) / n, coast = 300;
	let steepest = 0, at = 0;
	for ( let i = 0; i <= n; i ++ ) {

		const dx = x0 + i * step - cx, b = Math.hypot( dx, depth );
		table[ i ] = rest;
		if ( b < arm + touch ) table[ i ] = Math.max( rest, Math.acos( Math.max( - 1, Math.min( 1, ( arm * arm + b * b - touch * touch ) / ( 2 * arm * b ) ) ) ) + Math.atan2( dx, depth ) );
		if ( i > 0 && table[ i ] - table[ i - 1 ] > steepest ) {

			steepest = table[ i ] - table[ i - 1 ];
			at = i;

		}

	}

	for ( let i = at + 1; i <= n; i ++ ) table[ i ] = Math.max( table[ i ], table[ at ] + steepest / step * coast * ( 1 - Math.exp( - ( i - at ) * step / coast ) ) );
	return table;

}

// --- figures ---------------------------------------------------------------------

export const figures = [
	{
		id: 'hand-crank',
		title: 'A crank',
		text: 'A crank is the oldest way of turning a push into rotation: the <span class="naz-c0">handle</span> sits at the end of an <span class="naz-c5">arm</span>, off to one side of the <span class="naz-c3">shaft</span>, so that pushing it round its circle turns the shaft in its two supports and the <span class="naz-c2">wheel</span> on the far end with it.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ 0.32, - 0.78, 0 ] } ), crank = handCrank( P ), centre = new Vector3( 0, - 14, 22 );
			s.root.add( crank.stand, crank.turning );
			return new Figure( container, {
				aspect: 1.5,
				animated: true,
				control: s.control,
				label: 'A hand crank on two supports turning a shaft with a spoked wheel on its far end',
				params: { angle: 0 },
				update( f, dt ) {

					f.params.angle = ( f.params.angle - dt * 1.8 ) % TAU;

				},
				draw( f ) {

					crank.turning.rotation.z = f.params.angle;
					s.frame( f, 122, centre );
					f.renderScene( s.scene, s.camera );

				}
			} );

		}
	},
	{
		id: 'cannon',
		title: 'A cannon',
		text: 'A cannon is the simplest heat engine there is, shown here cut in half along its bore: the <span class="naz-c1">charge</span> burns into hot gas that has nowhere to go but forwards, and as you move the slider it drives the <span class="naz-c3">ball</span> down the barrel, pushing on it all the way to the muzzle.',
		controls: [ 'slider' ],
		build( container, shotEl ) {

			const P = palette(), s = stage( { euler: [ 0.2, - 0.42, 0 ] } ), gun = cannon( s.root, P, 650 ), centre = new Vector3( 285, - 44, 0 );
			const fig = new Figure( container, {
				aspect: 2.2,
				control: s.control,
				label: 'A cannon cut in half, its charge burning and driving the ball down the bore',
				params: { t: 0 },
				draw( f ) {

					gun.fire( f.params.t );
					s.frame( f, 182, centre );
					gun.update();
					f.renderScene( s.scene, s.camera );

				}
			} );
			fig.slider( shotEl, 't', { label: 'Shot', value: 0, color: P.c3, format: ( t ) => `${ Math.round( t * 100 ) } percent of the shot` } );
			return fig;

		}
	},
	{
		id: 'cannon-crank',
		title: 'A cannon and a crank',
		text: 'Stand a crank in front of the muzzle and the <span class="naz-c3">ball</span> strikes its <span class="naz-c0">handle</span> on the way past and throws it round, so that for a moment the straight push of the burning <span class="naz-c1">charge</span> becomes the turning of a shaft, which is all a piston engine does, over and over.',
		controls: [ 'slider' ],
		build( container, shotEl ) {

			const P = palette(), s = stage( { euler: [ 0.2, - 0.42, 0 ] } ), centre = new Vector3( 345, - 44, - 30 );
			const axis = 562, depth = 52, arm = 58, rest = - 0.35, reach = 730, seat = CHARGE + BALL;
			const gun = cannon( s.root, P, reach ), crank = handCrank( P, - GROUND - depth - 10 ), mount = new Group();
			mount.add( crank.stand, crank.turning );
			mount.position.set( axis, - depth, - 34 - 89 ); // the handle's grip lies across the ball's path
			s.root.add( mount );
			const table = pushedCrank( seat, reach, axis, depth, arm, BALL + 11, rest ), last = table.length - 1;
			const fig = new Figure( container, {
				aspect: 2.3,
				control: s.control,
				label: 'A cannon whose ball strikes the handle of a crank and sets it turning',
				params: { t: 0 },
				draw( f ) {

					const u = ( gun.fire( f.params.t ) - seat ) / ( reach - seat ) * last, i = Math.min( last - 1, Math.floor( u ) );
					crank.turning.rotation.z = - ( table[ i ] + ( table[ i + 1 ] - table[ i ] ) * ( u - i ) );
					s.frame( f, 203, centre );
					gun.update();
					f.renderScene( s.scene, s.camera );

				}
			} );
			fig.slider( shotEl, 't', { label: 'Shot', value: 0, color: P.c3, format: ( t ) => `${ Math.round( t * 100 ) } percent of the shot` } );
			return fig;

		}
	},
	{
		id: 'simple-engine',
		title: 'The simplest engine',
		text: 'Close the barrel at one end, swap the ball for a <span class="naz-c0">piston</span> that cannot leave, and tie it to a <span class="naz-c2">crank</span> with a <span class="naz-c3">rod</span>, and each burning charge now pushes the piston down, the crank turns that push into rotation, and the turning crank brings the piston back up for the next one.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), E = ENGINE, s = stage( { euler: [ 0.14, - 0.52, 0 ] } ), section = new Section( s.root ), centre = new Vector3( 0, 56, 0 ), k = {};
			const top = E.deck + 7; // the roof of the cylinder, a little above the piston's highest point

			// a plain cylinder closed at the top, standing over a crank carried in two pedestals
			const cylinder = part( parts.revolve( [
				[ 43, 80 ], [ 70, 80 ], [ 70, 90 ], [ 57, 95 ], [ 57, top + 9 ], [ 52, top + 14 ], [ 0, top + 14 ], [ 0, top ], [ 43, top ], [ 43, 80 ]
			], 96 ), IRON );
			section.add( cylinder, { angle: 45, spacing: 8 } );
			const pedestalG = pedestalGeometry( { bore: 27.3, housing: 40, height: 112, neck: 30, foot: 156, sole: 12, thickness: 24 } );
			for ( const z of [ 52, - 52 ] ) {

				const pedestal = part( pedestalG, STEEL );
				pedestal.position.z = z;
				s.root.add( pedestal );

			}

			s.root.add( cylinder, part( parts.extrude( roundedRect( 186, 176, 14 ), 12, { chamfer: 1.5 } ).rotateX( - Math.PI / 2 ).translate( 0, - 118, 0 ), IRON ) );

			const shaft = parts.crankshaftGeometry( { cylinders: 1, throw: E.throw, flange: false } ), crank = new Group();
			for ( const key of [ 'webs', 'mains', 'pins', 'ends' ] ) crank.add( part( shaft[ key ].rotateY( Math.PI ), P.c2 ) );
			const pistonG = parts.pistonGeometry( { bore: E.bore } ), rodG = parts.connectingRodGeometry( { length: E.rod } ), piston = new Group(), rod = new Group();
			piston.add( part( pistonG, P.c0 ), part( parts.wristPinGeometry( pistonG.userData.pin ), STEEL ) );
			pistonG.userData.rings.forEach( ( r, i ) => {

				const ring = part( parts.pistonRingGeometry( { bore: E.bore, height: r.height - 0.15 } ), DARK, { silhouettes: false } );
				ring.position.y = r.y;
				ring.rotation.y = 1 + i * 2.1;
				piston.add( ring );

			} );
			for ( const side of [ 1, - 1 ] ) {

				const clip = part( parts.circlipGeometry(), '#4D4D4D', { silhouettes: false } );
				clip.position.z = side * ( pistonG.userData.pin.half + 0.6 );
				piston.add( clip );

			}

			rod.add( part( rodG.rod, P.c3 ), part( rodG.cap, P.c3 ), part( rodG.bolts, DARK ) );
			const gas = new GasVolume( { radius: E.bore / 2 - 0.3, cut: section.plane } );
			s.root.add( crank, piston, rod, gas );

			const fig = new Figure( container, {
				aspect: 1,
				animated: true,
				control: s.control,
				label: 'A piston, connecting rod and crank running in a plain cylinder cut in half',
				params: { angle: 0 },
				update: turn,
				draw( f ) {

					const theta = f.params.angle, u = theta % TAU;
					parts.crankSlider( theta, E.throw, E.rod, k );
					crank.rotation.z = theta;
					piston.position.y = k.pin;
					rod.position.set( k.x, k.y, 0 );
					rod.rotation.z = k.lean;

					// each turn: the charge burns as the piston goes down, the smoke clears on the way up and a fresh charge is squeezed
					const crown = k.pin + E.crown, room = top - crown, down = u < Math.PI, fresh = u > Math.PI * 1.5;
					gas.position.y = crown;
					gas.height = room;
					gas.flameCentre.set( 0, room, 0 );
					gas.charge.copy( MIXTURE );
					gas.burnt.copy( EMBER ).lerp( SMOKE, smoothstep( 0.5, 2.6, u ) );
					const density = down ? 0.006 + 0.03 * 7 / room : fresh ? 0.03 * smoothstep( Math.PI * 1.5, TAU, u ) * 7 / room : 0.012 * ( 1 - smoothstep( Math.PI, Math.PI * 1.5, u ) );
					gas.set( density, fresh ? - 100 : down ? 4 + 60 * u * u : 1e4, down ? 1 - smoothstep( 0.5, 2.4, u ) : 0, f.time );

					s.frame( f, 204, centre );
					section.update();
					f.renderScene( s.scene, s.camera );

				}
			} );
			cycleSlider( fig, angleEl, P.c2 );
			return fig;

		}
	}
];
