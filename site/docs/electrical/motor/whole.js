// The motor as a whole: in your hand beside the cells that drive it, taken apart along its shaft, and, closing the article,
// cut open and running with the current in its coils.
import { Euler, Group, Quaternion, Vector3 } from 'naz.js';
import { Figure, Projection, inkedMesh, labelSize, palette, parts, reading, smoothstep, tone, turnArrow3, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape, turner } from '../../computers/microcontrollers/shared.js';
import { APART, FA130, MOTOR, MotorModel, STATIONS, commutate, spin, steady } from './model.js';

const TAU = Math.PI * 2;

/** How many times slower than the real motor the figures turn, so that the eye can follow the armature. */
const SLOW = 700;

/** Half the distance across the can's flats, mm. */
const FLAT = FA130.flats / 2;

/**
 * An AA cell of the standard size, 14.5 mm across and 50.5 mm long with a raised positive button 5.5 mm across, lying
 * along X with its positive end towards +X and its negative end at x = 0. Makers' wrappers differ, so it wears a plain one.
 *
 * @return {Group}
 */
function cell() {

	const g = new Group(), along = ( profile ) => parts.revolve( profile, 48 ).rotateZ( - Math.PI / 2 );
	const steel = along( [[ 0, 0 ], [ 6.7, 0 ], [ 7.05, 0.3 ], [ 7.05, 49.2 ], [ 6.6, 49.5 ], [ 2.95, 49.5 ], [ 2.75, 49.7 ], [ 2.75, 50.3 ], [ 2.55, 50.5 ], [ 0, 50.5 ]] );
	const wrap = along( [[ 7.05, 0.35 ], [ 7.25, 0.55 ], [ 7.25, 49.05 ], [ 7.05, 49.25 ], [ 7.05, 0.35 ]] );
	g.add( inkedMesh( steel, { color: '#CDD1D6', cap: 'none' } ), inkedMesh( wrap, { color: '#59616B', cap: 'none' } ) );
	return g;

}

/** Size of the view for a model whose ball has `radius`, as `keeper` gives it, for a model that is also cut open. */
const ball = ( radius ) => ( f ) => radius * 1.03 / Math.min( 1, f.width / f.height );

/** A number rounded to tens with its thousands set apart, remade only when it changes. */
function grouped( unit = '' ) {

	let shown = NaN, text = '';
	return ( n ) => {

		const r = Math.round( n / 10 ) * 10;
		if ( r !== shown ) {

			shown = r;
			text = r.toLocaleString( 'en-US' ) + unit;

		}

		return text;

	};

}

/** Readings in a column at the upper left: [ text, colour ] pairs. */
function readings( ctx, rows ) {

	const size = labelSize( 16 );
	for ( let i = 0; i < rows.length; i += 2 ) write( ctx, rows[ i ], 12, size * ( 1.1 + 0.75 * i ), rows[ i + 1 ], size, 'left' );

}

