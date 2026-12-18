// Keeping the mains out: the gap between the side of the board that touches the mains and the side that touches the
// phone, measured through the air and along the board against the distances a finished charger must keep, the only three
// things allowed to cross it, and the whole board with its currents flowing on both sides.
import { Color, DoubleSide, Mesh, ShapeGeometry, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, circle, label, labelSize, line, palette, parts, place, smoothstep, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper, shape } from '../../computers/microcontrollers/shared.js';
import { BARRIER, BOARD, COPPER, COPPER_Z, CROSSING, ChargerModel, PATHS, SLOT } from './model.js';

const TAU = Math.PI * 2;

/** The distances a finished charger needs at 230 V, as its controller's maker quotes the insulation standard, in mm. */
const NEEDED = {
	clearance: { basic: 1.5, reinforced: 3.0 }, // through air, for a 2.5 kV and a 4.0 kV impulse, overvoltage category II
	creepage: { groupI: 4.0, groupIII: 8.0 } // along the surface, reinforced, at 400 V working voltage and pollution degree 2
};

/**
 * The shortest way along the underside of the board from the mains copper above the slot to the output copper below it,
 * round the slot's right-hand end: from the end of the copper strip on the mains side, on a tangent to the slot's rounded
 * end, round it, and down to the edge of the output copper.
 *
 * @return {{points: Array<Vector3>, length: number}}
 */
function creepagePath() {

	const r = SLOT.width / 2, c = new Vector3( SLOT.to.x - r, SLOT.to.y, 0 ), strip = new Vector3( 36.12, 32.6, 0 ), half = 0.75;
	// the point of the strip's rounded end nearest the slot's end
	const a = strip.clone().add( c.clone().sub( strip ).setLength( half ) );
	const d = a.distanceTo( c ), from = Math.atan2( a.y - c.y, a.x - c.x ), t = from - Math.acos( r / d );
	const points = [ a.clone() ];
	const sweep = t + Math.PI / 2; // round the end, clockwise, to its lowest point
	for ( let i = 0; i <= 24; i ++ ) {

		const u = t - sweep * i / 24;
		points.push( new Vector3( c.x + r * Math.cos( u ), c.y + r * Math.sin( u ), 0 ) );

	}

	points.push( new Vector3( c.x, SLOT.edges[ 1 ], 0 ) );
	let length = 0;
	for ( let i = 1; i < points.length; i ++ ) length += points[ i ].distanceTo( points[ i - 1 ] );
	for ( const p of points ) p.z = - BOARD.thickness - 0.02;
	return { points, length };

}

/**
 * Draws a ruler of millimetres at a scale, with a bar for what is there and marks for what is needed.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left end.
 * @param {number} y
 * @param {number} scale - Pixels per millimetre.
 * @param {number} value - What this board has, mm.
 * @param {Array<Array>} marks - [ mm, text ] of each distance needed, the longest last.
 * @param {string} color
 * @param {string} title
 * @param {number} alpha
 */
function gauge( ctx, x, y, scale, value, marks, color, title, alpha ) {

	if ( alpha <= 0 ) return;
	const P = palette(), size = labelSize( 13 ), end = marks[ marks.length - 1 ][ 0 ];
	ctx.save();
	ctx.globalAlpha *= alpha;
	ctx.fillStyle = withAlpha( P.ink, 0.06 );
	ctx.fillRect( x, y - 5, end * scale, 10 );
	ctx.fillStyle = color;
	ctx.fillRect( x, y - 5, value * scale, 10 );
	for ( let mm = 0; mm <= end + 1e-6; mm += 1 ) line( ctx, x + mm * scale, y + 5, x + mm * scale, y + ( mm % 5 === 0 ? 10 : 8 ), withAlpha( P.ink, 0.5 ), 1 );
	for ( const [ mm ] of marks ) line( ctx, x + mm * scale, y - 11, x + mm * scale, y + 5, P.ink, 1.5 );
	ctx.restore();
	label( ctx, title, x, y - 11 - size * 0.9, { size, color, align: 'left', alpha } );
	for ( const [ mm, text ] of marks ) label( ctx, text, x + mm * scale, y + 10 + size * 0.85, { size: labelSize( 12 ), color: P.text, alpha } );

}

/** A flat translucent sheet over the board's top face, for one of its two sides. */
function zone( points, color ) {

	const s = parts.polygon( points ), mesh = new Mesh( new ShapeGeometry( s ).translate( 0, 0, 0.14 ), new HeadlightMaterial( { color, cap: 'none', strength: 0, opacity: 0.4 } ) );
	mesh.material.depthWrite = false;
	mesh.renderOrder = 4;
	return mesh;

}

