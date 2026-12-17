// What a graphics processor has to do: find the pixels inside each triangle, keep the nearest, and work out each one's colour.
import { Figure, Handle, drawHandle, label, labelSize, line, palette, shade, withAlpha } from 'naz.js/explain';
import { areas, narrow, panes, wide } from '../panes.js';

// --- a small renderer of our own, so that its steps can be shown ---------------------------

/** Triangles of a ring and a ball that pass through each other, with the normal of every corner. */
function shapes() {

	const pos = [], nrm = [], kind = [], add = ( p, n, k ) => {

		pos.push( ...p );
		nrm.push( ...n );
		kind.push( k );

	};

	const R = 0.62, r = 0.2, U = 40, V = 18;
	const ring = ( u, v ) => [[ ( R + r * Math.cos( v ) ) * Math.cos( u ), ( R + r * Math.cos( v ) ) * Math.sin( u ), r * Math.sin( v ) ], [ Math.cos( v ) * Math.cos( u ), Math.cos( v ) * Math.sin( u ), Math.sin( v ) ]];
	const ball = ( u, v ) => {

		const n = [ Math.sin( v ) * Math.cos( u ), Math.sin( v ) * Math.sin( u ), Math.cos( v ) ];
		return [[ 0.5 * n[ 0 ] + 0.35, 0.5 * n[ 1 ], 0.5 * n[ 2 ] ], n ];

	};

	for ( const [ fn, nu, nv, vmax, k ] of [[ ring, U, V, Math.PI * 2, 0 ], [ ball, 32, 16, Math.PI, 1 ]] ) for ( let i = 0; i < nu; i ++ ) for ( let j = 0; j < nv; j ++ ) {

		const u0 = i / nu * Math.PI * 2, u1 = ( i + 1 ) / nu * Math.PI * 2, v0 = j / nv * vmax, v1 = ( j + 1 ) / nv * vmax;
		const a = fn( u0, v0 ), b = fn( u1, v0 ), c = fn( u1, v1 ), d = fn( u0, v1 );
		for ( const [ p, q, s ] of [[ a, b, c ], [ a, c, d ]] ) {

			add( p[ 0 ], p[ 1 ], k );
			add( q[ 0 ], q[ 1 ], k );
			add( s[ 0 ], s[ 1 ], k );

		}

	}

	return { pos: new Float32Array( pos ), nrm: new Float32Array( nrm ), kind: new Uint8Array( kind ), count: pos.length / 9 };

}

const SHAPES = shapes();

/** Pixels, depths and colours of a picture drawn by testing each pixel against each triangle. */
class Canvas {

	constructor( w, h ) {

		this.w = w;
		this.h = h;
		this.depth = new Float32Array( w * h );
		this.rgb = new Float32Array( w * h * 3 );
		this.screen = new Float32Array( SHAPES.pos.length );
		this.turned = new Float32Array( SHAPES.nrm.length );
		this.image = null;
		this.tests = 0;
		this.written = 0;

	}

