import { WebGLRenderer } from 'naz.js';
import { ParticleGas, sortByDepth } from '../../../../examples/jsm/explain/sim/ParticleGas.js';
import { BarnesHut } from '../../../../examples/jsm/explain/sim/BarnesHut.js';
import { NBody } from '../../../../examples/jsm/explain/sim/NBody.js';
import { SPH, sunflower } from '../../../../examples/jsm/explain/sim/SPH.js';
import { TrailBuffer } from '../../../../examples/jsm/explain/sim/TrailBuffer.js';
import { Chain, ModalString, lennardJones } from '../../../../examples/jsm/explain/sim/springs.js';
import { Diffusion1D, BoundaryLayer } from '../../../../examples/jsm/explain/sim/fields1d.js';
import { FluidGrid } from '../../../../examples/jsm/explain/sim/FluidGrid.js';
import { AirfoilFlow } from '../../../../examples/jsm/explain/sim/AirfoilFlow.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b } (±${ eps })` );

// Deterministic generator so the statistical tests never flake.
function mulberry32( seed ) {

	return () => {

		seed |= 0;
		seed = seed + 0x6D2B79F5 | 0;
		let t = Math.imul( seed ^ seed >>> 15, 1 | seed );
		t = t + Math.imul( t ^ t >>> 7, 61 | t ) ^ t;
		return ( ( t ^ t >>> 14 ) >>> 0 ) / 4294967296;

	};

}

