// A four-cylinder engine without its block and head: crank train, valve train and timing drive, all running in step.
import { Scene, OrthographicCamera, Group, Quaternion, Euler, Vector3, Color } from 'naz.js';
import { Figure, ArcBall, Section, GasVolume, Spray, getStage, inkedMesh, palette, parts, label, labelSize, project, fadeWindow, smoothstep } from 'naz.js/explain';

const THROW = 43, ROD = 142, BORE = 86, DECK = 221;
const VALVE_X = 17.5, VALVE_Y = ( BORE / 2 - VALVE_X ) * Math.tan( 20 * Math.PI / 180 ); // head centre, on the pent roof
const TILT = 20 * Math.PI / 180, VALVE = 104, SPRING = 44, SEAT = 48, TAPPET = VALVE + 2.5, CAM_BASE = 15;
const DEG = Math.PI / 180;
// where each cylinder is in its four-stroke cycle relative to the first, for the firing order 1-3-4-2
const CYCLE = [ 0, - 540 * DEG, - 180 * DEG, - 360 * DEG ];
const INTAKE_PEAK = 108 * DEG, EXHAUST_PEAK = 612 * DEG;
const ROOF = BORE / 2 * Math.tan( TILT ); // height of the pent roof's ridge above the deck
const FULL = Math.PI * 4, IGNITION = Math.PI * 2 - 0.4; // the spark comes about 23 degrees before the piston tops out

const AIR = new Color( '#3C8BE0' ), MIXTURE = new Color( '#C9A227' ), EMBER = new Color( '#E0701F' ), SMOKE = new Color( '#4A4A4A' );

/**
 * Sets a cylinder's gas for a point in its four-stroke cycle: air drawn in and thinning as
 * the cylinder fills, mixture thickening as it is squeezed, a flame front that spreads from
 * the plug, and smoke pushed out.
 */
function breathe( gas, cycle, crown, time ) {

	const stroke = cycle / Math.PI, s = stroke % 1;
	gas.position.y = crown;
	gas.height = DECK + ROOF - crown;
	gas.flameCentre.set( 0, DECK + 12 - crown, 0 );
	gas.burnt.copy( SMOKE );
	let density, flame = - 100, heat = 0;
	if ( stroke < 1 ) {

		gas.charge.copy( AIR ).lerp( MIXTURE, 0.55 * smoothstep( 0.25, 0.9, s ) );
		density = 0.006 + 0.008 * s;

	} else if ( stroke < 2 ) {

		gas.charge.copy( AIR ).lerp( MIXTURE, 0.55 + 0.45 * smoothstep( 0, 0.5, s ) );
		density = 0.014 + 0.03 * s * s;

	} else if ( stroke < 3 ) {

		gas.charge.copy( MIXTURE );
		gas.burnt.copy( EMBER ).lerp( SMOKE, smoothstep( 0.25, 0.95, s ) ); // the burnt gas cools as it expands
		density = 0.034 - 0.02 * smoothstep( 0, 0.9, s );

	} else {

		gas.charge.copy( SMOKE );
		density = 0.01 * ( 1 - smoothstep( 0.1, 0.95, s ) ) + 0.0015;

	}

	if ( cycle > IGNITION && stroke < 3 ) {

		const burn = ( cycle - IGNITION ) / 1.5;
		flame = 4 + 170 * burn * burn;
		heat = 1 - smoothstep( Math.PI * 2 + 0.9, Math.PI * 3, cycle );

	} else if ( stroke >= 3 ) flame = 1e4;

	gas.set( density, flame, heat, time );

}