export const figures = [
	{
		id: 'motor-hand',
		title: 'The motor in your hand',
		text: 'This is the Mabuchi FA-130, a steel can 20 millimetres across with two flat sides, a white plastic end cap that carries its two terminals and a shaft 2 millimetres thick, lying beside the two AA cells that are meant to drive it, and as you raise the voltage across its terminals it turns faster almost in proportion, reaching about 12,300 revolutions a minute at 3 volts while it draws only 0.15 amps, which is what its own friction takes.',
		controls: [ 'slider' ],
		build( container, voltsEl ) {

			const P = palette(), s = stage( { euler: [ 0.45, - 0.75, 0 ] } ), motor = new MotorModel();
			s.root.add( motor.root );
			for ( const k of [ 0, 1 ] ) {

				const c = cell();
				c.position.set( motor.centre.x - 25.25, - FLAT + 7.25, - ( FA130.diameter / 2 + 2.2 + 7.25 + k * 14.7 ) );
				s.root.add( c );

			}

			const middle = new Vector3( motor.centre.x, 0, - 13.5 ), keep = keeper( s.root, middle );
			const state = { speed: 0, current: 0, angle: 0 }, view = new Projection(), at = new Vector3( FA130.front - 1.5, 0, 0 ), u = new Vector3( 0, 1, 0 ), v = new Vector3( 0, 0, 1 );
			const volts = reading( '{0} V', 2 ), amps = reading( '{0} A', 2 ), rpm = grouped( ' r/min' ), teal = tone( P.c2 );
			let shown = 0;
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				animated: true,
				control: s.control,
				fixedStep: 1 / 480,
				label: 'A small motor beside two AA cells, turning faster as the voltage across it rises',
				params: { volts: 3 },
				step: ( f, h ) => spin( state, f.params.volts, 0, h ),
				update( f, dt ) {

					shown = ( shown + state.speed / SLOW * dt ) % TAU;

				},
				draw( f, ctx ) {

					s.frame( f, keep( f ), middle );
					f.renderScene( s.scene, s.camera );
					// the arrow turns the way the shaft does, slowed down, and grows with its speed
					view.set( f, motor.root, s.camera );
					turnArrow3( ctx, view, at, u, v, 3.2, shown, 2.4 * Math.min( 1, state.speed / 1288 ), teal, 0.8 );
					readings( ctx, [ volts( f.params.volts ), P.c3, rpm( state.speed * 30 / Math.PI ), P.c2, amps( state.current ), P.c5 ] );

				}
			} );
			fig.model = motor;
			fig.slider( voltsEl, 'volts', { label: 'Voltage across the motor', map: ( t ) => t * 3, unmap: ( x ) => x / 3, format: ( t ) => `${ ( t * 3 ).toFixed( 2 ) } V`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'motor-apart',
		title: 'Taking it apart',
		text: 'Slide it apart along the shaft and the motor comes out in the order it was put together, the can with its front bearing, the two ferrite magnets and the clip that holds them, the armature with its stack of thin steel sheets, three coils and a commutator of three copper segments, and the end cap with the two leaf brushes and the terminals they hang from, and since the maker publishes no drawing of the inside, the sizes in millimetres marked with a star are measured from photographs of an opened motor of the same size, while the few that no photograph shows, such as the gap between the core and the magnets, are assumed.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage( { euler: [ 0.35, 0.6, 1.35 ] } ), motor = new MotorModel(), G = motor.groups;
			s.root.add( motor.root );
			const middle = new Vector3().copy( motor.centre ), keep = keeper( motor.root, middle );
			motor.explode( 1 );
			const apart = keeper( motor.root, middle.set( ( APART.frontBearing + FA130.frontBoss.height + STATIONS.shaft[ 0 ] + APART.rearBearing - 1.3 ) / 2, 0, 0 ) );
			const far = middle.x;
			motor.explode( 0 );
			const core = STATIONS.core, names = columns( [
				[ 'front bearing', G.frontBearing, FA130.frontBoss.height, 1.6, 0 ],
				[ 'can 20.1 × 15.1', G.can, - 12, FLAT, 0 ],
				[ 'magnets*', G.magnets, core + 3, 3, 8.4 ],
				[ 'clip*', G.magnets, core + 3, - 6.9, 0 ],
				[ 'washer Ø4.3*', G.washer, - 0.75, 2.1, 0 ],
				[ 'shaft Ø2 × 38', G.armature, - 25, 0, 1 ],
				[ 'core Ø12, 18 sheets*', G.armature, core - 2, 5.9, 0.8 ],
				[ 'coils 100 × 0.18', G.armature, core + 6.9, 3.4, 0.6 ],
				[ 'commutator Ø3.5*', G.armature, STATIONS.commutator[ 0 ] + 1, 1.2, 1.25 ],
				[ 'brushes*', G.brushes, STATIONS.brush, 3.6, 2.4 ],
				[ 'terminals', G.brushes, STATIONS.terminal, 8.6, 6.8 ],
				[ 'end cap', G.endCap, - 22.5, 0, FA130.diameter / 2 ],
				[ 'rear bearing', G.rearBearing, - FA130.body - FA130.rearBoss.length, 1.3, 0 ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The motor taken apart along its shaft into its bearings, can, magnets, armature, brushes and end cap, each part named',
				params: { t: 0.85 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					motor.explode( t );
					middle.set( motor.centre.x + ( far - motor.centre.x ) * t, 0, 0 );
					s.frame( f, keep( f, 0, apart, t ), middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.35, 0.7, f.params.t ) );

				}
			} );
			fig.model = motor;
			fig.slider( sliderEl, 't', { label: 'How far the motor is taken apart', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'motor-inside',
		title: 'Inside the running motor',
		text: 'Here the motor runs at 3 volts cut open and slowed about seven hundred times, with each coil coloured by the current in it, <span class="naz-c5">one way</span> or <span class="naz-c3">the other</span>, and the brushes turning <span class="naz-c1">orange</span> as the current passes through them, so that you can watch the commutator hand the current from coil to coil six times a turn, and as you load the shaft more heavily the motor slows and draws more current until, at 3.5 millinewton metres, it stalls and takes 2.1 amps.',
		controls: [ 'slider', 'segmented' ],
		build( container, loadEl, viewEl ) {

			const P = palette(), views = [ new Quaternion( - 0.55, 0.15, 0.1, 0.8 ).normalize(), new Quaternion().setFromEuler( new Euler( 0.35, - 1.05, 0 ) ) ];
			const s = stage(), motor = new MotorModel(), turn = turner( s.control ), half = ball( motor.extent ), middle = motor.centre;
			s.control.quaternion.copy( views[ 0 ] );
			s.root.add( motor.root );
			motor.cut( 'along' );
			const run = {}, flow = commutate( 0, 0 ), at = { x: 0, y: 0, z: 0, visible: false }, view = new Projection();
			const load = reading( 'load {0} mN m', 2 ), amps = reading( '{0} A', 2 ), rpm = grouped( ' r/min' ), coilText = [ 0, 1, 2 ].map( () => reading( '{0} A', 2 ) );
			let angle = 0.3;
			const fig = new Figure( container, {
				aspect: shape( 1.2 ),
				animated: true,
				control: s.control,
				label: 'The motor cut open and running slowly, its coils coloured by the current in each',
				params: { load: MOTOR.maxEfficiency.torque, view: 0 },
				onParam( f, key, value ) {

					if ( key !== 'view' ) return;
					motor.cut( value === 0 ? 'along' : 'across' );
					if ( f.playing ) turn.to( views[ value ] );
					else s.control.setQuaternion( views[ value ] );

				},
				update( f, dt ) {

					turn.step( dt );
					steady( MOTOR.volts, f.params.load, MOTOR, run );
					angle = ( angle + run.speed / SLOW * dt ) % TAU;

				},
				draw( f, ctx ) {

					steady( MOTOR.volts, f.params.load, MOTOR, run );
					commutate( angle, run.current, flow );
					motor.pose( angle ).paint( flow.coils, { scale: 1, brush: run.current } );
					s.frame( f, half( f ), middle );
					motor.update();
					f.renderScene( s.scene, s.camera );
					// the current in each coil, written beside its front end
					view.set( f, motor.groups.armature, s.camera );
					const size = labelSize( 14 );
					for ( let k = 0; k < 3; k ++ ) {

						const a = k * TAU / 3, x = STATIONS.core + 6, y = 4.4 * Math.cos( a ), z = 4.4 * Math.sin( a ), i = flow.coils[ k ];
						at.x = view.x( x, y, z );
						at.y = view.y( x, y, z );
						write( ctx, coilText[ k ]( Math.abs( i ) ), at.x, at.y, i === 0 ? P.muted : i > 0 ? P.c5 : P.c3, size );

					}

					readings( ctx, [ load( f.params.load * 1000 ), P.text, rpm( run.speed * 30 / Math.PI ), P.c2, amps( run.current ), P.c1 ] );

				}
			} );
			fig.model = motor;
			fig.slider( loadEl, 'load', {
				label: 'Load on the shaft',
				map: ( t ) => t * MOTOR.stall.torque,
				unmap: ( x ) => x / MOTOR.stall.torque,
				format: ( t ) => `${ ( t * MOTOR.stall.torque * 1000 ).toFixed( 2 ) } mN m`,
				color: P.c1
			} );
			fig.segmented( viewEl, 'view', [ 'Cut along', 'Cut across' ], { label: 'Where the motor is cut' } );
			return fig;

		}
	}
];
