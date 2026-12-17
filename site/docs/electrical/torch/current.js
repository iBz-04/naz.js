// Charge and current: the free electrons in one of the torch's copper contact strips drifting slowly while the lamp lights
// the moment the current flows, and the push that sets every electron in the loop moving, which goes round the torch in
// nanoseconds while any one electron takes minutes to cross a single strip.
import { Vector3 } from 'naz.js';
import { Figure, Projection, circle, faded, feather, hash, labelSize, line, palette, place, reading, vectorArrow, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { TORCH, TorchModel } from './model.js';
import { ELECTRON } from './battery.js';

/** Free electrons in a cubic metre of copper, the copper strip's cross-section in m², and the speed of light, m/s. */
const DENSITY = 8.5e28, AREA = 1e-6, LIGHT = 299792458;

/** The working current of the torch, A, and the most the slider reaches. */
const WORKING = 0.8, MOST = 1.2;

/** How fast the free electrons drift along the strip, mm/s, for a current in amperes. */
const drift = ( amps ) => amps / ( DENSITY * AREA * ELECTRON ) * 1e3;

const X = ( d ) => d - TORCH.length / 2; // from a distance behind the torch's face, mm, to the model's axis

const SUPER = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/**
 * A number in scientific notation, as `5.0 × 10¹⁸`, made again only when what it shows changes.
 *
 * @param {string} [unit=''] - Written after the number, with a space.
 * @param {number} [digits=1] - Decimal places of the leading number.
 * @return {function(number):string}
 */
function scientific( unit = '', digits = 1 ) {

	let shown = NaN, text = '';
	return ( value ) => {

		if ( ! ( value > 0 ) ) return unit ? `0 ${ unit }` : '0';
		let power = Math.floor( Math.log10( value ) ), lead = Number( ( value / Math.pow( 10, power ) ).toFixed( digits ) );
		if ( lead >= 10 ) {

			lead /= 10;
			power ++;

		}

		const key = lead * 1000 + power;
		if ( key !== shown ) {

			shown = key;
			const exponent = String( power ).split( '' ).map( ( c ) => SUPER[ c ] ).join( '' );
			text = `${ lead.toFixed( digits ) } × 10${ exponent }${ unit ? ' ' + unit : '' }`;

		}

		return text;

	};

}

/**
 * A length of time in the unit that suits it, from picoseconds to minutes, made again only when what it shows changes.
 *
 * @return {function(number):string} Receives seconds.
 */
function duration() {

	const units = [[ 60, 'min', 1 ], [ 1, 's', 1 ], [ 1e-3, 'ms', 1 ], [ 1e-6, 'µs', 1 ], [ 1e-9, 'ns', 2 ], [ 1e-12, 'ps', 0 ]];
	const readers = units.map( ( [ , name, digits ] ) => reading( `{0} ${ name }`, digits ) );
	return ( seconds ) => {

		for ( let i = 0; i < units.length; i ++ ) if ( seconds >= units[ i ][ 0 ] || i === units.length - 1 ) return readers[ i ]( seconds / units[ i ][ 0 ] );
		return '';

	};

}

const _pane = { width: 0, height: 0 }; // stands in for a figure when a camera is framed to part of one
const _at = { x: 0, y: 0, z: 0, visible: false };

/**
 * A torch cut open along its length, framed on one stretch of it inside part of a figure.
 *
 * @param {Object} [view]
 * @param {Array<number>} [view.euler]
 * @param {boolean} [view.upright=false] - The torch stands with its head at the top, for a narrow figure.
 * @return {{torch: TorchModel, s: Object, show: function(Figure, number, number, number, number, number, number, number):void}}
 *     `show( f, x, y, w, h, from, to, high )` renders the stretch from `from` to `to` mm behind the face, `high` mm above
 *     and below the axis, into the rectangle given.
 */
function cutTorch( { euler = [ 0.16, - 0.22, 0 ], upright = false } = {} ) {

	const torch = new TorchModel( { beam: 40 } ), s = stage( { euler, drag: false } ), middle = new Vector3();
	torch.show( { beam: false } );
	torch.cut( true );
	s.root.add( torch.root );
	return {
		torch, s,
		show( f, x, y, w, h, from, to, high ) {

			_pane.width = w;
			_pane.height = h;
			middle.set( X( ( from + to ) / 2 ), 0, 0 );
			s.frame( _pane, upright ? Math.max( ( to - from ) / 2, high * h / w ) : Math.max( high, ( to - from ) / 2 * h / w ), middle );
			torch.update();
			f.renderScene( s.scene, s.camera, x, y, w, h );
			if ( ! upright ) feather( f.ctx, w, h, { left: from > 0 ? w * 0.08 : 0, right: to < TORCH.length ? w * 0.08 : 0, x, y } );

		}
	};

}

// --- figures ---------------------------------------------------------------------------------

export const figures = [
	{
		id: 'charge-drift',
		title: 'Electrons in the strip',
		text: 'Cut a millimetre out of the copper strip that carries the current from the switch towards the lamp and look at its free <span class="naz-c3">electrons</span>, each dot here standing for about 6 × 10¹⁷ of them, and you find that even at the torch\'s working current of about 0.8 amperes, when five billion billion electrons pass any cross-section every second, they drift towards the switch at only about six hundredths of a millimetre a second, shown here in real time, because there are so many of them in so little metal, while the lamp lights the instant the <span class="naz-c2">current</span> is set, the strip\'s cross-section being taken as 1 square millimetre since the torch\'s maker gives no size for it.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), cut = cutTorch(), torch = cut.torch, view = new Projection();
			const COUNT = 150, home = new Float32Array( COUNT * 2 ), phase = new Float32Array( COUNT * 3 );
			for ( let i = 0; i < COUNT; i ++ ) {

				home[ 2 * i ] = hash( i * 3.1 + 0.5 );
				home[ 2 * i + 1 ] = 0.06 + 0.88 * hash( i * 7.3 + 1.7 );
				for ( let k = 0; k < 3; k ++ ) phase[ 3 * i + k ] = hash( i * 11.9 + k * 5.3 ) * 6.283;

			}

			const state = { along: 0 }; // how far the electrons have drifted, in lengths of the window
			const amps = reading( '{0} A', 2 ), speed = reading( '{0} mm/s', 3 ), perSecond = scientific(), crossing = reading( '{0} s', 0 );
			const names = [ 'current', 'electrons through it each second', 'drift speed', 'time to drift 1 mm' ];
			const inset = { x: 0, y: 0, w: 0, h: 0 }, lens = { x: 0, y: 0 };
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : 1.9,
				animated: true,
				fixedStep: 1 / 120,
				label: 'The switch end of a torch cut open, its copper strip magnified to show free electrons drifting slowly while the lamp is lit, with readings of current, electrons per second and drift speed',
				params: { amps: WORKING },
				step( f, h ) {

					state.along = ( state.along + drift( f.params.amps ) * h ) % 1; // the window is one millimetre long

				},
				draw( f, ctx ) {

					const I = f.params.amps, wide = f.width >= 560, size = labelSize( 15 );
					torch.press( I > 0.005 ? 1 : 0 ).light( Math.min( 1, I / WORKING ) );

					// the torch from the lamp to the switch, cut open, on the left or on top
					const tw = wide ? f.width * 0.47 : f.width, th = wide ? f.height - size * 5.2 : f.height * 0.36;
					cut.show( f, 0, 0, tw, th, 12, 100, 31 );
					view.set( _pane, torch.root, cut.s.camera );
					lens.x = view.x( X( 66 ), 0, 0 );
					lens.y = view.y( X( 66 ), 0, 0 );
					place( _pane, torch.root, cut.s.camera, X( 69 ), 0, 0, _at );
					const lensR = Math.max( 9, Math.abs( _at.x - lens.x ) );
					write( ctx, 'copper strip', lens.x, lens.y - size * 3.4, P.c1, size * 0.9 );
					line( ctx, lens.x, lens.y - size * 2.7, lens.x, lens.y - lensR - 2, faded( P.ink, 0.5 ), 1 );
					place( _pane, torch.root, cut.s.camera, X( TORCH.filament ), 6, 0, _at );
					write( ctx, 'lamp', _at.x, _at.y - size * 2.2, P.muted, size * 0.9 );
					place( _pane, torch.root, cut.s.camera, X( TORCH.button ), 23, 0, _at );
					write( ctx, 'switch', _at.x, _at.y - size * 0.8, P.muted, size * 0.9 );

					// the magnified millimetre of strip, cut along its length and through its thickness
					inset.x = wide ? tw + size * 1.6 : size * 1.2;
					inset.w = f.width - inset.x - size * 1.2;
					inset.h = wide ? Math.min( inset.w / 2.5, th * 0.62 ) : inset.w / 2.5;
					inset.w = inset.h * 2.5;
					if ( ! wide ) inset.x = ( f.width - inset.w ) / 2;
					inset.y = wide ? ( th - inset.h ) / 2 + size * 0.6 : th + size * 2.6;
					ctx.save();
					ctx.globalAlpha = 0.5;
					line( ctx, lens.x + ( wide ? 0 : - lensR ), lens.y + ( wide ? - lensR : 0 ), inset.x, inset.y, P.ink, 1 );
					line( ctx, lens.x + ( wide ? 0 : lensR ), lens.y + ( wide ? lensR : 0 ), inset.x + ( wide ? 0 : inset.w ), inset.y + ( wide ? inset.h : 0 ), P.ink, 1 );
					ctx.restore();
					circle( ctx, lens.x, lens.y, lensR, null, P.ink, 1.5 );
					ctx.beginPath();
					ctx.roundRect( inset.x, inset.y, inset.w, inset.h, 6 );
					ctx.fillStyle = withAlpha( P.c1, 0.16 );
					ctx.fill();
					ctx.save();
					ctx.clip();
					for ( let i = 0; i < COUNT; i ++ ) {

						// a slow drift with a restless jiggle laid over it, standing for the electrons' fast random motion
						const t = f.time, a = phase[ 3 * i ], b = phase[ 3 * i + 1 ], c = phase[ 3 * i + 2 ];
						const u = ( home[ 2 * i ] + state.along ) % 1, v = home[ 2 * i + 1 ];
						const jx = 0.006 * Math.sin( 7.1 * t + a ) + 0.004 * Math.sin( 12.7 * t + b ), jy = 0.016 * Math.sin( 8.3 * t + c ) + 0.01 * Math.sin( 13.9 * t + a );
						circle( ctx, inset.x + inset.w * ( u + jx ), inset.y + inset.h * ( v + jy ), 3.1, P.c3 );

					}

					ctx.restore();
					ctx.beginPath();
					ctx.roundRect( inset.x, inset.y, inset.w, inset.h, 6 );
					ctx.lineWidth = 1.5;
					ctx.strokeStyle = shadeOf( P );
					ctx.stroke();
					// the cross-section the electrons are counted through
					const gx = inset.x + inset.w * 0.5;
					line( ctx, gx, inset.y - 6, gx, inset.y + inset.h + 6, faded( P.ink, 0.55 ), 1.5, DASH );
					write( ctx, 'cross-section, 1 mm² assumed', gx, inset.y + inset.h + size * 1.1, P.muted, size * 0.85 );
					write( ctx, '1 mm of strip, cut open', inset.x, inset.y - size * 0.9, P.muted, size * 0.85, 'left' );
					// which way the electrons and the current go
					const ay = inset.y - size * 0.9, ax = inset.x + inset.w;
					if ( I > 0.005 ) {

						vectorArrow( ctx, ax - size * 3.2, ay, ax, ay, P.c3, 2.5 );
						write( ctx, 'electrons', ax - size * 3.6, ay, P.c3, size * 0.85, 'right' );
						vectorArrow( ctx, ax - size * 0.2, inset.y + inset.h + size * 2.4, ax - size * 3.4, inset.y + inset.h + size * 2.4, P.c2, 2.5 );
						write( ctx, 'current', ax - size * 3.8, inset.y + inset.h + size * 2.4, P.c2, size * 0.85, 'right' );

					}

					// the readings across the foot
					const v = drift( I ), cols = wide ? 4 : 2, rowY = wide ? f.height - size * 2.6 : inset.y + inset.h + size * 4.6;
					for ( let i = 0; i < 4; i ++ ) {

						const x = f.width * ( i % cols + 0.5 ) / cols, y = rowY + Math.floor( i / cols ) * size * 3;
						const text = i === 0 ? amps( I ) : i === 1 ? perSecond( I / ELECTRON ) : i === 2 ? speed( v ) : ( v > 0 ? crossing( 1 / v ) : 'never' );
						write( ctx, names[ i ], x, y, P.muted, size * 0.85 );
						write( ctx, text, x, y + size * 1.25, i === 0 ? P.c2 : i === 2 ? P.c3 : P.text, size * 1.1 );

					}

				}
			} );
			fig.slider( sliderEl, 'amps', {
				label: 'Current round the loop',
				map: ( t ) => t * MOST,
				unmap: ( a ) => a / MOST,
				format: ( t ) => `${ ( t * MOST ).toFixed( 2 ) } amperes`,
				color: P.c2
			} );
			return fig;

		}
	},
	{
		id: 'charge-push',
		title: 'The push and the drift',
		text: 'Close the switch and a <span class="naz-c2">push</span> spreads out from the brass disc in both directions along the metal at close to the speed of light, reaching the lamp in a fraction of a nanosecond and going right round the torch\'s loop in under two, so that every free electron in the loop starts moving at almost the same moment, which is why the lamp lights at once even though a single <span class="naz-c3">electron</span> starting at the lamp end of the copper strip, drifting at about six hundredths of a millimetre a second, needs about six and a half minutes to reach the switch, the clock here running on a scale on which each step is a thousand times longer than the last, and the strip\'s cross-section of 1 square millimetre and length of about 23 millimetres both being assumed.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), upright = window.innerWidth < 600, cut = cutTorch( { euler: upright ? [ 0, 0, - Math.PI / 2 ] : [ 0.16, - 0.22, 0 ], upright } ), torch = cut.torch, view = new Projection();
			torch.press( 1 );
			const path = torch.path, n = path.length, along = new Float64Array( n ), xs = new Float32Array( n ), ys = new Float32Array( n );
			for ( let i = 1; i < n; i ++ ) along[ i ] = along[ i - 1 ] + path[ i ].distanceTo( path[ i - 1 ] );
			const loop = along[ n - 1 ], stop = ( name ) => torch.stops.find( ( s ) => s.name === name ).index;
			const disc = ( along[ stop( 'disc' ) ] + along[ stop( 'disc' ) + 1 ] ) / 2, lampAt = along[ stop( 'filament' ) ] + 0.8, toLamp = lampAt - disc;
			const stripFrom = 57.2, stripTo = 80.0, stripLength = stripTo - stripFrom; // the copper strip from the switch to the lamp, mm
			const FROM = - 11.5, SPAN = Math.log10( 600 ) - FROM; // the clock runs from 3 picoseconds to ten minutes on a scale of its logarithm
			const seconds = ( t ) => Math.pow( 10, FROM + SPAN * t );
			const clock = duration(), moved = scientific( 'mm', 1 ), movedPlain = reading( '{0} mm', 2 );
			const ticks = [[ 1e-9, '1 ns' ], [ 1e-6, '1 µs' ], [ 1e-3, '1 ms' ], [ 1, '1 s' ], [ 60, '1 min' ]];
			const state = { hold: 0 };
			const v = drift( WORKING ), marks = [[ toLamp / LIGHT / 1e3, P.c0, 'lamp lit', 'left' ], [ loop / 2 / LIGHT / 1e3, P.c2, 'all round', 'right' ], [ stripLength / v, P.c3, 'strip crossed', 'left' ]];
			const fig = new Figure( container, {
				aspect: upright ? 0.56 : 1.9,
				animated: true,
				fixedStep: 1 / 60,
				label: 'A torch cut open along its length with its current path, the push from the switch spreading round the loop in nanoseconds while one electron in the copper strip drifts for minutes',
				params: { t: 0.42 },
				step( f, h ) {

					if ( f.params.t >= 1 ) {

						state.hold += h;
						if ( state.hold > 2.5 ) {

							state.hold = 0;
							f.set( 't', 0 );

						}

					} else f.set( 't', Math.min( 1, f.params.t + h / 11 ) );
					fig.timeSlider.set( f.params.t, true );

				},
				draw( f, ctx ) {

					const t = f.params.t, time = t > 0 ? seconds( t ) : 0, reach = time * LIGHT * 1e3, size = labelSize( 15 );
					const closed = t > 0, done = reach >= loop / 2, lampOn = closed && reach >= toLamp;
					torch.press( closed ? 1 : 0 ).light( lampOn ? 1 : 0 );
					const foot = size * ( upright ? 8.4 : 7.4 );
					const pw = f.width, ph = f.height - foot;
					if ( upright ) cut.show( f, 0, 0, pw, ph, - 4, 258, 30 );
					else cut.show( f, 0, 0, pw, ph, 0, 256, 32 );
					view.set( _pane, torch.root, cut.s.camera );
					for ( let i = 0; i < n; i ++ ) {

						xs[ i ] = view.x( path[ i ].x, path[ i ].y, path[ i ].z );
						ys[ i ] = view.y( path[ i ].x, path[ i ].y, path[ i ].z );

					}

					// the whole path, faint, and over it the stretch the push has reached from the disc both ways round
					trail( ctx, xs, ys, along, 0, loop, faded( P.ink, 0.3 ), 1.5 );
					if ( closed ) {

						const width = 3.5;
						trail( ctx, xs, ys, along, Math.max( 0, disc - reach ), Math.min( loop, disc + reach ), P.c2, width );
						if ( disc - reach < 0 ) trail( ctx, xs, ys, along, loop + disc - reach, loop, P.c2, width );
						if ( ! done ) {

							for ( let k = - 1; k <= 1; k += 2 ) {

								const s = disc + k * reach, at = ( s % loop + loop ) % loop;
								pointAt( xs, ys, along, at, _at );
								circle( ctx, _at.x, _at.y, 5, P.paper, P.c2, 2.5 );

							}

						}

					}

					// the electron that starts at the lamp end of the strip
					const gone = closed ? Math.min( stripLength, v * time ) : 0;
					place( _pane, torch.root, cut.s.camera, X( stripFrom + gone ), 0, 0, _at );
					circle( ctx, _at.x, _at.y, 4.5, P.c3, P.paper, 1.5 );
					const ex = _at.x, ey = _at.y;
					place( _pane, torch.root, cut.s.camera, X( stripFrom ), - TORCH.head - 4, 0, _at );
					const value = gone < 0.01 ? moved( gone ) : movedPlain( gone );
					if ( upright ) {

						const lx = size * 0.5;
						line( ctx, ex, ey, lx + size * 5.4, ey, faded( P.c3, 0.6 ), 1 );
						write( ctx, 'one electron', lx, ey - size * 2.3, P.c3, size * 0.85, 'left' );
						write( ctx, 'has moved', lx, ey - size * 1.2, P.c3, size * 0.85, 'left' );
						write( ctx, value, lx, ey + size * 0.9, P.c3, size * 0.9, 'left' );

					} else {

						line( ctx, ex, ey, ex, _at.y - size * 0.1, faded( P.c3, 0.6 ), 1 );
						write( ctx, 'one electron has moved', ex, _at.y + size * 0.6, P.c3, size * 0.9 );
						write( ctx, value, ex, _at.y + size * 1.9, P.c3, size );

					}

					place( _pane, torch.root, cut.s.camera, X( TORCH.button ), 25, 0, _at );
					write( ctx, closed ? 'switch closed' : 'switch open', _at.x + ( upright ? size * 1.2 : 0 ), _at.y - ( upright ? 0 : size * 0.6 ), P.muted, size * 0.85, upright ? 'left' : 'center' );

					// the clock: a scale of time whose every step is a thousand times the one before
					const bx = size * 2, bw = f.width - size * 4 - ( upright ? 0 : 40 ), by = f.height - size * ( upright ? 4.4 : 2.4 );
					line( ctx, bx, by, bx + bw, by, faded( P.ink, 0.5 ), 1.5 );
					for ( let k = 0; k < ticks.length; k ++ ) {

						const name = ticks[ k ][ 1 ], x = bx + bw * ( Math.log10( ticks[ k ][ 0 ] ) - FROM ) / SPAN;
						line( ctx, x, by - 4, x, by + 4, faded( P.ink, 0.5 ), 1.5 );
						write( ctx, name, x, by + size * 1.05, P.muted, size * 0.8 );

					}

					// when the push reached the lamp and went all the way round, and how long the electron takes to cross the strip
					for ( let i = 0; i < marks.length; i ++ ) {

						const m = marks[ i ], color = m[ 1 ], name = m[ 2 ], align = m[ 3 ], x = bx + bw * ( Math.log10( m[ 0 ] ) - FROM ) / SPAN;
						circle( ctx, x, by, 3.5, color );
						write( ctx, name, x + ( align === 'left' ? - 3 : 3 ), by - size * 0.95, color, size * 0.8, align === 'left' ? 'right' : 'left' );

					}

					const hx = bx + bw * t;
					circle( ctx, hx, by, 6, P.paper, P.ink, 2 );
					write( ctx, closed ? clock( time ) : 'switch open', Math.min( bx + bw - size * 2, Math.max( bx + size * 2, hx ) ), by - size * 2.3, P.text, size );

				}
			} );
			fig.timeSlider = fig.slider( sliderEl, 't', {
				label: 'Time since the switch closed',
				format: ( t ) => t > 0 ? clock( seconds( t ) ) : 'switch open',
				color: P.c2
			} );
			return fig;

		}
	}
];