// the marks on the two rulers
const AIR = [[ NEEDED.clearance.basic, '1.5' ], [ NEEDED.clearance.reinforced, '3.0 mm' ]], SURFACE = [[ NEEDED.creepage.groupI, '4.0' ], [ NEEDED.creepage.groupIII, '8.0 mm' ]], DOTS = [ 3, 3 ];

const _at = { x: 0, y: 0, z: 0, visible: false }, _b = { x: 0, y: 0, z: 0, visible: false };

export const figures = [
	{
		id: 'safe-gap',
		title: 'Through the air and along the board',
		text: 'Under the board the copper of the mains side and the copper of the output side face each other across the milled slot, and the mains could reach your phone in two ways, by a spark jumping <span class="naz-c5">straight through the air</span>, which the distance called clearance resists, or by a leak creeping <span class="naz-c3">along the surface</span> of the board through dust and damp, which the longer distance called creepage resists, and the rulers below show plainly that this board, which its maker sells for testing and says is not a finished product, keeps about 1.3 mm through the air where a charger sold for the mains must keep 3.0 mm, so a finished charger has to hold the full distances on both paths.',
		controls: [ 'segmented' ],
		build( container, segEl ) {

			const P = palette(), s = stage( { euler: [ - 0.55, Math.PI, 0 ], drag: false } ), model = new ChargerModel( { plug: false, cable: false } );
			s.root.add( model.root );
			const creep = creepagePath(), surfaceTitle = `along the board: ${ creep.length.toFixed( 1 ) } mm here, 4 to 8 mm needed`, centre = new Vector3( 36.6, 30.6, - BOARD.thickness );
			const gapTop = new Vector3( 33.5, SLOT.edges[ 0 ], COPPER_Z ), gapBottom = new Vector3( 33.5, SLOT.edges[ 1 ], COPPER_Z );
			const bulk = model.board.trace( [ 'BULK' ], P.c5 );
			bulk.traverse( ( o ) => {

				if ( ! o.isMesh ) return;
				o.material.depthTest = true;
				o.material.uniforms.opacity.value = 1;

			} );
			const pour = COPPER.pour[ 0 ][ 1 ], ground = zone( pour.reduce( ( out, v, k ) => k % 2 ? out : [ ...out, [ v, pour[ k + 1 ] ]], [] ), P.c3 );
			ground.geometry.translate( 0, 0, - 0.14 - BOARD.thickness - 0.08 );
			ground.material.side = DoubleSide;
			ground.material.uniforms.capColor.value.set( P.c3 );
			ground.material.uniforms.capStyle.value = 1;
			model.root.add( ground );
			const fade = { value: 0, time: 0 };
			const fig = new Figure( container, {
				aspect: shape( 1.25 ),
				animated: true,
				label: 'The underside of the board at the end of the slot, with the shortest path through the air and along the surface from the mains copper to the output copper, against rulers of the distances a finished charger needs',
				params: { path: 0 },
				draw( f, ctx, time ) {

					const dt = Math.min( 0.1, Math.max( 0, ( time - fade.time ) / 1000 ) );
					fade.time = time;
					fade.value += Math.sign( f.params.path - fade.value ) * Math.min( Math.abs( f.params.path - fade.value ), dt * 3 );
					if ( fade.value !== f.params.path ) f.invalidate();
					const air = 1 - smoothstep( 0, 1, fade.value ), surface = 1 - air;
					// a fixed close view: the board is not turned, so only this corner of it has to fit
					const half = 9 / Math.min( 1, f.width / f.height ), scale = f.height / ( 2 * half );
					s.frame( f, half, centre );
					f.renderScene( s.scene, s.camera );
					// the spark's way, straight across the slot, and the leak's way, round its end
					place( f, model.root, s.camera, gapTop.x, gapTop.y, gapTop.z, _at );
					place( f, model.root, s.camera, gapBottom.x, gapBottom.y, gapBottom.z, _b );
					ctx.save();
					ctx.globalAlpha = air;
					line( ctx, _at.x, _at.y, _b.x, _b.y, P.c5, 3 );
					circle( ctx, _at.x, _at.y, 3, P.c5 );
					circle( ctx, _b.x, _b.y, 3, P.c5 );
					const sparkle = ( f.time * 1.5 ) % 1;
					circle( ctx, _at.x + ( _b.x - _at.x ) * sparkle, _at.y + ( _b.y - _at.y ) * sparkle, 4, '#FFFFFF', P.c5, 2 );
					ctx.globalAlpha = surface;
					ctx.beginPath();
					for ( let i = 0; i < creep.points.length; i ++ ) {

						const p = creep.points[ i ];
						place( f, model.root, s.camera, p.x, p.y, p.z, _at );
						i === 0 ? ctx.moveTo( _at.x, _at.y ) : ctx.lineTo( _at.x, _at.y );

					}

					ctx.strokeStyle = P.c3;
					ctx.lineWidth = 3;
					ctx.stroke();
					const first = creep.points[ 0 ], last = creep.points[ creep.points.length - 1 ];
					place( f, model.root, s.camera, first.x, first.y, first.z, _at );
					circle( ctx, _at.x, _at.y, 3, P.c3 );
					place( f, model.root, s.camera, last.x, last.y, last.z, _at );
					circle( ctx, _at.x, _at.y, 3, P.c3 );
					ctx.restore();
					// rulers at the same scale as the board
					const size = labelSize( 13 ), x0 = Math.max( 12, f.width / 2 - 4 * scale ), y0 = f.height - size * 2.6;
					gauge( ctx, x0, y0, scale, SLOT.copperGap, AIR, P.c5, 'through the air: 1.3 mm here, 3.0 mm needed', air );
					gauge( ctx, x0, y0, scale, creep.length, SURFACE, P.c3, surfaceTitle, surface );
					label( ctx, 'mains side', f.width - 10, size * 1.4, { size, color: P.c5, align: 'right' } );
					label( ctx, 'output side', f.width - 10, size * 2.8, { size, color: P.c3, align: 'right' } );

				}
			} );
			fig.segmented( segEl, 'path', [ 'Through the air', 'Along the board' ], { label: 'Which way the mains could cross' } );
			return fig;

		}
	},
	{
		id: 'safe-cross',
		title: 'Three things cross the gap',
		text: 'Everything on the board belongs to the <span class="naz-c5">mains side</span> or to the <span class="naz-c3">output side</span>, and only three parts stand across the line between them, the transformer, whose windings are kept apart by insulation tested at 3000 V for a minute, the optocoupler, whose light crosses a gap tested at 5000 V, and the small blue safety capacitor of 100 pF, built and tested to 4 kV, so that energy, a signal and a little interference can cross while the mains cannot.',
		controls: [ 'segmented' ],
		build( container, segEl ) {

			const P = palette(), s = stage( { euler: [ - 0.72, 0.18, 0.62 ] } ), model = new ChargerModel( { plug: false, cable: false } );
			s.root.add( model.root );
			const top = [[ BOARD.width, BOARD.length ], [ 0, BOARD.length ], ...BARRIER ], bottom = [[ 0, 0 ], [ BOARD.width, 0 ], ...BARRIER.slice().reverse() ];
			const mains = zone( top, P.c5 ), output = zone( bottom, P.c3 );
			model.root.add( mains, output );
			const centre = model.boardCentre.clone(), keep = keeper( model.root, centre );
			const notes = { T1: [ 'transformer', 'tested at 3000 V' ], U2: [ 'optocoupler', 'tested at 5000 V' ], C6: [ 'safety capacitor', 'tested at 4 kV' ] };
			const tips = { T1: [ 0, 0, 14.8 ], U2: [ 0, 0, 4.2 ], C6: [ 0, 0, 9.6 ] };
			const fade = { value: 0, time: 0 }, grey = new Color( '#DADADA' ), others = [ ...model.parts.keys() ].filter( ( name ) => ! CROSSING.includes( name ) );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The charger board with its mains side and output side tinted and the transformer, the optocoupler and the safety capacitor that cross between them picked out',
				params: { cross: 0 },
				draw( f, ctx, time ) {

					const dt = Math.min( 0.1, Math.max( 0, ( time - fade.time ) / 1000 ) );
					fade.time = time;
					fade.value += Math.sign( f.params.cross - fade.value ) * Math.min( Math.abs( f.params.cross - fade.value ), dt * 3 );
					if ( fade.value !== f.params.cross ) f.invalidate();
					const k = smoothstep( 0, 1, fade.value );
					for ( const name of others ) model.tint( name, grey, 0.7 * k );
					mains.material.uniforms.opacity.value = output.material.uniforms.opacity.value = 0.4 * ( 1 - 0.6 * k );
					s.frame( f, keep( f, 0 ), centre );
					f.renderScene( s.scene, s.camera );
					// the dividing line, drawn on the board's top face
					ctx.save();
					ctx.beginPath();
					for ( let i = 0; i < BARRIER.length; i ++ ) {

						place( f, model.root, s.camera, BARRIER[ i ][ 0 ], BARRIER[ i ][ 1 ], 0.2, _at );
						i === 0 ? ctx.moveTo( _at.x, _at.y ) : ctx.lineTo( _at.x, _at.y );

					}

					ctx.setLineDash( [ 6, 5 ] );
					ctx.strokeStyle = withAlpha( P.ink, 0.7 );
					ctx.lineWidth = 1.5;
					ctx.stroke();
					ctx.restore();
					const size = labelSize( 14 );
					label( ctx, 'mains side', size * 0.6, size * 1.2, { size, color: P.c5, align: 'left', alpha: 1 - 0.4 * k } );
					label( ctx, 'output side', size * 0.6, size * 2.5, { size, color: P.c3, align: 'left', alpha: 1 - 0.4 * k } );
					// the three that cross, named beside them
					CROSSING.forEach( ( name, i ) => {

						place( f, model.parts.get( name ), s.camera, tips[ name ][ 0 ], tips[ name ][ 1 ], tips[ name ][ 2 ], _at );
						const right = _at.x > f.width / 2, lx = right ? f.width - 8 : 8, ly = f.height * ( 0.55 + 0.14 * i );
						ctx.save();
						ctx.globalAlpha *= k;
						line( ctx, _at.x, _at.y, right ? lx - 120 * Math.min( 1, f.width / 600 ) : lx + 120 * Math.min( 1, f.width / 600 ), ly, withAlpha( P.ink, 0.45 ), 1 );
						circle( ctx, _at.x, _at.y, 2.6, P.ink );
						ctx.restore();
						label( ctx, notes[ name ][ 0 ], lx, ly - size * 0.55, { size, color: P.text, align: right ? 'right' : 'left', alpha: k } );
						label( ctx, notes[ name ][ 1 ], lx, ly + size * 0.65, { size: labelSize( 12 ), color: P.muted, align: right ? 'right' : 'left', alpha: k } );

					} );

				}
			} );
			fig.segmented( segEl, 'cross', [ 'The two sides', 'What crosses' ], { label: 'What is picked out' } );
			return fig;

		}
	},
	{
		id: 'safe-flow',
		title: 'Both sides at work',
		text: 'With the charger working, current from the mains flows through the fuse, the bridge and the bulk capacitors, the switching loop pulses through the transformer’s primary and the transistor tens of thousands of times a second, the output side carries the energy the transformer passes across to the USB socket, and the feedback current lights the optocoupler that tells the controller how hard to switch, each in its own copper on its own side of the gap.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ - 0.62, 0.12, 0.5 ] } ), model = new ChargerModel( { plug: false, cable: false } );
			s.root.add( model.root );
			const centre = model.boardCentre.clone(), keep = keeper( model.root, centre );
			const loops = [
				{ path: PATHS.mains, color: P.c5, speed: 10, name: 'mains' },
				{ path: PATHS.primary, color: P.c1, speed: 16, name: 'switching' },
				{ path: PATHS.secondary, color: P.c2, speed: 14, name: 'output' },
				{ path: PATHS.feedback, color: P.c4, speed: 7, name: 'feedback' }
			];
			const dash = [ 2, 9 ], none = [];
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				animated: true,
				control: s.control,
				label: 'The charger board with the currents of the mains, the switching loop, the output and the feedback flowing as moving dots along their copper',
				draw( f, ctx ) {

					s.frame( f, keep( f, 0 ), centre );
					f.renderScene( s.scene, s.camera );
					const size = labelSize( 13 );
					loops.forEach( ( loop, j ) => {

						// the copper the current runs in, and the current moving along it
						ctx.beginPath();
						for ( const [ x, y ] of loop.path ) {

							place( f, model.root, s.camera, x, y, COPPER_Z, _at );
							ctx.lineTo( _at.x, _at.y );

						}

						ctx.lineJoin = 'round';
						ctx.strokeStyle = withAlpha( loop.color, 0.3 );
						ctx.lineWidth = 5;
						ctx.stroke();
						ctx.setLineDash( dash );
						ctx.lineDashOffset = - f.time * loop.speed * 3;
						ctx.strokeStyle = loop.color;
						ctx.lineWidth = 3.5;
						ctx.stroke();
						ctx.setLineDash( none );
						label( ctx, loop.name, size * 0.6, size * ( 1.2 + j * 1.3 ), { size, color: loop.color, align: 'left' } );

					} );
					// the light inside the optocoupler, crossing from its diode to its transistor
					const glow = 0.5 + 0.5 * Math.sin( f.time * TAU * 1.5 );
					place( f, model.root, s.camera, 7.18, 26.8, 2.6, _at );
					place( f, model.root, s.camera, 7.18, 32.2, 2.6, _b );
					ctx.save();
					ctx.globalAlpha = 0.4 + 0.6 * glow;
					line( ctx, _at.x, _at.y, _b.x, _b.y, P.c4, 2, DOTS );
					ctx.restore();

				}
			} );
			return fig;

		}
	}
];
