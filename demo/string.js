// Plucked string: a whole acoustic guitar, and a plectrum that catches a string, pulls it aside and lets it go. The string's motion is
// an exact sum of standing waves, each harmonic dying away at its own rate, and the same harmonics are played as sound. At the speed of
// life the eye sees only the blur the string sweeps out, and slowed down the shape it really has shows: two sharp corners running back
// and forth between the nut and the saddle.
import { Euler, Group, Mesh, OrthographicCamera, Scene, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, label, labelSize, palette, place, withAlpha } from 'naz.js/explain';
import { ModalString, getAudio } from 'naz.js/explain/sim';
import { BOUNDS, COLOR, HEIGHT, SCALE, STRINGS, StringMesh, guitarModel, pickModel } from './guitar.js';

const MODES = 96, STATIONS = 241, BLUR = 10;
const LIFE = 19, SLOW = 0.4; // the A string's cycles a second on screen, at the speed of life and slowed down
const REACH = 26; // millimetres across the neck for a pull of 1, several times what a hard pluck gives, so that the motion can be seen
const HARMONICS = 12;
const _euler = new Euler(), _centre = new Vector3();
const _a = { x: 0, y: 0, z: 0 }, _b = { x: 0, y: 0, z: 0 }, _side = { x: 0, y: 0, z: 0 };

