// Pressure: molecules striking a solid, the push that many small impacts add up to, and pressure
// drawn as colour, as contour lines and as a landscape that parcels of air roll across.
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Curve, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, TubeGeometry, Vector3, Vector4 } from 'naz.js';
import { Figure, Handle, Orbit, HeadlightMaterial, palette, withAlpha, shade, label, labelSize, arrowPath, line, circle, feather, parts, smoothstep, fadeWindow, clamp } from 'naz.js/explain';
import { ParticleGas, createParticlePoints, AirfoilFlow, glslPressureMap } from 'naz.js/explain/sim';
import { stage, part } from '../../common.js';

const TAU = Math.PI * 2;

// --- small shared helpers ------------------------------------------------------------------

/**
 * A repeatable random number generator, so that every visit starts from the same arrangement.
 *
 * @param {number} seed
 * @return {function():number} Values in [0, 1).
 */
function seeded( seed ) {

	let a = seed >>> 0;
	return () => {

		a = ( a + 0x6D2B79F5 ) | 0;
		let t = Math.imul( a ^ ( a >>> 15 ), 1 | a );
		t = ( t + Math.imul( t ^ ( t >>> 7 ), 61 | t ) ) ^ t;
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;

	};

}

const _p = /*@__PURE__*/ new Vector3();

/**
 * Where a point in an object's own coordinates lands on the figure, written into `out`.
 *
 * @param {{width: number, height: number}} f
 * @param {Object3D} object
 * @param {Camera} camera
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {{x: number, y: number}} out
 * @return {{x: number, y: number}} `out`, in CSS pixels.
 */
function toScreen( f, object, camera, x, y, z, out ) {

	_p.set( x, y, z ).applyMatrix4( object.matrixWorld ).project( camera );
	out.x = ( _p.x * 0.5 + 0.5 ) * f.width;
	out.y = ( - _p.y * 0.5 + 0.5 ) * f.height;
	return out;

}

const ARROW = { width: 3, headWidth: 12, headLength: 12 };

/**
 * A filled arrow whose head shrinks with it, so that a short arrow stays an arrow.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {number} [width=3] - Shaft width, px.
 * @param {?string} [outline] - Stroke drawn round the arrow.
 */
function scaledArrow( ctx, x0, y0, x1, y1, color, width = 3, outline = null ) {

	const length = Math.hypot( x1 - x0, y1 - y0 );
	if ( length < 0.5 ) return;
	const k = Math.min( 1, length / ( width * 6 ) );
	ARROW.width = width * ( 0.5 + 0.5 * k );
	ARROW.headWidth = width * 3.6 * k + 1;
	ARROW.headLength = width * 4 * k + 1;
	arrowPath( ctx, x0, y0, x1, y1, ARROW );
	ctx.fillStyle = color;
	ctx.fill();
	if ( outline ) {

		ctx.strokeStyle = outline;
		ctx.lineWidth = 1.2;
		ctx.stroke();

	}

}

// --- molecules and a solid block -----------------------------------------------------------

const GAS_COUNT = 9000, GAS_RADIUS = 0.012, CUBE = 0.4, GLOWS = 192, GLOW_LIFE = 0.36;
const FACE_FORCE = GAS_COUNT / ( 8 - 8 * CUBE ** 3 ) / 3 * 4 * CUBE * CUBE; // pressure of the full gas times one face
const DASH = [ 3, 4 ], DOTS = [ 2, 5 ];
const CORNERS = [];
for ( let k = 0; k < 8; k ++ ) CORNERS.push( { x: 0, y: 0 } );
const EDGES = [ 0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7 ];

let arrowShaft = null, arrowHead = null;
const HEAD = 0.12;

/**
 * A solid arrow in two pieces, so that the shaft can be stretched without the head changing shape.
 * It points along +Y from the origin, and `setLength` gives it its length.
 *
 * @param {string} color
 * @return {Group}
 */
function solidArrow( color ) {

	if ( arrowShaft === null ) {

		arrowShaft = parts.revolve( [[ 0, 0 ], [ 0.024, 0 ], [ 0.024, 1 ], [ 0, 1 ]], 20 );
		arrowHead = parts.revolve( [[ 0, 0 ], [ 0.062, 0 ], [ 0, HEAD ]], 24 );

	}

	const group = new Group(), shaft = part( arrowShaft, color ), head = part( arrowHead, color );
	group.add( shaft, head );
	group.setLength = ( length ) => {

		group.visible = length > 0.015;
		const k = Math.min( 1, length / ( HEAD * 1.7 ) );
		group.scale.setScalar( k );
		const body = Math.max( 1e-3, length / Math.max( k, 1e-3 ) - HEAD );
		shaft.scale.y = body;
		head.position.y = body;

	};

	return group;

}

/**
 * A gas of hard spheres in a closed box, seen with a solid block in the middle of it or with a
 * marked-off parcel of the gas itself.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {string} o.label
 * @param {boolean} [o.top=false] - Look straight down instead of offering a view to turn.
 * @param {boolean} [o.block=true] - Put the solid block in.
 * @param {boolean} [o.arrows=false] - Show the averaged push on each face.
 * @param {number} [o.arrowScale=0.42] - Arrow length, in box units, for the push of the full gas at rest.
 * @param {number} [o.dense=0.5] - Share of the molecules that start in the left half.
 * @param {boolean} [o.movable=false] - Let the block slide along X under the impacts.
 * @param {boolean} [o.parcel=false] - Mark a parcel of gas and measure the net push on it.
 * @param {HTMLElement} timeEl - Slot for the speed slider.
 * @param {HTMLElement} [extraEl] - Slot for the second slider.
 * @return {Figure}
 */