export function engineFigure( container, angleEl, viewEl ) {

	const P = palette();
	const steel = '#D2D2D2', dark = '#6A6A6A', iron = '#C9CDD2';
	const part = ( g, color, o ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, o ) );
	// on phones the many small parts of the valve train keep their edge lines but skip the outline pass, which halves their cost
	const small = getStage().coarsePointer ? { silhouettes: false } : {};

	const scene = new Scene();
	const root = new Group();
	scene.add( root );

	// --- block and head, shown or cut open on request
	const casting = new Group();
	const crankcase = part( parts.crankcaseGeometry( { cylinders: 4 } ), iron );
	const block = part( parts.cylinderBlockGeometry( { cylinders: 4, bore: BORE, deck: DECK } ), iron );
	const head = part( parts.cylinderHeadGeometry( { cylinders: 4, valves: 4, bore: BORE } ), iron );
	head.position.y = DECK;
	casting.add( crankcase, block, head );
	root.add( casting );
	const section = new Section( root );
	section.add( crankcase, { angle: 45, spacing: 9 } ).add( block, { angle: - 45, spacing: 9 } ).add( head, { angle: 45, spacing: 9 } );

	// --- crank train
	const shaft = parts.crankshaftGeometry( { throw: THROW } );
	const crank = new Group();
	crank.add( part( shaft.webs, P.c2 ), part( shaft.mains, P.c2 ), part( shaft.pins, P.c2 ), part( shaft.ends, P.c2 ) );
	root.add( crank );

	const pistonG = parts.pistonGeometry( { bore: BORE } );
	const rodG = parts.connectingRodGeometry( { length: ROD } );
	const pinG = parts.wristPinGeometry( pistonG.userData.pin );
	const clipG = parts.circlipGeometry();
	const ringG = pistonG.userData.rings.map( ( r ) => parts.pistonRingGeometry( { bore: BORE, height: r.height - 0.15 } ) );

	// --- valve train
	const valveG = parts.valveGeometry( { head: 16.5, length: VALVE } );
	const exhaustG = parts.valveGeometry( { head: 14, length: VALVE } );
	const springG = parts.springGeometry( { length: SPRING } );
	const retainerG = parts.retainerGeometry();
	const tappetG = parts.tappetGeometry();
	const plugG = parts.sparkPlugGeometry();

	const valves = [];
	const addValve = ( z, cylinder, exhaust ) => {

		const side = exhaust ? - 1 : 1;
		const axis = new Group();
		axis.position.set( side * VALVE_X, DECK + VALVE_Y, z );
		axis.rotation.z = - side * TILT; // stems lean outwards, intake to +X
		const valve = part( exhaust ? exhaustG : valveG, exhaust ? P.c5 : P.c3 );
		const spring = part( springG, steel, { threshold: 80 } );
		const retainer = part( retainerG, exhaust ? P.c5 : P.c3, small );
		const tappet = part( tappetG, steel, small );
		spring.position.y = SEAT;
		axis.add( valve, spring, retainer, tappet );
		root.add( axis );
		valves.push( { valve, spring, retainer, tappet, cylinder, peak: exhaust ? EXHAUST_PEAK : INTAKE_PEAK } );

	};

	const cylinders = shaft.centres.map( ( z, i ) => {

		const piston = new Group();
		piston.add( part( pistonG, P.c0 ), part( pinG, steel ) );
		pistonG.userData.rings.forEach( ( r, k ) => {

			const ring = part( ringG[ k ], dark, { silhouettes: false } );
			ring.position.y = r.y;
			ring.rotation.y = k * 2.1;
			piston.add( ring );

		} );
		for ( const side of [ 1, - 1 ] ) {

			const clip = part( clipG, '#4D4D4D', { silhouettes: false } );
			clip.position.z = side * ( pistonG.userData.pin.half + 0.6 );
			piston.add( clip );

		}

		const rod = new Group();
		rod.add( part( rodG.rod, P.c3 ), part( rodG.cap, P.c3 ), part( rodG.bolts, dark ) );
		piston.position.z = rod.position.z = z;
		root.add( piston, rod );

		for ( const dz of [ - 18, 18 ] ) {

			addValve( z + dz, i, false );
			addValve( z + dz, i, true );

		}

		const plug = new Group();
		plug.add( part( plugG.shell, steel ), part( plugG.insulator, '#F2F2F2' ), part( plugG.electrode, dark ) );
		plug.position.set( 0, DECK + 14, z );
		root.add( plug );

		const gas = new GasVolume( { radius: BORE / 2 - 0.3, cut: section.plane } );
		gas.position.z = z;
		root.add( gas );

		return { piston, rod, gas, phase: shaft.phases[ i ], cycle: CYCLE[ i ] };

	} );

	const drive = []; // the timing drive, hidden when it would stand in front of a cut

	// --- camshafts: each lobe's nose is set so it meets its tappet at that valve's peak
	const camX = VALVE_X + ( TAPPET + CAM_BASE ) * Math.sin( TILT ), camY = DECK + VALVE_Y + ( TAPPET + CAM_BASE ) * Math.cos( TILT );
	const frontZ = shaft.centres[ shaft.centres.length - 1 ] + 52 + 17 + 34; // middle of the crank nose
	const cams = [ 1, - 1 ].map( ( side ) => {

		const centres = [], noses = [];
		shaft.centres.forEach( ( z, i ) => {

			for ( const dz of [ - 18, 18 ] ) {

				centres.push( z + dz );
				noses.push( ( side > 0 ? 160 : 200 ) * DEG - ( ( side > 0 ? INTAKE_PEAK : EXHAUST_PEAK ) - CYCLE[ i ] ) / 2 );

			}

		} );
		const g = parts.camshaftGeometry( { centres, noses, base: CAM_BASE, span: [ centres[ 0 ] - 44, frontZ + 6 ] } );
		const cam = new Group();
		cam.add( part( g.shaft, P.c1 ), part( g.lobes, P.c1 ) );
		const pulley = part( parts.timingPulleyGeometry( { teeth: 40 } ), P.c4 );
		pulley.position.z = frontZ;
		cam.add( pulley );
		cam.position.set( side * camX, camY, 0 );
		root.add( cam );
		drive.push( pulley );
		return cam;

	} );

	// --- timing belt and flywheel
	const crankPulley = part( parts.timingPulleyGeometry( { teeth: 20, bore: 12 } ), P.c4 );
	crankPulley.position.z = frontZ;
	crank.add( crankPulley );
	drive.push( crankPulley );

	const path = parts.beltPath( [ { x: 0, y: 0, r: 20 }, { x: camX, y: camY, r: 40 }, { x: - camX, y: camY, r: 40 } ] );
	const BELT_PHASES = 8, pitch = path.length / Math.round( path.length / ( Math.PI * 2 ) );
	const belts = [];
	for ( let i = 0; i < BELT_PHASES; i ++ ) {

		const belt = part( parts.beltGeometry( path, { shift: i / BELT_PHASES * pitch } ), '#59626E', { threshold: 50 } );
		belt.position.z = frontZ;
		belt.visible = false;
		root.add( belt );
		belts.push( belt );

	}

	const flywheel = part( parts.flywheelGeometry(), P.c5 );
	flywheel.position.z = - ( shaft.centres[ shaft.centres.length - 1 ] + 52 + 17 + 13 + 11 );
	crank.add( flywheel );

	const camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 );
	camera.position.set( 0, 0, 2000 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.3, 0.85, 0 ) ) } );
	const k = {}, centre = new Vector3();

	const fig = new Figure( container, {
		aspect: 1,
		animated: true,
		control,
		label: 'A four-cylinder engine shown without its block: crankshaft, pistons, valves, camshafts and timing belt running together',
		params: { angle: 0, view: 0 },
		update( f, dt ) {

			f.params.angle = ( f.params.angle + dt * 2 ) % ( Math.PI * 4 ); // one full four-stroke cycle is two turns
			if ( f.angleSlider ) f.angleSlider.set( f.params.angle / ( Math.PI * 4 ), true );

		},
		draw( f ) {

			const half = 330, aspect = f.width / f.height, theta = f.params.angle;
			camera.left = - half * aspect;
			camera.right = half * aspect;
			camera.top = half;
			camera.bottom = - half;
			camera.updateProjectionMatrix();

			crank.rotation.z = theta;
			for ( const c of cylinders ) {

				parts.crankSlider( theta + c.phase, THROW, ROD, k );
				c.piston.position.y = k.pin;
				c.rod.position.x = k.x;
				c.rod.position.y = k.y;
				c.rod.rotation.z = k.lean;
				breathe( c.gas, ( ( theta + c.cycle ) % FULL + FULL ) % FULL, k.pin + 36, f.time );

			}

			for ( const cam of cams ) cam.rotation.z = theta / 2;
			for ( const v of valves ) {

				const lift = parts.camLift( ( theta + CYCLE[ v.cylinder ] - v.peak ) / 2, CAM_BASE );
				v.valve.position.y = - lift;
				v.retainer.position.y = SEAT + SPRING - lift;
				v.tappet.position.y = TAPPET - lift;
				v.spring.scale.y = ( SPRING - lift ) / SPRING;

			}

			// the belt moves at the crank pulley's rim speed; its teeth repeat every pitch
			const travel = ( ( theta * 20 / pitch ) % 1 + 1 ) % 1;
			const shown = Math.floor( travel * BELT_PHASES ) % BELT_PHASES;
			// views: bare mechanism, inside the castings, cut across the front cylinder, cut along the crankshaft
			const view = f.params.view, across = view === 2;
			casting.visible = view > 0;
			section.enabled = view > 1;
			if ( across ) section.local.normal.set( 0, 0, - 1 );
			else section.local.normal.set( 1, 0, 0 );
			section.local.constant = across ? shaft.centres[ shaft.centres.length - 1 ] : 0;
			for ( const d of drive ) d.visible = ! across;
			for ( let i = 0; i < BELT_PHASES; i ++ ) belts[ i ].visible = i === shown && ! across;

			// keep the engine's middle on the figure's centre however it is turned
			root.quaternion.copy( control.quaternion );
			root.position.set( 0, 0, 0 );
			root.updateMatrixWorld( true );
			root.position.copy( root.localToWorld( centre.set( 0, 150, 12 ) ) ).negate();
			root.updateMatrixWorld( true );
			section.update();
			f.renderScene( scene, camera );

		}
	} );

	if ( angleEl ) fig.angleSlider = fig.slider( angleEl, 'angle', {
		label: 'Crank angle',
		value: 0,
		map: ( t ) => t * Math.PI * 4,
		unmap: ( a ) => a / ( Math.PI * 4 ),
		format: ( t ) => `${ Math.round( t * 720 ) } degrees`,
		color: P.c2
	} );
	if ( viewEl ) fig.segmented( viewEl, 'view', [ 'Bare', 'In the block', 'Cut across', 'Cut along' ], { label: 'Engine view' } );

	return fig;

}

