// Inside the chip: the plastic opened, the frame and the wires, and the face of the silicon.
import { Box3, Group, Mesh, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, electronics, inkedMesh, lettering, palette, smoothstep } from 'naz.js/explain';
import { stage } from '../../common.js';
import { PADS, SIZE, siliconFace } from './layouts/silicon.js';
import { columns, keeper, shape } from './shared.js';

const { block, bondWire, dipLead, fuse, loft, mouldedBody, rectangle, sheetLead } = electronics;

// the 28-pin package, in millimetres, standing with the tips of its pins at z = -3.3
const LENGTH = 34.67, WIDTH = 7.24, BASE = 0.5, TOP = BASE + 3.43, PLANE = BASE + 3.43 * 0.46, SHEET = 0.254, DECK = PLANE + SHEET / 2, DIE = DECK + 0.03;
const PLASTIC = '#434549', TIN = '#DADCDD', COPPER = '#D08A5B', GOLD = '#F0C24B';

/** Path of the lead inside the plastic for pin k of a quarter, counted from the end of the package, as if on the +X, +Y side. */
const INNER = [
	[[ 16.51, 3.52 ], [ 16.51, 0.75 ], [ 4.4, 0.75 ], [ 3.1, 0.42 ]],
	[[ 13.97, 3.52 ], [ 13.97, 1.4 ], [ 4.3, 1.4 ], [ 3.1, 1.02 ]],
	[[ 11.43, 3.52 ], [ 11.43, 2.05 ], [ 4.2, 2.05 ], [ 3.05, 1.66 ]],
	[[ 8.89, 3.52 ], [ 8.89, 2.7 ], [ 3.9, 2.7 ], [ 2.72, 2.2 ]],
	[[ 6.35, 3.52 ], [ 6.35, 3.25 ], [ 3.1, 3.25 ], [ 2.05, 2.28 ]],
	[[ 3.81, 3.52 ], [ 2.5, 3.5 ], [ 1.3, 2.28 ]],
	[[ 1.27, 3.52 ], [ 1.1, 3.2 ], [ 0.52, 2.28 ]]
];

/** Every pin's path in the order of the pins: along -Y from the notch, then back along +Y. */
function leadPaths() {

	const out = [];
	for ( const [ sx, sy, forward ] of [[ - 1, - 1, true ], [ 1, - 1, false ], [ 1, 1, true ], [ - 1, 1, false ]] ) {

		for ( let i = 0; i < 7; i ++ ) out.push( INNER[ forward ? i : 6 - i ].map( ( [ x, y ] ) => [ x * sx, y * sy ] ) );

	}

	return out;

}

/**
 * The chip with its parts kept apart: two halves of plastic, the pins, the frame, the silicon and the wires.
 *
 * @return {{root: Group, lid: Group, base: Group, frame: Group, wires: Mesh, die: Group}}
 */
function chipModel() {

	const root = new Group(), lid = new Group(), base = new Group(), frame = new Group(), die = new Group(), paths = leadPaths();
	root.add( lid, base, frame, die );
	const part = ( g, color, width = 1 ) => inkedMesh( g, { color, cap: 'none', width } );

	const down = ( PLANE - BASE ) * 0.16;
	const half = mouldedBody( { length: LENGTH, width: WIDTH, z0: PLANE + 0.001, z1: TOP, parting: PLANE + 0.002, draft: 0.16, notch: 0.95, recesses: [[ - LENGTH / 2 + 4.6, 0, 1.15, 0.12 ], [ LENGTH / 2 - 4.6, 0, 1.15, 0.12 ], [ - LENGTH / 2 + 1.75, - WIDTH / 2 + 1.7, 0.5, 0.15 ]] } );
	const words = [];
	[ 'ATMEGA328P-PU', '1829' ].forEach( ( t, i ) => words.push( ...lettering.strokes( t, { y: ( 0.5 - i ) * 1.75, size: 1.1, spacing: 1.6 } ) ) );
	lid.add( part( half, PLASTIC ), new Mesh( lettering.ribbon( words, 0.12, { z: TOP + 0.01 } ), new HeadlightMaterial( { color: '#A9A89F', cap: 'none' } ) ) );
	base.add( part( loft( [ rectangle( LENGTH - 2 * down, WIDTH - 2 * down, BASE ), rectangle( LENGTH, WIDTH, PLANE - SHEET / 2 ) ] ), PLASTIC ) );

	const pins = [], leads = [];
	paths.forEach( ( path, i ) => {

		const [ x, y ] = path[ 0 ], end = i % 14 === 0 ? - 1 : i % 14 === 13 ? 1 : 0, s = Math.sign( y );
		const pin = dipLead( { x: x * s, from: WIDTH / 2, row: 3.81, exit: PLANE, seat: 0, tip: - 3.3, upper: 1.5, side: end } );
		pins.push( s > 0 ? pin : pin.rotateZ( Math.PI ) );
		leads.push( sheetLead( path, 0.36, SHEET, 0.35 ).translate( 0, 0, PLANE ) );

	} );
	// the paddle the silicon is glued to, held by a bar at each end until the plastic sets around it
	leads.push( block( 5.1, 4.0, PLANE - SHEET / 2, DECK ), block( LENGTH / 2 - 2.55, 0.34, PLANE - SHEET / 2, DECK, { x: LENGTH / 4 + 1.275 } ), block( LENGTH / 2 - 2.55, 0.34, PLANE - SHEET / 2, DECK, { x: - LENGTH / 4 - 1.275 } ) );
	frame.add( part( fuse( pins ), TIN ), part( fuse( leads ), COPPER, 0.8 ) );

	die.position.z = DIE;
	die.add( part( block( SIZE[ 0 ], SIZE[ 1 ], - 0.03, SIZE[ 2 ] ), '#6C7688', 0.8 ) );
	for ( const [ g, color ] of siliconFace( SIZE[ 2 ] + 0.001 ) ) die.add( new Mesh( g, new HeadlightMaterial( { color, cap: 'none' } ) ) );

	// each wire runs from a pad to the lead that faces it: the pads are shared out in the order they stand round the silicon
	const ends = paths.map( ( p ) => p[ p.length - 1 ] ), turn = ( [ x, y ] ) => ( Math.atan2( y, x ) + 2 * Math.PI + Math.PI ) % ( 2 * Math.PI );
	const order = ( list ) => list.map( ( _, i ) => i ).sort( ( a, b ) => turn( list[ a ] ) - turn( list[ b ] ) ), from = order( PADS ), to = order( ends ), wires = [];
	from.forEach( ( p, i ) => {

		const path = paths[ to[ i ] ], tip = path[ path.length - 1 ], back = path[ path.length - 2 ], l = Math.hypot( back[ 0 ] - tip[ 0 ], back[ 1 ] - tip[ 1 ] );
		wires.push( bondWire( [ ...PADS[ p ], DIE + SIZE[ 2 ] + 0.04 ], [ tip[ 0 ] + ( back[ 0 ] - tip[ 0 ] ) / l * 0.25, tip[ 1 ] + ( back[ 1 ] - tip[ 1 ] ) / l * 0.25, DECK + 0.01 ], { radius: 0.016, rise: 0.32 } ) );

	} );
	const gold = part( fuse( wires ), GOLD, 0.6 );
	root.add( gold );
	return { root, lid, base, frame, die, wires: gold };

}