export function stringFigure( container, speedEl, viewEl ) {

	const P = palette(), audio = getAudio();
	const scene = new Scene(), root = new Group(), camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 );
	camera.position.set( 0, 0, 2000 );
	scene.add( root );
	root.add( guitarModel() );
	const pick = pickModel();
	root.add( pick );
	const narrow = () => container.clientWidth < 560;

	// one modal string for each of the six, so that any of them can be plucked while the others ring on
	const strings = STRINGS.map( ( s ) => ( { s, model: new ModalString( { modes: MODES, frequency: LIFE * s.hz / 110, decay: 0.5, decayGrowth: 1.15, stiffness: 0.0001 } ), mesh: new StringMesh( STATIONS, s ), ghosts: [] } ) );
	for ( const v of strings ) {

		const color = v.s.wound ? COLOR.string : COLOR.plain;
		root.add( new Mesh( v.mesh.geometry, new HeadlightMaterial( { color, cap: 'none', strength: 0.5 } ) ) );
		for ( let k = 0; k < BLUR; k ++ ) {

			const ghost = new StringMesh( STATIONS, v.s ), mesh = new Mesh( ghost.geometry, new HeadlightMaterial( { color, cap: 'none', opacity: 0.3 } ) );
			mesh.visible = false;
			mesh.renderOrder = 2;
			root.add( mesh );
			v.ghosts.push( { ghost, mesh, k } );

		}

		// the shapes handed to the tube every frame, made once
		v.rest = ( u ) => v.model.displacement( u ) * REACH;
		v.pulled = ( u ) => ModalString.heldShape( u, held.at, held.height ) * REACH;
		v.ago = ( u ) => v.model.displacement( u, v.model.time - last * v.lag ) * REACH;
		v.lag = 0;

	}

	let held = null; // { string, at, height } while the plectrum holds a string
	let last = 0, before = null, zoom = 1;

	/** Sizes the camera to hold the whole guitar, turned upright on a narrow figure and tilted a little to show its depth. */
	const frame = ( f ) => {

		// the whole guitar, or the strings close up from below the twelfth fret to beyond the bridge, eased between the two
		const upright = narrow(), aspect = f.width / f.height, t = zoom * zoom * ( 3 - 2 * zoom );
		const x0 = BOUNDS.x0 + ( 250 - BOUNDS.x0 ) * t, x1 = BOUNDS.x1 + ( 720 - BOUNDS.x1 ) * t, across = BOUNDS.half + ( 70 - BOUNDS.half ) * t;
		const length = ( x1 - x0 ) / 2 * 1.03, width = across * 1.06;
		const half = upright ? Math.max( length, width / aspect ) : Math.max( length / aspect, width );
		camera.left = - half * aspect;
		camera.right = half * aspect;
		camera.top = half;
		camera.bottom = - half;
		camera.updateProjectionMatrix();
		root.quaternion.setFromEuler( _euler.set( - 0.42, 0, upright ? Math.PI / 2 : 0 ) );
		root.position.set( 0, 0, 0 );
		root.updateMatrixWorld( true );
		root.position.copy( root.localToWorld( _centre.set( ( x0 + x1 ) / 2, 0, - 40 * ( 1 - t ) ) ) ).negate();
		root.updateMatrixWorld( true );

	};

	/** Where a point on string i, a share u of the way along and `across` millimetres aside, falls on the figure. */
	const onScreen = ( f, i, u, across, out ) => {

		const s = STRINGS[ i ];
		return place( f, root, camera, SCALE * u, s.nut + ( s.saddle - s.nut ) * u + across, HEIGHT.nut + ( HEIGHT.saddle - HEIGHT.nut ) * u, out );

	};

	/** A point of the figure as a share along string i and a pull across it in units of REACH, and how far off the string it is in pixels. */
	const relative = ( f, i, x, y, out ) => {

		const a = onScreen( f, i, 0, 0, _a ), b = onScreen( f, i, 1, 0, _b ), side = onScreen( f, i, 0.5, REACH, _side );
		const dx = b.x - a.x, dy = b.y - a.y, u = ( ( x - a.x ) * dx + ( y - a.y ) * dy ) / ( dx * dx + dy * dy );
		const ax = side.x - ( a.x + b.x ) / 2, ay = side.y - ( a.y + b.y ) / 2, unit2 = ax * ax + ay * ay;
		out.string = i;
		out.at = u;
		out.height = ( ( x - a.x - dx * u ) * ax + ( y - a.y - dy * u ) * ay ) / unit2;
		out.now = strings[ i ].model.displacement( Math.min( 0.99, Math.max( 0.01, u ) ) );
		out.gap = Math.abs( out.height - out.now ) * Math.sqrt( unit2 );
		return out;

	};

	const hits = STRINGS.map( () => ( {} ) );
	const under = ( f, x, y ) => {

		let best = null;
		for ( let i = 0; i < STRINGS.length; i ++ ) {

			const h = relative( f, i, x, y, hits[ i ] );
			if ( h.at > 0.02 && h.at < 0.98 && ( ! best || h.gap < best.gap ) ) best = h;

		}

		return best;

	};

	const release = () => {

		if ( ! held ) return;
		const v = strings[ held.string ];
		v.model.pluck( held.at, held.height );
		audio.play( v.model.samples( v.s.hz, 3.2, audio.context.sampleRate, 1.1 ), { gain: 0.55 * Math.min( 1, Math.abs( held.height ) * 1.3 ) } );
		held = null;

	};

	const holdAt = {};
	const fig = new Figure( container, {
		aspect: narrow() ? 0.62 : 2.15,
		simulated: true,
		label: 'An acoustic guitar seen from above. Drag across a string to catch it with the plectrum, pull it aside and let go to pluck it.',
		params: { speed: 0, view: 1 },
		settled: ( f ) => held === null && before === null && Math.abs( zoom - f.params.view ) < 1e-3 && strings.every( ( v ) => v.model.energy() < 1e-7 ),
		update( f, dt ) {

			last = Math.min( dt, 1 / 30 );
			for ( const v of strings ) v.model.advance( last );
			zoom += ( f.params.view - zoom ) * ( 1 - Math.exp( - dt * 5 ) );

		},
		onParam( f, key ) {

			if ( key !== 'speed' ) return;
			for ( const v of strings ) {

				const f1 = ( f.params.speed === 0 ? LIFE : SLOW ) * v.s.hz / 110, ratio = v.model.frequency / f1;
				v.model.time *= ratio;
				v.model.frequency = f1;
				v.model.decay = 0.5 * ( f.params.speed === 0 ? 1 : SLOW / LIFE );

			}

		},
		pointer( f, type, x, y ) {

			frame( f );
			if ( type === 'up' ) {

				release();
				before = null;
				return;

			}

			if ( held ) {

				// the plectrum drags the string aside until it slips off the end of the pick
				const v = relative( f, held.string, x, y, holdAt );
				held.at = Math.min( 0.97, Math.max( 0.03, v.at ) );
				held.height = v.height;
				if ( Math.abs( v.height ) > 1 || v.at <= 0.01 || v.at >= 0.99 ) {

					held.height = Math.sign( v.height ) * Math.min( 1, Math.abs( v.height ) );
					release();

				}

				return;

			}

			// the pick catches a string when it crosses it, whichever it is, or when it comes down right on one
			const hit = under( f, x, y );
			let caught = type === 'down' && hit && hit.gap < 10 ? hit : null;
			for ( let i = 0; i < STRINGS.length && ! caught; i ++ ) {

				const h = relative( f, i, x, y, hits[ i ] ), side = Math.sign( h.height - h.now );
				if ( before && h.at > 0.02 && h.at < 0.98 && before[ i ] !== 0 && side !== before[ i ] ) caught = h;

			}

			if ( caught ) {

				strings[ caught.string ].model.pluck( 0.5, 0 );
				held = { string: caught.string, at: caught.at, height: Math.max( - 1, Math.min( 1, caught.height ) ) };

			}

			before = before || [];
			for ( let i = 0; i < STRINGS.length; i ++ ) {

				const h = relative( f, i, x, y, hits[ i ] );
				before[ i ] = h.at > 0.02 && h.at < 0.98 ? Math.sign( h.height - h.now ) : 0;

			}

		},
		draw( f, ctx ) {

			frame( f );
			const slow = f.params.speed === 1;
			for ( let i = 0; i < strings.length; i ++ ) {

				const v = strings[ i ], holding = held && held.string === i, moving = ! holding && v.model.energy() > 1e-7;
				v.mesh.set( holding ? v.pulled : v.rest, 2.2 );
				// at the speed of life, the string at instants through the last frame, faint, so that its motion shows as a blur
				const blur = moving && ! slow;
				for ( const g of v.ghosts ) {

					g.mesh.visible = blur;
					if ( ! blur ) continue;
					v.lag = ( g.k + 1 ) / BLUR;
					g.ghost.set( v.ago, 2.2 );

				}

			}

			// the plectrum sits where it holds the string, its tip just past it
			pick.visible = !! held;
			if ( held ) {

				const s = STRINGS[ held.string ], u = held.at, side = Math.sign( held.height ) || 1;
				pick.position.set( SCALE * u, s.nut + ( s.saddle - s.nut ) * u + held.height * REACH - side * 1.2, HEIGHT.nut + ( HEIGHT.saddle - HEIGHT.nut ) * u + 2 );
				pick.rotation.set( 0, 0, side > 0 ? Math.PI : 0 );

			}

			f.renderScene( scene, camera );
			// the harmonics of the string being played, each fading at its own rate, the higher ones first
			const size = labelSize( 13 );
			let playing = held ? strings[ held.string ] : strings[ 1 ];
			if ( ! held ) for ( const v of strings ) if ( v.model.energy() > playing.model.energy() ) playing = v;
			const bx = 12, bar = Math.min( 12, f.width / 60 ), step = bar + 4, tall = Math.min( 44, f.height * 0.1 ), base = size * 1.4 + tall;
			for ( let k = 1; k <= HARMONICS; k ++ ) {

				const a = held ? Math.abs( 2 * held.height * Math.sin( k * Math.PI * held.at ) / ( k * k * Math.PI * Math.PI * held.at * ( 1 - held.at ) ) ) : playing.model.modeAmplitude( k );
				const h = Math.min( 1, a / 0.82 ) * tall;
				ctx.fillStyle = withAlpha( held ? P.muted : P.c2, 0.9 );
				ctx.fillRect( bx + ( k - 1 ) * step, base - h, bar, h );
				ctx.fillStyle = withAlpha( P.ink, 0.25 );
				ctx.fillRect( bx + ( k - 1 ) * step, base, bar, 1 );

			}

			label( ctx, `harmonics of the ${ playing.s.note } string, from ${ Math.round( playing.s.hz ) } hertz up`, bx, base + size * 0.9, { align: 'left', size, color: P.c2, halo: 0 } );
			const moving = strings.some( ( v ) => v.model.energy() > 1e-7 );
			const note = held ? 'let go to pluck it' : moving ? ( slow ? 'slowed down: two corners run between the ends' : 'at the speed of life the eye sees a blur' ) : 'drag across a string to pluck it';
			label( ctx, note, f.width - 12, size * 1.2, { align: 'right', size: labelSize( 15 ), color: P.text, halo: 0, alpha: narrow() ? 0 : 1 } );

		}
	} );

	if ( viewEl ) fig.segmented( viewEl, 'view', [ 'Whole guitar', 'Close up' ], { label: 'View' } );
	if ( speedEl ) fig.segmented( speedEl, 'speed', [ 'As the eye sees it', 'Slowed down' ], { label: 'Speed' } );
	return fig;

}
