// The cooling: the card cut along its length, with the way that heat and air take through it.
import { Vector3 } from 'naz.js';
import { Figure, Section, mix, palette, place, smoothstep } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape } from '../microcontrollers/shared.js';
import { FAN, STACK } from './cooler.js';
import { cardModel } from './model.js';

// the cut runs between two fins and through the silicon
const CUT = - 8.995;

/** Paths of the air as x and z in the plane of the cut: down into the fan, out through its blades and along the fins. */
function streams( count ) {

	const out = [];
	for ( let i = 0; i < count; i ++ ) {

		const u = i / ( count - 1 ), h = STACK.plate + 3 + u * 17, x = FAN.x - 20 - u * 8, knots = [[ x + 26 - u * 46, 92 ], [ x + 8 - u * 12, 56 ], [ x, 34 ], [ x - 7, h + 5 - u * 3 ], [ x - 22, h ], [ - 60, h ], [ - 130, h ], [ - 168, h + ( u - 0.4 ) * 10 ]], path = new Float32Array( 2 * 121 );
		for ( let k = 0; k <= 120; k ++ ) {

			const t = k / 120 * ( knots.length - 1 ), j = Math.min( knots.length - 2, Math.floor( t ) ), v = t - j, at = ( n ) => knots[ Math.max( 0, Math.min( knots.length - 1, n ) ) ];
			for ( const c of [ 0, 1 ] ) {

				const [ a, b, d, e ] = [ at( j - 1 )[ c ], at( j )[ c ], at( j + 1 )[ c ], at( j + 2 )[ c ] ];
				path[ k * 2 + c ] = 0.5 * ( 2 * b + ( d - a ) * v + ( 2 * a - 5 * b + 4 * d - e ) * v * v + ( 3 * b - a - 3 * d + e ) * v * v * v );

			}

		}

		out.push( path );

	}

	return out;

}

export const figures = [
	{
		id: 'gpu-cooling',
		title: 'Where the heat goes',
		text: 'Cut the card along its length and you can follow the heat, which leaves the silicon upwards through a thin layer of paste into the vapour chamber, spreads along it and climbs into the fins, while the fan pulls cool air in from above and pushes it between the fins and out through the bracket, so that up to 250 watts of heat leave the case at the back instead of warming everything else in it.',
		controls: [ 'slider', 'slider' ],
		build( container, speedEl, zoomEl ) {

			const P = palette(), s = stage( { euler: [ - 1.36, 0, 0 ] } ), { root, board, chip, cooler } = cardModel(), section = new Section( s.root, { normal: new Vector3( 0, 1, 0 ), constant: - CUT } ), middle = new Vector3(), keep = keeper( root );
			s.root.add( root );
			const solid = [[ chip.carrier, 45, 1 ], [ chip.silicon, - 45, 1 ], [ cooler.sink.root, - 45, 2.4 ], [ cooler.frame, 45, 2.4 ], [ cooler.back, - 45, 2.4 ], [ cooler.fan, 45, 3 ], [ cooler.bracket, 45, 2.4 ], [ board.board, 45, 1.6 ]], done = new Set();
			for ( const [ group, angle, spacing ] of solid ) group.traverse( ( o ) => {

				if ( ! o.userData.ink || done.has( o ) ) return;
				section.add( o, { angle, spacing } );
				o.traverse( ( child ) => done.add( child ) );

			} );
			root.traverse( ( o ) => {

				// thin walls and printed marks are cut without a face of their own
				if ( ! o.material || done.has( o ) || o.material.clippingPlanes ) return;
				o.material.clippingPlanes = [ section.plane ];
				o.material.clipping = true;

			} );
			const near = columns( [[ 'silicon', s.root, - 33, CUT, 2.2, P.c5 ], [ 'vapour chamber', s.root, - 47, CUT, 4.2 ], [ 'fins', s.root, - 58, CUT, 20 ], [ 'board', s.root, - 8, CUT, - 0.8 ]] );
			const far = columns( [[ 'bracket', s.root, - 134.5, CUT, 30 ], [ 'fins', s.root, - 78, CUT, 20 ], [ 'vapour chamber', s.root, - 47, CUT, 4.2 ], [ 'silicon', s.root, - 33, CUT, 2.2, P.c5 ], [ 'window', s.root, - 4, CUT + 2, 32.4 ], [ 'fan', s.root, FAN.x + 27, CUT, 18 ], [ 'power supply', s.root, 112, CUT + 40, 8 ], [ 'shell', s.root, 124, CUT + 14, 31 ]] );
			const air = streams( 7 ), spot = { x: 0, y: 0, z: 0, visible: false }, before = { x: 0, y: 0, z: 0, visible: false }, tones = Array.from( { length: 16 }, ( _, i ) => mix( P.c3, P.c5, smoothstep( 0.1, 1, i / 15 ) ) );
			let flow = 0;
			const fig = new Figure( container, {
				aspect: shape( 2 ),
				animated: true,
				control: s.control,
				label: 'A graphics card cut along its length, with air drawn in by the fan and pushed along the fins out of the case',
				params: { speed: 0.5, zoom: 0 },
				update( f, dt ) {

					cooler.fan.rotation.z -= dt * ( 1 + 12 * f.params.speed );
					flow = ( flow + dt * ( 0.04 + 0.4 * f.params.speed ) ) % 1;

				},
				draw( f, ctx ) {

					const z = smoothstep( 0, 1, f.params.zoom );
					middle.set( - 12 - 22 * z, 0, 24 - 14 * z );
					s.frame( f, Math.max( f.width < 500 ? 176 : 84, keep( f, s.control.quaternion, middle, 0 ) ) * Math.pow( 0.18, z ), middle );
					section.update();
					f.renderScene( s.scene, s.camera );
					ctx.lineCap = 'round';
					ctx.lineWidth = 2.4;
					for ( let i = 0; i < air.length; i ++ ) for ( let n = 0; n < 9; n ++ ) {

						// each stroke is a short piece of the path, warmer the further it has come over the processor
						const t = ( flow * 2 + n / 9 + i * 0.37 ) % 1, k = t * 116, path = air[ i ], a = Math.floor( k ), u = k - a, x = path[ a * 2 ] + ( path[ a * 2 + 2 ] - path[ a * 2 ] ) * u, y = path[ a * 2 + 1 ] + ( path[ a * 2 + 3 ] - path[ a * 2 + 1 ] ) * u;
						place( f, s.root, s.camera, x, CUT - 1, y, before );
						place( f, s.root, s.camera, x + ( path[ a * 2 + 6 ] - path[ a * 2 ] ), CUT - 1, y + ( path[ a * 2 + 7 ] - path[ a * 2 + 1 ] ), spot );
						ctx.globalAlpha = Math.min( 1, t * 8, ( 1 - t ) * 8 ) * 0.9;
						ctx.strokeStyle = tones[ Math.round( 15 * Math.min( 1, Math.max( 0, ( 10 - x ) / 110 ) ) ) ];
						ctx.beginPath();
						ctx.moveTo( before.x, before.y );
						ctx.lineTo( spot.x, spot.y );
						ctx.stroke();

					}

					ctx.globalAlpha = 1;
					near( f, ctx, s.camera, smoothstep( 0.6, 0.9, f.params.zoom ) );
					far( f, ctx, s.camera, 1 - smoothstep( 0.05, 0.3, f.params.zoom ) );

				}
			} );
			fig.slider( speedEl, 'speed', { label: 'How fast the fan turns', color: P.c3 } );
			fig.slider( zoomEl, 'zoom', { label: 'How close the view is', color: P.c2 } );
			return fig;

		}
	}
];