export default QUnit.module( 'Explain', () => {

	QUnit.module( 'sim', () => {

		QUnit.test( 'ParticleGas conserves momentum and energy in a periodic box', ( assert ) => {

			const gas = new ParticleGas( { count: 800, dimensions: 3, radius: 0.03, boundary: [ 'periodic', 'periodic', 'periodic' ], random: mulberry32( 1 ) } );
			const e0 = gas.kineticEnergy();
			for ( let s = 0; s < 300; s ++ ) gas.step( 0.005 );
			const p = [ 0, 0, 0 ];
			for ( let i = 0; i < gas.count; i ++ ) for ( let k = 0; k < 3; k ++ ) p[ k ] += gas.velocity[ i * 3 + k ];
			assert.ok( gas.collisions > 100, `collisions happened (${ gas.collisions })` );
			close( assert, gas.kineticEnergy(), e0, 1e-4 * e0, 'elastic collisions keep kinetic energy' );
			close( assert, Math.hypot( ...p ), 0, 1e-3, 'total momentum stays zero' );

		} );

		QUnit.test( 'ParticleGas wall pressure matches the dilute-gas law', ( assert ) => {

			// P V = N <v²> / d for a dilute gas (unit masses)
			const gas = new ParticleGas( { count: 400, dimensions: 3, radius: 0.004, random: mulberry32( 2 ) } );
			for ( let s = 0; s < 100; s ++ ) gas.step( 0.004 );
			gas.resetImpulses();
			const T = 2, dt = 0.004;
			for ( let s = 0; s < T / dt; s ++ ) gas.step( dt );
			const area = 6 * 4, volume = 8;
			const pressure = gas.wallImpulse.reduce( ( a, b ) => a + b, 0 ) / ( area * T );
			const expected = gas.count * 2 * gas.kineticEnergy() / ( 3 * volume );
			close( assert, pressure, expected, 0.08 * expected, 'measured pressure' );

		} );

		QUnit.test( 'ParticleGas never leaves spheres overlapping', ( assert ) => {

			const gas = new ParticleGas( { count: 600, dimensions: 2, radius: 0.02, random: mulberry32( 3 ) } );
			for ( let s = 0; s < 200; s ++ ) gas.step( 0.004 );
			let minD = Infinity;
			for ( let i = 0; i < gas.count; i ++ ) for ( let j = i + 1; j < gas.count; j ++ ) {

				minD = Math.min( minD, Math.hypot( gas.position[ 2 * i ] - gas.position[ 2 * j ], gas.position[ 2 * i + 1 ] - gas.position[ 2 * j + 1 ] ) );

			}

			assert.ok( minD > 0.9 * 2 * gas.radius, `closest pair ${ minD } vs diameter ${ 2 * gas.radius }` );

		} );

		QUnit.test( 'sortByDepth orders far to near', ( assert ) => {

			const rand = mulberry32( 4 );
			const depth = Float32Array.from( { length: 1000 }, () => rand() * 10 - 5 );
			const order = sortByDepth( depth, new Uint32Array( 1000 ) );
			let ok = true;
			for ( let i = 1; i < 1000; i ++ ) if ( depth[ order[ i ] ] > depth[ order[ i - 1 ] ] + 10 / 65535 ) ok = false;
			assert.ok( ok, 'depths are non-increasing (to 16-bit key precision)' );
			assert.strictEqual( new Set( order ).size, 1000, 'a permutation' );

		} );

		QUnit.test( 'Barnes–Hut agrees with the direct sum', ( assert ) => {

			const rand = mulberry32( 5 ), n = 500;
			const x = Float64Array.from( { length: 2 * n }, () => rand() * 2 - 1 );
			const m = Float64Array.from( { length: n }, () => 0.5 + rand() );
			const tree = new BarnesHut( n );
			tree.build( x, m, n );
			const out = new Float64Array( 2 );
			const rms = ( theta ) => {

				let e2 = 0, a2 = 0;
				for ( let i = 0; i < n; i += 3 ) {

					let ax = 0, ay = 0;
					for ( let j = 0; j < n; j ++ ) {

						if ( j === i ) continue;
						const dx = x[ 2 * j ] - x[ 2 * i ], dy = x[ 2 * j + 1 ] - x[ 2 * i + 1 ];
						const r2 = dx * dx + dy * dy + 0.01;
						const f = m[ j ] / ( r2 * Math.sqrt( r2 ) );
						ax += f * dx;
						ay += f * dy;

					}

					tree.accel( i, theta, 0.1, out );
					e2 += ( out[ 0 ] - ax ) ** 2 + ( out[ 1 ] - ay ) ** 2;
					a2 += ax * ax + ay * ay;

				}

				return Math.sqrt( e2 / a2 );

			};

			assert.ok( rms( 1e-3 ) < 1e-9, 'tiny opening angle is the exact sum' );
			assert.ok( rms( 0.3 ) < 0.005, `θ = 0.3: RMS error ${ rms( 0.3 ) }` );
			assert.ok( rms( 0.5 ) < 0.015, `θ = 0.5: RMS error ${ rms( 0.5 ) }` );

		} );

		QUnit.test( 'NBody circular orbit has the Kepler period and conserves energy', ( assert ) => {

			const sim = new NBody( { count: 2, G: 1, contact: 'none' } );
			sim.set( 0, { position: [ 0, 0 ], velocity: [ 0, 0 ], mass: 1 } );
			sim.set( 1, { position: [ 1, 0 ], velocity: [ 0, 1 ], mass: 1e-9 } );
			const e0 = sim.energy();
			const h = 1e-3;
			let prevY = 0, crossings = 0, tCross = 0;
			while ( crossings < 2 ) {

				sim.step( h );
				const y = sim.position[ 3 ];
				if ( prevY < 0 && y >= 0 ) {

					crossings ++;
					tCross = sim.time - h * y / ( y - prevY );

				}

				prevY = y;

			}

			close( assert, tCross, 2 * 2 * Math.PI, 1e-3, 'two periods of 2π' );
			close( assert, sim.energy(), e0, 1e-6 * Math.abs( e0 ), 'energy' );

		} );

		QUnit.test( 'NBody bodies stick on contact and keep momentum', ( assert ) => {

			const sim = new NBody( { count: 2, G: 0, contact: 'stick' } );
			sim.set( 0, { position: [ - 1, 0 ], velocity: [ 1, 0 ], mass: 3, radius: 0.1 } );
			sim.set( 1, { position: [ 1, 0 ], velocity: [ - 1, 0 ], mass: 1, radius: 0.1 } );
			for ( let s = 0; s < 2000; s ++ ) sim.step( 1e-3 );
			close( assert, sim.velocity[ 0 ], 0.5, 1e-9, 'heavy body after contact' );
			close( assert, sim.velocity[ 2 ], 0.5, 1e-9, 'light body moves with it' );
			close( assert, sim.position[ 2 ] - sim.position[ 0 ], 0.2, 1e-9, 'touching, not overlapping' );

		} );

		QUnit.test( 'SPH blob holds together and conserves momentum', ( assert ) => {

			const sph = new SPH( { capacity: 300, h: 1, K: 20, G: 2, materials: [ { density: 1 } ] } );
			const pts = sunflower( 250, 8.9 );
			for ( let i = 0; i < 250; i ++ ) sph.add( pts[ 2 * i ], pts[ 2 * i + 1 ], 0.3, 0 );
			for ( let s = 0; s < 300; s ++ ) sph.step( 0.01 );
			let px = 0, py = 0, rmax = 0, cx = 0, cy = 0;
			for ( let i = 0; i < sph.count; i ++ ) {

				px += sph.mass[ i ] * sph.velocity[ 2 * i ];
				py += sph.mass[ i ] * sph.velocity[ 2 * i + 1 ];
				cx += sph.position[ 2 * i ] / sph.count;
				cy += sph.position[ 2 * i + 1 ] / sph.count;

			}

			for ( let i = 0; i < sph.count; i ++ ) rmax = Math.max( rmax, Math.hypot( sph.position[ 2 * i ] - cx, sph.position[ 2 * i + 1 ] - cy ) );
			const total = 250 * 0.3;
			close( assert, px, total, 0.02 * total, 'x momentum (Barnes–Hut is approximate)' );
			close( assert, py, 0, 0.02 * total, 'y momentum' );
			assert.ok( rmax < 14, `no particle flew off (max radius ${ rmax })` );
			assert.ok( sph.density.slice( 0, 250 ).every( Number.isFinite ), 'finite densities' );

		} );

		QUnit.test( 'TrailBuffer samples on simulated time and splits at breaks', ( assert ) => {

			const t = new TrailBuffer( 1, 10, 2, 0.1 );
			let stored = 0;
			for ( let i = 0; i < 100; i ++ ) if ( t.record( [ i, 0 ], 1 / 60 ) ) stored ++;
			close( assert, stored, 17, 1, 'about one sample per 0.1 s over 100 frames at 60 Hz' );
			t.breakTrack( 0 );
			t.push( [ 1000, 0 ] );
			let pieces = 0;
			t.forEachPiece( 0, () => pieces ++ );
			assert.strictEqual( pieces, 2 );

		} );

		QUnit.test( 'Chain fundamental frequency matches theory', ( assert ) => {

			const N = 20, k = 400;
			const c = new Chain( { count: N, stiffness: k } );
			for ( let i = 0; i < N; i ++ ) c.displacement[ i ] = Math.sin( Math.PI * ( i + 1 ) / ( N + 1 ) );
			const w = 2 * Math.sqrt( k ) * Math.sin( Math.PI / ( 2 * ( N + 1 ) ) );
			const e0 = c.energy();
			const h = 1e-3;
			let prev = c.displacement[ 9 ], crossings = 0, first = 0, last = 0;
			while ( c.time < 10 ) {

				c.step( h );
				const y = c.displacement[ 9 ];
				if ( prev > 0 && y <= 0 ) {

					const t = c.time - h * y / ( y - prev );
					if ( crossings === 0 ) first = t;
					last = t;
					crossings ++;

				}

				prev = y;

			}

			close( assert, ( last - first ) / ( crossings - 1 ), 2 * Math.PI / w, 1e-4, 'period' );
			close( assert, c.energy(), e0, 1e-4 * e0, 'energy' );

		} );

		QUnit.test( 'ModalString starts as the pluck shape and mirrors after half a period', ( assert ) => {

			const s = new ModalString( { modes: 400, frequency: 1, decay: 0 } );
			s.pluck( 0.3, 1 );
			let e0 = 0, e1 = 0;
			for ( let x = 0.05; x < 1; x += 0.05 ) {

				e0 = Math.max( e0, Math.abs( s.displacement( x, 0 ) - ModalString.heldShape( x, 0.3, 1 ) ) );
				e1 = Math.max( e1, Math.abs( s.displacement( x, 0.5 ) + s.displacement( 1 - x, 0 ) ) );

			}

			assert.ok( e0 < 0.01, `pluck shape error ${ e0 }` );
			assert.ok( e1 < 1e-9, `half-period mirror error ${ e1 }` );

		} );

		QUnit.test( 'Lennard-Jones force vanishes at the potential minimum', ( assert ) => {

			close( assert, lennardJones( Math.pow( 2, 1 / 6 ) ), 0, 1e-12, 'zero force at 2^(1/6) σ' );
			assert.ok( lennardJones( 1 ) > 0 && lennardJones( 1.5 ) < 0, 'repulsive inside, attractive outside' );

		} );

		QUnit.test( 'Diffusion1D conserves mass and spreads like 2Dt', ( assert ) => {

			const d = new Diffusion1D( { cells: 400, length: 20, diffusivity: 0.5 } );
			for ( let i = 0; i < 400; i ++ ) {

				const x = ( i + 0.5 ) * d.dx - 10;
				d.value[ i ] = Math.exp( - x * x / 0.5 );

			}

			const variance = () => {

				let m = 0, s = 0;
				for ( let i = 0; i < 400; i ++ ) {

					const x = ( i + 0.5 ) * d.dx - 10;
					m += d.value[ i ];
					s += d.value[ i ] * x * x;

				}

				return s / m;

			};

			const m0 = d.total(), v0 = variance();
			for ( let s = 0; s < 100; s ++ ) d.step( 0.02 ); // large steps: Crank–Nicolson stays stable
			close( assert, d.total(), m0, 1e-9 * m0, 'mass' );
			close( assert, variance() - v0, 2 * 0.5 * 2, 0.01, 'variance growth 2 D t' );

		} );

		QUnit.test( 'ParticleGas bounces off uneven ground without losing energy', ( assert ) => {

			const ground = ( x, z ) => - 0.5 + 0.15 * Math.sin( 4 * x ) * Math.cos( 3 * z ), random = mulberry32( 3 );
			const gas = new ParticleGas( { count: 300, radius: 0.02, boundary: [ 'periodic', 'wall', 'periodic' ], random, ground } );
			let hits = 0;
			gas.onGroundHit = () => hits ++;
			const energy = gas.kineticEnergy(), lowest = () => {

				let gap = Infinity;
				for ( let i = 0; i < 300; i ++ ) gap = Math.min( gap, gas.position[ 3 * i + 1 ] - ground( gas.position[ 3 * i ], gas.position[ 3 * i + 2 ] ) );
				return gap;

			};

			assert.ok( lowest() >= 0.02 - 1e-6, 'nothing starts inside the ground' );
			for ( let s = 0; s < 400; s ++ ) gas.step( 0.004 );
			assert.ok( hits > 50, `${ hits } strikes` );
			assert.ok( lowest() >= 0.02 - 1e-5, 'nothing is ever left inside it' );
			close( assert, gas.kineticEnergy(), energy, 1e-3 * energy, 'the bounces are elastic' );

		} );

		QUnit.test( 'BoundaryLayer thickness follows Blasius', ( assert ) => {

			const nu = 0.002;
			const bl = new BoundaryLayer( { nx: 120, ny: 60, length: 2, height: 0.4, viscosity: nu } );
			for ( let s = 0; s < 400; s ++ ) bl.step( 0.05 ); // 20 time units: steady
			const i = 60, x = i * bl.dx;
			const blasius = 4.91 * Math.sqrt( nu * x );
			close( assert, bl.thickness( i ), blasius, 0.08 * blasius, 'δ99 at x = 1' );
			const shear = 0.332 / Math.sqrt( nu * x );
			close( assert, bl.wallShear( i ), shear, 0.08 * shear, 'wall shear at x = 1' );

		} );

		QUnit.test( 'AirfoilFlow solves its Poisson equation exactly', ( assert ) => {

			const f = new AirfoilFlow( { radial: 24, around: 32 } );
			const { ns, nt, ds, dth } = f;
			const ex = new Float64Array( ns * nt ), rhs = new Float64Array( ns * nt ), out = new Float64Array( ns * nt );
			for ( let j = 0; j < ns; j ++ ) for ( let i = 0; i < nt; i ++ ) ex[ j * nt + i ] = Math.sin( 3 * i * dth ) * Math.exp( - j * ds ) + ( j * ds ) ** 2;
			for ( let j = 1; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) {

				const k = j * nt + i, ip = j * nt + ( i + 1 ) % nt, im = j * nt + ( i - 1 + nt ) % nt;
				rhs[ k ] = ( ex[ k + nt ] - 2 * ex[ k ] + ex[ k - nt ] ) / ( ds * ds ) + ( ex[ ip ] - 2 * ex[ k ] + ex[ im ] ) / ( dth * dth );

			}

			f._poisson( out, rhs, ex.subarray( 0, nt ), ex.subarray( ( ns - 1 ) * nt ) );
			let err = 0;
			for ( let k = 0; k < ns * nt; k ++ ) err = Math.max( err, Math.abs( out[ k ] - ex[ k ] ) );
			assert.ok( err < 1e-10, `largest error ${ err }` );

		} );

		QUnit.test( 'AirfoilFlow conserves circulation and gives no lift to a symmetric wing at zero angle', ( assert ) => {

			const sym = new AirfoilFlow( { radial: 40, around: 64, camber: 0, angle: 0, reynolds: 500 } );
			while ( sym.time < 0.6 ) sym.step();
			const F = sym.forces();
			assert.ok( Math.abs( F.cl ) < 1e-6, `lift coefficient ${ F.cl }` );
			assert.ok( F.cd > 0, `drag coefficient ${ F.cd } is positive` );

			const lifting = new AirfoilFlow( { radial: 40, around: 64, angle: 8 * Math.PI / 180, reynolds: 500 } );
			while ( lifting.time < 0.6 ) lifting.step();
			assert.ok( Math.abs( lifting.circulation ) < 1e-3, `total circulation stays zero (${ lifting.circulation })` );
			assert.ok( lifting.forces().cl > 0.1, 'a wing at eight degrees lifts' );
			const p = lifting.computePressure();
			let pmax = - Infinity;
			for ( let i = 0; i < lifting.nt; i ++ ) pmax = Math.max( pmax, p[ i ] );
			assert.ok( Math.abs( pmax / 0.5 - 1 ) < 0.15, `pressure coefficient at the stagnation point ${ pmax / 0.5 } is close to 1` );

		} );

		QUnit.test( 'FluidGrid reproduces Poiseuille flow (GPU)', ( assert ) => {

			let renderer;
			try {

				renderer = new WebGLRenderer();

			} catch {

				assert.expect( 0 );
				return;

			}

			const g = new FluidGrid( { renderer, nx: 8, ny: 32, boundaryX: 'periodic', boundaryY: 'wall', viscosity: 0.2, pressureIterations: 4,
				glsl: { force: 'vec2 force( vec2 p, float t ) { return vec2( 1.6, 0.0 ); }' } } );
			if ( ! g.supported ) {

				assert.expect( 0 );
				renderer.dispose();
				return;

			}

			while ( g.time < 3 ) g.step();
			const d = g.readAll();
			let err = 0;
			for ( let j = 0; j < 32; j ++ ) {

				const y = ( j + 0.5 ) / 32;
				err = Math.max( err, Math.abs( d[ ( j * 8 + 3 ) * 4 ] - 4 * y * ( 1 - y ) ) );

			}

			assert.ok( err < 0.01, `max error against u = f/(2ν) y (1 − y): ${ err }` );
			g.dispose();
			renderer.dispose();

		} );

	} );

} );
