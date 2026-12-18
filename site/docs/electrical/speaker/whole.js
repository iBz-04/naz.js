// The loudspeaker as a whole: in your hand in its box playing a tone, taken apart along its axis, and, closing the article,
// cut in half and at work, with the current in its coil, the field in its gap and the cone moving.
import { BufferGeometry, Float32BufferAttribute, Quaternion, ShapeUtils, Vector2, Vector3 } from 'naz.js';
import { Figure, Projection, circle, inkedMesh, labelSize, line, palette, parts, polyline, reading, smoothstep, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { APART, BOX, DRIVER, GAP, STATIONS, SpeakerModel, W100S, WINDING, forceFactor, respond } from './model.js';

const TAU = Math.PI * 2;

/** The tone's frequency from a slider's place: 20 Hz to 2 kHz on a logarithmic scale. */
const hertz = ( t ) => 20 * Math.pow( 100, t );
const unhertz = ( f ) => Math.log( f / 20 ) / Math.log( 100 );

/** How many times a second the figures show the cone going back and forth: slowed down so that the eye can follow it, and faster for a higher tone. */
const shownRate = ( f ) => 0.5 * Math.pow( f / 20, 0.35 );

/**
 * A closed box of 4 litres inside, the maker's recommendation for this speaker, with walls 16 mm thick and inside sizes of
 * 120 by 190 by 175 mm (3.99 litres), all assumed because the maker publishes only the volume. Its front face is the
 * mounting plane and it runs back along −Z.
 *
 * @return {Mesh}
 */
function boxMesh() {

	const wall = 16, w = 120 / 2 + wall, h = 190 / 2 + wall, d = 175 + wall * 2, r = 5, hole = W100S.cutout / 2, n = 96, pos = [];
	// the outline of a face: a rounded rectangle, moved in by `inset` so that the front and back edges are eased by a chamfer
	const ring = ( inset, z, W = w, H = h, rc0 = r ) => {

		const out = [], A = W - inset, B = H - inset, rc = rc0 - inset;
		for ( const [ cx, cy, a0 ] of [[ A - rc, B - rc, 0 ], [ - A + rc, B - rc, 90 ], [ - A + rc, - B + rc, 180 ], [ A - rc, - B + rc, 270 ]] ) {

			for ( let i = 0; i <= 6; i ++ ) out.push( [ cx + rc * Math.cos( ( a0 + 15 * i ) * Math.PI / 180 ), cy + rc * Math.sin( ( a0 + 15 * i ) * Math.PI / 180 ), z ] );

		}

		return out;

	};

	const round = ( z ) => {

		const out = [];
		for ( let i = 0; i < n; i ++ ) out.push( [ hole * Math.cos( i / n * TAU ), hole * Math.sin( i / n * TAU ), z ] );
		return out;

	};

	// a triangle, turned to face along `dir` ( a function of its middle )
	const tri = ( A, B, C, dir ) => {

		const ux = B[ 0 ] - A[ 0 ], uy = B[ 1 ] - A[ 1 ], uz = B[ 2 ] - A[ 2 ], vx = C[ 0 ] - A[ 0 ], vy = C[ 1 ] - A[ 1 ], vz = C[ 2 ] - A[ 2 ];
		const m = [ ( A[ 0 ] + B[ 0 ] + C[ 0 ] ) / 3, ( A[ 1 ] + B[ 1 ] + C[ 1 ] ) / 3, ( A[ 2 ] + B[ 2 ] + C[ 2 ] ) / 3 ], D = dir( m );
		const flip = ( uy * vz - uz * vy ) * D[ 0 ] + ( uz * vx - ux * vz ) * D[ 1 ] + ( ux * vy - uy * vx ) * D[ 2 ] < 0;
		pos.push( ...A, ...( flip ? C : B ), ...( flip ? B : C ) );

	};

	const tube = ( rings, dir ) => {

		for ( let k = 0; k + 1 < rings.length; k ++ ) for ( let i = 0; i < rings[ k ].length; i ++ ) {

			const j = ( i + 1 ) % rings[ k ].length, a = rings[ k ][ i ], b = rings[ k ][ j ], c = rings[ k + 1 ][ j ], e = rings[ k + 1 ][ i ];
			tri( a, b, c, dir );
			tri( a, c, e, dir );

		}

	};

	const cap = ( outline, holes, dir ) => {

		const all = outline.concat( ...holes );
		for ( const [ a, b, c ] of ShapeUtils.triangulateShape( outline.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ), holes.map( ( h ) => h.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ) ) ) ) tri( all[ a ], all[ b ], all[ c ], dir );

	};

	const out = ( m ) => [ m[ 0 ], m[ 1 ], 0 ], into = ( m ) => [ - m[ 0 ], - m[ 1 ], 0 ];
	tube( [ ring( 2, 0 ), ring( 0, - 2 ), ring( 0, - d + 2 ), ring( 2, - d ) ], out );
	cap( ring( 2, 0 ), [ round( 0 ).reverse() ], () => [ 0, 0, 1 ] );
	cap( ring( 2, - d ), [], () => [ 0, 0, - 1 ] );
	// the cut-out through the baffle and the air space behind it
	tube( [ round( 0 ), round( - wall ) ], into );
	const inner = ( z ) => ring( 0, z, w - wall, h - wall, 3 );
	cap( inner( - wall ), [ round( - wall ).reverse() ], () => [ 0, 0, - 1 ] );
	tube( [ inner( - wall ), inner( - d + wall ) ], into );
	cap( inner( - d + wall ), [], () => [ 0, 0, 1 ] );
	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return inkedMesh( parts.finish( g, 30 ), { color: '#C8C3B8', cap: 'none' } );

}

