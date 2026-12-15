// Orbits: drag the moon and the tip of its velocity arrow; the dashed path shows where it will go. Press play.
import { Figure, Handle, palette, circle, arrow, label, labelSize, withAlpha, drawHandle } from 'naz.js/explain';
import { NBody, TrailBuffer } from 'naz.js/explain/sim';

export function orbitFigure( container ) {

	const P = palette();
	const VSCALE = 0.25; // velocity units per unit of arrow length (in world units)
	const sim = new NBody( { count: 2, G: 1, contact: 'stick' } );
	const trail = new TrailBuffer( 2, 600, 2, 1 / 60 );
	let editing = true, predicted = null;

	// world: x in [-2, 2] across the figure width, origin at the centre
	const toPx = ( f, x, y ) => [ f.width / 2 + x * f.width / 4, f.height / 2 - y * f.width / 4 ];
	const fromHandle = ( f, h ) => [ ( h.x - 0.5 ) * 4, ( f.height / f.width / 2 - h.y ) * 4 ];

	const moon = new Handle( { x: 0.5 + 0.9 / 4, y: 1 / 3 } ); // on the horizontal axis (aspect 1.5)
	const tip = new Handle( { x: 0.5 + 0.9 / 4, y: 1 / 3 - 0.27 / 4 } );
	moon.onDrag = ( h, prev ) => {

		// the velocity arrow travels with the moon
		tip.x += h.x - prev.x;
		tip.y += h.y - prev.y;

	};

	function load( f ) {

		const [ mx, my ] = fromHandle( f, moon ), [ tx, ty ] = fromHandle( f, tip );
		sim.time = 0;
		sim.set( 0, { position: [ 0, 0 ], velocity: [ 0, 0 ], mass: 1, radius: 0.18 } );
		sim.set( 1, { position: [ mx, my ], velocity: [ ( tx - mx ) / VSCALE, ( ty - my ) / VSCALE ], mass: 0.012, radius: 0.06 } );
		sim.zeroMomentum();
		trail.clear();

	}

	const fig = new Figure( container, {
		aspect: 1.5,
		animated: true,
		autoplay: false,
		resettable: true,
		fixedStep: 1 / 480,
		label: 'A moon orbiting a planet. Drag the moon and its velocity arrow, then press play.',
		setup( f ) {

			f.addHandle( moon );
			f.addHandle( tip );

		},
		onParam() {},
		step( f, h ) {

			if ( editing ) {

				editing = false;
				load( f );

			}

			sim.step( h * 0.5 );
			sim.step( h * 0.5 );

		},
		update( f, dt ) {

			trail.record( sim.position, dt );

		},
		reset() {

			editing = true;
			predicted = null;
			fig.pause();

		},
		draw( f, ctx ) {

			moon.enabled = tip.enabled = editing; // the starting state is editable only before the run

			if ( editing ) {

				load( f );
				predicted = sim.predict( 400, 16, 1 / 480 );

			}

			// planet
			const [ px, py ] = toPx( f, sim.position[ 0 ], sim.position[ 1 ] );
			circle( ctx, px, py, 0.18 * f.width / 4, P.c3, P.ink, 1.5 );

			if ( editing && predicted ) {

				ctx.setLineDash( [ 2, 5 ] );
				ctx.strokeStyle = withAlpha( P.ink, 0.6 );
				ctx.lineWidth = 1.5;
				ctx.beginPath();
				for ( let s = 0; s < 400; s ++ ) {

					const [ x, y ] = toPx( f, predicted[ s * 4 + 2 ], predicted[ s * 4 + 3 ] );
					s === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

				}

				ctx.stroke();
				ctx.setLineDash( [] );

			} else {

				trail.forEachPiece( 1, ( pts, ages ) => {

					for ( let i = 2; i < pts.length; i += 2 ) {

						const [ x0, y0 ] = toPx( f, pts[ i - 2 ], pts[ i - 1 ] ), [ x1, y1 ] = toPx( f, pts[ i ], pts[ i + 1 ] );
						ctx.strokeStyle = withAlpha( P.c1, 1 - ages[ i / 2 ] );
						ctx.lineWidth = 2;
						ctx.beginPath();
						ctx.moveTo( x0, y0 );
						ctx.lineTo( x1, y1 );
						ctx.stroke();

					}

				} );

			}

			const [ mx, my ] = toPx( f, sim.position[ 2 ], sim.position[ 3 ] );
			circle( ctx, mx, my, 0.06 * f.width / 4, P.c1, P.ink, 1.5 );

			if ( editing ) {

				const t = tip.px( f );
				arrow( ctx, mx, my, t.x, t.y, P.c2, { width: 3, headWidth: 12, headLength: 12 } );
				drawHandle( ctx, tip, f, P.c2 );
				drawHandle( ctx, moon, f, P.c1 );
				label( ctx, 'velocity', t.x, t.y - 20, { color: P.c2, size: labelSize( 16 ) } );

			}

		}
	} );

	return fig;

}