function gasFigure( container, o, timeEl, extraEl ) {

	const P = palette(), top = !! o.top, block = o.block !== false, dense = o.dense === undefined ? 0.5 : o.dense;
	const { scene, root, camera, control, frame } = stage( top ? { euler: [ 0, 0, 0 ], drag: false } : { euler: [ 0.52, - 0.62, 0 ] } );
	const random = seeded( 11 );
	const gas = new ParticleGas( { count: GAS_COUNT, radius: GAS_RADIUS, speed: 1, random } );
	const points = createParticlePoints( GAS_COUNT, { radius: 0.0075, color: '#707070', highlightColor: P.c5 } );
	const highlight = new Float32Array( GAS_COUNT );
	points.material.transparent = true; // the soft rim of each dot blends with what is behind it
	root.add( points );

	const body = new Group(), arrows = [];
	const faceForce = new Float64Array( 6 ), faceImpulse = new Float64Array( 6 );
	if ( block ) {

		body.add( part( parts.finish( new BoxGeometry( 2 * CUBE, 2 * CUBE, 2 * CUBE ) ), P.c0 ) );
		root.add( body );
		if ( o.arrows ) {

			const up = new Vector3( 0, 1, 0 ), inward = new Vector3();
			for ( let j = 0; j < 6; j ++ ) {

				const a = solidArrow( P.ink );
				inward.set( 0, 0, 0 ).setComponent( j >> 1, j & 1 ? - 1 : 1 );
				a.quaternion.setFromUnitVectors( up, inward );
				a.setLength( 0 );
				body.add( a );
				arrows.push( a );

			}

		}

	}

	// flashes where molecules strike the block: face, place on the face, age in seconds
	const glowFace = new Int8Array( GLOWS ).fill( - 1 ), glowU = new Float32Array( GLOWS ), glowV = new Float32Array( GLOWS ), glowAge = new Float32Array( GLOWS ).fill( 9 );
	let glowNext = 0;

	let cx = 0, cv = 0, live = GAS_COUNT;
	let momentumX = 0, momentumY = 0, forceX = 0, forceY = 0, fresh = true;

	function arrange() {

		gas.count = GAS_COUNT;
		gas.randomize( 1 );
		const x = gas.position, r = GAS_RADIUS, span = 1 - 2 * r;
		for ( let i = 0; i < GAS_COUNT; i ++ ) {

			for ( let tries = 0; tries < 60; tries ++ ) {

				x[ 3 * i ] = random() < dense ? - 1 + r + random() * span : r + random() * span;
				x[ 3 * i + 1 ] = - 1 + r + random() * 2 * span;
				x[ 3 * i + 2 ] = - 1 + r + random() * 2 * span;
				if ( ! block || Math.max( Math.abs( x[ 3 * i ] ), Math.abs( x[ 3 * i + 1 ] ), Math.abs( x[ 3 * i + 2 ] ) ) > CUBE + r ) break;

			}

		}

		gas.count = live;
		cx = cv = 0;
		forceX = forceY = 0;
		fresh = true;
		faceForce.fill( block && dense === 0.5 ? FACE_FORCE * live / GAS_COUNT : 0 );
		glowAge.fill( 9 );

	}

	// molecules that have entered the block are put back on the face they came through and
	// thrown back as from a wall moving with the block
	function strike( dt ) {

		const x = gas.position, v = gas.velocity, e = CUBE + GAS_RADIUS;
		let push = 0;
		faceImpulse.fill( 0 );
		for ( let i = 0; i < live; i ++ ) {

			const o3 = 3 * i, px = x[ o3 ] - cx, py = x[ o3 + 1 ], pz = x[ o3 + 2 ];
			const ax = Math.abs( px ), ay = Math.abs( py ), az = Math.abs( pz );
			if ( ax >= e || ay >= e || az >= e ) continue;
			const dx = e - ax, dy = e - ay, dz = e - az;
			const k = dx < dy ? ( dx < dz ? 0 : 2 ) : ( dy < dz ? 1 : 2 );
			const rel = k === 0 ? px : ( k === 1 ? py : pz ), side = rel > 0 ? 1 : 0, sign = side ? 1 : - 1;
			const wall = k === 0 ? cv : 0, speed = v[ o3 + k ] - wall;
			x[ o3 + k ] = ( k === 0 ? cx : 0 ) + sign * e;
			if ( sign * speed >= 0 ) continue;
			v[ o3 + k ] = wall - speed;
			const impulse = 2 * Math.abs( speed );
			faceImpulse[ k * 2 + side ] += impulse;
			if ( k === 0 ) push -= sign * impulse;
			glowFace[ glowNext ] = k * 2 + side;
			glowU[ glowNext ] = k === 0 ? py : ( k === 1 ? pz : px );
			glowV[ glowNext ] = k === 0 ? pz : ( k === 1 ? px : py );
			glowAge[ glowNext ] = 0;
			glowNext = ( glowNext + 1 ) % GLOWS;

		}

		const blend = 1 - Math.exp( - dt / 0.3 );
		for ( let j = 0; j < 6; j ++ ) faceForce[ j ] += ( faceImpulse[ j ] / dt - faceForce[ j ] ) * blend;
		if ( o.movable ) {

			cv = ( cv + push / 1200 ) * Math.exp( - dt / 0.8 );
			cx += cv * dt;
			const limit = 1 - CUBE - 0.08;
			if ( Math.abs( cx ) > limit ) {

				cx = Math.sign( cx ) * limit;
				cv = 0;

			}

		}

	}

	// the net push on the parcel is the rate at which the momentum inside its bounds changes
	function weigh( f, dt ) {

		const x = gas.position, v = gas.velocity, b = f.params.size;
		let mx = 0, my = 0;
		for ( let i = 0; i < live; i ++ ) {

			const o3 = 3 * i;
			if ( Math.abs( x[ o3 ] ) > b || Math.abs( x[ o3 + 1 ] ) > b || Math.abs( x[ o3 + 2 ] ) > b ) continue;
			mx += v[ o3 ];
			my += v[ o3 + 1 ];

		}

		if ( ! fresh ) {

			const blend = 1 - Math.exp( - dt / 0.3 );
			forceX += ( ( mx - momentumX ) / dt - forceX ) * blend;
			forceY += ( ( my - momentumY ) / dt - forceY ) * blend;

		}

		momentumX = mx;
		momentumY = my;
		fresh = false;

	}

	const s0 = { x: 0, y: 0 }, s1 = { x: 0, y: 0 }, s2 = { x: 0, y: 0 };
	const edge = withAlpha( P.ink, 0.38 );

	const fig = new Figure( container, {
		aspect: top ? 1.5 : 1.2,
		simulated: true,
		exclusive: true,
		resettable: !! ( o.movable || o.parcel ),
		control,
		label: o.label,
		params: { speed: 0.7, count: 1, size: 0.5 },
		fixedStep: 1 / 60,
		onParam( f, key, value ) {

			if ( key === 'count' ) {

				live = Math.round( GAS_COUNT * ( 0.12 + 0.88 * value ) );
				gas.count = live;
				points.geometry.setDrawRange( 0, live );

			}

			if ( key === 'size' ) fresh = true;

		},
		setup: arrange,
		reset: arrange,
		step( f, h ) {

			for ( let g = 0; g < GLOWS; g ++ ) glowAge[ g ] += h;
			const dt = h * 0.6 * f.params.speed * f.params.speed;
			if ( dt <= 0 ) return;
			gas.step( dt );
			if ( block ) strike( dt );
			if ( o.parcel ) weigh( f, dt );

		},
		draw( f, ctx ) {

			const half = top ? 1.22 : 1.72, unit = f.height / ( 2 * half );
			body.position.x = cx;
			for ( let j = 0; j < arrows.length; j ++ ) {

				const length = clamp( faceForce[ j ] / FACE_FORCE * ( o.arrowScale || 0.42 ), 0, 0.5 );
				arrows[ j ].setLength( length );
				arrows[ j ].position.set( 0, 0, 0 ).setComponent( j >> 1, ( j & 1 ? 1 : - 1 ) * ( CUBE + 0.035 + length ) );

			}

			if ( o.parcel ) {

				const x = gas.position, b = f.params.size;
				for ( let i = 0; i < live; i ++ ) highlight[ i ] = Math.abs( x[ 3 * i ] ) > b || Math.abs( x[ 3 * i + 1 ] ) > b || Math.abs( x[ 3 * i + 2 ] ) > b ? 0 : 1;

			}

			points.update( gas.position, o.parcel ? highlight : null );
			frame( f, half );

			// the box the gas is shut in, drawn first so that the block and the molecules cover it
			for ( let k = 0; k < 8; k ++ ) toScreen( f, root, camera, k & 1 ? 1 : - 1, k & 2 ? 1 : - 1, k & 4 ? 1 : - 1, CORNERS[ k ] );
			for ( let k = 0; k < 24; k += 2 ) line( ctx, CORNERS[ EDGES[ k ] ].x, CORNERS[ EDGES[ k ] ].y, CORNERS[ EDGES[ k + 1 ] ].x, CORNERS[ EDGES[ k + 1 ] ].y, edge, 1.2, DASH );
			f.renderScene( scene, camera );

			// flashes, drawn in the plane of each face that looks at the viewer
			if ( block ) {

				const E = root.matrixWorld.elements;
				ctx.fillStyle = '#FFFFFF';
				for ( let j = 0; j < 6; j ++ ) {

					const k = j >> 1, sign = j & 1 ? 1 : - 1;
					if ( sign * E[ k * 4 + 2 ] < 0.03 ) continue;
					const ox = k === 0 ? sign * CUBE : 0, oy = k === 1 ? sign * CUBE : 0, oz = k === 2 ? sign * CUBE : 0;
					toScreen( f, body, camera, ox, oy, oz, s0 );
					toScreen( f, body, camera, ox + ( k === 2 ? 1 : 0 ), oy + ( k === 0 ? 1 : 0 ), oz + ( k === 1 ? 1 : 0 ), s1 );
					toScreen( f, body, camera, ox + ( k === 1 ? 1 : 0 ), oy + ( k === 2 ? 1 : 0 ), oz + ( k === 0 ? 1 : 0 ), s2 );
					ctx.save();
					ctx.transform( s1.x - s0.x, s1.y - s0.y, s2.x - s0.x, s2.y - s0.y, s0.x, s0.y );
					ctx.beginPath();
					ctx.rect( - CUBE, - CUBE, 2 * CUBE, 2 * CUBE );
					ctx.clip();
					for ( let g = 0; g < GLOWS; g ++ ) {

						if ( glowFace[ g ] !== j || glowAge[ g ] >= GLOW_LIFE ) continue;
						const t = glowAge[ g ] / GLOW_LIFE;
						ctx.globalAlpha = 0.8 * ( 1 - t ) * ( 1 - t );
						ctx.beginPath();
						ctx.arc( glowU[ g ], glowV[ g ], 0.012 + 0.028 * t, 0, TAU );
						ctx.fill();

					}

					ctx.restore();

				}

			}

			// the parcel's bounds and the net push on it
			if ( o.parcel ) {

				const b = f.params.size;
				toScreen( f, root, camera, 0, 0, 0, s0 );
				ctx.strokeStyle = P.c5;
				ctx.lineWidth = 2;
				ctx.setLineDash( DOTS );
				ctx.strokeRect( s0.x - b * unit, s0.y - b * unit, 2 * b * unit, 2 * b * unit );
				ctx.setLineDash( [] );
				const k = 0.5 * unit / FACE_FORCE / ( b * b / ( CUBE * CUBE ) );
				const reach = Math.hypot( forceX, forceY ) * k, cap = reach > unit * 0.95 ? unit * 0.95 / reach : 1;
				scaledArrow( ctx, s0.x, s0.y, s0.x + forceX * k * cap, s0.y - forceY * k * cap, P.ink, 5, P.paper );
				circle( ctx, s0.x, s0.y, 4, P.ink, P.paper, 1.2 );
				label( ctx, 'net push on the parcel', s0.x, s0.y + b * unit + labelSize( 16 ), { color: P.c5, size: labelSize( 16 ), alpha: smoothstep( 0.2, 0.3, 1 - b ) } );

			}

		}
	} );

	fig.slider( timeEl, 'speed', { label: 'Speed of time', color: P.muted } );
	if ( extraEl && o.parcel ) fig.slider( extraEl, 'size', { label: 'Size of the parcel', color: P.c5, map: ( t ) => 0.25 + 0.45 * t, unmap: ( b ) => ( b - 0.25 ) / 0.45 } );
	else if ( extraEl ) fig.slider( extraEl, 'count', { label: 'Number of molecules', color: P.ink, format: ( t ) => `${ Math.round( GAS_COUNT * ( 0.12 + 0.88 * t ) ) } molecules` } );
	return fig;

}

// --- tennis balls and a cardboard box --------------------------------------------------------

const BOX_W = 0.42, BOX_H = 0.3, BOX_D = 0.32, BOX_MASS = 1.5, GRIP = 0.45;
const BALL_R = 0.0335, BALL_MASS = 0.057, BOUNCE = 0.75, GRAVITY = 9.81, THROW = 8;
const BALLS = 16, TILE = 0.3, SLOW = 0.4;
const CARDBOARD = '#C09A6B', TAPE = '#7D5D3C', FELT = '#DCEA48';

/** The seam of a tennis ball: one closed curve that stays on the sphere and splits it into two equal lobes. */
class SeamCurve extends Curve {

	constructor( radius ) {

		super();
		this.radius = radius;

	}

	getPoint( t, target = new Vector3() ) {

		const a = t * TAU, r = this.radius;
		return target.set( r * ( 0.75 * Math.cos( a ) + 0.25 * Math.cos( 3 * a ) ), r * ( 0.75 * Math.sin( a ) - 0.25 * Math.sin( 3 * a ) ), r * Math.sqrt( 0.75 ) * Math.sin( 2 * a ) );

	}

}

let ballModel = null, cartonParts = null, shadowQuad = null;

/**
 * A tennis ball at its true size in metres: a felt sphere with its seam standing slightly proud.
 *
 * @return {Group} A fresh copy that shares its geometry and materials with every other ball.
 */
function tennisBall() {

	if ( ballModel === null ) {

		ballModel = new Group();
		ballModel.add( part( new SphereGeometry( BALL_R, 32, 20 ), FELT, { strength: 0.3, lineTint: 0.5 } ) );
		const seam = new Mesh( new TubeGeometry( new SeamCurve( BALL_R * 0.985 ), 160, BALL_R * 0.085, 6, true ), new HeadlightMaterial( { color: '#F6F6EC', strength: 0.2, cap: 'none' } ) );
		ballModel.add( seam );

	}

	return ballModel.clone();

}

/**
 * A taped shipping carton standing on the floor, centred on the origin, in metres.
 *
 * @return {Group}
 */
function carton() {

	if ( cartonParts === null ) {

		const w = BOX_W / 2, d = BOX_D / 2, z = d + 0.0006, ink = [];
		// the seam between the top flaps, the edges of the flaps folded under them, and a printed mark
		ink.push( - w, BOX_H + 0.0006, 0, w, BOX_H + 0.0006, 0 );
		for ( const s of [ - 1, 1 ] ) ink.push( s * ( w + 0.0006 ), BOX_H - 0.006, - d, s * ( w + 0.0006 ), BOX_H - 0.006, d );
		for ( const x of [ - 0.045, 0.045 ] ) ink.push( x, 0.085, z, x, 0.19, z, x - 0.024, 0.158, z, x, 0.19, z, x + 0.024, 0.158, z, x, 0.19, z );
		ink.push( - 0.085, 0.068, z, 0.085, 0.068, z );
		const shell = parts.finish( new BoxGeometry( BOX_W, BOX_H, BOX_D ).translate( 0, BOX_H / 2, 0 ) );
		const t = 0.0024, strip = 0.052, drop = 0.075;
		const tape = parts.assemble( [
			parts.finish( new BoxGeometry( BOX_W + 2 * t, t, strip ).translate( 0, BOX_H + t / 2, 0 ) ),
			parts.finish( new BoxGeometry( t, drop, strip ).translate( - w - t / 2, BOX_H - drop / 2, 0 ) ),
			parts.finish( new BoxGeometry( t, drop, strip ).translate( w + t / 2, BOX_H - drop / 2, 0 ) )
		] );
		cartonParts = { shell: parts.assemble( [ shell ], ink ), tape };

	}

	const group = new Group();
	group.add( part( cartonParts.shell, CARDBOARD, { strength: 0.3 } ), part( cartonParts.tape, TAPE, { strength: 0.3 } ) );
	return group;

}