/** Readings in a column at the upper left, or at the upper right when `right` is the figure's width: [ text, colour ] pairs. */
function readings( ctx, rows, right = 0 ) {

	const size = labelSize( 16 );
	for ( let i = 0; i < rows.length; i += 2 ) write( ctx, rows[ i ], right ? right - 12 : 12, size * ( 1.1 + 0.75 * i ), rows[ i + 1 ], size, right ? 'right' : 'left' );

}

/**
 * Frames a model that is turned about `middle` inside the ball of `radius` around it, leaving a strip `room` pixels wide at
 * the right of the figure for a drawing of its own: the model keeps one size at every angle and stays left of the strip.
 *
 * @param {Object} s - A stage from `stage`.
 * @param {Figure} f
 * @param {number} radius - mm.
 * @param {Vector3} middle
 * @param {number} room - px.
 */
function frameBeside( s, f, radius, middle, room ) {

	const a = f.width / f.height, share = Math.max( 0.3, 1 - room / f.width ), half = radius * 1.03 * Math.max( 1, 1 / ( a * share ) ), shift = half * a * ( 1 - share );
	s.frame( f, half, middle );
	s.camera.left += shift;
	s.camera.right += shift;
	s.camera.updateProjectionMatrix();

}

/**
 * A scale for the cone's position at the right of a figure, much enlarged: the linear range of ±2 mm shaded, the stops at
 * ±4 mm marked and the cone's place now as a bar.
 *
 * @param {Figure} f
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - mm, forward positive.
 * @param {number} alpha
 */