	/**
	 * Draws the first `limit` triangles.
	 *
	 * @param {number} angle - How far the shapes are turned.
	 * @param {number} limit
	 * @param {Array<number>} light - Direction towards the light, of length one.
	 * @param {number} style - 0 one flat colour, 1 lit by how it faces the light, 2 with a shine as well.
	 */
	draw( angle, limit, light, style ) {

		const { w, h, depth, rgb, screen, turned } = this, { pos, nrm, kind } = SHAPES, c = Math.cos( angle ), s = Math.sin( angle ), tilt = 0.55, ct = Math.cos( tilt ), st = Math.sin( tilt ), scale = Math.min( w, h ) * 0.52;
		depth.fill( Infinity );
		rgb.fill( 1 );
		for ( let i = 0; i < pos.length; i += 3 ) {

			// turn about the upright axis, then tip towards the viewer
			for ( const [ from, to, shift ] of [[ pos, screen, true ], [ nrm, turned, false ]] ) {

				const x = from[ i ] * c - from[ i + 1 ] * s, y = from[ i ] * s + from[ i + 1 ] * c, z = from[ i + 2 ];
				const yy = y * ct - z * st, zz = y * st + z * ct;
				to[ i ] = shift ? w / 2 + x * scale : x;
				to[ i + 1 ] = shift ? h / 2 - zz * scale : zz;
				to[ i + 2 ] = shift ? yy : yy;

			}

		}

		this.tests = this.written = 0;
		const count = Math.min( limit, SHAPES.count );
		for ( let t = 0; t < count; t ++ ) {

			const o = t * 9, ax = screen[ o ], ay = screen[ o + 1 ], bx = screen[ o + 3 ], by = screen[ o + 4 ], cx = screen[ o + 6 ], cy = screen[ o + 7 ];
			const area = ( bx - ax ) * ( cy - ay ) - ( by - ay ) * ( cx - ax );
			if ( Math.abs( area ) < 1e-9 ) continue;
			const x0 = Math.max( 0, Math.floor( Math.min( ax, bx, cx ) ) ), x1 = Math.min( w - 1, Math.ceil( Math.max( ax, bx, cx ) ) ), y0 = Math.max( 0, Math.floor( Math.min( ay, by, cy ) ) ), y1 = Math.min( h - 1, Math.ceil( Math.max( ay, by, cy ) ) );
			const base = kind[ t * 3 ] === 0 ? [ 0.29, 0.56, 0.84 ] : [ 0.91, 0.45, 0.23 ];
			for ( let y = y0; y <= y1; y ++ ) for ( let x = x0; x <= x1; x ++ ) {

				const px = x + 0.5, py = y + 0.5;
				let wa = ( bx - px ) * ( cy - py ) - ( by - py ) * ( cx - px ), wb = ( cx - px ) * ( ay - py ) - ( cy - py ) * ( ax - px ), wc = ( ax - px ) * ( by - py ) - ( ay - py ) * ( bx - px );
				this.tests ++;
				if ( area < 0 ) {

					wa = - wa;
					wb = - wb;
					wc = - wc;

				}

				if ( wa < 0 || wb < 0 || wc < 0 ) continue;
				const k = Math.abs( area ), A = wa / k, B = wb / k, C = wc / k, z = A * screen[ o + 2 ] + B * screen[ o + 5 ] + C * screen[ o + 8 ], p = y * w + x;
				if ( z >= depth[ p ] ) continue;
				depth[ p ] = z;
				this.written ++;
				let nx = A * turned[ o ] + B * turned[ o + 3 ] + C * turned[ o + 6 ], ny = A * turned[ o + 1 ] + B * turned[ o + 4 ] + C * turned[ o + 7 ], nz = A * turned[ o + 2 ] + B * turned[ o + 5 ] + C * turned[ o + 8 ];
				const l = Math.hypot( nx, ny, nz ) || 1;
				nx /= l;
				ny /= l;
				nz /= l;
				// the viewer looks along the depth, which grows away from them
				let k1 = 1, shine = 0;
				if ( style > 0 ) {

					const d = Math.max( 0, nx * light[ 0 ] + ny * light[ 1 ] - nz * light[ 2 ] );
					k1 = 0.18 + 0.82 * d;
					if ( style > 1 ) {

						// the shine is brightest where the surface turns the light straight towards the eye
						const hx = light[ 0 ], hy = light[ 1 ], hz = - light[ 2 ] - 1, hl = Math.hypot( hx, hy, hz );
						shine = Math.pow( Math.max( 0, ( nx * hx + ny * hy + nz * hz ) / hl ), 40 );

					}

				}

				for ( let ch = 0; ch < 3; ch ++ ) rgb[ p * 3 + ch ] = Math.min( 1, base[ ch ] * k1 + shine );

			}

		}

	}

	/** Puts the picture, or its depths, on a figure as square pixels. */
	paint( ctx, x, y, size, showDepth ) {

		const { w, h, depth, rgb } = this;
		if ( this.image === null ) {

			this.board = document.createElement( 'canvas' );
			this.board.width = w;
			this.board.height = h;
			this.pen = this.board.getContext( '2d' );
			this.image = this.pen.createImageData( w, h );

		}

		const data = this.image.data;
		for ( let p = 0; p < w * h; p ++ ) {

			const z = depth[ p ];
			for ( let ch = 0; ch < 3; ch ++ ) data[ p * 4 + ch ] = showDepth ? ( z === Infinity ? 255 : Math.round( 40 + 175 * ( z + 0.9 ) / 1.8 ) ) : Math.round( 255 * Math.pow( rgb[ p * 3 + ch ], 1 / 1.08 ) );
			data[ p * 4 + 3 ] = 255;

		}

		this.pen.putImageData( this.image, 0, 0 );
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage( this.board, x, y, w * size, h * size );

	}

}