/**
 * A soft shadow lying on the floor: a rounded rectangle that fades out over `soft` metres.
 *
 * @param {number} halfX - Half the shadow's solid extent along X.
 * @param {number} halfZ
 * @param {number} soft
 * @param {number} strength - Darkness at its centre, 0 to 1.
 * @return {Mesh}
 */
function floorShadow( halfX, halfZ, soft, strength ) {

	if ( shadowQuad === null ) shadowQuad = new PlaneGeometry( 2, 2 ).rotateX( - Math.PI / 2 );
	const material = new ShaderMaterial( {
		uniforms: { uHalf: { value: new Vector3( halfX, halfZ, soft ) }, uReach: { value: new Vector3( halfX + soft, halfZ + soft, 0 ) }, uStrength: { value: strength } },
		vertexShader: /* glsl */`
			uniform vec3 uReach;
			varying vec2 vPlace;
			void main() {
				vPlace = position.xz * uReach.xy;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position.x * uReach.x, 0.0, position.z * uReach.y, 1.0 );
			}`,
		fragmentShader: /* glsl */`
			uniform vec3 uHalf;
			uniform float uStrength;
			varying vec2 vPlace;
			void main() {
				vec2 q = abs( vPlace ) - uHalf.xy;
				float d = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 );
				float a = uStrength * ( 1.0 - smoothstep( - uHalf.z, uHalf.z, d ) );
				gl_FragColor = vec4( 0.0, 0.0, 0.0, a );
			}`,
		transparent: true,
		premultipliedAlpha: true,
		depthWrite: false
	} );
	const mesh = new Mesh( shadowQuad, material );
	mesh.frustumCulled = false;
	mesh.renderOrder = 2;
	return mesh;

}

/**
 * Tennis balls thrown at a cardboard box that is free to slide on the floor. Every flight is a
 * true arc under gravity and every hit shares momentum between ball and box, which the floor's
 * friction then takes away again.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {string} o.label
 * @param {Array<number>} o.rates - Starting slider positions for throws from the left and from the right; a negative value leaves that side empty.
 * @param {boolean} [o.linked=false] - One slider sets both sides.
 * @param {...HTMLElement} slots - One element per slider.
 * @return {Figure}
 */
function ballsFigure( container, o, ...slots ) {

	const scene = new Scene(), root = new Group(), world = new Group();
	scene.add( root );
	root.add( world );
	const camera = new PerspectiveCamera( 24, 2, 0.5, 40 );
	camera.position.set( 0, 0, 3.7 );
	const control = new Orbit( { yaw: - 0.5, pitch: 0.42, pitchLimits: [ 0.16, 1.25 ], yawLimits: [ - 1.25, 1.25 ] } );

	// floor: a pale sheet ruled into tiles, which is moved in whole tiles to stay under the view
	const floor = new Group();
	const sheet = new Mesh( new PlaneGeometry( 24, 24 ).rotateX( - Math.PI / 2 ), new MeshBasicMaterial( { color: '#E9E9E9' } ) );
	sheet.position.y = - 0.002;
	const rules = [];
	for ( let k = - 40; k <= 40; k ++ ) rules.push( ( k + 0.5 ) * TILE, 0, - 12, ( k + 0.5 ) * TILE, 0, 12, - 12, 0, ( k + 0.5 ) * TILE, 12, 0, ( k + 0.5 ) * TILE );
	const ruled = new BufferGeometry();
	ruled.setAttribute( 'position', new BufferAttribute( new Float32Array( rules ), 3 ) );
	floor.add( sheet, new LineSegments( ruled, new LineBasicMaterial( { color: '#C6C6C6' } ) ) );
	world.add( floor );

	const box = carton(), boxShadow = floorShadow( BOX_W / 2 + 0.005, BOX_D / 2 + 0.005, 0.075, 0.42 );
	boxShadow.position.y = 0.001;
	world.add( boxShadow, box );

	const random = seeded( 5 ), zAxis = new Vector3( 0, 0, 1 ), tilt = new Vector3();
	const balls = [], shadows = [];
	for ( let i = 0; i < BALLS; i ++ ) {

		const ball = new Group(), model = tennisBall();
		model.quaternion.setFromAxisAngle( tilt.set( random() - 0.5, random() - 0.5, random() - 0.5 ).normalize(), random() * TAU );
		ball.add( model );
		ball.visible = false;
		const shadow = floorShadow( 0, 0, BALL_R, 0.3 );
		shadow.position.y = 0.0015;
		shadow.visible = false;
		world.add( ball, shadow );
		balls.push( ball );
		shadows.push( shadow );

	}

	const bx = new Float32Array( BALLS ), by = new Float32Array( BALLS ), bz = new Float32Array( BALLS );
	const vx = new Float32Array( BALLS ), vy = new Float32Array( BALLS ), vz = new Float32Array( BALLS );
	const turn = new Float32Array( BALLS ), spin = new Float32Array( BALLS ), alive = new Uint8Array( BALLS );
	const wait = [ 0.3, 0.6 ];
	let boxX = 0, boxV = 0, viewX = 0;

	function restart() {

		alive.fill( 0 );
		boxX = boxV = viewX = 0;
		wait[ 0 ] = 0.3;
		wait[ 1 ] = 0.6;

	}

	// a ball leaves from well off to one side, on the arc that carries it to a chosen spot on the box's near face
	function launch( side ) {

		let i = 0;
		while ( i < BALLS && alive[ i ] ) i ++;
		if ( i === BALLS ) return;
		const speed = THROW * ( 0.92 + 0.16 * random() );
		bx[ i ] = boxX + side * 2.4;
		by[ i ] = 0.42 + 0.2 * random();
		bz[ i ] = ( random() - 0.5 ) * 0.5;
		const reach = 2.4 - BOX_W / 2 - BALL_R, time = reach / speed;
		const aimY = 0.06 + random() * ( BOX_H - 0.11 ), aimZ = ( random() - 0.5 ) * ( BOX_D - 0.09 );
		vx[ i ] = - side * speed;
		vy[ i ] = ( aimY - by[ i ] + 0.5 * GRAVITY * time * time ) / time;
		vz[ i ] = ( aimZ - bz[ i ] ) / time;
		turn[ i ] = random() * TAU;
		spin[ i ] = side * ( 6 + 14 * random() );
		alive[ i ] = 1;

	}

	const fig = new Figure( container, {
		aspect: 2,
		simulated: true,
		resettable: true,
		control,
		label: o.label,
		params: { left: Math.max( 0, o.rates[ 0 ] ), right: Math.max( 0, o.rates[ 1 ] ) },
		fixedStep: 1 / 120,
		reset: restart,
		step( f, h ) {

			const dt = h * SLOW;
			for ( let s = 0; s < 2; s ++ ) {

				if ( o.rates[ s ] < 0 ) continue;
				const rate = 0.35 + 2.65 * ( o.linked ? f.params.left : ( s === 0 ? f.params.left : f.params.right ) );
				wait[ s ] -= h;
				if ( wait[ s ] <= 0 ) {

					launch( s === 0 ? - 1 : 1 );
					wait[ s ] += ( 0.55 + 0.9 * random() ) / rate;

				}

			}

			// the box slides until the floor's grip has stopped it
			const drag = GRIP * GRAVITY * dt;
			boxV = Math.abs( boxV ) <= drag ? 0 : boxV - Math.sign( boxV ) * drag;
			boxX += boxV * dt;
			viewX += ( boxX - viewX ) * ( 1 - Math.exp( - h * 2 ) );

			for ( let i = 0; i < BALLS; i ++ ) {

				if ( ! alive[ i ] ) continue;
				vy[ i ] -= GRAVITY * dt;
				bx[ i ] += vx[ i ] * dt;
				by[ i ] += vy[ i ] * dt;
				bz[ i ] += vz[ i ] * dt;
				turn[ i ] += spin[ i ] * dt;

				if ( by[ i ] < BALL_R ) {

					by[ i ] = BALL_R;
					if ( vy[ i ] < 0 ) vy[ i ] = vy[ i ] > - 0.35 ? 0 : - vy[ i ] * BOUNCE;
					vx[ i ] *= 1 - 0.6 * dt;
					vz[ i ] *= 1 - 0.6 * dt;
					spin[ i ] = - vx[ i ] / BALL_R; // rolling

				}

				// a hit on either end face: the two share momentum along X, and the ball keeps the rest of its motion
				const off = bx[ i ] - boxX, closing = vx[ i ] - boxV;
				if ( Math.abs( off ) < BOX_W / 2 + BALL_R && by[ i ] < BOX_H + BALL_R * 0.5 && Math.abs( bz[ i ] ) < BOX_D / 2 + BALL_R * 0.5 && off * closing < 0 ) {

					const impulse = ( 1 + BOUNCE ) * closing * BALL_MASS * BOX_MASS / ( BALL_MASS + BOX_MASS );
					vx[ i ] -= impulse / BALL_MASS;
					boxV += impulse / BOX_MASS;
					bx[ i ] = boxX + Math.sign( off ) * ( BOX_W / 2 + BALL_R );
					spin[ i ] *= - 0.4;

				}

				if ( Math.abs( bx[ i ] - viewX ) > 2.9 || Math.abs( bz[ i ] ) > 4 ) alive[ i ] = 0;

			}

		},
		draw( f, ctx ) {

			camera.aspect = f.width / f.height;
			camera.updateProjectionMatrix();
			root.quaternion.copy( control.quaternion );
			world.position.set( - viewX, - 0.17, 0 );
			floor.position.x = Math.round( viewX / TILE ) * TILE;
			box.position.x = boxX;
			boxShadow.position.x = boxX;
			for ( let i = 0; i < BALLS; i ++ ) {

				const ball = balls[ i ], shadow = shadows[ i ];
				ball.visible = shadow.visible = alive[ i ] === 1;
				if ( ! alive[ i ] ) continue;
				ball.position.set( bx[ i ], by[ i ], bz[ i ] );
				ball.quaternion.setFromAxisAngle( zAxis, - turn[ i ] );
				const lift = by[ i ] - BALL_R, u = shadow.material.uniforms;
				shadow.position.set( bx[ i ], 0.0015, bz[ i ] );
				u.uHalf.value.z = BALL_R * ( 1 + lift * 2.5 );
				u.uReach.value.x = u.uReach.value.y = u.uHalf.value.z;
				u.uStrength.value = 0.42 / ( 1 + lift * 6 );

			}

			f.renderScene( scene, camera );
			feather( ctx, f.width, f.height, { left: f.width * 0.09, right: f.width * 0.09, top: f.height * 0.16, bottom: f.height * 0.1 } );

		}
	} );

	const names = o.linked ? [ 'Balls thrown each second' ] : [ 'Balls thrown from the left', 'Balls thrown from the right' ];
	let slot = 0;
	for ( let s = 0; s < 2; s ++ ) {

		if ( o.rates[ s ] < 0 || ( o.linked && s === 1 ) || ! slots[ slot ] ) continue;
		fig.slider( slots[ slot ++ ], s === 0 ? 'left' : 'right', { label: names[ o.linked ? 0 : s ], color: shade( FELT, 0.82 ), format: ( t ) => `${ ( 0.35 + 2.65 * t ).toFixed( 1 ) } a second` } );

	}

	return fig;

}

