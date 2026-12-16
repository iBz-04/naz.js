// Wheels: the tyre and the patch it stands on, the rim, the hub, and the thin spokes in tension
// that hold the three together and carry every load between them.
import { Color, Matrix4, Vector3 } from 'naz.js';
import {
	Figure, place, Section, parts, palette, withAlpha, shade, label, labelSize, line, circle, arrow, arrowPath, plot, feather,
	smoothstep, clamp, createWheel, stationsNear, tyreOutline, tubeOutline, SPOKE_THREAD, LOCKNUT, spokeGeometry, layAlong, sprocketGeometry, freehubGeometry
} from 'naz.js/explain';
import { CLINCHER, WHEEL, WheelFrame, balancedTensions, casingAt, elastica, hubTwist, rimSection, spokeStiffness, squashAt, tyrePatchArea, tyreSink } from 'naz.js/explain/sim';
import { stage, part, callout, STEEL, DARK } from '../../common.js';

const TAU = Math.PI * 2;

// Lengths are millimetres and forces newtons throughout, so stiffness is N/mm and pressure N/mm².
const { seat: SEAT, steel: E_STEEL, alloy: E_ALLOY } = WHEEL;
const { centre: CASING_CENTRE, radius: TYRE_RADIUS } = CLINCHER;

// --- what the figures share ------------------------------------------------------------

const GREY = '#A4A4A4', EARTH = '#D8D4CA';
const _n = /*@__PURE__*/ new Vector3(), _m = /*@__PURE__*/ new Matrix4();
const _pane = { width: 0, height: 0, top: 0 }, _a = { x: 0, y: 0 }, _b = { x: 0, y: 0 }, _c = { x: 0, y: 0 }, _flat = { flat: 0, radius: 0 };

/** How squarely a direction of the model faces the viewer: 1 straight at them, 0 edge on. */
const facing = ( root, x, y, z ) => _n.set( x, y, z ).applyQuaternion( root.quaternion ).z;

/**
 * A slab of ground along X whose top is the plane y = 0.
 *
 * @param {number} length
 * @param {number} width
 * @param {number} [thickness=7]
 * @return {BufferGeometry}
 */
function groundGeometry( length, width, thickness = 7 ) {

	return parts.extrude( parts.polygon( [[ - length / 2, - thickness ], [ length / 2, - thickness ], [ length / 2, 0 ], [ - length / 2, 0 ]] ), width, { chamfer: 0.8 } );

}

/**
 * An arrow with a rim of paper round it, so that it reads over parts of its own colour.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {Object} shape - As for `arrow`.
 */
function inked( ctx, x0, y0, x1, y1, color, shape ) {

	if ( Math.hypot( x1 - x0, y1 - y0 ) < 1 ) return;
	arrowPath( ctx, x0, y0, x1, y1, shape );
	ctx.lineWidth = 3;
	ctx.strokeStyle = palette().paper;
	ctx.stroke();
	arrow( ctx, x0, y0, x1, y1, color, shape );

}

/**
 * Colours the spokes of a wheel by how their tension has changed.
 *
 * @param {Object} P - The palette.
 * @return {function(Object, number, number, number):number} Call with the wheel, the spoke, its change of tension and
 *     the change that deserves the full colour; returns the strength of the colour, -1 to 1.
 */
function tensionPainter( P ) {

	const grey = new Color( GREY ), gain = new Color( P.c3 ), loss = new Color( P.c1 ), c = new Color();
	return ( wheel, j, change, scale ) => {

		const t = clamp( change / scale, - 1, 1 ), k = Math.pow( Math.abs( t ), 0.6 );
		wheel.paint( j, c.copy( grey ).lerp( t > 0 ? gain : loss, k ) );
		return t;

	};

}

/**
 * A soft stroke along every spoke whose tension has changed, wide where the change is large.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width: number, height: number}} f
 * @param {Object} wheel
 * @param {Camera} camera
 * @param {Float64Array} tension
 * @param {Float64Array} rest
 * @param {number} scale - The change that deserves the widest stroke, N.
 * @param {Object} P - The palette.
 * @param {number} [twist=0] - How far the hub ends of the spokes have been turned, radians.
 */
function glow( ctx, f, wheel, camera, tension, rest, scale, P, twist = 0 ) {

	const co = Math.cos( twist ), si = Math.sin( twist ), k = Math.min( 1, f.width / 600 );
	for ( const s of wheel.spokes ) {

		const t = clamp( ( tension[ s.j ] - rest[ s.j ] ) / scale, - 1, 1 );
		if ( Math.abs( t ) < 0.02 ) continue;
		place( f, wheel.turning, camera, s.hub[ 0 ] * co - s.hub[ 1 ] * si, s.hub[ 0 ] * si + s.hub[ 1 ] * co, s.hub[ 2 ], _a );
		place( f, wheel.turning, camera, s.rim[ 0 ], s.rim[ 1 ], s.rim[ 2 ], _b );
		ctx.globalAlpha = 0.16 + 0.3 * Math.abs( t );
		line( ctx, _a.x, _a.y, _b.x, _b.y, t > 0 ? P.c3 : P.c1, ( 2.5 + 7 * Math.abs( t ) ) * k );

	}

	ctx.globalAlpha = 1;

}

const newtons = ( v ) => `${ Math.round( v ) } N`;

// --- figures -------------------------------------------------------------------------

