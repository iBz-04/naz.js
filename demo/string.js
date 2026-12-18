// Plucked string: catch the string with a finger, pull it and let it slip. Its motion is an exact sum of standing waves, each harmonic
// dying away at its own rate, and the same harmonics are played as sound. At the speed of life the eye sees only the blur the string
// sweeps out, and slowed down the shape it really has shows: two sharp corners running back and forth between the ends.
import { Figure, palette, label, labelSize, withAlpha } from 'naz.js/explain';
import { ModalString, getAudio } from 'naz.js/explain/sim';

const MODES = 96;
const LIFE = 21, SLOW = 0.42; // the fundamental's cycles a second on screen, at the speed of life and slowed down
const HARMONICS = 14;

export function stringFigure( container, fretEl, speedEl ) {

	const P = palette();
	const string = new ModalString( { modes: MODES, frequency: LIFE, decay: 0.55, decayGrowth: 1.15, stiffness: 0.00012 } );
	const audio = getAudio();
	const pts = new Float32Array( 2 * 241 );
	let held = null; // { at, height } while the finger holds the string
	let finger = null; // where the pointer is, in pixels, while it is down
	let last = 0; // the time step of the last frame, for the blur
	let hint = 1;

	const narrow = () => container.clientWidth < 560;

	const geometry = ( f ) => {

		const nut = 0.07 * f.width, saddle = 0.93 * f.width;
		const fret = nut + ( saddle - nut ) * f.params.fret * 0.5; // the fret shortens the part that vibrates
		const y = f.height * 0.43, amp = f.height * ( narrow() ? 0.17 : 0.2 );
		return { nut, saddle, fret, y, amp, width: Math.max( 3, Math.min( 6, f.width / 180 ) ) };

	};

	/** Lets the string go from where the finger holds it, and plays it. */
	const release = ( f ) => {

		if ( ! held ) return;
		string.pluck( held.at, held.height );
		const range = 1 - f.params.fret * 0.5;
		const f0 = 110 / range; // the open A string of a guitar, raised by the fret
		audio.play( string.samples( f0, 3, audio.context.sampleRate, 1.1 ), { gain: 0.5 * Math.min( 1, Math.abs( held.height ) * 1.4 ) } );
		held = null;

	};

	const fig = new Figure( container, {
		aspect: narrow() ? 1.15 : 2.4,
		simulated: true,
		label: 'A guitar string between its nut and saddle. Drag across it to catch it with a finger, pull, and let go to pluck it.',
		params: { fret: 0, speed: 0 },
		settled: () => held === null && finger === null && string.energy() < 1e-7,
		update( f, dt ) {

			last = Math.min( dt, 1 / 30 );
			if ( held === null ) string.advance( last );

		},
		onParam( f, key ) {

			// the same motion seen at another speed: keep the shape, change how fast its harmonics turn
			if ( key === 'speed' ) {

				const t = string.time, f1 = f.params.speed === 0 ? LIFE : SLOW, ratio = string.frequency / f1;
				string.frequency = f1;
				string.time = t * ratio;
				string.decay = 0.55 * ( f1 / LIFE );

			}

		},
		pointer( f, type, x, y ) {

			const g = geometry( f );
			if ( type === 'up' ) {

				release( f );
				finger = null;
				return;

			}

			const at = ( x - g.fret ) / ( g.saddle - g.fret ), height = ( g.y - y ) / g.amp;
			const before = finger;
			finger = { x, y };
			if ( held ) {

				// the finger drags the string with it until it is pulled too far and slips off
				held.at = Math.min( 0.97, Math.max( 0.03, at ) );
				held.height = height;
				if ( Math.abs( height ) > 1 || at <= 0 || at >= 1 ) {

					held.height = Math.sign( height ) * Math.min( 1, Math.abs( height ) );
					release( f );

				}

				return;

			}

			if ( at <= 0.02 || at >= 0.98 ) return;
			// the finger catches the string as it crosses it, or when it comes down on it
			const now = g.y - string.displacement( at ) * g.amp;
			const crossed = before && Math.sign( before.y - now ) !== Math.sign( y - now );
			if ( crossed || ( type === 'down' && Math.abs( y - now ) < 14 ) ) {

				held = { at, height: Math.max( - 1, Math.min( 1, height ) ) };
				hint = 0;

			}

		},
		draw( f, ctx ) {

			const g = geometry( f ), n = pts.length / 2 - 1, slow = f.params.speed === 1;
			const shape = ( s, t ) => held ? ModalString.heldShape( s, held.at, held.height ) : string.displacement( s, t );
			const trace = ( t ) => {

				for ( let k = 0; k <= n; k ++ ) {

					const s = k / n;
					pts[ 2 * k ] = g.fret + ( g.saddle - g.fret ) * s;
					pts[ 2 * k + 1 ] = g.y - shape( s, t ) * g.amp;

				}

				ctx.beginPath();
				ctx.moveTo( pts[ 0 ], pts[ 1 ] );
				for ( let k = 1; k <= n; k ++ ) ctx.lineTo( pts[ 2 * k ], pts[ 2 * k + 1 ] );

			};

			// the fingerboard the string lies over, in dark wood, with the frets across it
			const board = ctx.createLinearGradient( 0, g.y - g.amp * 1.25, 0, g.y + g.amp * 1.25 );
			board.addColorStop( 0, '#3C2A22' );
			board.addColorStop( 0.5, '#4E372C' );
			board.addColorStop( 1, '#3A281F' );
			ctx.fillStyle = board;
			ctx.fillRect( g.nut, g.y - g.amp * 1.25, g.saddle - g.nut, g.amp * 2.5 );
			for ( let i = 1; i <= 19; i ++ ) {

				const x = g.nut + ( g.saddle - g.nut ) * ( 1 - Math.pow( 2, - i / 12 ) ); // frets spaced by the equal-tempered rule
				ctx.fillStyle = withAlpha( '#D8D8D8', 0.45 );
				ctx.fillRect( x - 1.5, g.y - g.amp * 1.25, 3, g.amp * 2.5 );

			}

			if ( f.params.fret > 0 ) {

				ctx.fillStyle = '#E4E4E4';
				ctx.fillRect( g.fret - 2, g.y - g.amp * 1.25, 4, g.amp * 2.5 );

			}

			// the nut and the saddle, bone white, with the string resting in a slot in each
			for ( const x of [ g.nut, g.saddle ] ) {

				const w = g.width * 3.2, h = g.amp * 2.9;
				const bone = ctx.createLinearGradient( x - w, 0, x + w, 0 );
				bone.addColorStop( 0, '#E9E1CF' );
				bone.addColorStop( 0.5, '#FBF7EC' );
				bone.addColorStop( 1, '#D9D0BC' );
				ctx.fillStyle = bone;
				ctx.beginPath();
				ctx.roundRect( x - w, g.y - h / 2, 2 * w, h, w * 0.6 );
				ctx.fill();
				ctx.strokeStyle = withAlpha( P.ink, 0.55 );
				ctx.lineWidth = 1.2;
				ctx.stroke();

			}

			// the stretch behind the fret is pressed down and stays still
			if ( f.params.fret > 0 ) {

				ctx.lineCap = 'round';
				ctx.strokeStyle = '#7A5B45';
				ctx.lineWidth = g.width + 2;
				ctx.beginPath();
				ctx.moveTo( g.nut, g.y );
				ctx.lineTo( g.fret, g.y );
				ctx.stroke();
				ctx.strokeStyle = '#C9A27E';
				ctx.lineWidth = g.width;
				ctx.stroke();

			}

			// the vibrating string: at the speed of life, many instants within the frame laid over each other, so the string shows the
			// blur it sweeps out as it does to the eye, and slowed down a single sharp instant
			const moving = ! held && string.energy() > 1e-7, samples = moving && ! slow ? 48 : 1;
			ctx.lineCap = 'round';
			ctx.lineJoin = 'round';
			for ( let k = 0; k < samples; k ++ ) {

				const t = string.time - last * k / samples;
				trace( t );
				if ( samples > 1 ) {

					// each instant faint, so that where the string spends longest, near the ends of its swing, comes out brightest
					ctx.globalAlpha = 0.085;
					ctx.strokeStyle = '#D8B28C';
					ctx.lineWidth = g.width + 1;
					ctx.stroke();
					continue;

				}

				ctx.strokeStyle = '#6E5140';
				ctx.lineWidth = g.width + 2;
				ctx.stroke();
				ctx.strokeStyle = '#C9A27E';
				ctx.lineWidth = g.width;
				ctx.stroke();
				if ( samples === 1 ) {

					// the winding of a wound string, as fine bands across it
					ctx.setLineDash( [ 1.1, 1.7 ] );
					ctx.strokeStyle = withAlpha( '#8C6A52', 0.8 );
					ctx.lineWidth = g.width - 1;
					ctx.stroke();
					ctx.setLineDash( [] );
					ctx.strokeStyle = withAlpha( '#F2DCC4', 0.7 );
					ctx.lineWidth = Math.max( 1, g.width * 0.25 );
					ctx.translate( 0, - g.width * 0.22 );
					ctx.stroke();
					ctx.translate( 0, g.width * 0.22 );

				}

			}

			ctx.globalAlpha = 1;

			// the fingertip that holds the string, or presses it behind the fret
			const tip = ( x, y, press ) => {

				const r = Math.max( 11, g.amp * 0.16 ), skin = ctx.createRadialGradient( x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r );
				skin.addColorStop( 0, '#F6D2BD' );
				skin.addColorStop( 1, '#D89C80' );
				ctx.fillStyle = withAlpha( '#000000', 0.18 );
				ctx.beginPath();
				ctx.ellipse( x + 2, y + 3, r, r * 0.92, 0, 0, Math.PI * 2 );
				ctx.fill();
				ctx.fillStyle = skin;
				ctx.beginPath();
				ctx.ellipse( x, y, r, r * 0.92, 0, 0, Math.PI * 2 );
				ctx.fill();
				ctx.strokeStyle = withAlpha( '#8E5A44', 0.7 );
				ctx.lineWidth = 1.2;
				ctx.stroke();
				if ( ! press ) {

					ctx.fillStyle = withAlpha( '#FFFFFF', 0.55 );
					ctx.beginPath();
					ctx.ellipse( x + r * 0.15, y - r * 0.45, r * 0.42, r * 0.22, - 0.2, 0, Math.PI * 2 );
					ctx.fill();

				}

			};

			if ( f.params.fret > 0 ) tip( g.fret - Math.max( 14, g.amp * 0.22 ), g.y, true );
			if ( held ) tip( g.fret + ( g.saddle - g.fret ) * held.at, g.y - held.height * g.amp, false );

			// the harmonics that make up the motion, each fading at its own rate, the higher ones first
			const size = labelSize( 13 ), base = f.height - size * 1.9, top = g.y + g.amp * 1.25 + size * 1.2, span = Math.max( 10, base - top );
			const left = g.nut, step = Math.min( 34, ( g.saddle - g.nut ) / HARMONICS ), bar = step * 0.55;
			const range = 1 - f.params.fret * 0.5;
			for ( let k = 1; k <= HARMONICS; k ++ ) {

				const a = held ? Math.abs( 2 * held.height * Math.sin( k * Math.PI * held.at ) / ( k * k * Math.PI * Math.PI * held.at * ( 1 - held.at ) ) ) : string.modeAmplitude( k );
				const h = Math.min( 1, a / 0.82 ) * span, x = left + ( k - 1 ) * step;
				ctx.fillStyle = withAlpha( held ? P.muted : P.c2, 0.85 );
				ctx.fillRect( x, base - h, bar, h );
				ctx.fillStyle = withAlpha( P.ink, 0.12 );
				ctx.fillRect( x, base, bar, 1 );
				if ( k <= 6 || k % 2 === 0 || ! narrow() ) label( ctx, String( Math.round( 110 / range * k ) ), x + bar / 2, base + size * 0.9, { color: P.muted, size: labelSize( 11 ), halo: 0, weight: 400 } );

			}

			label( ctx, 'harmonics, in hertz', left + HARMONICS * step + 6, base - size * 0.4, { align: 'left', size, color: P.c2, halo: 0, alpha: narrow() ? 0 : 1 } );
			const note = held ? 'pulled: the bars show the harmonics it will ring with' : moving ? ( slow ? 'slowed down: two corners run between the ends' : 'at the speed of life the eye sees a blur' ) : 'drag across the string to catch it, then let go';
			label( ctx, note, g.saddle, ( g.y - g.amp * 1.45 ) / 2 + 2, { align: 'right', size: labelSize( 14 ), color: P.text, halo: 0, alpha: hint || held || moving ? 1 : 0.6 } );

		}
	} );

	fig.slider( fretEl, 'fret', { label: 'Fret position', color: P.c3, format: ( t ) => {

		const semitones = Math.round( - 12 * Math.log2( 1 - t * 0.5 ) );
		return semitones === 0 ? 'open string' : `fret ${ semitones }`;

	} } );
	if ( speedEl ) fig.segmented( speedEl, 'speed', [ 'As the eye sees it', 'Slowed down' ], { label: 'Speed' } );
	return fig;

}