function gauge( f, ctx, x, alpha = 1 ) {

	const P = palette(), size = labelSize( 13 ), cx = f.width - 26, top = f.height * 0.2, bottom = f.height * 0.8, mid = ( top + bottom ) / 2, k = ( bottom - top ) / 2 / 4.6;
	ctx.save();
	ctx.globalAlpha *= alpha;
	ctx.fillStyle = withAlpha( P.c2, 0.16 );
	ctx.fillRect( cx - 7, mid - 2 * k, 14, 4 * k );
	line( ctx, cx, top, cx, bottom, withAlpha( P.ink, 0.5 ), 1 );
	for ( const s of [ - 4, - 2, 0, 2, 4 ] ) line( ctx, cx - ( s % 4 === 0 && s !== 0 ? 8 : 4 ), mid - s * k, cx + ( s % 4 === 0 && s !== 0 ? 8 : 4 ), mid - s * k, s % 4 === 0 && s !== 0 ? P.c5 : withAlpha( P.ink, 0.6 ), s % 4 === 0 && s !== 0 ? 2 : 1 );
	const y = mid - x * k;
	line( ctx, cx - 10, y, cx + 10, y, P.c2, 3 );
	ctx.restore();
	write( ctx, 'out', cx, top - size * 0.9, P.muted, size, 'center', alpha );
	write( ctx, 'in', cx, bottom + size * 0.9, P.muted, size, 'center', alpha );
	write( ctx, '2 mm', cx - 12, mid - 2 * k, P.c2, size, 'right', alpha );
	write( ctx, 'stop', cx - 12, mid - 4 * k, P.c5, size, 'right', alpha );

}

/** The radius of the enlarged view of the gap, px. */
const lensSize = ( f ) => Math.min( Math.max( f.width * 0.16, Math.min( 70, f.width * 0.2 ) ), f.height * 0.3 );

/** The colour the coil shows for a current, as `SpeakerModel.paint` gives it, for drawing it in 2D. */
function currentColor( current, scale ) {

	const P = palette(), level = Math.sqrt( Math.min( 1, Math.abs( current ) / scale ) );
	return withAlpha( current >= 0 ? P.c5 : P.c3, 0.25 + 0.75 * level );

}

/**
 * The paths the magnet's flux takes round the motor in the cut, as [ r, z ] points: out of the ring's front face into the
 * front plate, inwards to the gap and across it, back along the pole into the back plate and out to the ring again. They
 * show where the flux runs; the field is 1 tesla in the gap, and the shape of the paths in the steel is drawn, not solved.
 */
const FLUX = [ 0.22, 0.5, 0.78 ].map( ( s ) => {

	const rm = 16 + ( 35 - 16 ) * s, zg = GAP.back + 4 * ( 0.82 - 0.64 * s ), zp = GAP.back + 4 * ( 0.82 - 0.64 * s ), rp = GAP.inner * ( 0.9 - 0.55 * s ), zb = STATIONS.backPlate[ 0 ] + 3.8 * ( 0.75 - 0.5 * s );
	return [[ rm, STATIONS.magnet[ 0 ] ], [ rm, zp ], [ GAP.outer, zg ], [ GAP.inner, zg ], [ rp, zg - 1.5 ], [ rp, zb + 1.2 ], [ rp + 1.5, zb ], [ rm - 1.5, zb ], [ rm, STATIONS.magnet[ 0 ] ]];

} );

