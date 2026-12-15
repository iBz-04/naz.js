// Giant impact: a self-gravitating SPH planet with a dense core is hit by a smaller body.
import { Figure, Handle, palette, arrow, drawHandle, label, labelSize, withAlpha } from 'naz.js/explain';
import { SPH, sunflower } from 'naz.js/explain/sim';

export function impactFigure( container ) {

	const P = palette();
	const PLANET = 700, IMPACTOR = 120;
	const sph = new SPH( { capacity: PLANET + IMPACTOR, h: 1, K: 40, G: 2, materials: [ { density: 1 }, { density: 2 } ] } );
	const VIEW = 60; // world units across the figure
	let editing = true;

	// Build and relax the planet once; keep that state to restart from.
	const R = Math.sqrt( PLANET / Math.PI );
	const pts = sunflower( PLANET, R );
	for ( let i = 0; i < PLANET; i ++ ) sph.add( pts[ 2 * i ], pts[ 2 * i + 1 ], 0, 0, Math.hypot( pts[ 2 * i ], pts[ 2 * i + 1 ] ) < 0.55 * R ? 1 : 0 );
	sph.relax( 150, 0.1 );
	const planetState = sph.position.slice( 0, 2 * PLANET );
	const impactorShape = sunflower( IMPACTOR, Math.sqrt( IMPACTOR / Math.PI ) );

	const toPx = ( f, x, y ) => [ f.width / 2 + x / VIEW * f.width, f.height / 2 - y / VIEW * f.width ];
	const toWorld = ( f, h ) => [ ( h.x - 0.5 ) * VIEW, ( f.height / f.width / 2 - h.y ) * VIEW ];
	// the impactor starts up and to the left of the planet, well inside the figure, aimed to strike it off-centre;
	// handle positions are fractions of the figure's width, and the figure is 0.8 of its width tall
	const body = new Handle( { x: 0.5 - 23 / VIEW, y: 0.4 - 13 / VIEW } );
	const tip = new Handle( { x: 0.5 - 13 / VIEW, y: 0.4 - 10.5 / VIEW } );
	body.onDrag = ( h, prev ) => {

		tip.x += h.x - prev.x;
		tip.y += h.y - prev.y;

	};

	function load( f ) {

		sph.count = PLANET;
		sph.position.set( planetState );
		sph.velocity.fill( 0 );
		const [ bx, by ] = toWorld( f, body ), [ tx, ty ] = toWorld( f, tip );
		const vx = tx - bx, vy = ty - by; // one world unit of arrow = one unit of speed
		for ( let i = 0; i < IMPACTOR; i ++ ) sph.add( bx + impactorShape[ 2 * i ], by + impactorShape[ 2 * i + 1 ], vx, vy, 0 );
		sph.zeroMomentum();
		sph.time = 0;

	}

	const colours = [ P.c0, P.c5 ];

	return new Figure( container, {
		aspect: 1.25,
		animated: true,
		autoplay: false,
		resettable: true,
		exclusive: true,
		label: 'A small body crashing into a planet with a dense core. Drag the body and its velocity, then press play.',
		setup( f ) {

			f.addHandle( body );
			f.addHandle( tip );

		},
		update( f, dt ) {

			if ( editing ) {

				editing = false;
				load( f );

			}

			// real time, at most four sub-steps per frame
			let left = dt;
			for ( let k = 0; k < 4 && left > 1e-9; k ++ ) {

				const h = Math.min( left, sph.maxStep() );
				sph.step( h );
				left -= h;

			}

		},
		reset( f ) {

			editing = true;
			f.pause();

		},
		draw( f, ctx ) {

			body.enabled = tip.enabled = editing;
			if ( editing ) load( f );

			const r = Math.max( 1.2, 0.62 / VIEW * f.width );
			for ( let m = 0; m < 2; m ++ ) {

				// draw light mantle first, heavy core on top
				const mat = m === 0 ? 0 : 1;
				ctx.fillStyle = colours[ mat ];
				ctx.beginPath();
				for ( let i = 0; i < sph.count; i ++ ) {

					if ( sph.material[ i ] !== mat ) continue;
					const [ x, y ] = toPx( f, sph.position[ 2 * i ], sph.position[ 2 * i + 1 ] );
					ctx.moveTo( x + r, y );
					ctx.arc( x, y, r, 0, 2 * Math.PI );

				}

				ctx.fill();

			}

			if ( editing ) {

				const b = body.px( f ), t = tip.px( f );
				arrow( ctx, b.x, b.y, t.x, t.y, P.c2, { width: 3, headWidth: 12, headLength: 12 } );
				drawHandle( ctx, body, f, P.c1 );
				drawHandle( ctx, tip, f, P.c2 );
				// the caption rides above the arrow's tip but never leaves the figure
				const size = labelSize( 16 ), half = size * 2.2;
				label( ctx, 'velocity', Math.min( Math.max( t.x, half ), f.width - half ), Math.max( t.y - 20, size ), { color: P.c2, size } );

			} else label( ctx, `t = ${ sph.time.toFixed( 1 ) }`, 12, 18, { align: 'left', size: labelSize( 16 ), color: withAlpha( P.text, 0.8 ) } );

		}
	} );

}