// --- a pressure field made of movable bumps and hollows ----------------------------------------

const FIELD_H = 0.54, FIELD_ASPECT = 1.6; // the field fills the figure's width and 0.54 of that in height; the scale sits below it
const GAIN = 1.35; // pressure times this reaches full colour at 1
const STEP = 0.1; // pressure between neighbouring contour lines

/** The bumps (positive) and hollows (negative) that make up the field: place, radius and strength, in units of the figure's width. Every figure of the field reads and moves the same four. */
const BLOBS = [
	{ x: 0.3, y: 0.15, r: 0.1, s: - 0.5 },
	{ x: 0.2, y: 0.3, r: 0.25, s: - 0.3 },
	{ x: 0.7, y: 0.3, r: 0.2, s: 0.7 },
	{ x: 0.5, y: 0.46, r: 0.1, s: 0.2 }
];
const fieldFigures = [];

/**
 * Pressure and its gradient at a point of the field.
 *
 * @param {number} x
 * @param {number} y
 * @param {Array<number>} out - Receives [ p, ∂p/∂x, ∂p/∂y ].
 * @return {Array<number>} `out`.
 */
function fieldAt( x, y, out ) {

	let p = 0, gx = 0, gy = 0;
	for ( let i = 0; i < 4; i ++ ) {

		const b = BLOBS[ i ], dx = x - b.x, dy = y - b.y, d = Math.hypot( dx, dy ), t = d / b.r;
		if ( t >= 1 ) continue;
		p += b.s * ( 1 - t * t * ( 3 - 2 * t ) );
		if ( d > 1e-9 ) {

			const slope = - b.s * 6 * t * ( 1 - t ) / ( b.r * d );
			gx += slope * dx;
			gy += slope * dy;

		}

	}

	out[ 0 ] = p;
	out[ 1 ] = gx;
	out[ 2 ] = gy;
	return out;

}

const FIELD_GLSL = /* glsl */`
uniform vec4 uBlobs[ 4 ];
vec3 fieldAt( vec2 q ) {
	vec3 f = vec3( 0.0 );
	for ( int i = 0; i < 4; i ++ ) {
		vec2 d = q - uBlobs[ i ].xy;
		float l = length( d ), t = min( l / uBlobs[ i ].z, 1.0 );
		f.x += uBlobs[ i ].w * ( 1.0 - t * t * ( 3.0 - 2.0 * t ) );
		f.yz -= uBlobs[ i ].w * 6.0 * t * ( 1.0 - t ) / ( uBlobs[ i ].z * max( l, 1e-6 ) ) * d;
	}
	return f;
}`;

/** Fresh uniforms for the four blobs, and a function that copies their current places in. */
function blobUniforms() {

	const value = BLOBS.map( () => new Vector4() );
	return { uniform: { value }, sync: () => BLOBS.forEach( ( b, i ) => value[ i ].set( b.x, b.y, b.r, b.s ) ) };

}

// a symmetric wing section fifteen hundredths as thick as it is long, drawn over the field
const WING = ( () => {

	const chord = 0.5, x0 = 0.25, yc = 0.27, half = 80, outline = [];
	const thickness = ( x ) => 0.75 * ( 0.2969 * Math.sqrt( x ) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4 );
	for ( let i = 0; i <= half; i ++ ) {

		const x = ( 1 - Math.cos( Math.PI * i / half ) ) / 2;
		outline.push( x0 + chord * x, yc - chord * thickness( x ) );

	}

	for ( let i = half - 1; i > 0; i -- ) {

		const x = ( 1 - Math.cos( Math.PI * i / half ) ) / 2;
		outline.push( x0 + chord * x, yc + chord * thickness( x ) );

	}

	// places spaced evenly round the outline at which the pressure on the surface is read
	const n = outline.length / 2, lengths = [ 0 ];
	for ( let i = 0; i < n; i ++ ) {

		const j = ( i + 1 ) % n;
		lengths.push( lengths[ i ] + Math.hypot( outline[ 2 * j ] - outline[ 2 * i ], outline[ 2 * j + 1 ] - outline[ 2 * i + 1 ] ) );

	}

	const total = lengths[ n ], count = 46, taps = new Float32Array( count * 4 );
	for ( let k = 0, i = 0; k < count; k ++ ) {

		const s = ( k + 0.5 ) / count * total;
		while ( lengths[ i + 1 ] < s ) i ++;
		const j = ( i + 1 ) % n, t = ( s - lengths[ i ] ) / ( lengths[ i + 1 ] - lengths[ i ] );
		const ax = outline[ 2 * i ], ay = outline[ 2 * i + 1 ], bx = outline[ 2 * j ], by = outline[ 2 * j + 1 ], l = Math.hypot( bx - ax, by - ay );
		// the outline runs over the top from nose to tail and back underneath, so this normal looks outward
		taps.set( [ ax + ( bx - ax ) * t, ay + ( by - ay ) * t, ( by - ay ) / l, - ( bx - ax ) / l ], k * 4 );

	}

	return { outline: new Float32Array( outline ), taps, count, step: total / count, cx: x0 + chord * 0.42, cy: yc };

} )();

const _g = [ 0, 0, 0 ];

/**
 * Draws the wing section with the pressure pushing or pulling at its surface.
 *
 * @param {Figure} f
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} P - The palette.
 * @param {boolean} absolute - Measure pressure from nothing rather than from still air.
 * @param {boolean} net - Add the sum of all the pushes as one arrow.
 * @param {boolean} [arrows=true]
 */
function drawWing( f, ctx, P, absolute, net, arrows = true ) {

	const W = f.width, { outline, taps, count } = WING;
	ctx.beginPath();
	for ( let i = 0; i < outline.length; i += 2 ) i === 0 ? ctx.moveTo( outline[ i ] * W, outline[ i + 1 ] * W ) : ctx.lineTo( outline[ i ] * W, outline[ i + 1 ] * W );
	ctx.closePath();
	ctx.fillStyle = withAlpha( P.c0, 0.88 );
	ctx.fill();
	ctx.strokeStyle = P.ink;
	ctx.lineWidth = 1.6;
	ctx.stroke();
	if ( ! arrows ) return;

	let fx = 0, fy = 0;
	for ( let k = 0; k < count; k ++ ) {

		const x = taps[ 4 * k ], y = taps[ 4 * k + 1 ], nx = taps[ 4 * k + 2 ], ny = taps[ 4 * k + 3 ];
		const p = fieldAt( x, y, _g )[ 0 ];
		fx -= p * nx * WING.step;
		fy -= p * ny * WING.step;
		// positive pressure presses on the surface from outside, negative pressure draws it outward
		const reach = ( absolute ? Math.max( 0, 0.5 + 0.62 * p ) * 0.085 : Math.abs( p ) * 0.11 ) * W, gap = 2.5;
		const inward = absolute || p > 0;
		const ax = x * W + nx * ( inward ? gap + reach : gap ), ay = y * W + ny * ( inward ? gap + reach : gap );
		const bx = x * W + nx * ( inward ? gap : gap + reach ), by = y * W + ny * ( inward ? gap : gap + reach );
		scaledArrow( ctx, ax, ay, bx, by, P.ink, 1.5 );

	}

	if ( net ) {

		const k = 2.6 * W, length = Math.hypot( fx, fy ) * k, alpha = smoothstep( 4, 14, length );
		const x0 = WING.cx * W, y0 = WING.cy * W, x1 = x0 + fx * k, y1 = y0 + fy * k;
		ctx.save();
		ctx.globalAlpha = alpha;
		scaledArrow( ctx, x0, y0, x1, y1, P.c2, 5, shade( P.c2, 0.55 ) );
		ctx.restore();

	}

}

/** Draws a blob's handle: a dotted ring round a plus or a minus sign as heavy as the blob is strong. */
function drawBlobHandle( f, ctx, P, handle, blob ) {

	const x = handle.x * f.width, y = handle.y * f.width, small = f.width < 480;
	const r = ( small ? 12 : 15 ) + ( handle.active ? 2 : ( handle.hover ? 1 : 0 ) ), arm = ( small ? 4.5 : 5.5 ) + 4 * Math.abs( blob.s );
	if ( handle.hover || handle.active ) circle( ctx, x, y, r, 'rgba(255,255,255,0.5)' );
	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.strokeStyle = withAlpha( P.ink, 0.85 );
	ctx.lineWidth = handle.hover || handle.active ? 2 : 1.4;
	ctx.setLineDash( DOTS_FINE );
	ctx.stroke();
	ctx.setLineDash( [] );
	line( ctx, x - arm, y, x + arm, y, P.ink, 2.6 );
	if ( blob.s > 0 ) line( ctx, x, y - arm, x, y + arm, P.ink, 2.6 );

}

const DOTS_FINE = [ 2.5, 3 ];

/**
 * The bar under a field that says which shade stands for which pressure, with a mark at the
 * pressure of still air.
 *
 * @param {Figure} f
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} P - The palette.
 * @param {boolean} absolute
 * @param {boolean} lines - Rule the bar where the contour lines fall.
 */
function drawScale( f, ctx, P, absolute, lines ) {

	const W = f.width, H = f.height, w = W * 0.5, h = Math.max( 9, Math.min( 16, W * 0.024 ) ), x = ( W - w ) / 2, y = H - h - Math.max( 4, W * 0.012 );
	const key = `${ W }|${ absolute }`;
	if ( f.state.scaleKey !== key ) {

		const g = ctx.createLinearGradient( x, 0, x + w, 0 ), paper = new Color( P.paper ), tone = new Color();
		for ( let i = 0; i <= 16; i ++ ) {

			const t = i / 16;
			if ( absolute ) tone.set( '#FFFFFF' ).lerp( _red.set( P.c5 ), t );
			else {

				const a = Math.abs( t * 2 - 1 );
				tone.copy( paper ).lerp( _red.set( t > 0.5 ? P.c5 : P.c3 ), a * a * ( 3 - 2 * a ) );

			}

			g.addColorStop( t, '#' + tone.getHexString() );

		}

		f.state.scaleKey = key;
		f.state.scale = g;

	}

	ctx.beginPath();
	ctx.roundRect( x, y, w, h, h * 0.4 );
	ctx.fillStyle = f.state.scale;
	ctx.fill();
	if ( lines ) {

		// the bar spans the pressures that reach full colour: a rule wherever a contour line is drawn
		ctx.save();
		ctx.clip();
		for ( let k = - 7; k <= 7; k ++ ) {

			const p = ( k + 0.5 ) * STEP, lx = x + w * ( 0.5 + 0.5 * p * GAIN );
			line( ctx, lx, y, lx, y + h, withAlpha( p > 0 ? P.c5 : P.c3, 0.55 ), 1 );

		}

		ctx.restore();
		ctx.beginPath();
		ctx.roundRect( x, y, w, h, h * 0.4 );

	}

	ctx.strokeStyle = withAlpha( P.ink, 0.75 );
	ctx.lineWidth = 1.2;
	ctx.stroke();
	ctx.beginPath();
	ctx.moveTo( W / 2, y - 2 );
	ctx.lineTo( W / 2 - 4.5, y - 9 );
	ctx.lineTo( W / 2 + 4.5, y - 9 );
	ctx.closePath();
	ctx.fillStyle = P.ink;
	ctx.fill();
	const size = labelSize( 15 );
	label( ctx, 'lower', x - 8, y + h / 2, { color: P.muted, size, align: 'right', halo: 0 } );
	label( ctx, 'higher', x + w + 8, y + h / 2, { color: P.muted, size, align: 'left', halo: 0 } );

}

