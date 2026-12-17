import { Circuit } from '../../../../examples/jsm/explain/sim/Circuit.js';
import { Charges, Currents, EPSILON0, MU0, seedLine, seedRing, traceFieldLine } from '../../../../examples/jsm/explain/sim/fields.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b } (±${ eps })` );
const VT = 0.025852;

/** The output a diode passes to a resistor from a peak voltage, solved by bisection: v = peak - drops × Vd( v / R ). */
function peakThrough( peak, ohms, drops, is, nvt ) {

	let lo = 0, hi = peak;
	for ( let i = 0; i < 200; i ++ ) {

		const v = ( lo + hi ) / 2, vd = nvt * Math.log( v / ohms / is + 1 );
		if ( v + drops * vd > peak ) hi = v; else lo = v;

	}

	return ( lo + hi ) / 2;

}

export default QUnit.module( 'Explain electrical', () => {

	QUnit.module( 'Circuit', () => {

		QUnit.test( 'a capacitor charges through a resistor along the exponential', ( assert ) => {

			const c = new Circuit(), a = c.node(), b = c.node(), tau = 1e-3, h = 1e-5;
			c.voltageSource( a, 0, 5 );
			const r = c.resistor( a, b, 1000 ), C = c.capacitor( b, 0, 1e-6 );
			let worst = 0;
			for ( let i = 1; i <= 500; i ++ ) {

				c.step( h );
				worst = Math.max( worst, Math.abs( c.voltage[ b ] - 5 * ( 1 - Math.exp( - i * h / tau ) ) ) );

			}

			close( assert, c.time, 5e-3, 1e-12, 'time' );
			assert.ok( worst < 2e-3, `the curve follows 5 ( 1 - exp( - t / RC ) ) to within ${ worst } V` );
			close( assert, c.current[ r ], c.current[ C ], 1e-9, 'the same current flows through both' );
			close( assert, c.power[ r ], c.current[ r ] ** 2 * 1000, 1e-9, 'the resistor takes in I² R' );

			c.reset();
			c.run( tau, 100 );
			close( assert, c.voltage[ b ], 5 * ( 1 - Math.exp( - 1 ) ), 2e-3, 'after reset, one time constant' );

		} );

		QUnit.test( 'current rises through an inductor with time constant L / R', ( assert ) => {

			const c = new Circuit(), a = c.node(), b = c.node(), tau = 0.01;
			c.voltageSource( a, 0, 10 );
			c.resistor( a, b, 10 );
			const L = c.inductor( b, 0, 0.1 );
			c.run( tau, 1000 );
			close( assert, c.current[ L ], 1 - Math.exp( - 1 ), 1e-4, 'one time constant' );
			c.run( 4 * tau, 4000 );
			close( assert, c.current[ L ], 1 - Math.exp( - 5 ), 1e-4, 'five time constants' );
			close( assert, c.across[ L ], 10 * Math.exp( - 5 ), 2e-3, 'voltage across it L di / dt' );

		} );

		QUnit.test( 'a capacitor and an inductor ring at 1 / 2π √( L C )', ( assert ) => {

			const c = new Circuit(), n = c.node(), L = 1e-3, C = 1e-6, T = 2 * Math.PI * Math.sqrt( L * C ), h = T / 2000;
			c.capacitor( n, 0, C, 1 );
			c.inductor( n, 0, L );
			const crossings = [];
			let before = 1, top = 0;
			for ( let i = 0; i < 8000; i ++ ) {

				c.step( h );
				const v = c.voltage[ n ];
				if ( before < 0 && v >= 0 ) crossings.push( c.time - h * v / ( v - before ) );
				before = v;
				top = Math.max( top, Math.abs( v ) );

			}

			assert.ok( crossings.length >= 3, 'it crosses zero' );
			const period = ( crossings[ crossings.length - 1 ] - crossings[ 0 ] ) / ( crossings.length - 1 );
			close( assert, period / T, 1, 1e-4, 'period' );
			close( assert, top, 1, 1e-3, 'the trapezoidal rule keeps the amplitude' );

		} );

		QUnit.test( 'two resistors divide a voltage', ( assert ) => {

			const c = new Circuit(), a = c.node(), b = c.node();
			const s = c.voltageSource( a, 0, 12 );
			c.resistor( a, b, 1000 );
			c.resistor( b, 0, 2000 );
			c.step( 1e-3 );
			close( assert, c.voltage[ b ], 8, 1e-6, 'divided voltage' );
			close( assert, c.current[ s ], - 0.004, 1e-9, 'a source delivering shows a negative current' );
			close( assert, c.power[ s ], - 0.048, 1e-8, 'and a negative power' );

		} );

		QUnit.test( 'a diode drops its forward voltage at a given current', ( assert ) => {

			const c = new Circuit(), a = c.node(), k = c.node();
			c.currentSource( 0, a, 0.01 );
			const d = c.diode( a, 0, { saturation: 1e-14, emission: 1, series: 0.5 } );
			c.currentSource( 0, k, 0.02 );
			const led = c.diode( k, 0, { forward: 2.0, at: 0.02, emission: 2 } );
			c.step( 1e-6 );
			assert.ok( c.converged, `Newton iteration settles (${ c.iterations } iterations)` );
			close( assert, c.across[ d ], VT * Math.log( 0.01 / 1e-14 + 1 ) + 0.01 * 0.5, 1e-6, 'silicon diode with series resistance' );
			close( assert, c.current[ d ], 0.01, 1e-9, 'its current' );
			close( assert, c.across[ led ], 2.0, 1e-6, 'light-emitting diode at its rated current' );

		} );

		QUnit.test( 'a half-wave rectifier passes the peak less one diode drop', ( assert ) => {

			const c = new Circuit(), a = c.node(), b = c.node();
			c.voltageSource( a, 0, { amplitude: 10, frequency: 50 } );
			c.diode( a, b );
			c.resistor( b, 0, 1000 );
			let top = 0, bottom = 0;
			for ( let i = 0; i < 4000; i ++ ) {

				c.step( 1e-5 );
				top = Math.max( top, c.voltage[ b ] );
				bottom = Math.min( bottom, c.voltage[ b ] );
				if ( ! c.converged ) break;

			}

			assert.ok( c.converged, 'every step settles' );
			close( assert, top, peakThrough( 10, 1000, 1, 1e-14, VT ), 5e-3, 'output peak' );
			assert.ok( bottom > - 1e-6, `nothing gets through backwards (${ bottom } V)` );

		} );

		QUnit.test( 'a bridge rectifier passes both halves less two diode drops', ( assert ) => {

			const c = new Circuit(), a = c.node(), b = c.node(), p = c.node();
			c.voltageSource( a, b, { amplitude: 10, frequency: 50 } );
			c.diode( a, p );
			c.diode( b, p );
			c.diode( 0, a );
			c.diode( 0, b );
			c.resistor( p, 0, 1000 );
			let first = 0, second = 0;
			for ( let i = 0; i < 2000; i ++ ) {

				c.step( 1e-5 );
				if ( i < 1000 ) first = Math.max( first, c.voltage[ p ] );
				else second = Math.max( second, c.voltage[ p ] );

			}

			const expected = peakThrough( 10, 1000, 2, 1e-14, VT );
			close( assert, first, expected, 5e-3, 'peak on the positive half' );
			close( assert, second, expected, 5e-3, 'peak on the negative half' );

		} );

		QUnit.test( 'a transformer divides the voltage by its turns ratio', ( assert ) => {

			const c = new Circuit(), p = c.node(), s = c.node(), ratio = 230 / 12, peak = 230 * Math.SQRT2;
			c.voltageSource( p, 0, { amplitude: peak, frequency: 50 } );
			const t = c.transformer( p, 0, s, 0, { ratio, magnetising: 10 } );
			const load = c.resistor( s, 0, 10 );
			let vs = 0, ip = 0, hi = - Infinity, lo = Infinity;
			for ( let i = 0; i < 4000; i ++ ) {

				c.step( 1e-5 );
				vs = Math.max( vs, Math.abs( c.voltage[ s ] ) );
				ip = Math.max( ip, Math.abs( c.current[ t ] ) );
				if ( i >= 2000 ) {

					hi = Math.max( hi, c.current[ c.inner[ t ] ] );
					lo = Math.min( lo, c.current[ c.inner[ t ] ] );

				}

			}

			close( assert, vs, peak / ratio, 1e-3, 'secondary peak' );
			close( assert, ip, peak / ratio / 10 / ratio, 1e-5, 'primary current is the secondary current over the ratio' );
			close( assert, ( hi - lo ) / 2, peak / ( 2 * Math.PI * 50 * 10 ), 1e-4, 'magnetising current V / ω L, about the offset of switching on' );
			assert.ok( c.power[ load ] >= 0, 'the load takes power in' );

		} );

		QUnit.test( 'two coupled inductors behave as a transformer', ( assert ) => {

			const c = new Circuit(), p = c.node(), s = c.node(), k = 0.999;
			c.voltageSource( p, 0, { amplitude: 10, frequency: 1000 } );
			const l1 = c.inductor( p, 0, 1 ), l2 = c.inductor( s, 0, 0.01 );
			c.couple( l1, l2, k );
			c.resistor( s, 0, 1e6 );
			let top = 0, same = 0;
			for ( let i = 0; i < 4000; i ++ ) {

				c.step( 1e-6 );
				top = Math.max( top, Math.abs( c.voltage[ s ] ) );
				same += c.voltage[ s ] * c.voltage[ p ];

			}

			close( assert, top, 10 * k * 0.1, 0.01, 'unloaded secondary k √( L2 / L1 ) V1' );
			assert.ok( same > 0, 'wound the same way, the secondary is in phase' );

		} );

		QUnit.test( 'a battery sags under load and runs down', ( assert ) => {

			const c = new Circuit(), p = c.node();
			const b = c.battery( p, 0, { voltage: [ 0, 3.0, 0.5, 3.7, 1, 4.2 ], resistance: 0.1, capacity: 1, charge: 1 } );
			c.resistor( p, 0, 4.1 );
			c.step( 1e-3 );
			close( assert, c.current[ b ], - 1, 1e-6, 'it delivers 4.2 V / 4.2 Ω' );
			close( assert, c.voltage[ p ], 4.1, 1e-6, 'terminal voltage after its internal resistance' );
			close( assert, c.openVoltage( b, 0.25 ), 3.35, 1e-12, 'open-circuit voltage between the points of its curve' );
			c.run( 36, 36 );
			close( assert, c.soc[ b ], 1 - 36.001 / 3600, 2e-5, 'state of charge falls by the charge drawn' );

		} );

		QUnit.test( 'a transistor switches a load, and its body diode conducts backwards', ( assert ) => {

			const c = new Circuit(), supply = c.node(), d = c.node(), g = c.node();
			c.voltageSource( supply, 0, 12 );
			const load = c.resistor( supply, d, 12 );
			const drive = c.voltageSource( g, 0, 10 );
			const m = c.mosfet( d, 0, g, { threshold: 2, on: 0.01 } );
			c.step( 1e-6 );
			close( assert, c.current[ m ], 12 / 12.01, 1e-6, 'on: the load current' );
			close( assert, c.voltage[ d ], 12 * 0.01 / 12.01, 1e-6, 'on: drain near ground' );
			c.setValue( drive, 0 );
			c.step( 1e-6 );
			assert.ok( Math.abs( c.current[ load ] ) < 1e-6, `off: no current (${ c.current[ load ] } A)` );

			const r = new Circuit(), n = r.node(), dn = r.node();
			r.voltageSource( n, 0, - 5 );
			r.resistor( n, dn, 10 );
			const q = r.mosfet( dn, 0, 0 );
			r.step( 1e-6 );
			const body = r.current[ r.inner[ q ] ];
			assert.ok( body > 0.4 && body < 0.5, `the body diode carries ${ body } A from source to drain` );

		} );

		QUnit.test( 'a switch can be thrown at any time', ( assert ) => {

			const c = new Circuit(), a = c.node(), b = c.node();
			c.voltageSource( a, 0, 5 );
			const sw = c.switch( a, b, false );
			c.resistor( b, 0, 100 );
			c.step( 1e-3 );
			assert.ok( Math.abs( c.voltage[ b ] ) < 1e-5, 'open' );
			c.setSwitch( sw, true );
			assert.ok( c.closed( sw ), 'it reports itself closed' );
			c.step( 1e-3 );
			close( assert, c.voltage[ b ], 5 * 100 / 100.001, 1e-9, 'closed' );

		} );

	} );

	QUnit.module( 'fields', () => {

		QUnit.test( 'point and line charges', ( assert ) => {

			const q = new Charges(), out = new Float64Array( 3 );
			q.add( 0, 0, 1e-9 );
			const phi = q.field( 0.5, 0, out );
			close( assert, out[ 0 ], 1e-9 / ( 4 * Math.PI * EPSILON0 * 0.25 ), 1e-9, 'k q / r²' );
			close( assert, phi, 1e-9 / ( 4 * Math.PI * EPSILON0 * 0.5 ), 1e-9, 'k q / r' );
			q.clear();
			q.add( 0, 0, 1e-9, true );
			q.field( 0, 0.2, out );
			close( assert, out[ 1 ], 1e-9 / ( 2 * Math.PI * EPSILON0 * 0.2 ), 1e-9, 'λ / 2π ε0 r' );
			close( assert, q.potential( 0, 1 ), 0, 1e-12, 'zero a metre from a line' );
			const grid = new Float32Array( 6 ), ex = new Float32Array( 6 );
			q.grid( - 1, 1, 1, 2, 3, 2, grid, ex );
			close( assert, ex[ 1 ], 0, 1e-6, 'grid: no sideways field straight above' );

		} );

		QUnit.test( 'the field at the centre of a loop is μ0 I / 2R, and matches many short wires off its axis', ( assert ) => {

			const c = new Currents( 2048 ), out = new Float64Array( 3 ), ref = new Float64Array( 3 );
			c.loop( [ 0, 0, 0 ], [ 0, 0, 1 ], 0.05, 2 );
			c.field( 0, 0, 0, out );
			close( assert, out[ 2 ] / ( MU0 * 2 / 0.1 ), 1, 1e-12, 'centre' );
			c.field( 0, 0, 0.05, out );
			close( assert, out[ 2 ] / ( MU0 * 2 * 0.0025 / ( 2 * Math.pow( 0.005, 1.5 ) ) ), 1, 1e-12, 'on the axis' );

			const w = new Currents( 2048 ), n = 2000;
			for ( let i = 0; i < n; i ++ ) {

				const a0 = 2 * Math.PI * i / n, a1 = 2 * Math.PI * ( i + 1 ) / n;
				w.segment( [ 0.05 * Math.cos( a0 ), 0.05 * Math.sin( a0 ), 0 ], [ 0.05 * Math.cos( a1 ), 0.05 * Math.sin( a1 ), 0 ], 2 );

			}

			for ( const p of [[ 0.03, 0.01, 0.02 ], [ 0.08, - 0.02, - 0.03 ], [ 0.0001, 0, 0.01 ]] ) {

				c.field( p[ 0 ], p[ 1 ], p[ 2 ], out );
				w.field( p[ 0 ], p[ 1 ], p[ 2 ], ref );
				const err = Math.hypot( out[ 0 ] - ref[ 0 ], out[ 1 ] - ref[ 1 ], out[ 2 ] - ref[ 2 ] ) / Math.hypot( ref[ 0 ], ref[ 1 ], ref[ 2 ] );
				assert.ok( err < 1e-5, `exact loop against ${ n } wires at ${ p }: ${ err }` );

			}

		} );

		QUnit.test( 'inside a long solenoid the field is μ0 n I, and it matches a stack of loops', ( assert ) => {

			const R = 0.01, L = 1, N = 1000, out = new Float64Array( 3 ), ref = new Float64Array( 3 );
			const c = new Currents();
			c.solenoid( [ 0, 0, 0 ], [ 0, 0, 1 ], R, L, N, 1 );
			c.field( 0, 0, 0, out );
			close( assert, out[ 2 ] / ( MU0 * N / L ), 1, 3e-4, 'μ0 n I in the middle' );
			close( assert, out[ 2 ] / ( MU0 * N / L * L / Math.sqrt( L * L + 4 * R * R ) ), 1, 1e-9, 'exactly, for its length' );
			c.field( 0.002, 0.003, 0.2, out );
			close( assert, out[ 2 ] / ( MU0 * N / L ), 1, 1e-3, 'the same off the axis' );

			const s = new Currents( N );
			for ( let i = 0; i < N; i ++ ) s.loop( [ 0, 0, - L / 2 + L * ( i + 0.5 ) / N ], [ 0, 0, 1 ], R, 1 );
			for ( const p of [[ 0.005, 0, 0.2 ], [ 0, 0.02, 0.49 ], [ 0.008, 0, 0.52 ], [ 0.012, 0.012, - 0.51 ]] ) {

				c.field( p[ 0 ], p[ 1 ], p[ 2 ], out );
				s.field( p[ 0 ], p[ 1 ], p[ 2 ], ref );
				const err = Math.hypot( out[ 0 ] - ref[ 0 ], out[ 1 ] - ref[ 1 ], out[ 2 ] - ref[ 2 ] ) / ( MU0 * N / L );
				assert.ok( err < 1e-3, `current sheet against ${ N } loops at ${ p }: ${ err }` );

			}

		} );

		QUnit.test( 'a long straight wire gives μ0 I / 2π d round it', ( assert ) => {

			const c = new Currents(), out = new Float64Array( 3 );
			c.segment( [ 0, 0, - 100 ], [ 0, 0, 100 ], 5 );
			c.field( 0.1, 0, 0, out );
			close( assert, out[ 1 ] / ( MU0 * 5 / ( 2 * Math.PI * 0.1 ) ), 1, 1e-6, 'magnitude, round the wire by the right hand' );
			close( assert, out[ 0 ], 0, 1e-15, 'nothing outwards' );
			assert.strictEqual( c.near( 0.05, 0, 3, 0.06 ), 0, 'a point near the wire finds it' );

			const line = new Float64Array( 3 * 400 ), o = { step: 0.01 };
			const n = traceFieldLine( c, 0.1, 0, 0, line, o );
			assert.strictEqual( o.stopped, 'closed', `the line round it closes after ${ n } points` );
			let worst = 0;
			for ( let i = 0; i < n; i ++ ) worst = Math.max( worst, Math.abs( Math.hypot( line[ i * 3 ], line[ i * 3 + 1 ] ) - 0.1 ) );
			assert.ok( worst < 1e-5, `it stays on its circle (${ worst } m)` );

		} );

		QUnit.test( 'field lines of a dipole follow r = L sin²θ', ( assert ) => {

			const check = ( source, label ) => {

				let worst = 0, count = 0;
				for ( const direction of [ 1, - 1 ] ) {

					const line = new Float64Array( 3 * 2000 ), o = { step: 0.002, maxStep: 0.004, direction, sink: 0.005, bounds: [ - 1, - 1, - 1, 1, 1, 1 ] };
					const n = traceFieldLine( source, 0.1, 0, 0, line, o );
					for ( let i = 0; i < n; i ++ ) {

						const x = line[ i * 3 ], y = line[ i * 3 + 1 ], z = line[ i * 3 + 2 ], r = Math.hypot( x, y, z ), sin = Math.hypot( x, z ) / r;
						if ( r < 0.02 ) continue;
						worst = Math.max( worst, Math.abs( r / ( sin * sin ) / 0.1 - 1 ) );
						count ++;

					}

				}

				assert.ok( count > 50 && worst < 0.01, `${ label }: ${ count } points within ${ worst } of the curve` );

			};

			const e = new Charges();
			e.add( 0, 5e-4, 1e-9 );
			e.add( 0, - 5e-4, - 1e-9 );
			check( e, 'two charges' );
			const m = new Currents();
			m.loop( [ 0, 0, 0 ], [ 0, 1, 0 ], 1e-3, 1 );
			check( m, 'a small loop' );

		} );

		QUnit.test( 'a line from a charge ends on the opposite one', ( assert ) => {

			const e = new Charges(), seeds = new Float64Array( 3 * 8 ), line = new Float64Array( 3 * 4000 ), o = { step: 0.005, sink: 0.01 };
			e.add( - 0.2, 0, 1e-9 );
			e.add( 0.2, 0, - 1e-9 );
			seedRing( [ - 0.2, 0, 0 ], [ 0, 0, 1 ], 0.02, 8, seeds, 0.3 );
			const n = traceFieldLine( e, seeds[ 0 ], seeds[ 1 ], seeds[ 2 ], line, o );
			assert.strictEqual( o.stopped, 'sink', 'it stops on a charge' );
			close( assert, Math.hypot( line[ n * 3 - 3 ] - 0.2, line[ n * 3 - 2 ] ), 0, 0.01, 'the negative one' );
			seedLine( [ 0, 0, 0 ], [ 1, 0, 0 ], 4, seeds );
			close( assert, seeds[ 3 ], 0.375, 1e-12, 'seeds along a line' );

		} );

		QUnit.test( 'force on a wire and torque on a loop in a field', ( assert ) => {

			const c = new Currents(), out = new Float64Array( 3 ), net = new Float64Array( 3 );
			c.uniform[ 2 ] = 0.5;
			c.force( [ 0, 0, 0 ], [ 0.2, 0, 0 ], 3, out );
			close( assert, out[ 1 ], - 0.3, 1e-12, 'F = I L × B' );
			c.uniform[ 2 ] = 0;
			c.uniform[ 0 ] = 0.5;
			const h = 0.05, square = [ h, 0, h, h, 0, - h, - h, 0, - h, - h, 0, h ];
			c.torque( square, 2, [ 0, 0, 0 ], out, 8, net );
			close( assert, out[ 2 ], - 0.01, 1e-12, 'τ = m × B' );
			close( assert, Math.hypot( net[ 0 ], net[ 1 ], net[ 2 ] ), 0, 1e-12, 'no net force in a uniform field' );

		} );

		QUnit.test( 'a block magnet looks like a dipole from far away', ( assert ) => {

			const c = new Currents(), out = new Float64Array( 3 ), Br = 1.2, s = 0.01, M = Br / MU0, m = M * s * s * s;
			c.magnet( [ 0, 0, 0 ], [ 0, 0, 1 ], [ 1, 0, 0 ], [ s, s, s ], Br );
			c.field( 0, 0, 0.2, out );
			close( assert, out[ 2 ] / ( MU0 * m / ( 2 * Math.PI * 0.2 ** 3 ) ), 1, 0.005, 'on its axis' );
			c.field( 0.2, 0, 0, out );
			close( assert, out[ 2 ] / ( - MU0 * m / ( 4 * Math.PI * 0.2 ** 3 ) ), 1, 0.005, 'beside it' );
			c.field( 0, 0, 0, out );
			assert.ok( out[ 2 ] > 0.3 * Br && out[ 2 ] < Br, `inside a cube the field points along the magnetisation (${ out[ 2 ] } T)` );

		} );

	} );

} );
