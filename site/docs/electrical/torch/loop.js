// One loop: the switch closes the only path there is from one end of the cells to the other, and charge goes round it.
import { OrthographicCamera, Quaternion, Vector3 } from 'naz.js';
import { Figure, Orbit, circle, circuit, font, labelSize, line, palette, place, reading, smoothstep, tablet, withAlpha, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { stage, callout } from '../../common.js';
import { TORCH, TorchModel } from './model.js';

// The loop's parts, from the fact sheet: each cell as its open-circuit voltage early in its life behind its internal
// resistance (both worked out from the cell's two lighting curves), the hot lamp as a resistance (assumed, the one value
// with no source), and the barrel worked out from its length and an assumed wall.
const CELL = { volts: 1.45, ohms: 0.14, capacity: 11.7 };
const LAMP = 3.0, BARREL = 1.5e-5;

/**
 * The torch's circuit: two cells in series, the switch, the lamp and the barrel.
 *
 * @return {{circuit: Circuit, toggle: number, lamp: number, cells: Array<number>}}
 */
function torchCircuit() {

	const c = new Circuit( { nodes: 8, elements: 8 } ), plus = c.node(), middle = c.node(), strip = c.node(), holder = c.node();
	const cells = [ c.battery( plus, middle, { voltage: CELL.volts, resistance: CELL.ohms, capacity: CELL.capacity } ), c.battery( middle, 0, { voltage: CELL.volts, resistance: CELL.ohms, capacity: CELL.capacity } ) ];
	const toggle = c.switch( plus, strip, false );
	const lamp = c.resistor( strip, holder, LAMP );
	c.resistor( holder, 0, BARREL );
	return { circuit: c, toggle, lamp, cells };

}

/**
 * The orientation a limited drag gives, the model seen a little from above and a little from its face.
 *
 * @param {Orbit} control
 * @param {Quaternion} out
 * @return {Quaternion}
 */
function turned( control, out ) {

	_yaw.setFromAxisAngle( _up, 0.12 + control.yaw );
	return out.setFromAxisAngle( _side, 0.2 + control.pitch ).multiply( _yaw );

}

// parts named under the torch: [ name, d, y ]
const NAMES = [[ 'filament', TORCH.filament, - 0.8 ], [ 'barrel', 120, - 18.6 ], [ 'cells', 165, - 10 ], [ 'tail spring', 221, - 12 ]];

/**
 * Where a callout's leader should end so that its text, written beside the end as `callout` writes it, stays inside a box.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - The point named.
 * @param {number} lx - Where the leader would end.
 * @param {{left: number, width: number}} box
 * @return {number}
 */
function within( ctx, text, x, lx, box ) {

	ctx.font = font( labelSize( 16 ) );
	const w = ctx.measureText( text ).width + 10;
	return lx >= x ? Math.min( lx, box.left + box.width - w ) : Math.max( lx, box.left + w );

}

/**
 * Names points in a row along the bottom of a figure, each centred under the end of a thin line from its point, pushed
 * apart where they would touch and kept between two edges.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{x: number, y: number, text: string, lx: number}>} items - In order from left to right.
 * @param {number} left
 * @param {number} right
 * @param {number} y - The row's middle.
 */
function underneath( ctx, items, left, right, y ) {

	const P = palette(), size = labelSize( 16 ), last = items.length - 1;
	ctx.font = font( size );
	for ( const it of items ) it.w = ctx.measureText( it.text ).width + 12;
	for ( let i = 0; i <= last; i ++ ) items[ i ].lx = Math.max( items[ i ].x, i > 0 ? items[ i - 1 ].lx + ( items[ i - 1 ].w + items[ i ].w ) / 2 : left + items[ i ].w / 2 );
	for ( let i = last; i >= 0; i -- ) items[ i ].lx = Math.min( items[ i ].lx, i < last ? items[ i + 1 ].lx - ( items[ i + 1 ].w + items[ i ].w ) / 2 : right - items[ i ].w / 2 );
	for ( const it of items ) {

		line( ctx, it.x, it.y, it.lx, y - size * 0.7, withAlpha( P.ink, 0.45 ), 1 );
		circle( ctx, it.x, it.y, 2.4, P.ink );
		write( ctx, it.text, it.lx, y, P.text, size );

	}

}

const _yaw = new Quaternion(), _up = new Vector3( 0, 1, 0 ), _side = new Vector3( 1, 0, 0 ), _a = new Vector3();

export const figures = [
	{
		id: 'loop-switch',
		title: 'One loop',
		text: 'Press the button and the <span class="naz-c1">brass disc</span> comes down across the ends of the two copper strips, which closes the one path there is from the front of the cells round to their back, through the strips, the lamp\'s filament, its holder, the aluminium tube and the spring in the tail, and <span class="naz-c3">charge</span> then moves all the way round it at once, about 0.88 amperes here, worked out live from the cells\' voltage and resistance and a hot lamp of an assumed 3 ohms.',
		controls: [ 'segmented' ],
		build( container, switchEl ) {

			const P = palette(), torch = new TorchModel(), s = stage( { drag: false } ), q = new Quaternion();
			s.root.add( torch.root );
			torch.cut( true ).show( { beam: false } );
			const control = new Orbit( { yawLimits: [ - 0.45, 0.45 ], pitchLimits: [ - 0.35, 0.35 ] } );
			const { circuit: c, toggle, lamp } = torchCircuit();

			// the largest room the torch takes on the screen over every turn the drag allows, so that it keeps one size
			let hx = 0, hy = 0;
			for ( let i = 0; i <= 8; i ++ ) for ( let j = 0; j <= 8; j ++ ) {

				control.setAngles( - 0.45 + 0.9 * i / 8, - 0.35 + 0.7 * j / 8 );
				turned( control, q );
				for ( const x of [ - TORCH.length / 2, TORCH.length / 2 ] ) for ( const a of [ 0, 1, 2, 3, 4, 5, 6, 7 ] ) {

					_a.set( x, TORCH.head * Math.cos( a * Math.PI / 4 ), TORCH.head * Math.sin( a * Math.PI / 4 ) ).applyQuaternion( q );
					hx = Math.max( hx, Math.abs( _a.x ) );
					hy = Math.max( hy, Math.abs( _a.y ) );

				}

			}

			control.setAngles( 0, 0 );

			// the main view below, a close view of the switch above on the right
			const main = { width: 0, height: 0, left: 0, top: 0 }, inset = { width: 0, height: 0, left: 0, top: 0 };
			const zoom = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 ), spot = new Vector3(), ZOOM = 10;
			const n = torch.path.length, flat = new Float32Array( n * 2 + 2 ), at = { x: 0, y: 0, z: 0, visible: false };
			const amps = reading( '{0} A', 2 ), stops = {}, names = NAMES.map( () => ( { x: 0, y: 0, text: '', lx: 0, w: 0 } ) );
			for ( const { name, index } of torch.stops ) if ( stops[ name ] === undefined ) stops[ name ] = index;

			const project = ( view, camera, from, to, out ) => {

				let k = 0;
				for ( let i = from; i <= to; i ++ ) {

					const p = torch.path[ i % n ];
					place( view, torch.root, camera, p.x, p.y, p.z, at );
					out[ k ++ ] = at.x;
					out[ k ++ ] = at.y;

				}

				return k;

			};

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.95 : 1.35,
				animated: true,
				control,
				fixedStep: 1 / 240,
				label: 'The torch cut open along its length, with a switch that closes the loop of the current through the cells, the switch, the lamp and the barrel',
				params: { on: 0 },
				setup( f ) {

					f.state.press = 0;
					f.state.phase = 0;

				},
				step( f, h ) {

					// the button goes down or comes up in about a fifth of a second, and the circuit closes as the disc lands
					const s0 = f.state.press, goal = f.params.on;
					f.state.press = s0 + Math.sign( goal - s0 ) * Math.min( Math.abs( goal - s0 ), h / 0.2 );
					c.setSwitch( toggle, f.state.press > 0.98 );
					c.step( h );
					f.state.phase += c.current[ lamp ] / 0.88 * 26 * h;

				},
				draw( f, ctx ) {

					// the torch along the bottom, a close view of the switch at the top on the right, the reading on the left
					const band = f.height * 0.42, size = labelSize( 18 ), alive = 0.35 + 0.65 * smoothstep( 0, 0.05, c.current[ lamp ] );
					main.width = f.width;
					main.height = f.height - band;
					main.top = band;
					inset.width = Math.min( f.width * 0.62, f.width - size * 7.5 );
					inset.height = band - 12;
					inset.left = f.width - inset.width - 6;
					inset.top = 6;
					const I = c.current[ lamp ];
					torch.press( f.state.press ).light( Math.pow( Math.min( 1, I / 0.88 ), 3.4 ) );
					turned( control, q );
					s.frame( main, Math.max( hy, hx * main.height / main.width ) * 1.04, null, q );
					torch.update();
					f.renderScene( s.scene, s.camera, 0, main.top, main.width, main.height );

					// the path of the current as a faint wire, and the charge on it, which moves only while the loop is closed
					const k = project( main, s.camera, 0, n, flat );
					circuit.wire( ctx, flat.subarray( 0, k ), withAlpha( P.c3, 0.3 ), 2 );
					circuit.charge( ctx, flat.subarray( 0, k ), f.state.phase, P.c3, { gap: 13, radius: 2.4, alpha: alive } );

					// the parts the current passes through, named below the torch
					for ( let i = 0; i < NAMES.length; i ++ ) {

						const [ text, x, y ] = NAMES[ i ];
						place( main, torch.root, s.camera, x - TORCH.length / 2, y, 0, at );
						names[ i ].x = at.x;
						names[ i ].y = at.y;
						names[ i ].text = text;

					}

					underneath( ctx, names, 64, f.width - 6, f.height - size * 0.8 );

					// the close view of the switch, looking at the same cut from the same side
					spot.set( TORCH.button - TORCH.length / 2, 3, 0 );
					torch.root.localToWorld( spot );
					const aspect = inset.width / inset.height;
					zoom.left = spot.x - ZOOM * aspect;
					zoom.right = spot.x + ZOOM * aspect;
					zoom.top = spot.y + ZOOM;
					zoom.bottom = spot.y - ZOOM;
					zoom.position.set( 0, 0, 2000 );
					zoom.updateProjectionMatrix();
					zoom.updateMatrixWorld();
					ctx.save();
					ctx.beginPath();
					ctx.roundRect( inset.left, inset.top, inset.width, inset.height, 8 );
					ctx.fillStyle = P.paper;
					ctx.fill();
					ctx.clip();
					f.renderScene( s.scene, zoom, inset.left, inset.top, inset.width, inset.height );
					const m = project( inset, zoom, stops.strip - 1, stops.spring, flat );
					circuit.wire( ctx, flat.subarray( 0, m ), withAlpha( P.c3, 0.3 ), 3 );
					circuit.charge( ctx, flat.subarray( 0, m ), f.state.phase * 2.4, P.c3, { gap: 18, radius: 3.4, alpha: alive } );
					const disc = torch.path[ stops.disc ];
					place( inset, torch.root, zoom, disc.x + 2.5, disc.y + 0.4, 0, at );
					callout( ctx, 'brass disc', at.x, at.y, within( ctx, 'brass disc', at.x, at.x + inset.width * 0.2, inset ), inset.top + inset.height * 0.36, P.c1 );
					place( inset, torch.root, zoom, disc.x + 7, 0, 0, at );
					callout( ctx, 'copper strip', at.x, at.y, within( ctx, 'copper strip', at.x, at.x + inset.width * 0.06, inset ), inset.top + inset.height * 0.86, P.text );
					ctx.restore();
					ctx.beginPath();
					ctx.roundRect( inset.left, inset.top, inset.width, inset.height, 8 );
					ctx.lineWidth = 1;
					ctx.strokeStyle = withAlpha( P.ink, 0.35 );
					ctx.stroke();
					place( main, torch.root, s.camera, TORCH.button - TORCH.length / 2, 21.5, 0, at );
					line( ctx, at.x, at.y, inset.left + inset.width / 2, inset.top + inset.height, withAlpha( P.ink, 0.3 ), 1 );

					// the reading
					write( ctx, f.state.press > 0.98 ? 'switch closed' : 'switch open', 12, size * 1.1, P.text, size, 'left' );
					tablet( ctx, amps( Math.abs( I ) ), 12 + size * 2.2, size * 2.7, P.c3 );

				}
			} );
			fig.segmented( switchEl, 'on', [ 'Button up', 'Button pressed' ], { label: 'Switch' } );
			return fig;

		}
	}
];