const _red = /*@__PURE__*/ new Color();

// parcels of air released in rows from the left edge and moved by the pressure alone
const ROWS = 14, WAVES = 3, PARCELS = ROWS * WAVES, TRAIL = 30, PERIOD = 6, DRIFT = 0.22, PUSH = 0.05, SAMPLE = 0.035;
const BANDS = [ 0.1, 0.22, 0.38, 0.6 ];

/**
 * Parcels that enter the field at a steady speed and are then accelerated down the pressure
 * gradient, each remembering where it has just been.
 *
 * @return {Object} `step( dt )`, `reset()`, `alpha( i )`, `sample( i, j, out )` and the state arrays.
 */
function parcelSim() {

	const x = new Float32Array( PARCELS ), y = new Float32Array( PARCELS ), vx = new Float32Array( PARCELS ), vy = new Float32Array( PARCELS ), age = new Float32Array( PARCELS );
	const trail = new Float32Array( PARCELS * TRAIL * 2 ), head = new Uint8Array( PARCELS ), length = new Uint8Array( PARCELS ), clock = new Float32Array( PARCELS );
	const g = [ 0, 0, 0 ];

	function spawn( i ) {

		x[ i ] = - 0.04;
		y[ i ] = 0.03 + ( i % ROWS ) / ( ROWS - 1 ) * ( FIELD_H - 0.06 );
		vx[ i ] = DRIFT;
		vy[ i ] = 0;
		age[ i ] = 0;
		head[ i ] = length[ i ] = 0;
		clock[ i ] = SAMPLE;

	}

	const sim = {
		x, y, age, length,
		reset() {

			for ( let i = 0; i < PARCELS; i ++ ) {

				spawn( i );
				age[ i ] = - Math.floor( i / ROWS ) * PERIOD / WAVES;

			}

			// run in, so that the field is already full of parcels when it is first seen
			for ( let k = 0; k < PERIOD * 60; k ++ ) sim.step( 1 / 60 );

		},
		step( dt ) {

			for ( let i = 0; i < PARCELS; i ++ ) {

				age[ i ] += dt;
				if ( age[ i ] < 0 ) continue;
				if ( age[ i ] >= PERIOD ) spawn( i );
				if ( x[ i ] < - 0.15 || x[ i ] > 1.15 || y[ i ] < - 0.15 || y[ i ] > FIELD_H + 0.15 ) continue;
				fieldAt( x[ i ], y[ i ], g );
				vx[ i ] -= PUSH * g[ 1 ] * dt;
				vy[ i ] -= PUSH * g[ 2 ] * dt;
				x[ i ] += vx[ i ] * dt;
				y[ i ] += vy[ i ] * dt;
				clock[ i ] += dt;
				if ( clock[ i ] >= SAMPLE ) {

					clock[ i ] -= SAMPLE;
					const o = ( i * TRAIL + head[ i ] ) * 2;
					trail[ o ] = x[ i ];
					trail[ o + 1 ] = y[ i ];
					head[ i ] = ( head[ i ] + 1 ) % TRAIL;
					if ( length[ i ] < TRAIL ) length[ i ] ++;

				}

			}

		},
		/** How strongly parcel `i` is drawn: it fades in after release and out before it is released again or as it leaves. */
		alpha( i ) {

			if ( age[ i ] < 0 ) return 0;
			return ( 1 - smoothstep( PERIOD - 0.7, PERIOD, age[ i ] ) ) * ( 1 - smoothstep( 0.95, 1, x[ i ] ) ) * smoothstep( - 0.02, 0.03, x[ i ] ) * smoothstep( 0, 0.03, y[ i ] ) * ( 1 - smoothstep( FIELD_H - 0.035, FIELD_H, y[ i ] ) );

		},
		/** The `j`-th remembered place of parcel `i`, oldest first. */
		sample( i, j, out ) {

			const o = ( i * TRAIL + ( head[ i ] - length[ i ] + j + TRAIL ) % TRAIL ) * 2;
			out.x = trail[ o ];
			out.y = trail[ o + 1 ];
			return out;

		}
	};
	return sim;

}

const _s = { x: 0, y: 0 };

/**
 * One view of the shared pressure field, with its handles and whatever is laid over it.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {string} o.label
 * @param {boolean} [o.absolute=false] - Shade pressure from nothing up; otherwise from still air, both ways.
 * @param {boolean} [o.lines=false] - Draw contour lines.
 * @param {boolean} [o.wing=false] - Lay the wing section over the field.
 * @param {boolean} [o.taps=true] - Draw the pressure arrows on the wing.
 * @param {boolean} [o.net=false] - Draw the net force on the wing.
 * @param {boolean} [o.parcels=false] - Release parcels of air into the field.
 * @param {HTMLElement} [timeEl] - Slot for the speed slider of the parcels.
 * @return {Figure}
 */
function fieldFigure( container, o, timeEl ) {

	const P = palette(), blobs = blobUniforms();
	const scene = new Scene(), camera = new OrthographicCamera( - 1, 1, 1, - 1, - 1, 1 );
	const material = new ShaderMaterial( {
		uniforms: { uBlobs: blobs.uniform, uShape: { value: new Vector3( 1 / FIELD_ASPECT, FIELD_H, 1 ) }, uLook: { value: new Vector3( o.absolute ? 0 : 1, o.lines ? 0.55 : 0, 1 ) } },
		vertexShader: /* glsl */`
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = vec4( position.xy, 0.0, 1.0 );
			}`,
		fragmentShader: FIELD_GLSL + glslPressureMap( P.c5, P.c3 ) + /* glsl */`
			uniform vec3 uShape; // figure height over width, field height, unused
			uniform vec3 uLook; // 0 absolute or 1 relative shading, contour strength, pixels per line
			varying vec2 vUv;
			void main() {
				vec2 q = vec2( vUv.x, ( 1.0 - vUv.y ) * uShape.x );
				float p = fieldAt( q ).x;
				vec4 relative = pressureColor( p * ${ GAIN.toFixed( 3 ) }, ${ ( STEP * GAIN ).toFixed( 4 ) }, uLook.y, uLook.z );
				vec3 red = pressureColor( 1.0, 1.0, 0.0, 1.0 ).rgb;
				float t = clamp( 0.5 + 0.62 * p, 0.0, 1.0 );
				float m = 0.045;
				float frame = smoothstep( 0.0, m, q.x ) * smoothstep( 0.0, m, 1.0 - q.x ) * smoothstep( 0.0, m, q.y );
				vec4 c = uLook.x < 0.5 ? vec4( mix( vec3( 1.0 ), red, t ), frame ) : relative;
				c.a *= 1.0 - smoothstep( uShape.y - m, uShape.y, q.y );
				gl_FragColor = vec4( c.rgb, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor.rgb *= c.a;
				gl_FragColor.a = c.a;
			}`,
		transparent: true,
		premultipliedAlpha: true,
		depthTest: false
	} );
	scene.add( new Mesh( new PlaneGeometry( 2, 2 ), material ) );

	const sim = o.parcels ? parcelSim() : null;
	const handles = BLOBS.map( ( b, i ) => new Handle( {
		x: b.x, y: b.y,
		limit: ( p ) => {

			p.x = clamp( p.x, 0.035, 0.965 );
			p.y = clamp( p.y, 0.035, FIELD_H - 0.035 );
			return p;

		},
		onDrag: ( h ) => {

			b.x = h.x;
			b.y = h.y;
			for ( const other of fieldFigures ) {

				if ( other.handles ) {

					other.handles[ i ].x = b.x;
					other.handles[ i ].y = b.y;

				}

				if ( other.fig !== fig ) other.fig.wake();

			}

		}
	} ) );

	const fig = new Figure( container, {
		aspect: FIELD_ASPECT,
		simulated: !! sim,
		label: o.label,
		params: { speed: 0.5 },
		fixedStep: 1 / 120,
		setup( f ) {

			for ( const h of handles ) f.addHandle( h );
			if ( sim ) sim.reset();

		},
		step( f, h ) {

			sim.step( h * 2 * f.params.speed );

		},
		draw( f, ctx ) {

			const W = f.width;
			blobs.sync();
			material.uniforms.uLook.value.z = 0.36 * f.pixelRatio;
			f.renderScene( scene, camera );

			if ( sim ) {

				ctx.strokeStyle = P.ink;
				ctx.lineWidth = 1.8;
				ctx.lineCap = 'butt';
				for ( let i = 0; i < PARCELS; i ++ ) {

					const a = sim.alpha( i ), n = sim.length[ i ];
					if ( a < 0.01 ) continue;
					for ( let b = 0; b < 4; b ++ ) {

						const j0 = Math.floor( n * b / 4 ), j1 = Math.floor( n * ( b + 1 ) / 4 );
						if ( j1 <= j0 && b < 3 ) continue;
						ctx.beginPath();
						for ( let j = j0; j <= Math.min( j1, n - 1 ); j ++ ) {

							sim.sample( i, j, _s );
							j === j0 ? ctx.moveTo( _s.x * W, _s.y * W ) : ctx.lineTo( _s.x * W, _s.y * W );

						}

						if ( b === 3 ) n === 0 ? ctx.moveTo( sim.x[ i ] * W, sim.y[ i ] * W ) : ctx.lineTo( sim.x[ i ] * W, sim.y[ i ] * W );
						ctx.globalAlpha = a * BANDS[ b ];
						ctx.stroke();

					}

					ctx.globalAlpha = a;
					circle( ctx, sim.x[ i ] * W, sim.y[ i ] * W, 2.8, P.ink );

				}

				ctx.globalAlpha = 1;
				ctx.lineCap = 'round';

			}

			if ( o.wing ) drawWing( f, ctx, P, !! o.absolute, !! o.net, o.taps !== false );
			for ( let i = 0; i < 4; i ++ ) drawBlobHandle( f, ctx, P, handles[ i ], BLOBS[ i ] );
			drawScale( f, ctx, P, !! o.absolute, !! o.lines );

		}
	} );

	fieldFigures.push( { fig, handles } );
	if ( timeEl ) fig.slider( timeEl, 'speed', { label: 'Speed of time', color: P.muted } );
	return fig;

}

/**
 * The same field as a landscape: pressure is height, hills are high pressure and hollows are
 * low, and the parcels roll across it as balls.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} timeEl
 * @return {Figure}
 */