const STROKES = [ 'intake', 'compression', 'power', 'exhaust' ];

/**
 * One cylinder cut open along its centre line: the crankcase, barrel and head are sliced by a
 * live section plane while the moving parts inside stay whole, and the gas in the cylinder
 * changes colour through the four strokes.
 */
export function cutawayFigure( container, angleEl, cutEl ) {

	const P = palette();
	const steel = '#D2D2D2', dark = '#6A6A6A', iron = '#C9CDD2';
	const part = ( g, color, o ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, o ) );

	const scene = new Scene();
	const root = new Group();
	scene.add( root );

	// --- the parts that get cut
	const headG = parts.cylinderHeadGeometry( { bore: BORE } );
	const crankcase = part( parts.crankcaseGeometry(), iron );
	const barrel = part( parts.cylinderBarrelGeometry( { bore: BORE, deck: DECK } ), iron );
	const head = part( headG, iron );
	head.position.y = DECK;
	root.add( crankcase, barrel, head );

	const section = new Section( root, { normal: new Vector3( 0, 0, - 1 ) } );
	section.add( crankcase, { angle: 45, spacing: 9 } ).add( barrel, { angle: - 45, spacing: 9 } ).add( head, { angle: 45, spacing: 9 } );

	// --- crank train, with the shaft's nose turned to the back for the timing drive
	const shaft = parts.crankshaftGeometry( { cylinders: 1, throw: THROW, flange: false } );
	const crank = new Group();
	for ( const g of [ shaft.webs, shaft.mains, shaft.pins, shaft.ends ] ) crank.add( part( g.rotateY( Math.PI ), P.c2 ) );
	root.add( crank );

	const pistonG = parts.pistonGeometry( { bore: BORE } );
	const piston = new Group();
	piston.add( part( pistonG, P.c0 ), part( parts.wristPinGeometry( pistonG.userData.pin ), steel ) );
	pistonG.userData.rings.forEach( ( r, k ) => {

		const ring = part( parts.pistonRingGeometry( { bore: BORE, height: r.height - 0.15 } ), dark, { silhouettes: false } );
		ring.position.y = r.y;
		ring.rotation.y = 1 + k * 2.1;
		piston.add( ring );

	} );
	for ( const side of [ 1, - 1 ] ) {

		const clip = part( parts.circlipGeometry(), '#4D4D4D', { silhouettes: false } );
		clip.position.z = side * ( pistonG.userData.pin.half + 0.6 );
		piston.add( clip );

	}

	const rodG = parts.connectingRodGeometry( { length: ROD } );
	const rod = new Group();
	rod.add( part( rodG.rod, P.c3 ), part( rodG.cap, P.c3 ), part( rodG.bolts, dark ) );
	root.add( piston, rod );

	// --- valve train: one intake (+X) and one exhaust (-X) valve in the plane of the cut
	const vx = headG.userData.valve.x, vy = headG.userData.valve.y, camX = headG.userData.cam.x, camY = DECK + headG.userData.cam.y;
	const valves = [ 1, - 1 ].map( ( side ) => {

		const exhaust = side < 0, color = exhaust ? P.c5 : P.c3;
		const axis = new Group();
		axis.position.set( side * vx, DECK + vy, 0 );
		axis.rotation.z = - side * TILT;
		const valve = part( parts.valveGeometry( { head: exhaust ? 14.5 : 16.5, length: VALVE } ), color );
		const spring = part( parts.springGeometry( { length: SPRING } ), steel, { threshold: 80 } );
		const retainer = part( parts.retainerGeometry(), color );
		const tappet = part( parts.tappetGeometry(), steel );
		spring.position.y = SEAT;
		axis.add( valve, spring, retainer, tappet );
		root.add( axis );

		const peak = exhaust ? EXHAUST_PEAK : INTAKE_PEAK;
		const g = parts.camshaftGeometry( { centres: [ 0 ], noses: [ ( exhaust ? 200 : 160 ) * DEG - peak / 2 ], base: CAM_BASE, span: [ - 112, 62 ] } );
		const cam = new Group();
		cam.add( part( g.shaft, P.c1 ), part( g.lobes, P.c1 ) );
		const pulley = part( parts.timingPulleyGeometry( { teeth: 40 } ), P.c4 );
		pulley.position.z = - 100;
		cam.add( pulley );
		cam.position.set( side * camX, camY, 0 );
		root.add( cam );
		return { valve, spring, retainer, tappet, cam, peak };

	} );

	const plugG = parts.sparkPlugGeometry();
	const plug = new Group();
	plug.add( part( plugG.shell, steel ), part( plugG.insulator, '#F4F4F4' ), part( plugG.electrode, dark ) );
	plug.position.y = DECK + 14;
	root.add( plug );

	const crankPulley = part( parts.timingPulleyGeometry( { teeth: 20, bore: 12 } ), P.c4 );
	crankPulley.position.z = - 100;
	crank.add( crankPulley );
	const path = parts.beltPath( [ { x: 0, y: 0, r: 20 }, { x: camX, y: camY, r: 40 }, { x: - camX, y: camY, r: 40 } ] );
	const BELT_PHASES = 8, pitch = path.length / Math.round( path.length / ( Math.PI * 2 ) );
	const belts = [];
	for ( let i = 0; i < BELT_PHASES; i ++ ) {

		const belt = part( parts.beltGeometry( path, { shift: i / BELT_PHASES * pitch } ), '#59626E', { threshold: 50 } );
		belt.position.z = - 100;
		belt.visible = false;
		root.add( belt );
		belts.push( belt );

	}

	// --- the gas in the cylinder, and a port injector aimed at the back of the intake valve
	const gas = new GasVolume( { radius: BORE / 2 - 0.3, cut: section.plane } );
	root.add( gas );

	const injectorG = parts.injectorGeometry();
	const injector = new Group();
	injector.add( part( injectorG.body, steel ), part( injectorG.coil, '#3B4048' ) );
	injector.position.set( 58, DECK + 40, 0 );
	injector.rotation.z = - 62 * DEG;
	const spray = new Spray( { reach: 40, spread: 8 } );
	injector.add( spray );
	root.add( injector );

	const camera = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 );
	camera.position.set( 0, 0, 2000 );
	const control = new ArcBall( { quaternion: new Quaternion().setFromEuler( new Euler( 0.12, - 0.38, 0 ) ) } );
	const k = {}, centre = new Vector3(), tip = new Vector3();

	const fig = new Figure( container, {
		aspect: 0.9,
		animated: true,
		control,
		label: 'One engine cylinder cut open, showing the piston, valves and gas through the four strokes',
		params: { angle: 0, cut: 1 },
		update( f, dt ) {

			f.params.angle = ( f.params.angle + dt * 1.6 ) % ( Math.PI * 4 );
			if ( f.angleSlider ) f.angleSlider.set( f.params.angle / ( Math.PI * 4 ), true );

		},
		draw( f, ctx ) {

			const half = 272, aspect = f.width / f.height, theta = f.params.angle;
			camera.left = - half * aspect;
			camera.right = half * aspect;
			camera.top = half;
			camera.bottom = - half;
			camera.updateProjectionMatrix();

			crank.rotation.z = theta;
			parts.crankSlider( theta, THROW, ROD, k );
			piston.position.y = k.pin;
			rod.position.set( k.x, k.y, 0 );
			rod.rotation.z = k.lean;

			for ( const v of valves ) {

				const lift = parts.camLift( ( theta - v.peak ) / 2, CAM_BASE );
				v.cam.rotation.z = theta / 2;
				v.valve.position.y = - lift;
				v.retainer.position.y = SEAT + SPRING - lift;
				v.tappet.position.y = TAPPET - lift;
				v.spring.scale.y = ( SPRING - lift ) / SPRING;

			}

			const travel = ( ( theta * 20 / pitch ) % 1 + 1 ) % 1, shown = Math.floor( travel * BELT_PHASES ) % BELT_PHASES;
			for ( let i = 0; i < BELT_PHASES; i ++ ) belts[ i ].visible = i === shown;

			const stroke = theta / Math.PI, s = stroke % 1;
			breathe( gas, theta, k.pin + 36, f.time );
			gas.visible = f.params.cut > 0.5;
			spray.progress = ( stroke - 0.2 ) / 0.5 * 1.5; // fuel goes in while the intake valve is open

			root.quaternion.copy( control.quaternion );
			root.position.set( 0, 0, 0 );
			root.updateMatrixWorld( true );
			root.position.copy( root.localToWorld( centre.set( 0, 143, - 20 ) ) ).negate();
			root.updateMatrixWorld( true );
			section.enabled = f.params.cut > 0.5;
			section.update();
			f.renderScene( scene, camera );

			// overlay: the stroke's name, and the spark just before the power stroke
			const size = labelSize( 20 ), name = STROKES[ Math.floor( stroke ) % 4 ];
			const fade = Math.min( 1, Math.min( s, 1 - s ) / 0.08 );
			label( ctx, name, f.width - 16, f.height - size, { color: P.text, size, alpha: fade, align: 'right' } );

			const spark = fadeWindow( stroke, 1.86, 1.97, 0.02 );
			if ( spark > 0 && f.params.cut > 0.5 ) {

				const p = project( root.localToWorld( tip.set( 0, DECK + 13, 0 ) ), camera, f.width, f.height );
				ctx.save();
				ctx.globalAlpha = spark;
				ctx.translate( p.x, p.y );
				ctx.fillStyle = '#FFF6C8';
				ctx.strokeStyle = '#F2A72E';
				ctx.lineWidth = 1.5;
				ctx.beginPath();
				for ( let i = 0; i < 16; i ++ ) {

					const a = i / 16 * Math.PI * 2 + theta * 7, r = i % 2 ? 4 : 11;
					ctx.lineTo( r * Math.cos( a ), r * Math.sin( a ) );

				}

				ctx.closePath();
				ctx.fill();
				ctx.stroke();
				ctx.restore();

			}

		}
	} );

	if ( angleEl ) fig.angleSlider = fig.slider( angleEl, 'angle', {
		label: 'Crank angle',
		value: 0,
		map: ( t ) => t * Math.PI * 4,
		unmap: ( a ) => a / ( Math.PI * 4 ),
		format: ( t ) => `${ Math.round( t * 720 ) } degrees`,
		color: P.c2
	} );
	if ( cutEl ) fig.segmented( cutEl, 'cut', [ 'Whole', 'Cut open' ], { label: 'Cylinder view' } );

	return fig;

}