export const figures = [
	{
		id: 'chip-open',
		title: 'Under the plastic',
		text: 'Almost all of the chip on the Uno is packaging, because the plastic is there to hold 28 pins that fingers and sockets can manage, and once its upper half is lifted away you can see how each pin carries on inside as a strip of copper that runs to the middle, where a piece of silicon three millimetres across sits on a small copper plate.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 0.8, 0.12, 0.2 ] } ), chip = chipModel(), middle = new Vector3(), keep = keeper( chip.root );
			s.root.add( chip.root );
			chip.lid.position.z = 11;
			const apart = new Box3().setFromObject( chip.root );
			const names = columns( [[ 'plastic', chip.lid, - 9, 0, TOP ], [ 'pins', chip.frame, 13.97, - 3.9, 0.6 ], [ 'copper leads', chip.frame, 9, 0.75, DECK ], [ 'silicon', chip.die, 0.6, - 0.2, SIZE[ 2 ], P.c5 ], [ 'gold wires', chip.root, - 2.1, - 1.2, DIE + 0.4 ]] );
			const fig = new Figure( container, {
				aspect: shape( 1.5 ),
				control: s.control,
				label: 'A 28-pin chip whose plastic is lifted off to show the copper leads and the silicon inside',
				params: { t: 0.8 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					chip.lid.position.z = 11 * t;
					middle.set( 0, 0, 0.5 + 5 * t );
					s.frame( f, keep( f, s.control.quaternion, middle, 13.5, apart, t ), middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.25, 0.6, f.params.t ) );

				}
			} );
			fig.slider( slider, 't', { label: 'How far the plastic is lifted', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'chip-silicon',
		title: 'The silicon',
		text: 'This is the whole computer, drawn from a photograph taken through a microscope, and its largest block is memory, while the processor and most of what surrounds it are the thicket of wires below, the circuits that deal in voltages rather than ones and zeros keep to the left, and 28 gold wires, each thinner than a hair, join the pads along the edge to the pins.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 0.62, 0.1, 0.12 ] } ), chip = chipModel(), middle = new Vector3( 0, 0, DIE + 0.2 );
			chip.lid.visible = false;
			s.root.add( chip.root );
			const names = columns( [[ 'memory', chip.die, 0.2, 0.25, SIZE[ 2 ], P.c0 ], [ 'logic', chip.die, 0.3, - 1.0, SIZE[ 2 ], P.c2 ], [ 'analogue circuits', chip.die, - 1.15, 0.15, SIZE[ 2 ], P.c4 ], [ 'bond pad', chip.die, 1.36, 0.53, SIZE[ 2 ] + 0.05 ], [ 'copper plate', chip.frame, 2.1, - 1.8, DECK ]] );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The silicon of a microcontroller on its copper plate, with gold wires running from its edge to the leads',
				params: { zoom: 0.55 },
				draw( f, ctx ) {

					const narrow = Math.min( 1, f.width / f.height );
					s.frame( f, 4.6 * Math.pow( 0.36, f.params.zoom ) / narrow, middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, 1 - smoothstep( 0.75, 0.95, f.params.zoom ) );

				}
			} );
			fig.slider( slider, 'zoom', { label: 'How close the view is', color: P.c3 } );
			return fig;

		}
	}
];