const DASH = [ 4, 4 ];

/** The outline colour of the magnified strip. */
const shadeOf = ( P ) => withAlpha( P.c1, 0.7 );

/**
 * Where a distance along a path lands on the figure.
 *
 * @param {Float32Array} xs - The path's points on the figure.
 * @param {Float32Array} ys
 * @param {Float64Array} along - Distance along the path to each point.
 * @param {number} s
 * @param {{x: number, y: number}} out
 */
function pointAt( xs, ys, along, s, out ) {

	const n = along.length;
	let i = 1;
	while ( i < n - 1 && along[ i ] < s ) i ++;
	const u = Math.max( 0, Math.min( 1, ( s - along[ i - 1 ] ) / ( along[ i ] - along[ i - 1 ] || 1 ) ) );
	out.x = xs[ i - 1 ] + ( xs[ i ] - xs[ i - 1 ] ) * u;
	out.y = ys[ i - 1 ] + ( ys[ i ] - ys[ i - 1 ] ) * u;

}

/**
 * The stretch of a path between two distances along it, as a line.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Float32Array} xs
 * @param {Float32Array} ys
 * @param {Float64Array} along
 * @param {number} from
 * @param {number} to
 * @param {string} color
 * @param {number} width
 */
function trail( ctx, xs, ys, along, from, to, color, width ) {

	if ( to <= from ) return;
	const n = along.length;
	ctx.beginPath();
	pointAt( xs, ys, along, from, _at );
	ctx.moveTo( _at.x, _at.y );
	for ( let i = 0; i < n; i ++ ) if ( along[ i ] > from && along[ i ] < to ) ctx.lineTo( xs[ i ], ys[ i ] );
	pointAt( xs, ys, along, to, _at );
	ctx.lineTo( _at.x, _at.y );
	ctx.lineJoin = ctx.lineCap = 'round';
	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.stroke();

}

