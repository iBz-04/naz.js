// Mass on a damped spring: fixed-step RK4 simulation, a draggable mass, reset, and a live plot.
import { Figure, Handle, palette, withAlpha, label, line, polyline, drawHandle, rk4, labelSize } from 'naz.js/explain';

export function springFigure( container, stiffEl, dampEl ) {

	const P = palette();
	const HISTORY = 360;
	const rest = 0.5; // rest position, fraction of width

	const state = new Float64Array( [ 0.25, 0 ] ); // displacement (fraction of width), velocity
	const trace = new Float32Array( HISTORY );
	let head = 0, sampleClock = 0;
	const SAMPLE = 1 / 60; // plot samples per second of simulated time, independent of display refresh

	const mass = new Handle( {
		x: rest + state[ 0 ], y: 0.18,
		limit: ( p ) => ( { x: Math.min( Math.max( p.x, 0.25 ), 0.85 ), y: 0.18 } ),
		onDrag: ( h ) => {

			state[ 0 ] = h.x - rest;
			state[ 1 ] = 0;

		}
	} );

	const deriv = ( k, c ) => ( t, s, d ) => {

		d[ 0 ] = s[ 1 ];
		d[ 1 ] = - k * s[ 0 ] - c * s[ 1 ];

	};

	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		resettable: true,
		exclusive: true,
		fixedStep: 1 / 240,
		label: 'A mass bouncing on a damped spring, with a plot of its position over time',
		params: { k: 0.5, c: 0.2 },
		step( f, h ) {

			if ( mass.active ) return; // the reader is holding the mass: keep plotting where it is held
			const k = 10 + f.params.k * 90, c = f.params.c * 4;
			rk4( deriv( k, c ), f.time, state, h );
			mass.x = rest + state[ 0 ];

		},
		update( f, dt ) {

			for ( sampleClock += dt; sampleClock >= SAMPLE; sampleClock -= SAMPLE ) {

				trace[ head ] = state[ 0 ];
				head = ( head + 1 ) % HISTORY;

			}

		},
		reset() {

			state[ 0 ] = 0.25;
			state[ 1 ] = 0;
			mass.x = rest + state[ 0 ];
			trace.fill( 0 );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			const y = mass.y * W;
			const wallX = 0.08 * W;

			// wall and floor
			line( ctx, wallX, y - 40, wallX, y + 40, P.ink, 3 );
			line( ctx, wallX, y + 24, 0.92 * W, y + 24, withAlpha( P.ink, 0.3 ), 1.5 );

			// spring as a zig-zag from the wall to the mass
			const mx = mass.px( f ).x - 22, coils = 12, pts = [ wallX, y ];
			const lead = 12, span = mx - wallX - 2 * lead;
			pts.push( wallX + lead, y );
			for ( let i = 1; i < coils * 2; i ++ ) pts.push( wallX + lead + span * i / ( coils * 2 ), y + ( i % 2 ? - 14 : 14 ) );
			pts.push( mx - lead, y, mx, y );
			polyline( ctx, pts, P.ink, 2 );

			// mass block
			const m = mass.px( f );
			ctx.fillStyle = P.c1;
			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.roundRect( m.x - 22, y - 22, 44, 44, 6 );
			ctx.fill();
			ctx.stroke();
			drawHandle( ctx, mass, f, P.c3 );

			// rest marker
			line( ctx, rest * W, y + 28, rest * W, y + 40, P.muted, 1.5 );

			// position over time
			const top = y + 70, h = H - top - 16, mid = top + h / 2;
			line( ctx, wallX, mid, 0.92 * W, mid, withAlpha( P.ink, 0.2 ), 1 );
			const plot = [];
			for ( let i = 0; i < HISTORY; i ++ ) {

				const v = trace[ ( head + i ) % HISTORY ];
				plot.push( wallX + ( 0.84 * W ) * i / ( HISTORY - 1 ), mid - v / 0.35 * ( h / 2 ) );

			}

			polyline( ctx, plot, P.c1, 2 );
			label( ctx, 'position', wallX, top - 2, { color: P.c1, size: labelSize( 16 ), align: 'left' } );

		}
	} );

	fig.addHandle( mass );
	fig.slider( stiffEl, 'k', { label: 'Spring stiffness', color: P.ink } );
	fig.slider( dampEl, 'c', { label: 'Damping', color: P.ink } );
	return fig;

}
