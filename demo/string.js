// Plucked string: drag across the string and let go. The motion is an exact sum of
// standing waves; the same harmonics are synthesised as sound.
import { Figure, palette, polyline, line, circle, label, labelSize, withAlpha } from 'naz.js/explain';
import { ModalString, getAudio } from 'naz.js/explain/sim';

export function stringFigure( container, fretEl ) {

	const P = palette();
	const string = new ModalString( { modes: 48, frequency: 2.5, decay: 0.35, decayGrowth: 1 } );
	const audio = getAudio();
	let held = null; // { at, height } while the reader pulls the string

	const geometry = ( f ) => {

		const left = 0.06 * f.width, right = 0.94 * f.width;
		const fret = left + ( right - left ) * f.params.fret * 0.5; // the fret shortens the vibrating part
		return { left, right, fret, y: f.height / 2, amp: f.height * 0.38 };

	};

	const fig = new Figure( container, {
		aspect: 4,
		simulated: true,
		label: 'A guitar string. Drag across it and let go to pluck it.',
		params: { fret: 0 },
		settled: () => held === null && string.energy() < 1e-6,
		update( f, dt ) {

			if ( held === null ) string.advance( dt );

		},
		pointer( f, type, x, y ) {

			const g = geometry( f );
			if ( type === 'down' && Math.abs( y - g.y ) > g.amp ) return;
			const at = Math.min( Math.max( ( x - g.fret ) / ( g.right - g.fret ), 0.02 ), 0.98 );
			const height = Math.max( - 1, Math.min( 1, ( g.y - y ) / g.amp ) );
			if ( type === 'down' || type === 'move' ) held = { at, height };
			else if ( type === 'up' && held ) {

				string.pluck( held.at, held.height );
				// pointer-up is a user gesture, so the audio context may start here
				const f0 = 196 / ( 1 - f.params.fret * 0.5 ); // G3, raised by the fret
				audio.play( string.samples( f0, 2.5, audio.context.sampleRate, 1.6 ), { gain: 0.45 * Math.abs( held.height ) } );

				held = null;

			}

		},
		draw( f, ctx ) {

			const g = geometry( f );
			const pts = [];
			const n = 160;
			for ( let k = 0; k <= n; k ++ ) {

				const s = k / n;
				const d = held ? ModalString.heldShape( s, held.at, held.height ) : string.displacement( s );
				pts.push( g.fret + ( g.right - g.fret ) * s, g.y - d * g.amp );

			}

			line( ctx, g.left, g.y, g.fret, g.y, withAlpha( P.ink, 0.5 ), 2 );
			polyline( ctx, pts, P.c1, 2.5 );
			line( ctx, g.left, g.y - 18, g.left, g.y + 18, P.ink, 4 );
			line( ctx, g.right, g.y - 18, g.right, g.y + 18, P.ink, 4 );
			if ( f.params.fret > 0 ) circle( ctx, g.fret, g.y, 6, P.c3, P.ink, 1.5 );

			// harmonic amplitudes
			const barW = Math.min( 10, f.width / 120 );
			for ( let k = 1; k <= 12; k ++ ) {

				const a = held ? 0 : string.modeAmplitude( k ) / 0.82;
				const x = 0.06 * f.width + ( k - 1 ) * ( barW + 3 ), h = Math.min( 1, a ) * 28;
				ctx.fillStyle = withAlpha( P.c2, 0.85 );
				ctx.fillRect( x, f.height - 8 - h, barW, h );

			}

			label( ctx, 'harmonics', 0.06 * f.width + 12 * ( barW + 3 ) + 6, f.height - 14, { align: 'left', size: labelSize( 14 ), color: P.c2 } );

		}
	} );

	fig.slider( fretEl, 'fret', { label: 'Fret position', color: P.c3 } );
	return fig;

}