export const figures = [
	{
		id: 'spk-hand',
		title: 'The speaker in your hand',
		text: 'This is the VISATON W 100 S, a speaker 122 millimetres across with a black paper cone held in a rubber surround, a steel basket with five windows and a grey ferrite magnet behind, mounted in a closed box of 4 litres, and as it plays the tone you set, slowed down here so that you can follow it, its cone moves in and out by the true distance shown on the <span class="naz-c2">scale</span>, which is only a millimetre or two even when the sound is loud, and grows at low notes until, past 2 millimetres, the coil starts to leave the magnet\'s gap.',
		controls: [ 'slider', 'slider' ],
		build( container, freqEl, voltsEl ) {

			const P = palette(), s = stage( { euler: [ 0.26, - 0.5, 0 ] } ), speaker = new SpeakerModel(), box = boxMesh();
			s.root.add( speaker.root, box );
			const middle = new Vector3( 0, 0, - 103.5 ), keep = keeper( s.root, middle ), r = {};
			const amps = reading( '{0} A', 2 ), cone = reading( 'cone ±{0} mm', 2 ), spl = reading( '{0} dB at 1 m', 0 );
			let phase = 0;
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				animated: true,
				control: s.control,
				label: 'A loudspeaker in a closed box playing a tone, with a scale beside it showing how far its cone moves',
				params: { f: 40, volts: 2.83 },
				update( f, dt ) {

					phase = ( phase + TAU * shownRate( f.params.f ) * dt ) % TAU;

				},
				draw( f, ctx ) {

					respond( f.params.f, f.params.volts, { box: BOX.volume }, r );
					const peak = Math.min( r.excursion * 1000, DRIVER.xmech * 1000 ), x = peak * Math.cos( phase + r.excursionPhase );
					speaker.move( x );
					frameBeside( s, f, keep.radius, middle, 70 );
					f.renderScene( s.scene, s.camera );
					readings( ctx, [ amps( r.current ), P.c5, cone( peak ), peak > 2 ? P.c5 : P.c2, spl( r.spl ), P.text ] );
					gauge( f, ctx, x );

				}
			} );
			fig.model = speaker;
			fig.slider( freqEl, 'f', { label: 'Frequency of the tone', map: hertz, unmap: unhertz, format: ( t ) => `${ Math.round( hertz( t ) ) } Hz`, color: P.c1 } );
			fig.slider( voltsEl, 'volts', { label: 'Voltage across the speaker', map: ( t ) => t * 8, unmap: ( v ) => v / 8, format: ( t ) => `${ ( t * 8 ).toFixed( 2 ) } V`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'spk-apart',
		title: 'Taking it apart',
		text: 'Slide it apart along its axis and the speaker comes out in the order it was put together, the gasket ring, the rubber surround, the dust cap, the paper cone, the voice coil wound on its thin tube with the braided leads that carry its current, the corrugated spider that centres it, the steel basket with the flange and the terminals, and the magnet of a front plate, a ferrite ring and a back plate with its pole, where the sizes are diameters and thicknesses in millimetres, those with a star are measured from photographs, those with a dagger are assumed because nobody publishes them, and the rest are printed by the maker.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage( { euler: [ - 1.12, 0, 0.45 ] } ), speaker = new SpeakerModel(), G = speaker.groups;
			s.root.add( speaker.root );
			const middle = new Vector3().copy( speaker.centre ), keep = keeper( speaker.root, middle );
			speaker.explode( 1 );
			const far = ( APART.gasket + STATIONS.surround + 4 + APART.pole + STATIONS.rear ) / 2;
			const apart = keeper( speaker.root, middle.set( 0, 0, far ) );
			speaker.explode( 0 );
			const a = 20 * Math.PI / 180, ca = Math.cos( a ), sa = Math.sin( a );
			const names = columns( [
				[ 'gasket Ø101*', G.gasket, 50.5 * ca, 50.5 * sa, 3.2 ],
				[ 'surround Ø97*', G.surround, - 42.25, 0, 5.5 ],
				[ 'dust cap Ø40*', G.dustCap, 12, 0, - 4.6 ],
				[ 'cone Ø72*', G.cone, - 28, 0, - 2.6 ],
				[ 'coil Ø20 × 8', G.coil, WINDING.outer, 0, - 31.6 ],
				[ 'leads*', G.coil, - 7, - 33, - 13.5 ],
				[ 'spider†', G.spider, - 30, 0, STATIONS.spider ],
				[ 'basket Ø92*', G.basket, 45.2 * ca, 45.2 * sa, - 12 ],
				[ 'flange Ø122', G.basket, - 61, 0, 3 ],
				[ 'tabs 4.8 and 2.8', G.basket, - 6, - 48.4, - 30.3 ],
				[ 'front plate Ø64.5* × 4', G.frontPlate, - 32.25 * ca, 32.25 * sa, - 31.6 ],
				[ 'ferrite Ø70 × 10.6*', G.magnet, - 35, 0, - 39 ],
				[ 'back plate*, pole†', G.pole, 32.25 * ca, - 32.25 * sa, - 46 ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The loudspeaker taken apart along its axis into its gasket, surround, dust cap, cone, coil, spider, basket and magnet, each part named',
				params: { t: 0.85 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					speaker.explode( t );
					middle.set( speaker.centre.x, speaker.centre.y * ( 1 - t ), speaker.centre.z + ( far - speaker.centre.z ) * t );
					s.frame( f, keep( f, 0, apart, t ), middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.35, 0.7, f.params.t ) );

				}
			} );
			fig.model = speaker;
			fig.slider( sliderEl, 't', { label: 'How far the speaker is taken apart', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'spk-work',
		title: 'The speaker at work',
		text: 'Here is the same speaker cut in half and playing the tone you choose, slowed down, with its coil coloured by the current in it, <span class="naz-c5">one way</span> or <span class="naz-c3">the other</span>, and the magnet\'s flux drawn in <span class="naz-c2">teal</span> as it runs through the plates and crosses the narrow gap at 1 tesla, which the enlarged view shows with the turns of the coil sitting in it, so that the <span class="naz-c1">push</span> on the coil, drawn along the axis, carries the cone with it and weakens once the coil swings more than 2 millimetres out of the gap.',
		controls: [ 'slider', 'slider' ],
		build( container, freqEl, voltsEl ) {

			const P = palette(), s = stage( { euler: [ 0.22, - 1.2, 0 ] } ), speaker = new SpeakerModel(), middle = speaker.centre;
			s.root.add( speaker.root );
			speaker.cut( true );
			const r = {}, view = new Projection(), face = new Vector3();
			const amps = reading( 'current {0} A', 2 ), force = reading( 'force {0} N', 2 ), cone = reading( 'cone {0} mm', 2 );
			let phase = 0;
			const scale = 0.45;
			const fig = new Figure( container, {
				aspect: shape( 1.5 ),
				animated: true,
				control: s.control,
				label: 'The loudspeaker cut in half and playing, its coil coloured by its current, with the flux of the magnet and an enlarged view of the coil in the gap',
				params: { f: 30, volts: 2.83 },
				update( f, dt ) {

					phase = ( phase + TAU * shownRate( f.params.f ) * dt ) % TAU;

				},
				draw( f, ctx ) {

					respond( f.params.f, f.params.volts, {}, r );
					const peak = Math.min( r.excursion * 1000, DRIVER.xmech * 1000 ), x = peak * Math.cos( phase + r.excursionPhase );
					const i = Math.SQRT2 * r.current * Math.cos( phase + r.currentPhase ), push = forceFactor( x ) * i;
					speaker.move( x ).paint( i, { scale } );
					frameBeside( s, f, speaker.extent, middle, 2 * lensSize( f ) + 16 );
					speaker.update();
					f.renderScene( s.scene, s.camera );
					// the flux, drawn on the cut face while it faces the reader
					view.set( f, speaker.root, s.camera );
					face.set( 1, 0, 0 ).applyQuaternion( speaker.root.getWorldQuaternion( _q ) );
					const facing = smoothstep( 0.1, 0.35, face.z );
					flux( ctx, view, facing );
					// the push on the coil, drawn along the axis inside the former, 8 mm to the newton
					const z0 = - 23.5 + x, z1 = z0 + push * 8, ax = view.x( 0, 0, z0 ), ay = view.y( 0, 0, z0 ), bx = view.x( 0, 0, z1 ), by = view.y( 0, 0, z1 );
					if ( Math.hypot( bx - ax, by - ay ) > 4 ) {

						line( ctx, ax, ay, bx, by, withAlpha( P.c1, facing ), 3 );
						head( ctx, bx, by, bx - ax, by - ay, withAlpha( P.c1, facing ), 9 );

					}

					enlarged( f, ctx, view, x, i, facing );
					readings( ctx, [ amps( i ), i >= 0 ? P.c5 : P.c3, force( push ), P.c1, cone( x ), Math.abs( x ) > 2 ? P.c5 : P.c2 ], f.width );

				}
			} );
			fig.model = speaker;
			fig.slider( freqEl, 'f', { label: 'Frequency of the tone', map: hertz, unmap: unhertz, format: ( t ) => `${ Math.round( hertz( t ) ) } Hz`, color: P.c1 } );
			fig.slider( voltsEl, 'volts', { label: 'Voltage across the speaker', map: ( t ) => t * 4, unmap: ( v ) => v / 4, format: ( t ) => `${ ( t * 4 ).toFixed( 2 ) } V`, color: P.c3 } );
			return fig;

			/** The flux paths on both halves of the cut, with arrows across the gap. */
			function flux( ctx, view, alpha ) {

				if ( alpha <= 0 ) return;
				ctx.save();
				ctx.globalAlpha *= alpha;
				for ( const sign of [ 1, - 1 ] ) {

					for ( const path of FLUX ) {

						for ( let k = 0; k < path.length; k ++ ) {

							const [ rr, z ] = path[ k ];
							pts[ k * 2 ] = view.x( 0, sign * rr, z );
							pts[ k * 2 + 1 ] = view.y( 0, sign * rr, z );

						}

						polyline( ctx, pts, P.c2, 1.6 );
						// an arrowhead in the gap, pointing in towards the pole
						const ax = view.x( 0, sign * ( GAP.inner + 0.5 ), path[ 3 ][ 1 ] ), ay = view.y( 0, sign * ( GAP.inner + 0.5 ), path[ 3 ][ 1 ] ), bx = view.x( 0, sign * GAP.outer, path[ 3 ][ 1 ] ), by = view.y( 0, sign * GAP.outer, path[ 3 ][ 1 ] );
						head( ctx, ax, ay, ax - bx, ay - by, P.c2, 5 );

					}

				}

				ctx.restore();

			}

			/** The upper side of the gap enlarged in a circle, with the plate, the pole, the coil's turns and the field. */
			function enlarged( f, ctx, view, x, i, alpha ) {

				if ( alpha <= 0 ) return;
				const R = lensSize( f ), cx = f.width - R - 8, cy = f.height / 2 + R * 0.35, yc = 10, zc = GAP.back + 2, k = R / 6.5;
				// keep the view's sense: the way the axis and the radius run on screen
				const hz = Math.sign( view.zx ) || 1, vy = Math.sign( view.yy ) || 1;
				const u = ( z ) => cx + hz * ( z - zc ) * k, v = ( rr ) => cy + vy * ( rr - yc ) * k;
				const gx = view.x( 0, yc, zc ), gy = view.y( 0, yc, zc ), size = labelSize( 12 );
				ctx.save();
				ctx.globalAlpha *= alpha;
				const L = Math.hypot( gx - cx, gy - cy ) || 1;
				line( ctx, gx, gy, cx + ( gx - cx ) / L * R, cy + ( gy - cy ) / L * R, withAlpha( P.ink, 0.5 ), 1 );
				circle( ctx, gx, gy, 2.4, P.ink );
				ctx.beginPath();
				ctx.arc( cx, cy, R, 0, TAU );
				ctx.fillStyle = P.paper;
				ctx.fill();
				ctx.save();
				ctx.clip();
				const rect = ( r0, r1, z0, z1, fill ) => {

					const x0 = u( z0 ), x1 = u( z1 ), y0 = v( r0 ), y1 = v( r1 );
					ctx.fillStyle = fill;
					ctx.fillRect( Math.min( x0, x1 ), Math.min( y0, y1 ), Math.abs( x1 - x0 ), Math.abs( y1 - y0 ) );
					ctx.strokeStyle = withAlpha( P.ink, 0.55 );
					ctx.lineWidth = 1;
					ctx.strokeRect( Math.min( x0, x1 ), Math.min( y0, y1 ), Math.abs( x1 - x0 ), Math.abs( y1 - y0 ) );

				};

				const steel = '#CDD1D6', ferrite = '#8E9196';
				rect( GAP.outer, 40, GAP.back, GAP.front, steel );
				rect( W100S.magnet.bore / 2, 40, STATIONS.magnet[ 0 ], GAP.back, ferrite );
				rect( - 40, GAP.inner, - 60, GAP.front, steel );
				// the field across the gap, and fringing round its edges
				for ( let n = 0; n < 5; n ++ ) {

					const z = GAP.back + 0.4 + n * 0.8, x0 = u( z );
					line( ctx, x0, v( GAP.outer ), x0, v( GAP.inner ), P.c2, 1.6 );
					head( ctx, x0, v( GAP.inner + 0.08 ), 0, v( GAP.inner ) - v( GAP.outer ), P.c2, 5 );

				}

				for ( const [ z0, z1 ] of [[ GAP.front, GAP.front + 1.4 ], [ GAP.back, GAP.back - 1.4 ]] ) {

					ctx.beginPath();
					ctx.moveTo( u( z0 ), v( GAP.outer + 0.6 ) );
					ctx.quadraticCurveTo( u( z1 ), v( ( GAP.inner + GAP.outer ) / 2 ), u( z0 ), v( GAP.inner - 0.6 ) );
					ctx.strokeStyle = withAlpha( P.c2, 0.5 );
					ctx.setLineDash( [ 3, 3 ] );
					ctx.lineWidth = 1.2;
					ctx.stroke();
					ctx.setLineDash( [] );

				}

				// the former and the winding, moved with the cone, with the turns' current going into the cut (a cross) or out of it
				rect( W100S.former.inner, W100S.former.outer, WINDING.back + x, - 15, '#C9A54E' );
				rect( WINDING.inner, WINDING.outer, WINDING.back + x, WINDING.front + x, currentColor( i, scale ) );
				const mark = Math.abs( i ) > 0.004, rm = ( WINDING.inner + WINDING.outer ) / 2, d = ( WINDING.outer - WINDING.inner ) * k * 0.3;
				if ( mark ) {

					ctx.strokeStyle = P.ink;
					ctx.fillStyle = P.ink;
					ctx.lineWidth = 1;
					for ( let z = WINDING.back + 0.5; z < WINDING.front; z += 1 ) {

						const px = u( z + x ), py = v( rm );
						if ( i > 0 ) {

							line( ctx, px - d, py - d, px + d, py + d, P.ink, 1 );
							line( ctx, px - d, py + d, px + d, py - d, P.ink, 1 );

						} else circle( ctx, px, py, 1.6, P.ink );

					}

				}

				ctx.restore();
				ctx.beginPath();
				ctx.arc( cx, cy, R, 0, TAU );
				ctx.strokeStyle = withAlpha( P.ink, 0.6 );
				ctx.lineWidth = 1.2;
				ctx.stroke();
				ctx.restore();
				write( ctx, 'front plate', u( GAP.back + 2 ), v( GAP.outer + 3.2 ), P.text, size, 'center', alpha );
				write( ctx, 'pole', u( GAP.back - 3 ), v( GAP.inner - 2.6 ), P.text, size, 'center', alpha );
				write( ctx, 'field 1 T', u( GAP.back - 2.4 ), v( GAP.outer + 1.2 ), P.c2, size, 'center', alpha );

			}

		}
	}
];

const pts = new Float32Array( FLUX[ 0 ].length * 2 );
const _q = /*@__PURE__*/ new Quaternion();

/** A filled arrowhead at ( x, y ) pointing along ( dx, dy ). */
function head( ctx, x, y, dx, dy, color, size ) {

	const l = Math.hypot( dx, dy ) || 1, ux = dx / l, uy = dy / l;
	ctx.beginPath();
	ctx.moveTo( x, y );
	ctx.lineTo( x - ux * size - uy * size * 0.5, y - uy * size + ux * size * 0.5 );
	ctx.lineTo( x - ux * size + uy * size * 0.5, y - uy * size - ux * size * 0.5 );
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();

}