export const figures = [
	{
		id: 'triangle',
		title: 'Which pixels a triangle covers',
		text: 'Everything a game shows is made of triangles, and the first thing the processor does with each one is to find the pixels it covers, which it does by working out, for the middle of every pixel, on which side of each of the three edges it lies, a sum of two multiplications per edge, so that a pixel inside all three is <span class="naz-c3">covered</span>, and since no pixel needs to know about any other, all of them can be tested at the same time.',
		controls: [],
		build( container ) {

			const P = palette(), COLS = 28, handles = [ new Handle( { x: 0.2, y: 0.16 } ), new Handle( { x: 0.86, y: 0.26 } ), new Handle( { x: 0.4, y: 0.56 } ) ], corner = [ { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 } ];
			const fig = new Figure( container, {
				aspect: wide( 1.6, 1.05 ),
				label: 'A grid of pixels and a triangle whose three corners can be dragged, with the pixels it covers filled in',
				draw( f, ctx ) {

					const size = labelSize( 16 ), cell = f.width / COLS, rows = Math.floor( ( f.height - size * 2.2 ) / cell ), top = f.height - rows * cell;
					for ( let i = 0; i < 3; i ++ ) handles[ i ].px( f, corner[ i ] );
					const [ a, b, c ] = corner, area = ( b.x - a.x ) * ( c.y - a.y ) - ( b.y - a.y ) * ( c.x - a.x );
					let inside = 0;
					for ( let y = 0; y < rows; y ++ ) for ( let x = 0; x < COLS; x ++ ) {

						const px = ( x + 0.5 ) * cell, py = top + ( y + 0.5 ) * cell, sign = area < 0 ? - 1 : 1;
						const ea = sign * ( ( b.x - px ) * ( c.y - py ) - ( b.y - py ) * ( c.x - px ) ), eb = sign * ( ( c.x - px ) * ( a.y - py ) - ( c.y - py ) * ( a.x - px ) ), ec = sign * ( ( a.x - px ) * ( b.y - py ) - ( a.y - py ) * ( b.x - px ) );
						const hit = ea >= 0 && eb >= 0 && ec >= 0;
						if ( hit ) inside ++;
						ctx.fillStyle = hit ? withAlpha( P.c3, 0.75 ) : withAlpha( P.ink, 0.045 );
						ctx.fillRect( x * cell + 0.7, top + y * cell + 0.7, cell - 1.4, cell - 1.4 );
						ctx.fillStyle = hit ? P.paper : withAlpha( P.ink, 0.22 );
						ctx.fillRect( px - 1, py - 1, 2, 2 );

					}

					// the three edges, carried on as far as the grid goes
					for ( let i = 0; i < 3; i ++ ) {

						const p = corner[ i ], q = corner[ ( i + 1 ) % 3 ], dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot( dx, dy ) || 1, reach = f.width * 2;
						line( ctx, p.x - dx / l * reach, p.y - dy / l * reach, p.x + dx / l * reach, p.y + dy / l * reach, withAlpha( P.c1, 0.3 ), 1, [ 5, 5 ] );
						line( ctx, p.x, p.y, q.x, q.y, P.c1, 2.5 );

					}

					for ( const h of handles ) drawHandle( ctx, h, f, P.c1 );
					label( ctx, `${ inside } of ${ COLS * rows } pixels covered, after ${ COLS * rows * 3 } tests of one edge each`, f.width / 2, size, { color: P.text, size, halo: 0 } );

				}
			} );
			for ( const h of handles ) {

				h.limit = ( p, f ) => ( { x: Math.min( 0.98, Math.max( 0.02, p.x ) ), y: Math.min( ( f.height - 6 ) / f.width, Math.max( labelSize( 16 ) * 2.4 / f.width, p.y ) ) } );
				fig.addHandle( h );

			}

			return fig;

		}
	},
	{
		id: 'depth',
		title: 'The nearest one wins',
		text: 'Triangles come in whatever order the program sends them, so a far one may arrive after a near one has already been drawn over the same pixel, and to sort this out the processor keeps a second picture beside the first, one in which every pixel holds the <span class="naz-c2">distance</span> of what has been drawn there so far, and it lets a new triangle change a pixel only where it comes nearer, which is how the ring and the ball here pass through each other cleanly whichever of them is drawn first.',
		controls: [ 'slider', 'segmented' ],
		build( container, countEl, viewEl ) {

			const P = palette(), picture = new Canvas( narrow() ? 110 : 150, narrow() ? 100 : 92 ), light = [ - 0.45, 0.62, 0.64 ];
			const fig = new Figure( container, {
				aspect: wide( 1.55, 1.08 ),
				animated: true,
				label: 'A ring and a ball drawn triangle by triangle, shown either as a picture or as the distances that decide which pixel is kept',
				params: { count: 1, view: 0 },
				draw( f, ctx ) {

					const size = labelSize( 16 ), limit = Math.round( f.params.count * SHAPES.count ), cell = Math.min( f.width / picture.w, ( f.height - size * 2.4 ) / picture.h );
					picture.draw( f.time * 0.4 + 0.6, limit, light, 1 );
					picture.paint( ctx, ( f.width - cell * picture.w ) / 2, size * 2.2 + ( f.height - size * 2.4 - cell * picture.h ) / 2, cell, f.params.view === 1 );
					label( ctx, `${ limit.toLocaleString( 'en' ) } of ${ SHAPES.count.toLocaleString( 'en' ) } triangles, ${ picture.tests.toLocaleString( 'en' ) } tests, ${ picture.written.toLocaleString( 'en' ) } pixels written`, f.width / 2, f.height - size * 0.9, { color: P.text, size: size * 0.92, halo: 0 } );
					if ( f.params.view === 1 ) label( ctx, 'darker is nearer', f.width / 2, size * 2.1, { color: shade( P.c2, 0.8 ), size: size * 0.9, align: 'right', halo: 2 } );

				}
			} );
			fig.slider( countEl, 'count', { label: 'How many triangles have been drawn', color: P.c3, format: ( t ) => `${ Math.round( t * 100 ) } percent of the triangles` } );
			fig.segmented( viewEl, 'view', [ 'The picture', 'The distances' ], { label: 'What is shown' } );
			return fig;

		}
	},
	{
		id: 'shading',
		title: 'The colour of every pixel',
		text: 'Once a pixel is known to show a surface, its colour has to be worked out from the way that surface faces the light, which takes the dot product of two directions, three multiplications and two additions, and a highlight takes about forty more, so that a picture of eight million pixels, redrawn sixty times a second, asks for tens of billions of small sums every second, each of them exactly like the next, and that is the work a graphics processor is built for.',
		controls: [ 'segmented' ],
		build( container, styleEl ) {

			const P = palette(), picture = new Canvas( narrow() ? 120 : 170, narrow() ? 100 : 104 ), light = [ 0, 0, 0 ], sun = new Handle( { x: 0.24, y: 0.16 } ), at = { x: 0, y: 0 }, two = areas();
			const OPS = [ 0, 5, 45 ];
			const fig = new Figure( container, {
				aspect: wide( 1.5, 1.08 ),
				label: 'A ring and a ball lit by a light that can be dragged, drawn in one colour, lit, or lit with a shine',
				params: { style: 2 },
				draw( f, ctx ) {

					const size = labelSize( 16 ), [ a ] = panes( two, f, 1, 1 ), cell = Math.min( a.w / picture.w, ( a.h - size * 2.4 ) / picture.h ), x0 = ( a.w - cell * picture.w ) / 2, y0 = size * 2.2 + ( a.h - size * 2.4 - cell * picture.h ) / 2;
					sun.px( f, at );
					const cx = x0 + cell * picture.w / 2, cy = y0 + cell * picture.h / 2, dx = ( at.x - cx ) / ( cell * picture.w * 0.5 ), dy = - ( at.y - cy ) / ( cell * picture.h * 0.5 ), l = Math.hypot( dx, dy, 0.9 );
					light[ 0 ] = dx / l;
					light[ 1 ] = dy / l;
					light[ 2 ] = 0.9 / l;
					picture.draw( 0.9, SHAPES.count, light, f.params.style );
					picture.paint( ctx, x0, y0, cell, false );
					ctx.globalAlpha = 0.5;
					line( ctx, at.x, at.y, cx, cy, P.c0, 1.5, [ 4, 5 ] );
					ctx.globalAlpha = 1;
					drawHandle( ctx, sun, f, P.c0 );
					const per = OPS[ f.params.style ], total = 3840 * 2160 * 60 * per;
					label( ctx, per === 0 ? 'no sums: every pixel of a shape gets one colour' : `${ per } sums a pixel, ${ ( total / 1e9 ).toFixed( 1 ) } billion a second for a 4K screen at 60 pictures`, f.width / 2, size, { color: P.text, size: size * 0.92, halo: 0 } );

				}
			} );
			fig.addHandle( sun );
			fig.segmented( styleEl, 'style', [ 'One colour', 'Lit', 'With a shine' ], { label: 'How the colour of a pixel is worked out' } );
			return fig;

		}
	}
];
