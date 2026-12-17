// Voltage: the torch's loop drawn as a landscape of electric potential, solved as a circuit, that climbs across each cell,
// falls down the lamp's filament and stays all but level along the copper strips and the aluminium barrel.
import { Figure, circle, faded, labelSize, line, mix, palette, reading, smoothstep, tablet, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { emf, resistance } from './battery.js';

/** Resistivities at 20 °C, Ω m: copper, and pure aluminium, since the barrel's alloy is not published. */
const COPPER = 1.68e-8, ALUMINIUM = 2.65e-8;

/**
 * The loop's parts and their resistance. The copper strips are taken as 1 mm² in section (assumed) and as long as they are
 * in the torch's model; the barrel carries the current from the lamp holder to the tail cap, 178 mm, through a wall whose
 * 35 mm bore is assumed; the hot lamp is taken as 3 Ω, the sheet's assumed working value for the torch's own lamp; and
 * each fresh cell is its maker's 1.6 V behind 0.14 Ω. Springs and contacts are left out, since nothing about them is published.
 */
export const LOOP = ( () => {

	const strip = 1e-6, wall = Math.PI * ( 19.835 ** 2 - 17.5 ** 2 ) * 1e-6;
	return {
		cell: emf( 0 ), inside: resistance( 0 ),
		stripRear: COPPER * 0.013 / strip, stripFront: COPPER * 0.023 / strip,
		barrel: ALUMINIUM * 0.178 / wall, barrelArea: wall,
		lamp: 3
	};

} )();

// --- the circuit ------------------------------------------------------------------------------------

/**
 * The torch as a circuit, with a node wherever the drawing needs a height. Node 0 is the rear cell's negative end, on the
 * tail spring.
 *
 * @return {{c: Circuit, nodes: Object<string, number>, lamp: number, solve: function(number):void}} `solve( cells )` sets one or two cells
 *     working, the second being bridged by a plain conductor when there is one, lets the lamp's resistance follow its voltage
 *     and steps the circuit to its steady state.
 */
function torchCircuit() {

	const c = new Circuit( { nodes: 12, elements: 12 } ), N = { ground: 0 };
	for ( const name of [ 'rearInside', 'between', 'frontInside', 'positive', 'disc', 'afterDisc', 'centre', 'holder' ] ) N[ name ] = c.node();
	const rearCell = c.voltageSource( N.rearInside, 0, LOOP.cell ), rearInside = c.resistor( N.rearInside, N.between, LOOP.inside );
	c.voltageSource( N.frontInside, N.between, LOOP.cell );
	c.resistor( N.frontInside, N.positive, LOOP.inside );
	c.resistor( N.positive, N.disc, LOOP.stripRear );
	c.switch( N.disc, N.afterDisc, true, { on: 1e-7 } ); // the brass disc's contacts, taken as perfect
	c.resistor( N.afterDisc, N.centre, LOOP.stripFront );
	const lamp = c.resistor( N.centre, N.holder, LOOP.lamp );
	c.resistor( N.holder, 0, LOOP.barrel );
	let lampTwo = 0;

	function settle() {

		c.reset();
		c.step( 1e-3 );

	}

	// the lamp's hot resistance with both cells, so that one cell can scale it by the lamp's own law
	settle();
	lampTwo = c.voltage[ N.centre ] - c.voltage[ N.holder ];

	return {
		c, nodes: N, lamp,
		solve( cells ) {

			c.setValue( rearCell, cells === 2 ? LOOP.cell : 0 );
			c.setValue( rearInside, cells === 2 ? LOOP.inside : 1e-9 );
			// near its working point a filament's resistance goes as its voltage to the power 0.4; a few rounds find where it settles
			let R = LOOP.lamp;
			for ( let i = 0; i < 8; i ++ ) {

				c.setValue( lamp, R );
				settle();
				R = LOOP.lamp * Math.pow( Math.max( 1e-3, c.voltage[ N.centre ] - c.voltage[ N.holder ] ) / lampTwo, 0.4 );

			}

		}
	};

}

// --- the drawing ----------------------------------------------------------------------------------------

const A = 1, B = 0.56, RISE = 0.3; // half the loop's length and depth, and the height of a volt, in the drawing's units
const PITCH = 0.62; // how far the view looks down, radians

/**
 * The parts round the loop in the direction of the current inside the cells, from the tail spring: [ name, length in the
 * drawing, kind, node names ]. A cell rises by its voltage and falls a little across its own resistance, a conductor falls
 * evenly from end to end, and a part with no published resistance stays level.
 */
const PARTS = [
	[ 'rear cell', 0.56, 'cell', [ 'ground', 'rearInside', 'between' ]],
	[ 'front cell', 0.56, 'cell', [ 'between', 'frontInside', 'positive' ]],
	[ 'copper strip', 0.45, 'even', [ 'positive', 'disc' ]],
	[ 'brass disc', 0.2, 'even', [ 'disc', 'afterDisc' ]],
	[ 'copper strip', 0.75, 'even', [ 'afterDisc', 'centre' ]],
	[ 'spring and plunger', 0.6, 'level', [ 'centre' ]],
	[ 'lamp filament', 1.12, 'even', [ 'centre', 'holder' ]],
	[ 'lamp holder', 0.25, 'level', [ 'holder' ]],
	[ 'aluminium barrel', 1.45, 'even', [ 'holder', 'ground' ]],
	[ 'tail spring', 0.3, 'level', [ 'ground' ]]
];

/** The four sides of the loop's rectangle, from the corner at the tail spring: start x, z, and direction. */
const SIDES = [[ - A, B, 0, - 1 ], [ - A, - B, 1, 0 ], [ A, - B, 0, 1 ], [ A, B, - 1, 0 ]];

/** Each side's floor length. */
const SIDE_LENGTH = [ 2 * B, 2 * A, 2 * B, 2 * A ];

/**
 * Samples along the loop: where each lies on the floor, which part and side it is on, and how far along its part.
 *
 * @param {number} count
 * @return {{x: Float32Array, z: Float32Array, part: Uint8Array, side: Uint8Array, u: Float32Array, first: Int32Array}} `first`
 *     is the first sample of each side, with one more entry at the end.
 */
function sampleLoop( count ) {

	const total = SIDE_LENGTH.reduce( ( a, b ) => a + b, 0 ), x = new Float32Array( count + 4 ), z = new Float32Array( count + 4 );
	const part = new Uint8Array( count + 4 ), side = new Uint8Array( count + 4 ), u = new Float32Array( count + 4 ), first = new Int32Array( 5 );
	const ends = [];
	let run = 0;
	for ( const p of PARTS ) ends.push( run += p[ 1 ] );
	let k = 0, start = 0;
	for ( let s = 0; s < 4; s ++ ) {

		// each side has its own samples, both its corners included, so that the walls meet
		first[ s ] = k;
		const m = Math.round( count * SIDE_LENGTH[ s ] / total );
		for ( let i = 0; i <= m; i ++ ) {

			const along = start + SIDE_LENGTH[ s ] * i / m, d = SIDE_LENGTH[ s ] * i / m, inside = along + ( i === m ? - 1e-6 : 1e-6 );
			let p = 0;
			while ( p < PARTS.length - 1 && inside > ends[ p ] ) p ++;
			x[ k ] = SIDES[ s ][ 0 ] + SIDES[ s ][ 2 ] * d;
			z[ k ] = SIDES[ s ][ 1 ] + SIDES[ s ][ 3 ] * d;
			part[ k ] = p;
			side[ k ] = s;
			u[ k ] = Math.min( 1, Math.max( 0, ( along - ( p > 0 ? ends[ p - 1 ] : 0 ) ) / PARTS[ p ][ 1 ] ) );
			k ++;

		}

		start += SIDE_LENGTH[ s ];

	}

	first[ 4 ] = k;
	return { x, z, part, side, u, first, count: k };

}

/**
 * The voltage at a point of a part, from the voltages of its nodes.
 *
 * @param {Array} p - An entry of `PARTS`.
 * @param {Float64Array} volts - By node.
 * @param {Object<string, number>} N - Node numbers by name.
 * @param {number} u - How far along the part, 0 to 1.
 * @return {number} V.
 */
function voltageAt( p, volts, N, u ) {

	const n = p[ 3 ];
	if ( p[ 2 ] === 'level' ) return volts[ N[ n[ 0 ] ] ];
	if ( p[ 2 ] === 'even' ) return volts[ N[ n[ 0 ] ] ] + ( volts[ N[ n[ 1 ] ] ] - volts[ N[ n[ 0 ] ] ] ) * u;
	// a cell: level at its negative end, a steep climb where its chemistry pushes, then a gentle fall across its resistance
	const low = volts[ N[ n[ 0 ] ] ], top = volts[ N[ n[ 1 ] ] ], high = volts[ N[ n[ 2 ] ] ];
	if ( u < 0.5 ) return low + ( top - low ) * smoothstep( 0.36, 0.5, u );
	return top + ( high - top ) * ( u - 0.5 ) / 0.5;

}

/**
 * A voltage in the unit that suits its size, made again only when what it shows changes.
 *
 * @return {function(number):string}
 */
function volts() {

	let key = NaN, text = '';
	return ( v ) => {

		const a = Math.abs( v ), unit = a >= 0.0995 ? 0 : a >= 0.000995 ? 1 : 2, scale = [ 1, 1e3, 1e6 ][ unit ], digits = [ 3, 1, 0 ][ unit ];
		const shown = Math.round( v * scale * Math.pow( 10, digits ) ) * 10 + unit;
		if ( shown !== key ) {

			key = shown;
			text = `${ ( v * scale ).toFixed( digits ) } ${ [ 'V', 'mV', 'µV' ][ unit ] }`;

		}

		return text;

	};

}

// --- figures ---------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'volt-landscape',
		title: 'The loop as a landscape',
		text: 'Draw the loop flat and raise it at every point by its <span class="naz-c3">voltage</span>, the energy each coulomb carries there counted from the tail spring, and the torch becomes a landscape in which every <span class="naz-c0">cell</span> lifts the charge by its 1.6 volts less a little lost inside it, the copper strips and the aluminium barrel are all but level because their resistance is tiny, and the whole height is spent going down the <span class="naz-c1">lamp\'s filament</span>, so that taking a cell away halves the climb and the lamp gets about half the voltage, the heights being the node voltages of a circuit solved with the hot lamp taken as 3 ohms and the strips\' cross-section and the barrel\'s bore assumed, and the springs and contacts left out because nothing about them is published, while pointing at any part of the loop, or tapping it, reads the voltage there and dragging turns it.',
		controls: [ 'segmented' ],
		build( container, cellsEl ) {

			const P = palette(), torch = torchCircuit(), N = torch.nodes, nodeCount = Object.keys( N ).length;
			const target = new Float64Array( nodeCount + 1 ), shown = new Float64Array( nodeCount + 1 ), from = new Float64Array( nodeCount + 1 );
			const loop = sampleLoop( 360 ), n = loop.count;
			const sx = new Float32Array( n ), sy = new Float32Array( n ), ty = new Float32Array( n ), height = new Float32Array( n );
			const order = [ 0, 1, 2, 3 ], depth = new Float32Array( 4 ), byDepth = ( a, b ) => depth[ a ] - depth[ b ];
			const fills = { cell: [], lamp: [], metal: [] }; // each kind of part in eight shades, from facing the reader to edge on
			for ( let i = 0; i < 8; i ++ ) {

				const k = 0.22 + 0.1 * i / 7;
				fills.cell.push( mix( P.paper, P.c0, k + 0.1 ) );
				fills.lamp.push( mix( P.paper, P.c1, k ) );
				fills.metal.push( mix( P.paper, '#9AA0A6', k ) );

			}

			const kindOf = PARTS.map( ( p ) => p[ 2 ] === 'cell' ? 'cell' : p[ 0 ] === 'lamp filament' ? 'lamp' : 'metal' );
			const cellText = mix( P.c0, '#000000', 0.25 ), read = volts(), ampsText = reading( '{0} A', 3 ), lampText = volts(), barrelText = volts();
			const items = [[ 'current', '' ], [ 'across the lamp', '' ], [ 'fall along the barrel', '' ]];
			const state = { yaw: - 0.5, blend: 1, drag: null, x0: 0, moved: 0, hoverX: - 1, hoverY: - 1, probe: 300 };
			const view = { cx: 0, cy: 0, s: 1, c: 1, sn: 0 }, probe = { value: '', part: - 1, text: '' };

			function solve( cells ) {

				torch.solve( cells );
				from.set( shown );
				for ( const name in N ) target[ N[ name ] ] = torch.c.voltage[ N[ name ] ];
				state.blend = 0;

			}

			solve( 2 );
			shown.set( target );
			state.blend = 1;

			/** The figure's pixels of a point on the floor at a height, in `out`. */
			const pixel = ( x, y, z, out, i ) => {

				const xr = x * view.c + z * view.sn, zr = - x * view.sn + z * view.c;
				out[ 0 ][ i ] = view.cx + view.s * xr;
				out[ 1 ][ i ] = view.cy - view.s * ( y * Math.cos( PITCH ) - zr * Math.sin( PITCH ) );

			};

			const floorXY = [ sx, sy ], topXY = [ sx, ty ], corner = [ new Float32Array( 1 ), new Float32Array( 1 ) ];

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.82 : 1.6,
				simulated: true,
				settled: () => state.blend >= 1,
				label: 'The torch\'s loop drawn as a landscape whose height is the voltage at each point, rising across the cells and falling down the lamp, with a reading of the voltage wherever it is pointed at',
				params: { cells: 1 },
				onParam( f, key, value ) {

					if ( key === 'cells' ) solve( value + 1 );

				},
				pointer( f, type, x, y ) {

					if ( type === 'down' ) {

						state.drag = state.yaw;
						state.x0 = x;
						state.moved = 0;

					} else if ( type === 'move' && state.drag !== null ) {

						state.moved = Math.max( state.moved, Math.abs( x - state.x0 ) );
						state.yaw = state.drag + ( x - state.x0 ) * 0.008;

					} else if ( type === 'up' ) {

						if ( state.moved < 5 ) {

							state.hoverX = x;
							state.hoverY = y;

						}

						state.drag = null;

					}

				},
				update( f, dt ) {

					state.blend = Math.min( 1, state.blend + dt / 0.6 );

				},
				draw( f, ctx ) {

					const size = labelSize( 15 ), wide = f.width >= 560, foot = size * ( wide ? 3.4 : 6.2 );
					const k = smoothstep( 0, 1, state.blend );
					for ( let i = 0; i <= nodeCount; i ++ ) shown[ i ] = from[ i ] + ( target[ i ] - from[ i ] ) * k;

					// a turntable view whose scale is set by the loop's widest reach, so that it keeps its size as it turns
					const reach = Math.hypot( 1.22 * A, 1.45 * B ), top = 3.3 * RISE, room = f.height - foot - size * 1.5;
					view.s = Math.min( ( f.width / 2 - size * 2.6 ) / reach, room / ( 2 * reach * Math.sin( PITCH ) + top * Math.cos( PITCH ) ) );
					view.cx = f.width / 2;
					view.cy = size * 1.2 + room / 2 + view.s * ( top * Math.cos( PITCH ) - 0 ) / 2;
					view.c = Math.cos( state.yaw );
					view.sn = Math.sin( state.yaw );

					// the floor, faintly, with a square of grid
					ctx.beginPath();
					for ( let i = 0; i < 4; i ++ ) {

						const a = SIDES[ i ];
						pixel( a[ 0 ] * 1.22, 0, a[ 1 ] * 1.45, corner, 0 );
						i === 0 ? ctx.moveTo( corner[ 0 ][ 0 ], corner[ 1 ][ 0 ] ) : ctx.lineTo( corner[ 0 ][ 0 ], corner[ 1 ][ 0 ] );

					}

					ctx.closePath();
					ctx.fillStyle = faded( P.ink, 0.035 );
					ctx.fill();

					// every sample on the floor and at its height
					for ( let i = 0; i < n; i ++ ) {

						height[ i ] = voltageAt( PARTS[ loop.part[ i ] ], shown, N, loop.u[ i ] );
						pixel( loop.x[ i ], 0, loop.z[ i ], floorXY, i );
						pixel( loop.x[ i ], height[ i ] * RISE, loop.z[ i ], topXY, i );

					}

					ctx.beginPath();
					for ( let i = 0; i < n; i ++ ) i === 0 ? ctx.moveTo( sx[ i ], sy[ i ] ) : ctx.lineTo( sx[ i ], sy[ i ] );
					ctx.lineWidth = 1.5;
					ctx.strokeStyle = faded( P.ink, 0.45 );
					ctx.stroke();

					// a ruler of volts standing at the floor's corner nearest the tail spring
					pixel( - A * 1.22, 0, B * 1.45, corner, 0 );
					const rx = corner[ 0 ][ 0 ], ry = corner[ 1 ][ 0 ], perVolt = view.s * RISE * Math.cos( PITCH );
					line( ctx, rx, ry, rx, ry - perVolt * 3.2, faded( P.ink, 0.5 ), 1.5 );
					for ( let v = 0; v <= 3; v ++ ) {

						line( ctx, rx - 4, ry - perVolt * v, rx + 4, ry - perVolt * v, faded( P.ink, 0.5 ), 1.5 );
						const left = rx > size * 3;
						write( ctx, RULER[ v ], rx + ( left ? - 8 : 8 ), ry - perVolt * v, P.muted, size * 0.8, left ? 'right' : 'left' );

					}

					// the walls, the farthest side first
					for ( let s = 0; s < 4; s ++ ) {

						const mx = SIDES[ s ][ 0 ] + SIDES[ s ][ 2 ] * SIDE_LENGTH[ s ] / 2, mz = SIDES[ s ][ 1 ] + SIDES[ s ][ 3 ] * SIDE_LENGTH[ s ] / 2;
						depth[ s ] = - mx * view.sn + mz * view.c;

					}

					order.sort( byDepth );
					for ( let o = 0; o < 4; o ++ ) {

						const s = order[ o ];

						// how squarely the side faces the reader picks its shade
						const shade = Math.round( 7 * ( 1 - Math.abs( SIDES[ s ][ 2 ] * view.c - SIDES[ s ][ 3 ] * view.sn ) ) );
						for ( let i = loop.first[ s ]; i < loop.first[ s + 1 ] - 1; i ++ ) {

							ctx.beginPath();
							ctx.moveTo( sx[ i ], sy[ i ] );
							ctx.lineTo( sx[ i + 1 ], sy[ i + 1 ] );
							ctx.lineTo( sx[ i + 1 ], ty[ i + 1 ] );
							ctx.lineTo( sx[ i ], ty[ i ] );
							ctx.closePath();
							ctx.fillStyle = fills[ kindOf[ loop.part[ i + 1 ] ] ][ Math.min( 7, Math.max( 0, shade ) ) ];
							ctx.fill();
							ctx.lineWidth = 0.6;
							ctx.strokeStyle = ctx.fillStyle;
							ctx.stroke();

						}

						// where one part meets the next, a faint upright
						for ( let i = loop.first[ s ] + 1; i < loop.first[ s + 1 ]; i ++ ) if ( loop.part[ i ] !== loop.part[ i - 1 ] ) line( ctx, sx[ i ], sy[ i ], sx[ i ], ty[ i ], faded( P.ink, 0.25 ), 1 );
						line( ctx, sx[ loop.first[ s ] ], sy[ loop.first[ s ] ], sx[ loop.first[ s ] ], ty[ loop.first[ s ] ], faded( P.ink, 0.3 ), 1 );
						ctx.beginPath();
						for ( let i = loop.first[ s ]; i < loop.first[ s + 1 ]; i ++ ) i === loop.first[ s ] ? ctx.moveTo( sx[ i ], ty[ i ] ) : ctx.lineTo( sx[ i ], ty[ i ] );
						ctx.lineWidth = 3;
						ctx.strokeStyle = P.c3;
						ctx.stroke();

					}

					// the parts named above their walls, the level ones on the floor in front of them
					for ( let q = 0; q < NAMED.length; q ++ ) {

						const p = NAMED[ q ];

						let i0 = - 1, i1 = - 1;
						for ( let i = 0; i < n; i ++ ) if ( loop.part[ i ] === p || ( p === 2 && loop.part[ i ] === 4 ) ) {

							if ( i0 < 0 ) i0 = i;
							i1 = i;

						}

						const m = ( i0 + i1 ) >> 1, high = height[ m ] > 0.3 || p === 6;
						const name = p === 2 ? 'copper strips and switch' : p === 0 && target[ N.between ] < 0.5 ? 'bridged' : PARTS[ p ][ 0 ];
						// the cells are named on the inner side of their wall, clear of the ruler
						const cell = kindOf[ p ] === 'cell', out = sx[ m ] < view.cx ? 1 : - 1;
						const ly = p === 6 ? ty[ m ] - size * 1.1 : cell ? ty[ m ] : high ? Math.min( ty[ i0 ], ty[ i1 ], ty[ m ] ) - size * 0.9 : sy[ m ] + size * 1.1;
						write( ctx, name, sx[ m ] + ( cell ? out * size * 0.6 : 0 ), ly, cell ? cellText : kindOf[ p ] === 'lamp' ? P.c1 : P.muted, size * 0.9, cell ? ( out < 0 ? 'right' : 'left' ) : 'center' );

					}

					// the probe: the sample nearest the pointer, or the last one chosen
					if ( state.hoverX >= 0 ) {

						let best = 1e9, at = - 1;
						for ( let i = 0; i < n; i ++ ) {

							const d = Math.min( Math.hypot( sx[ i ] - state.hoverX, ty[ i ] - state.hoverY ), Math.hypot( sx[ i ] - state.hoverX, sy[ i ] - state.hoverY ) + 6 );
							if ( d < best ) {

								best = d;
								at = i;

							}

						}

						if ( best < 60 ) state.probe = at;
						state.hoverX = - 1;

					}

					const i = Math.min( n - 1, state.probe ), px = sx[ i ], py = ty[ i ];
					line( ctx, px, sy[ i ], px, py, P.ink, 1.2, DASH );
					circle( ctx, px, sy[ i ], 3, P.ink );
					circle( ctx, px, py, 5.5, P.paper, P.c3, 2.5 );
					const tx = Math.min( f.width - size * 5, Math.max( size * 5, px ) ), tyy = Math.max( size * 1.2, py - size * 2.6 );
					const value = read( height[ i ] );
					if ( value !== probe.value || loop.part[ i ] !== probe.part ) {

						probe.value = value;
						probe.part = loop.part[ i ];
						probe.text = `${ PARTS[ probe.part ][ 0 ] }: ${ value }`;

					}

					tablet( ctx, probe.text, tx, tyy, P.c3 );

					// the readings
					const lampV = shown[ N.centre ] - shown[ N.holder ], I = lampV * torch.c.current[ torch.lamp ] / torch.c.across[ torch.lamp ];
					items[ 0 ][ 1 ] = ampsText( I );
					items[ 1 ][ 1 ] = lampText( lampV );
					items[ 2 ][ 1 ] = barrelText( shown[ N.holder ] );
					for ( let j = 0; j < 3; j ++ ) {

						const x = wide ? f.width * ( j + 0.5 ) / 3 : f.width / 2, y = f.height - foot + size * ( wide ? 1.2 : 0.9 + j * 1.9 );
						write( ctx, items[ j ][ 0 ], wide ? x : x - size * 0.4, y, P.muted, size * 0.85, wide ? 'center' : 'right' );
						write( ctx, items[ j ][ 1 ], wide ? x : x + size * 0.4, wide ? y + size * 1.25 : y, j === 1 ? P.c1 : P.text, size * ( wide ? 1.1 : 1 ), wide ? 'center' : 'left' );

					}

				}
			} );
			fig.canvas.addEventListener( 'pointermove', ( e ) => {

				if ( e.pointerType !== 'mouse' || state.drag !== null ) return;
				const r = fig.canvas.getBoundingClientRect();
				state.hoverX = e.clientX - r.left;
				state.hoverY = e.clientY - r.top;
				fig.invalidate();

			} );
			fig.segmented( cellsEl, 'cells', [ 'One cell', 'Two cells' ], { label: 'Cells in the torch' } );
			return fig;

		}
	}
];

const NAMED = [ 0, 1, 2, 6, 8 ]; // the parts named on the drawing
const DASH = [ 3, 3 ], RULER = [ '0 V', '1 V', '2 V', '3 V' ];