function landscapeFigure( container, timeEl ) {

	const P = palette(), blobs = blobUniforms(), RISE = 0.2, DEPTH = 0.05, BALL = 0.0075;
	const scene = new Scene(), root = new Group();
	scene.add( root );
	const camera = new PerspectiveCamera( 22, FIELD_ASPECT, 0.2, 20 );
	camera.position.set( 0, 0, 2 );
	const control = new Orbit( { up: 'z', yaw: - 0.32, pitch: - 0.98, yawLimits: [ - Math.PI / 3, Math.PI / 3 ], pitchLimits: [ - 1.35, - 0.2 ] } );

	const ground = new Color( '#ECECEC' ), wall = new Color( '#D6D6D6' ), ink = new Color( '#4A4A4A' );
	const vec3 = ( c ) => `vec3( ${ c.r.toFixed( 5 ) }, ${ c.g.toFixed( 5 ) }, ${ c.b.toFixed( 5 ) } )`;
	const uniforms = { uBlobs: blobs.uniform, uPixel: { value: 1 } };
	const vertexShader = FIELD_GLSL + /* glsl */`
		attribute float sunk;
		varying float vP;
		varying vec3 vN;
		void main() {
			vec3 f = fieldAt( vec2( position.x + 0.5, ${ ( FIELD_H / 2 ).toFixed( 4 ) } - position.y ) );
			vP = f.x;
			#ifdef WALL
				vN = normalMatrix * normal;
			#else
				vN = normalMatrix * normalize( vec3( - f.y, f.z, 1.0 / ${ RISE.toFixed( 3 ) } ) );
			#endif
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position.xy, sunk > 0.5 ? - ${ DEPTH.toFixed( 3 ) } : f.x * ${ RISE.toFixed( 3 ) }, 1.0 );
		}`;
	const fragmentShader = glslPressureMap( P.c5, P.c3 ) + /* glsl */`
		uniform float uPixel;
		varying float vP;
		varying vec3 vN;
		void main() {
			float lit = 0.8 + 0.2 * abs( normalize( vN ).z );
			#ifdef WALL
				vec3 rgb = ${ vec3( wall ) } * ( 0.74 + 0.26 * abs( normalize( vN ).z ) );
			#else
				vec4 c = pressureColor( vP * ${ GAIN.toFixed( 3 ) }, ${ ( STEP * GAIN ).toFixed( 4 ) }, 0.5, uPixel );
				vec3 rgb = mix( ${ vec3( ground ) }, c.rgb, c.a * 0.9 ) * lit;
			#endif
			gl_FragColor = vec4( rgb, 1.0 );
			#include <colorspace_fragment>
		}`;

	const surface = new PlaneGeometry( 1, FIELD_H, 168, 90 );
	surface.setAttribute( 'sunk', new BufferAttribute( new Float32Array( surface.attributes.position.count ), 1 ) );
	root.add( new Mesh( surface, new ShaderMaterial( { uniforms, vertexShader, fragmentShader, side: DoubleSide } ) ) );

	// the sides of the slab: a strip of quads round the rim, whose top edge follows the surface
	const rim = [], rimNormal = [], rimSunk = [], hw = 0.5, hh = FIELD_H / 2, cuts = 96;
	const side = ( ax, ay, bx, by, nx, ny ) => {

		for ( let k = 0; k < cuts; k ++ ) {

			const x0 = ax + ( bx - ax ) * k / cuts, y0 = ay + ( by - ay ) * k / cuts, x1 = ax + ( bx - ax ) * ( k + 1 ) / cuts, y1 = ay + ( by - ay ) * ( k + 1 ) / cuts;
			rim.push( x0, y0, 0, x1, y1, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y0, 0 );
			rimSunk.push( 0, 0, 1, 0, 1, 1 );
			for ( let v = 0; v < 6; v ++ ) rimNormal.push( nx, ny, 0 );

		}

	};

	side( - hw, - hh, hw, - hh, 0, - 1 );
	side( hw, - hh, hw, hh, 1, 0 );
	side( hw, hh, - hw, hh, 0, 1 );
	side( - hw, hh, - hw, - hh, - 1, 0 );
	const skirt = new BufferGeometry();
	skirt.setAttribute( 'position', new BufferAttribute( new Float32Array( rim ), 3 ) );
	skirt.setAttribute( 'normal', new BufferAttribute( new Float32Array( rimNormal ), 3 ) );
	skirt.setAttribute( 'sunk', new BufferAttribute( new Float32Array( rimSunk ), 1 ) );
	const sides = new Mesh( skirt, new ShaderMaterial( { uniforms, vertexShader, fragmentShader, side: DoubleSide, defines: { WALL: 1 } } ) );
	sides.frustumCulled = false;
	root.add( sides );

	const sim = parcelSim();
	const marbles = new InstancedMesh( new SphereGeometry( BALL, 16, 10 ), new HeadlightMaterial( { color: '#5C5C5C', strength: 0.45, cap: 'none' } ), PARCELS );
	marbles.instanceMatrix.setUsage( DynamicDrawUsage );
	marbles.frustumCulled = false;
	root.add( marbles );

	// the track each ball leaves: a ribbon lying on the surface, fainter towards its older end
	const KNOTS = TRAIL + 1, ribbon = new BufferGeometry();
	const track = new BufferAttribute( new Float32Array( PARCELS * KNOTS * 6 ), 3 ).setUsage( DynamicDrawUsage );
	const faint = new BufferAttribute( new Float32Array( PARCELS * KNOTS * 2 ), 1 ).setUsage( DynamicDrawUsage );
	const index = [];
	for ( let i = 0; i < PARCELS; i ++ ) for ( let j = 0; j < KNOTS - 1; j ++ ) {

		const a = ( i * KNOTS + j ) * 2;
		index.push( a, a + 1, a + 2, a + 1, a + 3, a + 2 );

	}

	ribbon.setAttribute( 'position', track );
	ribbon.setAttribute( 'faint', faint );
	ribbon.setIndex( index );
	const tracks = new Mesh( ribbon, new ShaderMaterial( {
		vertexShader: /* glsl */`
			attribute float faint;
			varying float vA;
			void main() {
				vA = faint;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,
		fragmentShader: /* glsl */`
			varying float vA;
			void main() {
				gl_FragColor = vec4( ${ vec3( ink ) }, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor.rgb *= vA;
				gl_FragColor.a = vA;
			}`,
		transparent: true,
		premultipliedAlpha: true,
		depthWrite: false,
		side: DoubleSide,
		polygonOffset: true,
		polygonOffsetFactor: - 2,
		polygonOffsetUnits: - 4
	} ) );
	tracks.frustumCulled = false;
	tracks.renderOrder = 2;
	root.add( tracks );

	const matrix = new Matrix4(), g = [ 0, 0, 0 ], knot = { x: 0, y: 0 };
	const height = ( x, y ) => fieldAt( x, y, g )[ 0 ] * RISE;

	const fig = new Figure( container, {
		aspect: FIELD_ASPECT,
		simulated: true,
		control,
		label: 'The pressure field drawn as a landscape of hills and hollows, with balls rolling across it',
		params: { speed: 0.5 },
		fixedStep: 1 / 120,
		setup: () => sim.reset(),
		step( f, h ) {

			sim.step( h * 2 * f.params.speed );

		},
		draw( f, ctx ) {

			blobs.sync();
			uniforms.uPixel.value = 0.36 * f.pixelRatio;
			camera.aspect = f.width / f.height;
			camera.updateProjectionMatrix();
			root.quaternion.copy( control.quaternion );
			root.position.set( 0, 0.05, 0 );

			const t = track.array, a = faint.array, w = 0.0032;
			for ( let i = 0; i < PARCELS; i ++ ) {

				const alpha = sim.alpha( i ), n = sim.length[ i ], x = sim.x[ i ], y = sim.y[ i ];
				matrix.makeScale( alpha, alpha, alpha ).setPosition( x - 0.5, FIELD_H / 2 - y, height( x, y ) + BALL * alpha );
				marbles.setMatrixAt( i, matrix );
				// knots run from the ball back along its remembered places; unused ones collapse onto the last
				let px = x, py = y;
				for ( let j = 0; j < KNOTS; j ++ ) {

					let kx = x, ky = y;
					if ( j > 0 && j <= n ) {

						sim.sample( i, n - j, knot );
						kx = knot.x;
						ky = knot.y;

					} else if ( j > n ) {

						kx = px;
						ky = py;

					}

					let dx = px - kx, dy = py - ky;
					const l = Math.hypot( dx, dy );
					if ( l > 1e-7 ) {

						dx *= w / l;
						dy *= w / l;

					} else dx = dy = 0;
					const o = ( i * KNOTS + j ) * 6, z = height( kx, ky ) + 0.0015, fx = kx - 0.5, fy = FIELD_H / 2 - ky;
					// offset to both sides, across the direction of travel (Y is flipped between field and model)
					t[ o ] = fx - dy;
					t[ o + 1 ] = fy - dx;
					t[ o + 2 ] = z;
					t[ o + 3 ] = fx + dy;
					t[ o + 4 ] = fy + dx;
					t[ o + 5 ] = z;
					a[ ( i * KNOTS + j ) * 2 ] = a[ ( i * KNOTS + j ) * 2 + 1 ] = j > n ? 0 : alpha * 0.6 * ( 1 - j / KNOTS ) * smoothstep( 0, 0.02, kx );
					px = kx;
					py = ky;

				}

			}

			marbles.instanceMatrix.needsUpdate = true;
			track.needsUpdate = true;
			faint.needsUpdate = true;
			f.renderScene( scene, camera );
			drawScale( f, ctx, P, false, true );

		}
	} );

	fieldFigures.push( { fig, handles: null } );
	fig.slider( timeEl, 'speed', { label: 'Speed of time', color: P.muted } );
	return fig;

}

// --- paths that cross --------------------------------------------------------------------------

/**
 * Two parcels whose paths cross, once arriving at the crossing together and once in turn.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} timeEl
 * @return {Figure}
 */
function crossingFigure( container, timeEl ) {

	const P = palette(), a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
	// a quadratic curve from (x0, y0) to (x2, y2) that passes through (mx, my) half-way along
	const along = ( x0, y0, mx, my, x2, y2, u, out ) => {

		const cx = ( 4 * mx - x0 - x2 ) / 2, cy = ( 4 * my - y0 - y2 ) / 2, v = 1 - u;
		out.x = v * v * x0 + 2 * v * u * cx + u * u * x2;
		out.y = v * v * y0 + 2 * v * u * cy + u * u * y2;
		return out;

	};

	function parcel( ctx, x, y, w, h, path, u, color ) {

		if ( u >= 1.25 ) return;
		u = Math.max( u, 1e-3 );
		const end = Math.min( u, 1 ), fade = 1 - smoothstep( 1, 1.2, u ), cuts = 16;
		// the whole path, faintly, then the stretch just covered
		ctx.strokeStyle = withAlpha( color, 0.3 );
		ctx.lineWidth = 1.5;
		ctx.setLineDash( DASH );
		ctx.beginPath();
		for ( let k = 0; k <= 24; k ++ ) {

			path( k / 24, a );
			k === 0 ? ctx.moveTo( x + a.x * w, y + a.y * h ) : ctx.lineTo( x + a.x * w, y + a.y * h );

		}

		ctx.stroke();
		ctx.setLineDash( [] );
		ctx.lineWidth = 3.5;
		ctx.lineCap = 'butt';
		ctx.strokeStyle = color;
		for ( let k = 0; k < cuts; k ++ ) {

			const u0 = Math.max( 0, end - 0.42 * ( 1 - k / cuts ) ), u1 = Math.max( 0, end - 0.42 * ( 1 - ( k + 1 ) / cuts ) );
			if ( u1 <= u0 ) continue;
			path( u0, a );
			path( u1, b );
			ctx.globalAlpha = fade * 0.75 * ( ( k + 1 ) / cuts ) ** 1.5;
			ctx.beginPath();
			ctx.moveTo( x + a.x * w, y + a.y * h );
			ctx.lineTo( x + b.x * w, y + b.y * h );
			ctx.stroke();

		}

		ctx.lineCap = 'round';
		path( Math.max( 0, end - 0.01 ), a );
		path( end, b );
		const dx = ( b.x - a.x ) * w, dy = ( b.y - a.y ) * h, l = Math.hypot( dx, dy ) || 1, px = x + b.x * w, py = y + b.y * h, reach = Math.max( 22, w * 0.085 );
		ctx.globalAlpha = fade;
		scaledArrow( ctx, px, py, px + dx / l * reach, py + dy / l * reach, color, 3 );
		circle( ctx, px, py, Math.max( 5, w * 0.02 ), color, P.paper, 1.5 );
		ctx.globalAlpha = 1;

	}

	const across = ( u, out ) => along( 0.02, 0.56, 0.5, 0.46, 0.98, 0.5, u, out );
	const down = ( u, out ) => along( 0.46, 0.02, 0.5, 0.46, 0.58, 0.86, u, out );

	const fig = new Figure( container, {
		aspect: 2,
		label: 'Two pairs of crossing paths: one where both parcels reach the crossing at the same moment, one where they pass it in turn',
		params: { t: 0.3 },
		draw( f, ctx ) {

			const W = f.width, H = f.height, w = W / 2, t = f.params.t, size = labelSize( 17 ), h = H - size * 2.2;
			line( ctx, w, 6, w, H - 6, withAlpha( P.ink, 0.6 ), 1.2 );
			// left: both are at the crossing when t is one half
			parcel( ctx, 0, 0, w, h, across, t * 1.1, P.c1 );
			parcel( ctx, 0, 0, w, h, down, t * 1.1, P.c2 );
			const clash = fadeWindow( t * 1.1, 0.42, 0.58, 0.05 );
			if ( clash > 0 ) {

				across( 0.5, a );
				ctx.globalAlpha = clash;
				circle( ctx, a.x * w, a.y * h, Math.max( 12, w * 0.045 ), null, P.c5, 2.5 );
				ctx.globalAlpha = 1;

			}

			// right: the second parcel sets off later and finds the crossing empty
			parcel( ctx, w, 0, w, h, across, t * 1.5, P.c1 );
			parcel( ctx, w, 0, w, h, down, ( t - 0.32 ) * 1.5, P.c2 );
			label( ctx, 'cannot happen', w / 2, H - size * 1.1, { color: P.text, size } );
			label( ctx, 'only if the flow changes', w * 1.5, H - size * 1.1, { color: P.text, size } );

		}
	} );
	fig.slider( timeEl, 't', { label: 'Time', color: P.muted } );
	return fig;

}

// --- the pressure round a real wing ----------------------------------------------------------

/**
 * The pressure of air flowing past a symmetric wing, from a simulation of the flow, with streak
 * lines released upstream and wherever the reader clicks.
 *
 * @param {HTMLElement} container
 * @return {Figure}
 */
function wingFigure( container ) {

	const P = palette();
	const flow = new AirfoilFlow( { thickness: 0.12, camber: 0, angle: 0, reynolds: 1000, radial: 40, around: 128, farField: 10 } );
	const SPAN = 2.5, LEFT = - 0.72;

	// the picture is drawn on a grid twice as fine as the one the flow is solved on
	const ns = flow.ns, nt = flow.nt, FS = 2 * ns - 1, FT = 2 * nt, rows = new Float64Array( ns * FT );

	/**
	 * Doubles the resolution of a field on the flow's grid in both directions, with a four-point
	 * cubic through the neighbouring nodes, so that contour lines come out as smooth curves.
	 *
	 * @param {ArrayLike<number>} source - One value per node of the flow's grid.
	 * @param {ArrayLike<number>} target - Receives ( 2 ns - 1 ) rows of 2 nt values.
	 * @param {number} [stride=1] - Spacing of the values in `target`.
	 * @param {number} [scale=1]
	 */
	function refine( source, target, stride = 1, scale = 1 ) {

		for ( let j = 0; j < ns; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			const o = j * nt, b = source[ o + i ], c = source[ o + ( i + 1 ) % nt ];
			rows[ j * FT + 2 * i ] = b;
			rows[ j * FT + 2 * i + 1 ] = ( 9 * ( b + c ) - source[ o + ( i - 1 + nt ) % nt ] - source[ o + ( i + 2 ) % nt ] ) / 16;

		}

		for ( let j = 0; j < ns; j ++ ) for ( let i = 0; i < FT; i ++ ) {

			const b = rows[ j * FT + i ];
			target[ ( 2 * j * FT + i ) * stride ] = b * scale;
			if ( j === ns - 1 ) continue;
			const c = rows[ ( j + 1 ) * FT + i ], a = j > 0 ? rows[ ( j - 1 ) * FT + i ] : 2 * b - c, d = j < ns - 2 ? rows[ ( j + 2 ) * FT + i ] : 2 * c - b;
			target[ ( ( 2 * j + 1 ) * FT + i ) * stride ] = ( 9 * ( b + c ) - a - d ) / 16 * scale;

		}

	}

	const geometry = new BufferGeometry(), places = new Float32Array( FS * FT * 3 ), cells = new Uint32Array( ( FS - 1 ) * FT * 6 );
	refine( flow.x, places, 3 );
	refine( flow.y, places.subarray( 1 ), 3 );
	for ( let j = 0, o = 0; j < FS - 1; j ++ ) for ( let i = 0; i < FT; i ++, o += 6 ) {

		const a = j * FT + i, b = j * FT + ( i + 1 ) % FT;
		cells.set( [ a, b, b + FT, a, b + FT, a + FT ], o );

	}

	const pressure = new BufferAttribute( new Float32Array( FS * FT ), 1 ).setUsage( DynamicDrawUsage );
	geometry.setAttribute( 'position', new BufferAttribute( places, 3 ) );
	geometry.setAttribute( 'pressure', pressure );
	geometry.setIndex( new BufferAttribute( cells, 1 ) );
	const material = new ShaderMaterial( {
		uniforms: { uPixel: { value: 1 } },
		vertexShader: /* glsl */`
			attribute float pressure;
			varying float vP;
			void main() {
				vP = pressure;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,
		fragmentShader: glslPressureMap( P.c5, P.c3 ) + /* glsl */`
			uniform float uPixel;
			varying float vP;
			void main() {
				vec4 c = pressureColor( vP, 0.1, 0.5, uPixel );
				gl_FragColor = vec4( c.rgb, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor.rgb *= c.a;
				gl_FragColor.a = c.a;
			}`,
		transparent: true,
		premultipliedAlpha: true,
		depthTest: false,
		side: DoubleSide
	} );
	const scene = new Scene(), camera = new OrthographicCamera( - 1, 1, 1, - 1, - 1, 1 );
	const mesh = new Mesh( geometry, material );
	mesh.frustumCulled = false;
	scene.add( mesh );

	// streak markers: a rake upstream released in two waves, and a few spare ones for clicks
	const RAKE = 17, SETS = 3, RAKED = RAKE * SETS, SPARE = 10, COUNT = RAKED + SPARE, KNOTS = 40, LIFE = 3.3;
	const gs = new Float64Array( COUNT ), gt = new Float64Array( COUNT ), age = new Float32Array( COUNT ).fill( - 1e3 ), mx = new Float32Array( COUNT ), my = new Float32Array( COUNT );
	const trail = new Float32Array( COUNT * KNOTS * 2 ), head = new Uint8Array( COUNT ), length = new Uint8Array( COUNT ), clock = new Float32Array( COUNT );
	const vel = [ 0, 0 ], outline = flow.surface();
	let spare = 0, clicked = false, shown = - 1;

	function release( i, x, y ) {

		const at = flow.locate( x, y );
		if ( ! at ) return false;
		gs[ i ] = at.s;
		gt[ i ] = at.t;
		mx[ i ] = x;
		my[ i ] = y;
		age[ i ] = 0;
		head[ i ] = length[ i ] = 0;
		clock[ i ] = 1;
		return true;

	}

	const rake = ( i ) => release( i, LEFT - 0.03, - 0.68 + 1.36 * ( ( i % RAKE ) + 0.5 ) / RAKE );

	function restart() {

		flow.reset( 0 );
		age.fill( - 1e3 );
		for ( let i = 0; i < RAKED; i ++ ) {

			rake( i );
			age[ i ] = - Math.floor( i / RAKE ) * LIFE / SETS;

		}

	}

	function drift( dt ) {

		for ( let i = 0; i < COUNT; i ++ ) {

			if ( age[ i ] < - 100 ) continue;
			age[ i ] += dt;
			if ( age[ i ] < 0 ) continue;
			if ( age[ i ] > LIFE ) {

				if ( i < RAKED ) rake( i );
				else age[ i ] = - 1e3;
				continue;

			}

			// midpoint step in the coordinates of the grid that wraps the wing
			flow.gridVelocity( gs[ i ], gt[ i ], vel );
			const s1 = gs[ i ] + 0.5 * dt * vel[ 0 ], t1 = gt[ i ] + 0.5 * dt * vel[ 1 ];
			flow.gridVelocity( s1, t1, vel );
			gs[ i ] = Math.max( 0, gs[ i ] + dt * vel[ 0 ] );
			gt[ i ] += dt * vel[ 1 ];
			const p = flow.position( gs[ i ], gt[ i ] );
			mx[ i ] = p.x;
			my[ i ] = p.y;
			clock[ i ] += dt / 0.022;
			if ( clock[ i ] >= 1 ) {

				clock[ i ] = 0;
				const o = ( i * KNOTS + head[ i ] ) * 2;
				trail[ o ] = p.x;
				trail[ o + 1 ] = p.y;
				head[ i ] = ( head[ i ] + 1 ) % KNOTS;
				if ( length[ i ] < KNOTS ) length[ i ] ++;

			}

		}

	}

	const fig = new Figure( container, {
		aspect: FIELD_ASPECT,
		simulated: true,
		exclusive: true,
		resettable: true,
		label: 'The pressure in air flowing past a symmetric wing: high at the nose and the tail, low along both sides',
		setup: restart,
		reset: restart,
		pointer( f, type, px, py ) {

			if ( type !== 'down' ) return;
			const unit = f.width / SPAN;
			if ( release( RAKED + spare, LEFT + px / unit, ( f.height / 2 - py ) / unit ) ) {

				spare = ( spare + 1 ) % SPARE;
				clicked = true;

			}

		},
		update( f, dt ) {

			const before = flow.time;
			flow.advance( Math.min( dt, 0.05 ) * 0.35, 4 );
			drift( flow.time - before );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height, unit = W / SPAN, halfH = H / 2 / unit;
			camera.left = LEFT;
			camera.right = LEFT + SPAN;
			camera.top = halfH;
			camera.bottom = - halfH;
			camera.updateProjectionMatrix();
			if ( flow.time !== shown ) {

				refine( flow.field( 'pressure' ), pressure.array, 1, 2 ); // in units of the pressure the air gains when it is brought to rest
				pressure.needsUpdate = true;
				shown = flow.time;

			}

			material.uniforms.uPixel.value = 0.36 * f.pixelRatio;
			f.renderScene( scene, camera );

			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.6;
			for ( let i = 0; i < COUNT; i ++ ) {

				if ( age[ i ] < 0 ) continue;
				const x = ( mx[ i ] - LEFT ) * unit, y = H / 2 - my[ i ] * unit, n = length[ i ];
				const alpha = smoothstep( 0, 0.3, age[ i ] ) * ( 1 - smoothstep( LIFE - 0.6, LIFE, age[ i ] ) ) * ( 1 - smoothstep( W * 0.93, W, x ) );
				if ( alpha < 0.01 ) continue;
				for ( let b = 0; b < 4; b ++ ) {

					const j0 = Math.floor( n * b / 4 ), j1 = Math.floor( n * ( b + 1 ) / 4 );
					if ( j1 <= j0 && b < 3 ) continue;
					ctx.beginPath();
					for ( let j = j0; j <= Math.min( j1, n - 1 ); j ++ ) {

						const o = ( i * KNOTS + ( head[ i ] - n + j + KNOTS ) % KNOTS ) * 2, tx = ( trail[ o ] - LEFT ) * unit, ty = H / 2 - trail[ o + 1 ] * unit;
						j === j0 ? ctx.moveTo( tx, ty ) : ctx.lineTo( tx, ty );

					}

					if ( b === 3 ) n === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );
					ctx.globalAlpha = alpha * BANDS[ b ];
					ctx.stroke();

				}

				ctx.globalAlpha = alpha;
				circle( ctx, x, y, 2.6, P.ink );

			}

			ctx.globalAlpha = 1;
			ctx.beginPath();
			for ( let i = 0; i < outline.length; i += 2 ) {

				const x = ( outline[ i ] - LEFT ) * unit, y = H / 2 - outline[ i + 1 ] * unit;
				i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

			}

			ctx.closePath();
			ctx.fillStyle = P.c0;
			ctx.fill();
			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.6;
			ctx.stroke();
			feather( ctx, W, H, { left: W * 0.06 } );
			if ( ! clicked ) label( ctx, 'click to release air', W - 14, labelSize( 15 ), { color: P.muted, size: labelSize( 15 ), align: 'right' } );

		}
	} );
	return fig;

}

// --- the chapter ---------------------------------------------------------------------------------

export const figures = [
	{
		id: 'pres-wall',
		title: 'A block in still air',
		text: 'Air that seems still is a crowd of molecules flying in every direction at hundreds of metres a second, and when a <span class="naz-c0">solid block</span> sits among them each molecule that strikes one of its faces bounces away again and leaves a small flash where it gave the block a tap, which you can watch from any side by dragging and slow down with the slider.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => gasFigure( container, { label: 'A yellow block inside a box of gas, flashing wherever a molecule bounces off it' }, timeEl )
	},
	{
		id: 'pres-ball',
		title: 'Many small taps',
		text: 'One molecule is far too light for its tap to matter, but taps that keep coming add up to a steady push, in the same way that <span style="color:#8f9a1c;font-weight:500">tennis balls</span> thrown one after another at a <span style="color:#9a774c;font-weight:500">cardboard box</span> shove it a little further across the floor with every hit, and the slider sets how many balls are thrown each second.',
		controls: [ 'slider' ],
		build: ( container, rateEl ) => ballsFigure( container, { label: 'Tennis balls thrown at one end of a cardboard box, which slides along the floor a little with each hit', rates: [ 0.45, - 1 ] }, rateEl )
	},
	{
		id: 'pres-faces',
		title: 'The push on each face',
		text: 'Adding up the taps that land on one face over a short time gives the push drawn here as an arrow, and because the molecules come from all sides alike every face is pressed inward about equally hard, while taking molecules away with the second slider makes every arrow shorter and less steady.',
		controls: [ 'slider', 'slider' ],
		build: ( container, timeEl, countEl ) => gasFigure( container, { label: 'The block in the gas with an arrow on each face showing the averaged push of the molecules on it', arrows: true }, timeEl, countEl )
	},
	{
		id: 'pres-balance',
		title: 'Pushes that cancel',
		text: 'When the balls arrive just as often from both sides the box is knocked a little one way and then a little the other and ends up going nowhere, which is why a block in still air is squeezed from every side and yet stays where it is.',
		controls: [ 'slider' ],
		build: ( container, rateEl ) => ballsFigure( container, { label: 'Tennis balls thrown at both ends of the box equally often, so that it stays roughly in place', rates: [ 0.5, 0.5 ], linked: true }, rateEl )
	},
	{
		id: 'pres-push',
		title: 'More molecules on one side',
		text: 'Seen from above, this box of gas starts with four times as many molecules in its left half as in its right, so the left face of the block is struck far more often than the right one and the difference between the two arrows slides the block along until the gas has evened itself out, after which the button in the corner sets it up again.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => gasFigure( container, { label: 'A block seen from above in a gas that is denser on the left, pushed to the right by the uneven impacts', top: true, arrows: true, arrowScale: 0.26, dense: 0.8, movable: true }, timeEl )
	},
	{
		id: 'pres-parcel',
		title: 'A parcel of air',
		text: 'Nothing changes when the block is taken away and a <span class="naz-c5">parcel of the air itself</span> is marked off in its place, because the molecules outside press on the parcel just as they pressed on the block, and the arrow shows the net push that this gives the parcel, which points away from the crowded side for as long as one side is more crowded than the other.',
		controls: [ 'slider', 'slider' ],
		build: ( container, timeEl, sizeEl ) => gasFigure( container, { label: 'A square parcel marked off in a gas that is denser on the left, with an arrow showing the net push on it', top: true, block: false, dense: 0.8, parcel: true }, timeEl, sizeEl )
	},
	{
		id: 'pres-imbalance',
		title: 'An uneven barrage',
		text: 'The same thing happens to the box when more balls come from one side than from the other, since the hits no longer cancel and the box creeps away from the busier side at a pace set by the difference between the two sliders.',
		controls: [ 'slider', 'slider' ],
		build: ( container, leftEl, rightEl ) => ballsFigure( container, { label: 'Tennis balls thrown at both ends of the box at different rates, so that it creeps away from the busier side', rates: [ 0.8, 0.15 ] }, leftEl, rightEl )
	},
	{
		id: 'pres-shade',
		title: 'Pressure as a shade',
		text: 'Pressure is the name for how hard the air would push on each bit of a surface placed in it, and since it has a value at every point it can be painted as a shade that grows <span class="naz-c5">deeper where the pressure is higher</span>, as in this made-up patch of air whose high and low spots you can drag about by the dotted handles.',
		controls: [],
		build: ( container ) => fieldFigure( container, { label: 'A field of pressure shaded from white for low to red for high, with four spots that can be dragged', absolute: true } )
	},
	{
		id: 'pres-surface',
		title: 'Pressure on a surface',
		text: 'A <span class="naz-c0">wing</span> placed in that air is pressed on all round, always squarely against its surface, and the arrows show the push on each stretch of it, longer where the air around is at higher pressure and shorter where it is lower.',
		controls: [],
		build: ( container ) => fieldFigure( container, { label: 'A wing section in the pressure field with arrows pressing on its surface from every side', absolute: true, wing: true } )
	},
	{
		id: 'pres-gauge',
		title: 'Counting from still air',
		text: 'Most of that pressure is the same everywhere and so pushes equally on every side of anything, which makes it more useful to count pressure from that of the still air far away and to paint only the difference, <span class="naz-c5">red where it is higher</span> and <span class="naz-c3">blue where it is lower</span>.',
		controls: [],
		build: ( container ) => fieldFigure( container, { label: 'The same field shaded by its difference from still air: red where higher, blue where lower, clear elsewhere' } )
	},
	{
		id: 'pres-net',
		title: 'The net force',
		text: 'Counted this way, <span class="naz-c5">higher pressure</span> presses on the surface and <span class="naz-c3">lower pressure</span> seems to pull on it, and adding up all the arrows gives the <span class="naz-c2">net force</span> on the wing, which grows when you drag a high spot under it or a low spot over it.',
		controls: [],
		build: ( container ) => fieldFigure( container, { label: 'The wing with arrows pressing where pressure is high and pulling where it is low, and their sum as one arrow', wing: true, net: true } )
	},
	{
		id: 'pres-contours',
		title: 'Lines of equal pressure',
		text: 'Shades are hard to compare by eye, so a line is drawn through all the points that share a pressure, one line for each equal step, and these lines crowd together wherever the pressure changes quickly from place to place.',
		controls: [],
		build: ( container ) => fieldFigure( container, { label: 'The field with contour lines of equal pressure added, and the wing with its pressure arrows and net force', lines: true, wing: true, net: true } )
	},
	{
		id: 'pres-parcels',
		title: 'Air pushed by pressure',
		text: 'A parcel of air is pushed from higher pressure towards lower, hardest where the lines are closest, so parcels sent in from the left are slowed and turned aside by the <span class="naz-c5">high spots</span> and are sped up and drawn in by the <span class="naz-c3">low ones</span>.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, { label: 'Parcels of air crossing the field from the left, turned away from high pressure and towards low pressure', lines: true, parcels: true }, timeEl )
	},
	{
		id: 'pres-wing-parcels',
		title: 'Steering air round a shape',
		text: 'Air cannot pass through a <span class="naz-c0">wing</span>, and since these parcels feel nothing but the pressure it takes the right arrangement of pressure to turn them round it, which you can look for by dragging the spots until the paths part ahead of the nose and close again behind the tail.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, { label: 'The parcels crossing the field with the wing laid over it, to try steering them round it with pressure alone', lines: true, parcels: true, wing: true, net: false, taps: false }, timeEl )
	},
	{
		id: 'pres-landscape',
		title: 'Pressure as a landscape',
		text: 'It helps to picture the same pressure as the height of a landscape that can be turned by dragging, with <span class="naz-c5">hills where it is high</span> and <span class="naz-c3">hollows where it is low</span>, because a parcel of air then behaves like a ball that slows as it climbs, speeds up as it drops and swerves along a slope.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => landscapeFigure( container, timeEl )
	},
	{
		id: 'pres-crossing',
		title: 'Paths that cross',
		text: 'Two parcels can never be in the same place at once, so the <span class="naz-c1">first</span> and <span class="naz-c2">second</span> path on the left cannot both be right, while on the right the paths cross only because the second parcel comes by later, and that can happen only in a flow that is itself changing as time goes on.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => crossingFigure( container, timeEl )
	},
	{
		id: 'pres-wing',
		title: 'The pressure round a wing',
		text: 'This is the pressure that a simulated flow sets up round a <span class="naz-c0">symmetric wing</span> meeting the air head on, <span class="naz-c5">high</span> in front of the nose where the air is brought almost to rest, <span class="naz-c3">low</span> along both sides where it has to hurry past, and a little high again at the tail, and it is just the arrangement that parts the streaks of air round the wing and closes them behind it.',
		controls: [],
		build: ( container ) => wingFigure( container )
	}
];
