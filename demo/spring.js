// Mass on a damped spring: fixed-step RK4 simulation, a draggable mass, reset, and a live plot.
import { Figure, Handle, palette, withAlpha, shade, label, line, polyline, coil, drawHandle, rk4, labelSize } from 'naz.js/explain';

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

			const steel = '#D2D2D2', iron = '#C9CDD2', half = 24;

			// rail the mass slides on, with a mark at the rest position
			ctx.lineWidth = 1.2;
			ctx.fillStyle = iron;
			ctx.strokeStyle = shade( iron );
			ctx.beginPath();
			ctx.roundRect( wallX, y + half, 0.92 * W - wallX, 7, 2 );
			ctx.fill();
			ctx.stroke();
			ctx.fillStyle = P.muted;
			ctx.beginPath();
			ctx.moveTo( rest * W, y + half + 12 );
			ctx.lineTo( rest * W - 5, y + half + 21 );
			ctx.lineTo( rest * W + 5, y + half + 21 );
			ctx.fill();

			// wall, hatched like a cut section
			const wx = wallX - 16, wy = y - 46, wh = 46 + half + 7;
			ctx.save();
			ctx.beginPath();
			ctx.rect( wx, wy, 16, wh );
			ctx.fillStyle = shade( iron, 0.9 );
			ctx.fill();
			ctx.clip();
			ctx.strokeStyle = shade( iron, 1.06 );
			ctx.lineWidth = 3;
			ctx.lineCap = 'butt';
			for ( let d = - wh; d < 16 + wh; d += 8 ) line( ctx, wx + d, wy + wh, wx + d + wh, wy, shade( iron, 1.06 ), 3 );
			ctx.restore();
			ctx.strokeStyle = shade( iron );
			ctx.lineWidth = 1.2;
			ctx.strokeRect( wx, wy, 16, wh );

			// coil spring from the wall to the mass
			const m = mass.px( f ), mx = m.x - half;
			coil( ctx, wallX, y, mx, y, { turns: 11, radius: 15, wire: 3.6, lead: 9, color: steel } );

			// mass block
			ctx.fillStyle = P.c1;
			ctx.strokeStyle = shade( P.c1 );
			ctx.lineWidth = 1.2;
			ctx.beginPath();
			ctx.roundRect( m.x - half, y - half, half * 2, half * 2, 5 );
			ctx.fill();
			ctx.stroke();
			ctx.strokeStyle = shade( P.c1, 0.82 );
			ctx.beginPath();
			ctx.roundRect( m.x - half + 5, y - half + 5, half * 2 - 10, half * 2 - 10, 3 );
			ctx.stroke();
			drawHandle( ctx, mass, f, P.c3 );

			// position over time
			const top = y + 84, h = H - top - 14, mid = top + h / 2;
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