export const figures = [
	{
		id: 'wheel-whole',
		title: 'A bicycle wheel',
		text: 'A bicycle wheel is a <span class="naz-c0">hub</span> that turns on bearings round a fixed axle, a <span class="naz-c3">rim</span> that carries the tyre, and a few dozen thin steel spokes that pull the two towards each other through the <span class="naz-c5">nipples</span> they are screwed into, and you can drag it round or cut it open through the axle to see how the parts fit.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const s = stage( { euler: [ 0.22, - 0.62, 0 ] } ), wheel = createWheel(), centre = new Vector3( 0, 0, 0 );
			const section = wheel.cut( new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ) );
			s.root.add( wheel.root );
			let cut = 0;
			const fig = new Figure( container, {
				aspect: 1,
				animated: true,
				control: s.control,
				label: 'A spoked bicycle wheel turning on its hub, whole or cut in half through the axle',
				params: { angle: 0, view: 0 },
				update( f, dt ) {

					f.params.angle = ( f.params.angle - dt * 0.7 ) % ( TAU * 20 );
					cut += ( f.params.view - cut ) * ( 1 - Math.exp( - dt * 6 ) );

				},
				draw( f ) {

					if ( ! f.playing ) cut = f.params.view;
					wheel.turn( f.params.angle );
					section.enabled = cut > 0.002;
					section.local.constant = ( 1 - cut ) * 350; // the cut comes in from the side
					s.frame( f, 372, centre );
					section.update();
					f.renderScene( s.scene, s.camera );

				}
			} );
			fig.segmented( viewEl, 'view', [ 'Whole', 'Cut open' ], { label: 'Wheel view' } );
			return fig;

		}
	},
	{
		id: 'wheel-tyre',
		title: 'The tyre and the rim',
		text: 'Cut across, the outside of the wheel is a hollow <span class="naz-c3">rim</span> of aluminium whose two hooks hold the wire beads of the tyre, a casing of rubbered cloth that is thin and limp at the sides and thick only where its tread meets the road, and inside it a rubber tube that holds the air, which is what really carries the bicycle, since the casing has no stiffness of its own and only keeps the air in its place.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ 0.16, - 1.02, 0 ] } ), wheel = createWheel( { stations: stationsNear( 0 ) } ), centre = new Vector3( 0, - 321.5, 0 );
			wheel.turn( Math.PI / 32 ); // the cut passes between two spokes
			const section = wheel.cut( new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ) );
			s.root.add( wheel.root );
			// [ name, z, radius, colour ] of what the leaders point at, on the cut face
			const names = [
				[ 'tread', - 3, TYRE_RADIUS - 1.1, P.text ], [ 'casing', 12.9, CASING_CENTRE + 1, P.text ], [ 'bead', 7.7, 312.7, P.text ],
				[ 'inner tube', - 11.3, CASING_CENTRE - 3, P.text ], [ 'rim tape', - 2, 309.75, P.text ], [ 'rim', 11.3, 305.5, P.c3 ]
			];
			return new Figure( container, {
				aspect: 1.12,
				control: s.control,
				label: 'A cross-section of a bicycle tyre on its rim, with the tread, casing, beads, inner tube, rim tape and rim named',
				draw( f, ctx ) {

					s.frame( f, 30.5, centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					const alpha = smoothstep( 0.25, 0.55, facing( s.root, 1, 0, 0 ) ), mid = place( f, s.root, s.camera, 0, - CASING_CENTRE, 0, _c ).x, reach = f.width * 0.3;
					for ( const [ text, z, r, color ] of names ) {

						const p = place( f, s.root, s.camera, 0, - r, z, _a ), right = p.x > mid;
						callout( ctx, text, p.x, p.y, right ? Math.max( p.x + 14, mid + reach ) : Math.min( p.x - 14, mid - reach ), p.y - f.height * 0.03, color, alpha );

					}

					const air = place( f, s.root, s.camera, 0, - CASING_CENTRE - 1, 0, _a );
					label( ctx, 'air', air.x, air.y, { color: P.muted, size: labelSize( 16 ), alpha } );

				}
			} );

		}
	},
	{
		id: 'wheel-patch',
		title: 'The contact patch',
		text: 'Under a load the tyre flattens against the road until the flat <span class="naz-c1">patch</span> is large enough for the air pressing on it to carry that load, so the area of the patch is simply the load divided by the pressure, and a heavier rider or a softer tyre makes the wheel sink further, the sides of the casing bulge more and the patch grow longer and wider.',
		controls: [ 'slider', 'slider' ],
		build( container, loadEl, pressureEl ) {

			const P = palette(), s = stage( { euler: [ 0.16, - 1.02, 0 ] } ), wheel = createWheel( { stations: stationsNear( 0, 0.42, 0.013, 0.1 ) } ), centre = new Vector3( 0, - TYRE_RADIUS + 19, 0 );
			wheel.turn( Math.PI / 32 );
			const section = wheel.cut( new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ) );
			const ground = part( groundGeometry( 300, 120 ), EARTH );
			ground.position.y = - TYRE_RADIUS;
			section.add( ground, { angle: 45, spacing: 3 } );
			s.root.add( wheel.root, ground );
			let sink = 0;
			const squash = ( angle ) => Math.cos( angle ) > 0.5 ? squashAt( sink, angle ) : 0;
			const tyre = ( i, angle, pts ) => tyreOutline( wheel.spec, squash( angle ), pts ), tube = ( i, angle, pts ) => tubeOutline( squash( angle ), pts );
			const settle = ( f ) => {

				sink = tyreSink( f.params.load, f.params.pressure );
				wheel.root.position.y = - sink;
				wheel.tyre.update( tyre );
				wheel.tube.update( tube );

			};

			const orange = shade( P.c1, 0.92 );
			const fig = new Figure( container, {
				aspect: 1.18,
				control: s.control,
				label: 'A loaded tyre cut across where it stands on the road, and the outline of its contact patch seen from below',
				params: { load: 450, pressure: 5 },
				onParam: settle,
				draw( f, ctx ) {

					const top = Math.round( f.height * 0.7 ), size = labelSize( 16 );
					_pane.top = 0;
					_pane.width = f.width;
					_pane.height = top;
					s.frame( _pane, 33, centre );
					section.update();
					f.renderScene( s.scene, s.camera, 0, 0, f.width, top );

					// the patch from below, to scale: its half-width at each place along the tyre is the flat part of the casing there
					const area = tyrePatchArea( sink ), reach = Math.acos( ( TYRE_RADIUS - sink ) / TYRE_RADIUS ), half = ( TYRE_RADIUS - sink ) * Math.tan( reach );
					const scale = Math.min( f.width * 0.92 / 185, ( f.height - top ) * 0.42 / 22 ), cx = f.width / 2, cy = top + ( f.height - top ) * 0.36, steps = 40;
					ctx.beginPath();
					for ( let side = 1; side >= - 1; side -= 2 ) for ( let k = 0; k <= steps; k ++ ) {

						const phi = ( side > 0 ? k / steps * 2 - 1 : 1 - k / steps * 2 ) * reach, x = ( TYRE_RADIUS - sink ) * Math.tan( phi ), w = casingAt( squashAt( sink, phi ), _flat ).flat;
						side > 0 && k === 0 ? ctx.moveTo( cx + x * scale, cy - w * scale ) : ctx.lineTo( cx + x * scale, cy - side * w * scale );

					}

					ctx.closePath();
					ctx.fillStyle = withAlpha( P.c1, 0.28 );
					ctx.fill();
					ctx.strokeStyle = orange;
					ctx.lineWidth = 1.6;
					ctx.stroke();
					const width = 2 * casingAt( sink, _flat ).flat;
					label( ctx, `the patch from below: ${ Math.round( half * 2 ) } mm long and ${ Math.round( width ) } mm wide`, cx, cy + 22 * scale + size * 0.9, { color: P.text, size, halo: 0 } );
					label( ctx, `${ Math.round( f.params.load ) } N ÷ ${ f.params.pressure.toFixed( 1 ) } bar = ${ ( area / 100 ).toFixed( 1 ) } cm²`, size, size * 1.3, { color: orange, size: labelSize( 18 ), align: 'left' } );
					label( ctx, `the wheel sinks ${ sink.toFixed( 1 ) } mm`, size, size * 1.3 + labelSize( 18 ) * 1.4, { color: P.text, size, align: 'left' } );

				}
			} );
			fig.slider( loadEl, 'load', { label: 'Load on the wheel', map: ( t ) => 150 + Math.round( t * 85 ) * 10, unmap: ( v ) => ( v - 150 ) / 850, format: ( t ) => `${ 150 + Math.round( t * 85 ) * 10 } newtons`, color: P.c1 } );
			fig.slider( pressureEl, 'pressure', { label: 'Tyre pressure', map: ( t ) => 2.5 + Math.round( t * 55 ) / 10, unmap: ( v ) => ( v - 2.5 ) / 5.5, format: ( t ) => `${ ( 2.5 + t * 5.5 ).toFixed( 1 ) } bar`, color: P.c3 } );
			settle( fig );
			return fig;

		}
	},
	{
		id: 'wheel-hub',
		title: 'The hub',
		text: 'The <span class="naz-c0">hub</span> is a shell with a flange at each end, drilled with a hole for every spoke, and it turns on two rings of steel balls that roll between cups pressed into the shell and cones screwed onto the axle, which is clamped in the fork by its locknuts and never turns at all.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, - 0.95, 0 ] } ), wheel = createWheel( { tyre: false, stations: 48 } ), centre = new Vector3( 0, 0, 0 );
			const section = wheel.cut( new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ) );
			s.root.add( wheel.root );
			// [ name, height above the axle, place along it, where the name goes from there in figure widths, colour ]
			const names = [
				[ 'flange', 21.5, 35, - 0.02, - 0.15, P.c0 ], [ 'shell', 8.5, - 10, 0.07, - 0.16, P.c0 ], [ 'balls', - 9.3, 41.4, - 0.1, 0.1, P.text ],
				[ 'cone', 6.4, 43.6, - 0.12, - 0.11, P.text ], [ 'locknut', - 7, 48.6, 0.02, 0.16, P.text ], [ 'axle', - 3.6, - 22, - 0.02, 0.17, P.text ]
			];
			let cut = 0;
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				control: s.control,
				label: 'A hub turning on its axle, whole or cut open to show the cones and the balls',
				params: { angle: 0, view: 1 },
				update( f, dt ) {

					f.params.angle = ( f.params.angle - dt * 0.9 ) % ( TAU * 20 );
					cut += ( f.params.view - cut ) * ( 1 - Math.exp( - dt * 6 ) );

				},
				draw( f, ctx ) {

					if ( ! f.playing ) cut = f.params.view;
					wheel.turn( f.params.angle );
					section.enabled = cut > 0.002;
					section.local.constant = ( 1 - cut ) * 70;
					s.frame( f, 52, centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					feather( ctx, f.width, f.height, { left: f.width * 0.1, right: f.width * 0.1, top: f.height * 0.1, bottom: f.height * 0.1 } );
					const alpha = smoothstep( 0.9, 1, cut ) * smoothstep( 0.25, 0.55, facing( s.root, 1, 0, 0 ) );
					for ( const [ text, y, z, dx, dy, color ] of names ) {

						const p = place( f, s.root, s.camera, 0, y, z, _a );
						callout( ctx, text, p.x, p.y, p.x + dx * f.width, p.y + dy * f.width, color, alpha );

					}

				}
			} );
			fig.segmented( viewEl, 'view', [ 'Whole', 'Cut open' ], { label: 'Hub view' } );
			return fig;

		}
	},
	{
		id: 'wheel-spoke',
		title: 'Pushing and pulling a spoke',
		text: 'A spoke is a steel wire two millimetres thick and nearly three hundred long, and such a slender thing is useless when you <span class="naz-c1">push</span> on its ends, because it bows aside under about the weight of two bottles of water and then carries nothing more, but when you <span class="naz-c3">pull</span> on it the same wire holds a quarter of a tonne while growing only a millimetre longer.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const P = palette(), LENGTH = 292, AREA = Math.PI, stiffness = E_STEEL * AREA / LENGTH, buckling = Math.PI ** 2 * E_STEEL * ( Math.PI / 4 ) / LENGTH ** 2; // a 2 mm wire: its area is pi and its second moment pi / 4
			const shape = new Float32Array( 2 * 65 ), grey = new Color( GREY ), tone = new Color(), push = new Color( P.c1 ), pull = new Color( P.c3 );
			const fig = new Figure( container, {
				aspect: typeof window !== 'undefined' && window.innerWidth < 500 ? 1.7 : 2.3,
				label: 'A spoke held between two pins, bowing aside when its ends are pushed together and staying straight when they are pulled apart',
				params: { force: 0.5 },
				draw( f, ctx ) {

					const v = f.params.force, pushing = clamp( ( 0.5 - v ) * 2, 0, 1 ), pulling = clamp( ( v - 0.5 ) * 2, 0, 1 ), size = labelSize( 16 ), big = labelSize( 18 );
					const x0 = f.width * 0.15, span = f.width * 0.6, y = f.height * 0.68, mm = span / LENGTH;
					const shortening = 0.17 * pushing * pushing, multiple = elastica( shortening, shape ), tension = 2500 * pulling;
					const force = pushing > 0 ? Math.min( buckling * multiple, stiffness * shortening * LENGTH ) : tension, stretch = tension / stiffness;
					const x1 = x0 + span * ( 1 - shortening ) + stretch * mm, ink = P.ink;

					// what holds the spoke: a bracket on the left that stays put, and a block on the right that slides on a rail
					ctx.fillStyle = '#DCDCDC';
					ctx.strokeStyle = shade( '#DCDCDC', 0.6 );
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					ctx.roundRect( x0 - 34, y - 26, 22, 64, 4 );
					ctx.roundRect( x0 - 16, y - 11, 24, 22, 5 );
					ctx.fill();
					ctx.stroke();
					line( ctx, x0 + span * 0.72, y + 30, f.width - 10, y + 30, withAlpha( ink, 0.35 ), 1.2 );
					ctx.fillStyle = '#DCDCDC';
					ctx.beginPath();
					ctx.roundRect( x1 - 8, y - 11, 30, 22, 5 );
					ctx.roundRect( x1 + 2, y + 11, 20, 19, 3 );
					ctx.fill();
					ctx.stroke();

					// the spoke itself, in its exact shape
					tone.copy( grey ).lerp( pushing > 0 ? push : pull, Math.min( 1, Math.max( pushing, pulling ) * 3 ) );
					const colour = `#${ tone.getHexString() }`, length = ( x1 - x0 ) / ( shape[ 128 ] || 1 );
					ctx.beginPath();
					for ( let i = 0; i <= 64; i ++ ) i === 0 ? ctx.moveTo( x0, y ) : ctx.lineTo( x0 + shape[ i * 2 ] * length, y - shape[ i * 2 + 1 ] * length );
					ctx.lineWidth = 5.4;
					ctx.strokeStyle = shade( colour, 0.6 );
					ctx.stroke();
					ctx.lineWidth = 3;
					ctx.strokeStyle = colour;
					ctx.stroke();
					circle( ctx, x0, y, 4.2, '#F4F4F4', ink, 1.2 );
					circle( ctx, x1, y, 4.2, '#F4F4F4', ink, 1.2 );

					// the force on the sliding block
					const reach = 12 + ( f.width - x0 - span - 60 ) * ( pushing > 0 ? force / 2500 : pulling ), thick = { width: 6, headWidth: 15, headLength: 13 };
					if ( pushing > 0 ) inked( ctx, x1 + 24 + Math.max( reach, 22 * Math.min( 1, pushing * 8 ) ), y, x1 + 24, y, P.c1, thick );
					else if ( pulling > 0 ) inked( ctx, x1 + 24, y, x1 + 24 + reach, y, P.c3, thick );

					const what = pushing > 0 ? `pushed with ${ force.toFixed( force < 10 ? 1 : 0 ) } N` : pulling > 0 ? `pulled with ${ Math.round( tension ) } N` : 'left alone';
					label( ctx, what, size, size * 1.3, { color: pushing > 0 ? shade( P.c1, 0.92 ) : pulling > 0 ? P.c3 : P.text, size: big, align: 'left' } );
					const then = pushing > 0 ? `its ends are ${ ( shortening * LENGTH ).toFixed( shortening * LENGTH < 10 ? 1 : 0 ) } mm closer together` : pulling > 0 ? `it is ${ stretch.toFixed( 2 ) } mm longer` : `${ LENGTH } mm long and 2 mm thick`;
					label( ctx, then, size, size * 1.3 + big * 1.4, { color: P.text, size, align: 'left' } );

				}
			} );
			fig.slider( forceEl, 'force', { label: 'Force on the spoke', format: ( t ) => t < 0.5 ? `pushing, ${ Math.round( ( 0.5 - t ) * 200 ) } percent` : `pulling, ${ Math.round( ( t - 0.5 ) * 200 ) } percent`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'wheel-nipple',
		title: 'Tightening the spokes',
		text: 'So a wheel is built to keep every spoke pulled tight: the threaded end of each one is screwed into a <span class="naz-c5">nipple</span> that bears on the inside of the <span class="naz-c3">rim</span>, and turning the nipples with the slider draws the spokes in, stretches them by a fraction of a millimetre and squeezes the rim a little smaller, until each of them pulls on the rim with about the weight of a large person.',
		controls: [ 'slider' ],
		build( container, turnsEl ) {

			const P = palette(), s = stage( { euler: [ 0.14, - 1.0, 0 ] } ), wheel = createWheel( { individual: true, stations: stationsNear( Math.PI, 0.3, 0.015, 0.1 ) } );
			const spoke = wheel.spokes[ 8 ], d = spoke.dir, flat = Math.hypot( d[ 0 ], d[ 1 ] ), normal = new Vector3( - d[ 1 ] / flat, d[ 0 ] / flat, 0 ); // the spoke that stands straight up
			const section = new Section( s.root, { normal, constant: - ( normal.x * spoke.rim[ 0 ] + normal.y * spoke.rim[ 1 ] ) } );
			wheel.turning.remove( spoke.mesh );
			spoke.mesh = part( spokeGeometry( spoke.length, 24, true ), GREY );
			wheel.turning.add( spoke.mesh );
			wheel.cut( section, [ 8 ] );
			section.add( spoke.nipple, { angle: - 45, spacing: 0.9 } );
			s.root.add( wheel.root );
			wheel.pose();
			const centre = new Vector3( 0, SEAT - 3.5, 0 ), grey = new Color( GREY ), blue = new Color( P.c3 ), rim = rimSection();
			const give = 1 / spokeStiffness( spoke.length ) + wheel.spokes.length * SEAT / ( TAU * E_ALLOY * rim.area ); // mm of nipple travel for each newton: the spoke stretches and the rim shrinks
			const fig = new Figure( container, {
				aspect: 1.3,
				control: s.control,
				label: 'A nipple in the rim cut in half, drawing the threaded end of a spoke in as it is turned',
				params: { turns: 0.4 },
				draw( f, ctx ) {

					const travel = f.params.turns * SPOKE_THREAD, tension = travel / give;
					layAlong( spoke.mesh, spoke.hub, d[ 0 ], d[ 1 ], d[ 2 ], spoke.outside ? - spoke.side : spoke.side, ( spoke.length + travel ) / spoke.length );
					layAlong( spoke.nipple, spoke.rim, d[ 0 ], d[ 1 ], d[ 2 ], 1 );
					spoke.nipple.matrix.multiply( _m.makeRotationY( - f.params.turns * TAU ) );
					spoke.mesh.material.color.copy( grey ).lerp( blue, clamp( tension / 1400, 0, 1 ) );
					s.frame( f, 13.5, centre );
					section.update();
					f.renderScene( s.scene, s.camera );
					feather( ctx, f.width, f.height, { bottom: f.height * 0.12 } );

					const size = labelSize( 16 ), big = labelSize( 18 ), alpha = smoothstep( 0.25, 0.55, facing( s.root, 1, 0, 0 ) );
					let p = place( f, s.root, s.camera, 0, SEAT - 8.5, - 1.9, _a );
					callout( ctx, 'nipple', p.x, p.y, p.x + f.width * 0.12, p.y + f.height * 0.04, P.c5, alpha );
					p = place( f, s.root, s.camera, 0, SEAT - 13.5, - 2.3, _a );
					callout( ctx, 'spoke', p.x, p.y, p.x + f.width * 0.12, p.y + f.height * 0.04, P.text, alpha );
					p = place( f, s.root, s.camera, 0, SEAT + 5, 11.2, _a );
					callout( ctx, 'rim', p.x, p.y, p.x - f.width * 0.1, p.y + f.height * 0.1, P.c3, alpha );
					label( ctx, `${ f.params.turns.toFixed( 2 ) } turns: each spoke pulls with ${ newtons( tension ) }`, size, size * 1.3, { color: P.c3, size: big, align: 'left' } );
					label( ctx, `spoke ${ ( tension / spokeStiffness( spoke.length ) ).toFixed( 2 ) } mm longer, rim ${ ( travel - tension / spokeStiffness( spoke.length ) ).toFixed( 2 ) } mm smaller`, size, size * 1.3 + big * 1.4, { color: P.text, size, align: 'left', alpha: smoothstep( 420, 470, f.width ) } );

				}
			} );
			fig.slider( turnsEl, 'turns', { label: 'Turns of every nipple', map: ( t ) => t * 2.4, unmap: ( v ) => v / 2.4, format: ( t ) => `${ ( t * 2.4 ).toFixed( 1 ) } turns`, color: P.c5 } );
			return fig;

		}
	},
	{
		id: 'wheel-load',
		title: 'Carrying the load',
		text: 'When the wheel is loaded the hub does not hang from the spokes above it: the ground pushes the bottom of the rim up towards the hub, so the few spokes standing over the contact patch <span class="naz-c1">lose</span> part of their tension while all the others <span class="naz-c3">gain</span> only a little, and no spoke is ever pushed, because losing tension is something a tight spoke can do and a slack one cannot, and as the wheel rolls each spoke takes its turn at the bottom, which the plot follows for the one that is marked.',
		controls: [ 'slider', 'slider' ],
		build( container, loadEl, turnEl ) {

			const P = palette(), s = stage( { euler: [ 0.05, - 0.32, 0 ] } ), wheel = createWheel( { individual: true, stations: stationsNear( 0, 0.3, 0.03, 0.07 ) } );
			const frame = new WheelFrame( wheel.spokes ), paint = tensionPainter( P ), ground = part( groundGeometry( 640, 170, 9 ), EARTH ), centre = new Vector3( 0, - 30, 0 ), MARK = 0;
			ground.position.y = - TYRE_RADIUS;
			s.root.add( wheel.root, ground );
			wheel.pose();
			const unit = new Float32Array( 181 ), trace = new Float32Array( 181 );
			for ( let i = 0; i <= 180; i ++ ) unit[ i ] = frame.clear().load( - Math.PI / 2 + i / 180 * TAU, 1 ).solve().tension[ MARK ] - frame.rest[ MARK ];
			let sink = 0;
			const squash = ( angle ) => Math.cos( angle ) > 0.5 ? squashAt( sink, angle ) : 0;
			const tyre = ( i, angle, pts ) => tyreOutline( wheel.spec, squash( angle ), pts ), tube = ( i, angle, pts ) => tubeOutline( squash( angle ), pts );
			const settle = ( f, key ) => {

				if ( key === 'turn' ) return;
				sink = tyreSink( f.params.load, 6 );
				wheel.root.position.y = - sink;
				wheel.tyre.update( tyre );
				wheel.tube.update( tube );
				for ( let i = 0; i <= 180; i ++ ) trace[ i ] = frame.rest[ MARK ] + unit[ i ] * f.params.load;

			};

			const thick = { width: 7, headWidth: 18, headLength: 16 };
			let turnSlider = null;
			const fig = new Figure( container, {
				aspect: 0.86,
				animated: true,
				control: s.control,
				label: 'A loaded wheel rolling along, its spokes coloured by how their tension has changed, above a plot of the tension in one spoke through a turn',
				params: { load: 800, turn: 0.05 },
				onParam: settle,
				update( f, dt ) {

					f.params.turn = ( f.params.turn + dt * 0.1 ) % 1;
					if ( turnSlider ) turnSlider.set( f.params.turn, true );

				},
				draw( f, ctx ) {

					const load = f.params.load, turn = f.params.turn, top = Math.round( f.width * 0.97 ), size = labelSize( 16 );
					wheel.turn( - turn * TAU );
					frame.clear().load( - Math.PI / 2 + turn * TAU, load ).solve();
					let low = Infinity, high = - Infinity;
					for ( let j = 0; j < frame.count; j ++ ) {

						paint( wheel, j, frame.tension[ j ] - frame.rest[ j ], 380 );
						low = Math.min( low, frame.tension[ j ] );
						high = Math.max( high, frame.tension[ j ] );

					}

					_pane.top = 0;
					_pane.width = f.width;
					_pane.height = top;
					s.frame( _pane, 392, centre );
					f.renderScene( s.scene, s.camera, 0, 0, f.width, top );
					glow( ctx, _pane, wheel, s.camera, frame.tension, frame.rest, 380, P );

					// the load comes down through the hub and the ground pushes back on the tyre
					const k = load / 1500 * 62, scale = Math.min( 1, f.width / 600 );
					thick.width = 7 * scale;
					thick.headWidth = 18 * scale;
					thick.headLength = 16 * scale;
					place( _pane, s.root, s.camera, 0, - sink + 22 + k, 0, _a );
					place( _pane, s.root, s.camera, 0, - sink + 22, 0, _b );
					ctx.globalAlpha = smoothstep( 0, 60, load );
					inked( ctx, _a.x, _a.y, _b.x, _b.y, P.c5, thick );
					place( _pane, s.root, s.camera, 0, - TYRE_RADIUS - 12 - k, 0, _a );
					place( _pane, s.root, s.camera, 0, - TYRE_RADIUS - 12, 0, _b );
					inked( ctx, _a.x, _a.y, _b.x, _b.y, P.c5, thick );
					ctx.globalAlpha = 1;
					const mark = wheel.spokes[ MARK ];
					place( _pane, wheel.turning, s.camera, mark.rim[ 0 ] * 0.93, mark.rim[ 1 ] * 0.93, 0, _a );
					circle( ctx, _a.x, _a.y, 8 * scale, null, P.c4, 2.2 );

					label( ctx, `load ${ newtons( load ) }`, size, size * 1.2, { color: P.c5, size: labelSize( 18 ), align: 'left' } );
					label( ctx, `slackest ${ newtons( low ) }`, f.width - size, size * 1.2, { color: shade( P.c1, 0.92 ), size, align: 'right' } );
					label( ctx, `tightest ${ newtons( high ) }`, f.width - size, size * 2.6, { color: P.c3, size, align: 'right' } );
					const x = 58, y = top + size * 1.7, w = f.width - x - size * 1.2, h = f.height - y - size * 0.8;
					plot( ctx, x, y, w, h, { values: trace, min: 350, max: 1150, color: P.c4, lineWidth: 2.2, cursor: turn, format: newtons, title: 'tension in the marked spoke through one turn' } );

				}
			} );
			fig.slider( loadEl, 'load', { label: 'Load on the wheel', map: ( t ) => Math.round( t * 150 ) * 10, unmap: ( v ) => v / 1500, format: ( t ) => `${ Math.round( t * 150 ) * 10 } newtons`, color: P.c5 } );
			turnSlider = fig.slider( turnEl, 'turn', { label: 'Turn of the wheel', format: ( t ) => `${ Math.round( t * 360 ) } degrees`, color: P.c4 } );
			settle( fig );
			return fig;

		}
	},
	{
		id: 'wheel-lacing',
		title: 'Radial and crossed spokes',
		text: 'Spokes that run straight out from the hub have no leverage about the axle, so when the chain or a disc brake puts a <span class="naz-c2">torque</span> on such a hub it turns a long way inside the rim before the spokes lean enough to resist, which is why driven wheels are laced with crossed spokes that leave the flange almost along its edge, half of them leaning each way, so that the hub hardly turns before one half <span class="naz-c3">tightens</span> and the other <span class="naz-c1">slackens</span> to pass the torque on to the rim.',
		controls: [ 'slider', 'segmented' ],
		build( container, torqueEl, lacingEl ) {

			const P = palette(), s = stage( { euler: [ 0.05, - 0.3, 0 ] } ), paint = tensionPainter( P ), centre = new Vector3( 0, 0, 0 );
			const wheels = [ 0, 3 ].map( ( cross ) => createWheel( { cross, individual: true, stations: 96 } ) ), rest = new Float64Array( 32 ).fill( 1000 ), tension = new Float64Array( 32 );
			for ( const wheel of wheels ) s.root.add( wheel.root );
			const names = [ 'radial spokes', 'spokes crossed three times' ];
			const fig = new Figure( container, {
				aspect: 0.9,
				control: s.control,
				label: 'A wheel whose hub is twisted by a torque, laced with radial spokes or with crossed ones',
				params: { torque: 40, lacing: 0 },
				draw( f, ctx ) {

					const wheel = wheels[ f.params.lacing ], torque = f.params.torque, twist = hubTwist( wheel.spokes, rest, torque * 1000, tension );
					wheels[ 0 ].root.visible = f.params.lacing === 0;
					wheels[ 1 ].root.visible = f.params.lacing === 1;
					wheel.ends[ 0 ].rotation.z = wheel.ends[ 1 ].rotation.z = twist;
					wheel.pose( null, 1, twist );
					let low = Infinity, high = - Infinity;
					for ( let j = 0; j < 32; j ++ ) {

						paint( wheel, j, tension[ j ] - rest[ j ], 400 );
						low = Math.min( low, tension[ j ] );
						high = Math.max( high, tension[ j ] );

					}

					_pane.top = Math.round( labelSize( 16 ) * 3.6 );
					_pane.width = f.width;
					_pane.height = f.height - _pane.top;
					s.frame( _pane, 366, centre );
					f.renderScene( s.scene, s.camera, 0, _pane.top, _pane.width, _pane.height );
					glow( ctx, _pane, wheel, s.camera, tension, rest, 400, P, twist );

					// the torque on the hub, as an arrow bent round the axle, and how far the hub has turned
					const o = place( _pane, s.root, s.camera, 0, 0, 0, _c ), unit = place( _pane, s.root, s.camera, 0, 100, 0, _a ), r = ( o.y - unit.y ) * 0.62, sweep = 0.5 + 2.4 * torque / 100, size = labelSize( 16 );
					const present = smoothstep( 0, 6, torque );
					ctx.globalAlpha = present;
					ctx.beginPath();
					ctx.arc( o.x, o.y, r, - Math.PI / 2 + sweep / 2, - Math.PI / 2 - sweep / 2 + 0.16, true );
					ctx.lineWidth = Math.max( 3, f.width * 0.009 );
					ctx.strokeStyle = P.paper;
					ctx.lineWidth += 3;
					ctx.stroke();
					ctx.strokeStyle = P.c2;
					ctx.lineWidth -= 3;
					ctx.stroke();
					const tip = - Math.PI / 2 - sweep / 2, hx = o.x + r * Math.cos( tip + 0.2 ), hy = o.y + r * Math.sin( tip + 0.2 );
					inked( ctx, hx, hy, hx + r * 0.22 * Math.sin( tip + 0.1 ), hy - r * 0.22 * Math.cos( tip + 0.1 ), P.c2, { width: 0, headWidth: Math.max( 11, f.width * 0.03 ), headLength: r * 0.22 } );
					ctx.globalAlpha = 1;

					label( ctx, `${ Math.round( torque ) } N m on the hub, ${ names[ f.params.lacing ] }`, size, size * 1.2, { color: P.c2, size: labelSize( 18 ), align: 'left' } );
					label( ctx, `the hub has turned ${ ( twist * 180 / Math.PI ).toFixed( twist > 0.02 ? 1 : 2 ) }° inside the rim`, size, size * 1.2 + labelSize( 18 ) * 1.4, { color: P.text, size, align: 'left' } );
					label( ctx, `tightest ${ newtons( high ) }`, size, f.height - size * 2.4, { color: P.c3, size, align: 'left' } );
					label( ctx, `slackest ${ newtons( low ) }`, size, f.height - size * 1.1, { color: shade( P.c1, 0.92 ), size, align: 'left' } );

				}
			} );
			fig.slider( torqueEl, 'torque', { label: 'Torque on the hub', map: ( t ) => Math.round( t * 100 ), unmap: ( v ) => v / 100, format: ( t ) => `${ Math.round( t * 100 ) } newton metres`, color: P.c2 } );
			fig.segmented( lacingEl, 'lacing', [ 'Radial', 'Crossed' ], { label: 'Lacing pattern' } );
			return fig;

		}
	},
	{
		id: 'wheel-lateral',
		title: 'Pushed from the side',
		text: 'Seen from the front the spokes of the two flanges lean towards each other like the legs of a trestle, and that lean is all that holds the rim against a <span class="naz-c5">push from the side</span>, which <span class="naz-c3">tightens</span> the spokes of one flange and <span class="naz-c1">slackens</span> those of the other near the ground and bends the rim out of its plane there, drawn eight times larger than it is, so setting the flanges further apart with the second slider makes the wheel stiffer sideways.',
		controls: [ 'slider', 'slider' ],
		build( container, forceEl, spreadEl ) {

			const P = palette(), s = stage( { euler: [ 0.1, 1.2, 0 ] } ), wheel = createWheel( { individual: true, stations: 96 } ), frame = new WheelFrame( wheel.spokes ), paint = tensionPainter( P );
			const ground = part( groundGeometry( 420, 300, 9 ), EARTH ), centre = new Vector3( 0, - 14, 0 ), GAIN = 8, o = [ 0, 0, 0, 0 ];
			ground.position.y = - TYRE_RADIUS;
			s.root.add( wheel.root, ground );
			// carries a ring's outline along with the rim where it has moved and twisted
			const bend = ( i, angle, pts, base ) => {

				const a = angle - Math.PI / 2;
				frame.at( a, o );
				const radial = ( o[ 0 ] * Math.cos( a ) + o[ 1 ] * Math.sin( a ) ) * GAIN, lateral = o[ 2 ] * GAIN, twist = o[ 3 ] * GAIN;
				for ( let k = 0; k < base.length; k += 2 ) {

					pts[ k ] = base[ k ] - ( base[ k + 1 ] - SEAT ) * twist + lateral;
					pts[ k + 1 ] = base[ k + 1 ] + base[ k ] * twist + radial;

				}

			};

			let moved = 0;
			const settle = ( f, key ) => {

				if ( key === 'spread' ) {

					wheel.setFlanges( f.params.spread, f.params.spread );
					frame.build();

				}

				frame.clear().load( - Math.PI / 2, 0, 0, f.params.force ).solve();
				moved = frame.at( - Math.PI / 2, o )[ 2 ];
				for ( const ring of [ wheel.rim, wheel.tape, wheel.tube, wheel.tyre ] ) ring.update( bend );
				wheel.pose( frame, GAIN );
				for ( let j = 0; j < frame.count; j ++ ) paint( wheel, j, frame.tension[ j ] - frame.rest[ j ], 260 );

			};

			const thick = { width: 7, headWidth: 18, headLength: 16 };
			const fig = new Figure( container, {
				aspect: 0.9,
				control: s.control,
				label: 'A wheel seen almost from the front, its rim pushed sideways at the ground and its spokes coloured by their change of tension',
				params: { force: 200, spread: 35 },
				onParam: settle,
				draw( f, ctx ) {

					const force = f.params.force, size = labelSize( 16 ), scale = Math.min( 1, f.width / 600 );
					_pane.top = Math.round( labelSize( 16 ) * 3.6 );
					_pane.width = f.width;
					_pane.height = f.height - _pane.top;
					s.frame( _pane, 372, centre );
					f.renderScene( s.scene, s.camera, 0, _pane.top, _pane.width, _pane.height );
					glow( ctx, _pane, wheel, s.camera, frame.tension, frame.rest, 260, P );
					thick.width = 7 * scale;
					thick.headWidth = 18 * scale;
					thick.headLength = 16 * scale;
					const z = moved * GAIN, reach = 30 + force / 300 * 110;
					place( _pane, s.root, s.camera, 0, - TYRE_RADIUS + 16, z - 16 - reach, _a );
					place( _pane, s.root, s.camera, 0, - TYRE_RADIUS + 16, z - 16, _b );
					ctx.globalAlpha = smoothstep( 0, 15, force );
					inked( ctx, _a.x, _a.y, _b.x, _b.y, P.c5, thick );
					ctx.globalAlpha = 1;
					const lean = Math.asin( Math.abs( wheel.spokes[ 0 ].dir[ 2 ] ) ) * 180 / Math.PI;
					label( ctx, `${ newtons( force ) } from the side moves the rim ${ moved.toFixed( 1 ) } mm`, size, size * 1.2, { color: P.c5, size: labelSize( 18 ), align: 'left' } );
					label( ctx, `flanges ${ Math.round( f.params.spread * 2 ) } mm apart, spokes leaning ${ lean.toFixed( 1 ) }°`, size, size * 1.2 + labelSize( 18 ) * 1.4, { color: P.text, size, align: 'left' } );
					label( ctx, `stiffness ${ force > 0 ? Math.round( force / moved ) : '–' } N/mm`, size, size * 1.2 + labelSize( 18 ) * 1.4 + size * 1.4, { color: P.text, size, align: 'left', alpha: smoothstep( 0, 15, force ) } );

				}
			} );
			fig.slider( forceEl, 'force', { label: 'Push from the side', map: ( t ) => Math.round( t * 30 ) * 10, unmap: ( v ) => v / 300, format: ( t ) => `${ Math.round( t * 30 ) * 10 } newtons`, color: P.c5 } );
			fig.slider( spreadEl, 'spread', { label: 'Distance between the flanges', map: ( t ) => 16 + Math.round( t * 28 ), unmap: ( v ) => ( v - 16 ) / 28, format: ( t ) => `${ ( 16 + Math.round( t * 28 ) ) * 2 } millimetres`, color: P.c0 } );
			settle( fig, 'spread' );
			return fig;

		}
	},
	{
		id: 'wheel-dish',
		title: 'The dish of a rear wheel',
		text: 'A rear hub has to make room for the sprockets, so its right flange stands much closer to the middle than its left one while the rim must still run midway between the ends of the axle, and since the two sets of spokes have to pull the rim sideways equally hard, the steep spokes on the right must be far tighter than the leaning ones on the left, which <span class="naz-c1">lose</span> most of their tension as the slider widens the cluster and leave the wheel weaker against a push from that side.',
		controls: [ 'slider' ],
		build( container, roomEl ) {

			const P = palette(), s = stage( { euler: [ 0.1, 1.22, 0 ] } ), wheel = createWheel( { individual: true, stations: 96 } ), paint = tensionPainter( P ), centre = new Vector3( 0, 0, 0 );
			const tension = new Float64Array( 32 ), LIMIT = 1200, teeth = [ 11, 13, 15, 17, 19, 21, 24, 28 ];
			const body = part( freehubGeometry(), DARK ), spacer = part( parts.revolve( [[ 4.5, 0 ], [ 7, 0 ], [ 7, 1 ], [ 4.5, 1 ], [ 4.5, 0 ]], 32 ).rotateX( Math.PI / 2 ), STEEL );
			const cogs = teeth.map( ( n ) => part( sprocketGeometry( n ), STEEL ) );
			wheel.turning.add( body, ...cogs );
			wheel.still.add( spacer );
			s.root.add( wheel.root );
			let half = 50, left = 35, right = 35;
			const settle = ( f ) => {

				const t = f.params.room;
				half = 50 + 15 * t;
				left = 35 + 2 * t;
				right = 35 - 16 * t;
				wheel.setFlanges( left, right );
				wheel.axle.scale.z = 2 * half + 11;
				wheel.axle.position.z = 0;
				spacer.position.z = - half;
				spacer.scale.z = Math.max( 1e-3, half - left - LOCKNUT );
				body.position.z = half - 36 * t;
				body.scale.z = Math.max( 1e-3, 36 * t );
				body.visible = spacer.visible = t > 0.004;
				cogs.forEach( ( cog, k ) => {

					const z = half - 3.5 - k * 4.3, grown = smoothstep( 0, 2.5, z - 1.5 - body.position.z );
					cog.position.z = z;
					cog.scale.set( Math.max( 1e-3, grown ), Math.max( 1e-3, grown ), 1 );
					cog.visible = grown > 0;

				} );
				balancedTensions( wheel.spokes, LIMIT, tension );
				for ( let j = 0; j < 32; j ++ ) paint( wheel, j, tension[ j ] - LIMIT, 800 );

			};

			const fig = new Figure( container, {
				aspect: 0.9,
				control: s.control,
				label: 'A rear wheel seen almost from the front, its right flange moved towards the middle to make room for the sprockets',
				params: { room: 0.8 },
				onParam: settle,
				draw( f, ctx ) {

					const size = labelSize( 16 ), ink = withAlpha( P.ink, 0.55 );
					_pane.top = Math.round( labelSize( 16 ) * 3.6 );
					_pane.width = f.width;
					_pane.height = f.height - _pane.top;
					s.frame( _pane, 360, centre );
					f.renderScene( s.scene, s.camera, 0, _pane.top, _pane.width, _pane.height );
					for ( const sp of wheel.spokes ) if ( sp.side < 0 ) {

						place( _pane, wheel.turning, s.camera, sp.hub[ 0 ], sp.hub[ 1 ], sp.hub[ 2 ], _a );
						place( _pane, wheel.turning, s.camera, sp.rim[ 0 ], sp.rim[ 1 ], sp.rim[ 2 ], _b );
						ctx.globalAlpha = 0.3 * clamp( ( LIMIT - tension[ sp.j ] ) / 800, 0, 1 );
						line( ctx, _a.x, _a.y, _b.x, _b.y, P.c1, 6 * Math.min( 1, f.width / 600 ) );

					}

					ctx.globalAlpha = 1;
					// the rim runs midway between the two ends of the axle
					const y = - 78;
					place( _pane, s.root, s.camera, 0, y, - half, _a );
					place( _pane, s.root, s.camera, 0, y, half, _b );
					place( _pane, s.root, s.camera, 0, y, 0, _c );
					line( ctx, _a.x, _a.y, _b.x, _b.y, ink, 1.2 );
					for ( const p of [ _a, _b, _c ] ) line( ctx, p.x, p.y - 7, p.x, p.y + 7, ink, 1.2 );
					label( ctx, `${ half.toFixed( 0 ) } mm to each end of the axle`, _c.x, Math.max( _a.y, _b.y ) + size * 1.2, { color: P.text, size: labelSize( 14 ) } );

					const lean = ( j ) => ( Math.asin( Math.abs( wheel.spokes[ j ].dir[ 2 ] ) ) * 180 / Math.PI ).toFixed( 1 );
					label( ctx, `left spokes ${ newtons( tension[ 0 ] ) }`, size, size * 1.2, { color: shade( P.c1, 0.92 ), size: labelSize( 18 ), align: 'left' } );
					label( ctx, `leaning ${ lean( 0 ) }°`, size, size * 1.2 + labelSize( 18 ) * 1.3, { color: P.text, size, align: 'left' } );
					label( ctx, `right spokes ${ newtons( tension[ 1 ] ) }`, f.width - size, size * 1.2, { color: P.text, size: labelSize( 18 ), align: 'right' } );
					label( ctx, `leaning ${ lean( 1 ) }°`, f.width - size, size * 1.2 + labelSize( 18 ) * 1.3, { color: P.text, size, align: 'right' } );

				}
			} );
			fig.slider( roomEl, 'room', { label: 'Room for the sprockets', format: ( t ) => `${ Math.round( t * 36 ) } millimetres`, color: P.c1 } );
			settle( fig );
			return fig;

		}
	}
];
