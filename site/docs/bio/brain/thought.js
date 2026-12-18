// Thought: neurons of the prefrontal cortex that hold a place in mind after it has gone, why the place they hold slips, what a new
// flash does to it, a memory brought back whole by the hippocampus from a piece of it, and two groups of neurons racing to a decision.
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Quaternion, Raycaster, Vector3 } from 'naz.js';
import { Figure, inkedMesh, label, labelSize, line, mix, palette, place, smoothstep, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper } from '../../computers/microcontrollers/shared.js';
import { Graph, narrow, wide } from '../../computers/panes.js';
import { CORTEX, HIND, PARTS, anchor, brainModel, loadBrain } from './brain.js';
import { Recall, Ring } from './model.js';
import { cells, facing, pyramidalGeometry, stand, surfaceNear } from './network-cells.js';
import { Decision, WW, random } from './network-model.js';

const TAU = Math.PI * 2;

/** The phases of one trial of the remembering task, in milliseconds from its start. */
const TRIAL = { look: 600, cue: 1100, delay: 4100, end: 5400 };

/** How large the drawn neurons are on the brain, millimetres per micrometre of the cell's shape: each stands for many. */
const ON_BRAIN = 0.05;

const deg = ( r ) => r * 180 / Math.PI;
const wrap = ( a ) => ( ( a % TAU ) + TAU ) % TAU;
const _spot = { x: 0, y: 0, z: 0, visible: false };

// --- a place on the cortex seen close up ----------------------------------------------------------

/**
 * A brain with neurons standing on one part of its cortex, seen close up from above that part, and seen whole in a corner so that the
 * reader knows where on the brain the close view is.
 *
 * @param {Object} o
 * @param {string} o.part - The part of the cortex the neurons stand on.
 * @param {function(Object):Array<Array<number>>} o.spots - Where the neurons stand, as [ across, along ] millimetres in the plane
 *     that touches the cortex at the middle of the view; each is then dropped straight down onto the cortex.
 * @param {Array<number>} [o.shift] - Moves the point the view is centred on, millimetres, before it is found on the surface.
 * @param {number} [o.half=26] - Millimetres from the middle of the close view to its top.
 * @param {Array<Object>} o.groups - { count, color, glow } of each group of neurons, in the order their spots are given.
 * @return {Object} With `ready`, `meshes` (one InstancedMesh per group), `spots`, `draw( f, ctx, area, inset )` and `project`.
 */
function patch( { part, spots, shift = [ 0, 0, 0 ], half = 26, groups } ) {

	const s = stage( { drag: false } ), view = { width: 0, height: 0 }, whole = { width: 0, height: 0 }, out = { ready: false, meshes: [] };
	const model = brainModel( { parts: [ ...CORTEX, ...HIND ] } );
	s.root.add( model.root );
	const tilt = new Quaternion().setFromAxisAngle( new Vector3( 1, 0, 0 ), 0.5 ), side = new Quaternion().setFromAxisAngle( new Vector3( 0, 1, 0 ), - 1.3 );
	const turn = new Quaternion(), centre = new Vector3(), middle = new Vector3( 0, 4, 0 ), mark = { x: 0, y: 0, z: 0, visible: false };
	let ball = null;
	loadBrain().then( ( brain ) => {

		const g = brain.geometries[ part ], a = anchor( g, true ), here = surfaceNear( g, [ a[ 0 ] + shift[ 0 ], a[ 1 ] + shift[ 1 ], a[ 2 ] + shift[ 2 ] ] );
		// the plane that touches the cortex here, and each spot in it dropped straight down onto the cortex
		const n = here.normal, across = new Vector3().crossVectors( new Vector3( 0, 1, 0 ), n ).normalize(), along = new Vector3().crossVectors( n, across );
		const surface = new Mesh( g, new MeshBasicMaterial( { side: DoubleSide } ) ), ray = new Raycaster(), placed = [];
		for ( const [ u, v ] of spots( here ) ) {

			const from = here.point.clone().addScaledVector( across, u ).addScaledVector( along, v ).addScaledVector( n, 25 );
			ray.set( from, n.clone().negate() );
			const hit = ray.intersectObject( surface, false )[ 0 ];
			placed.push( { point: hit ? hit.point : from.addScaledVector( n, - 25 ), normal: n } );

		}

		const geometry = pyramidalGeometry( 40 );
		let k = 0;
		for ( const group of groups ) {

			const mesh = cells( geometry.clone(), group.count, group );
			for ( let i = 0; i < group.count; i ++, k ++ ) stand( mesh, i, placed[ k ].point.clone().addScaledVector( n, 0.3 ), n, ON_BRAIN, i * 2.4 );
			mesh.refresh();
			out.meshes.push( mesh );
			s.root.add( mesh );

		}

		out.spots = placed;
		centre.copy( here.point );
		turn.copy( tilt ).multiply( facing( here.normal ) );
		ball = keeper( model.root, middle );
		out.ready = true;

	} );

	const inset = ( f, area, size ) => {

		whole.width = whole.height = size;
		s.frame( whole, ball( whole, 0 ), middle, side );
		f.renderScene( s.scene, s.camera, area.x + area.w - size, area.y, size, size );

	};

	/**
	 * @param {Figure} f
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {{x: number, y: number, w: number, h: number}} area - For the close view.
	 * @param {number} [share=0.3] - Of the area's shorter side for the whole brain in its corner.
	 */
	out.draw = ( f, ctx, area, share = 0.3 ) => {

		if ( ! out.ready ) return;
		const P = palette(), size = Math.round( Math.min( area.w, area.h ) * share );
		view.width = area.w;
		view.height = area.h;
		s.frame( view, half / Math.min( 1, area.w / area.h ), centre, turn );
		f.renderScene( s.scene, s.camera, area.x, area.y, area.w, area.h );
		// the whole brain in the corner, over a patch of paper, with the close view marked on it
		ctx.fillStyle = P.paper;
		ctx.fillRect( area.x + area.w - size, area.y, size, size );
		inset( f, area, size );
		place( whole, s.root, s.camera, centre.x, centre.y, centre.z, mark );
		ctx.strokeStyle = P.c5;
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.arc( area.x + area.w - size + mark.x, area.y + mark.y, size * 0.09, 0, TAU );
		ctx.stroke();
		ctx.strokeStyle = withAlpha( P.ink, 0.2 );
		ctx.strokeRect( area.x + area.w - size + 0.5, area.y + 0.5, size - 1, size - 1 );
		s.frame( view, half / Math.min( 1, area.w / area.h ), centre, turn );

	};

	/** Where a point of the brain is in the close view, in the area's own pixels. */
	out.project = ( point, spot ) => place( view, s.root, s.camera, point.x, point.y, point.z, spot );
	return out;

}

/** Points round a circle, [ across, along ] millimetres, starting at the right and going counter-clockwise as seen, as on the screen. */
const circle = ( r, count ) => Array.from( { length: count }, ( _, i ) => [ Math.cos( i / count * TAU ) * r, Math.sin( i / count * TAU ) * r ] );

/** The screen the monkey looks at: eight places round a cross, `lit` lighting some of them. */
function screen( ctx, x, y, w, lit, gaze, P ) {

	const h = w * 0.82, r = h * 0.36;
	ctx.fillStyle = '#2E3038';
	ctx.beginPath();
	ctx.roundRect( x - w / 2, y - h / 2, w, h, 8 );
	ctx.fill();
	for ( let i = 0; i < 8; i ++ ) {

		const a = i / 8 * TAU, on = lit[ i ] || 0;
		ctx.beginPath();
		ctx.arc( x + Math.cos( a ) * r, y - Math.sin( a ) * r, h * ( 0.022 + 0.03 * on ), 0, TAU );
		ctx.fillStyle = on > 0 ? mix( '#5A5C66', '#FFF2B8', on ) : withAlpha( '#FFFFFF', 0.16 );
		ctx.fill();

	}

	line( ctx, x - 6, y, x + 6, y, '#FFFFFF', 2 );
	line( ctx, x, y - 6, x, y + 6, '#FFFFFF', 2 );
	if ( gaze ) {

		ctx.strokeStyle = P.c2;
		ctx.lineWidth = 2.5;
		ctx.beginPath();
		ctx.arc( x + Math.cos( gaze.at ) * r * gaze.u, y - Math.sin( gaze.at ) * r * gaze.u, h * 0.065, 0, TAU );
		ctx.stroke();

	}

	return h;

}

// --- holding a place, with or without a flash that might disturb it --------------------------------

function holding( container, controls, { distract = false } = {} ) {

	const P = palette(), ring = new Ring( 96 ), rnd = random( 5 ), litNow = new Array( 8 ).fill( 0 );
	ring.noise = 2;
	const view = patch( {
		part: 'frontal',
		shift: [ 0, - 6, 4 ],
		spots: () => circle( 9, 96 ),
		groups: [ { count: 96, color: '#EEDFD8', glow: '#FF9A1F' } ]
	} );
	const raster = [], columns = 270;
	let clock = 0, target = 2, other = 6, gaze = null, before = null;
	const fig = new Figure( container, {
		aspect: wide( 1.55, 0.78 ),
		animated: true,
		label: distract ? 'A screen on which a light flashes and then a second light, beside a ring of neurons on the prefrontal cortex that may or may not let the second light replace the first' : 'A screen on which a light flashes at one of eight places, beside a ring of neurons on the prefrontal cortex that keep firing for that place after the light has gone, above a record of their spikes',
		params: distract ? { strength: 8, apart: 1 } : { strength: 1 },
		update( f, dt ) {

			ring.strength = distract ? 1 : f.params.strength;
			const ms = Math.min( dt, 0.05 ) * 1000;
			for ( let s = 0; s < ms; s ++ ) {

				clock += 1;
				if ( clock >= TRIAL.end ) {

					clock = 0;
					target = ( target + 3 + Math.floor( rnd() * 3 ) ) % 8;
					other = ( target + [ 1, 2, 4 ][ distract ? f.params.apart : 1 ] ) % 8;
					ring.clear();
					raster.length = 0;
					gaze = null;
					before = null;

				}

				const second = distract && clock >= 2400 && clock < 2900;
				ring.cue( ( second ? other : target ) / 8 * TAU, clock >= TRIAL.look && clock < TRIAL.cue ? 14 : second ? f.params.strength : 0 );
				ring.step( 1 );
				if ( clock === 2399 ) before = ring.read();
				if ( clock % 20 === 0 ) {

					// each neuron's spikes in this 20 ms, drawn at random from its rate
					const column = new Uint8Array( 96 );
					for ( let i = 0; i < 96; i ++ ) column[ i ] = rnd() < ring.r[ i ] * 0.02 ? 1 : 0;
					raster.push( column );

				}

			}

			if ( clock >= TRIAL.delay && ! gaze ) {

				const read = ring.read();
				gaze = { at: read.at, held: read.top > 30, u: 0 };

			}

			if ( gaze ) gaze.u = smoothstep( TRIAL.delay, TRIAL.delay + 250, clock );
			if ( view.ready ) {

				// each neuron flashes when it fires, as a spike drawn at random from its rate
				const a = view.meshes[ 0 ].activity;
				for ( let i = 0; i < 96; i ++ ) {

					a[ i ] *= Math.exp( - ms / 40 );
					if ( rnd() < ring.r[ i ] * ms / 1000 ) a[ i ] = 1;

				}

				view.meshes[ 0 ].refresh();

			}

		},
		draw( f, ctx ) {

			const thin = narrow(), size = labelSize( 15 ), top = Math.round( f.height * ( thin ? 0.7 : 0.68 ) );
			const lw = f.width * ( thin ? 0.42 : 0.34 ), right = { x: lw, y: 0, w: f.width - lw, h: top };
			const sw = Math.min( lw * 0.88, top * 0.8 );
			litNow.fill( 0 );
			if ( clock >= TRIAL.look && clock < TRIAL.cue ) litNow[ target ] = 1;
			if ( distract && clock >= 2400 && clock < 2900 ) litNow[ other ] = Math.min( 1, 0.25 + f.params.strength / 20 );
			const sh = screen( ctx, lw / 2, top * 0.44, sw, litNow, gaze && gaze.held ? gaze : null, P );
			const phase = clock < TRIAL.look ? 'look at the middle' : clock < TRIAL.cue ? 'a light flashes' : distract && clock >= 2400 && clock < 2900 ? 'another light' : clock < TRIAL.delay ? `remember  ${ ( ( clock - TRIAL.cue ) / 1000 ).toFixed( 1 ) } s` : gaze && gaze.held ? 'look where it was' : 'forgotten';
			write( ctx, phase, lw / 2, top * 0.44 + sh / 2 + size * 1.1, P.text, size );
			view.draw( f, ctx, right, thin ? 0.34 : 0.3 );
			const read = ring.read();
			write( ctx, '96 neurons on the prefrontal cortex', right.x + right.w * 0.4, top - size * 0.9, P.text, labelSize( 13 ) );
			if ( ! thin ) write( ctx, read.top > 30 ? `holding ${ Math.round( deg( read.at ) ) }°, busiest at ${ Math.round( read.top ) } spikes a second` : 'nothing held', right.x + right.w * 0.4, top - size * 2.1, P.muted, labelSize( 13 ) );
			if ( distract && before && clock > 2900 ) {

				let moved = deg( read.at - before.at );
				moved = ( ( moved + 540 ) % 360 ) - 180;
				label( ctx, Math.abs( moved ) < 6 ? 'the thought held' : read.top > 30 && Math.abs( moved ) > 80 ? 'the thought was replaced' : `pulled ${ Math.round( Math.abs( moved ) ) }° towards it`, lw / 2, size * 0.9, { color: P.c5, size, halo: 0 } );

			}

			// the record of the trial: each neuron's spikes, neurons ordered by the place they prefer, time across
			const bx = size * 4.6, bw = f.width - bx - 12, by = top + size * 0.6, bh = f.height - top - size * 2.4, cw = bw / columns, ch = bh / 96;
			ctx.fillStyle = P.c0;
			for ( let c = 0; c < raster.length; c ++ ) for ( let i = 0; i < 96; i ++ ) if ( raster[ c ][ i ] ) ctx.fillRect( bx + c * cw, by + bh - ( i + 1 ) * ch, Math.max( 1.2, cw * 0.7 ), Math.max( 1.2, ch * 0.8 ) );
			ctx.strokeStyle = withAlpha( P.ink, 0.4 );
			ctx.lineWidth = 1;
			ctx.strokeRect( bx, by, bw, bh );
			const marks = distract ? [[ TRIAL.look, 'flash' ], [ 2400, 'second light' ], [ TRIAL.delay, 'answer' ]] : [[ TRIAL.look, 'flash' ], [ TRIAL.cue, 'remembering' ], [ TRIAL.delay, 'answer' ]];
			for ( const [ t, name ] of marks ) {

				const x = bx + t / 20 * cw;
				line( ctx, x, by, x, by + bh, withAlpha( P.ink, 0.3 ), 1, [ 3, 3 ] );
				label( ctx, name, x + 4, by + bh + size * 0.8, { color: P.muted, size: labelSize( 13 ), align: 'left', halo: 0 } );

			}

			label( ctx, 'spikes', bx - 6, by + bh / 2, { color: P.muted, size: labelSize( 13 ), align: 'right', halo: 0 } );

		}
	} );
	if ( distract ) {

		fig.segmented( controls[ 0 ], 'apart', [ '45° away', '90° away', 'Opposite' ], { label: 'Where the second light is' } );
		fig.slider( controls[ 1 ], 'strength', { label: 'Brightness of the second light', color: P.c5, map: ( v ) => v * 30, unmap: ( v ) => v / 30, format: ( v ) => `${ Math.round( v * 30 ) } units of input` } );

	} else fig.slider( controls[ 0 ], 'strength', { label: 'Strength of the connections', color: P.c0, map: ( t ) => 0.6 + t * 0.6, unmap: ( v ) => ( v - 0.6 ) / 0.6, format: ( t ) => `${ Math.round( ( 0.6 + t * 0.6 ) * 100 ) }% of the tuned strength` } );
	return fig;

}

// --- the stored places for the hippocampus --------------------------------------------------------

/** Icons of four places, drawn with ink into a square of side `s` centred on x, y. */
const ICONS = {
	home( ctx, x, y, s, color ) {

		ctx.beginPath();
		ctx.moveTo( x - s * 0.36, y - s * 0.02 );
		ctx.lineTo( x, y - s * 0.38 );
		ctx.lineTo( x + s * 0.36, y - s * 0.02 );
		ctx.moveTo( x - s * 0.27, y - s * 0.1 );
		ctx.lineTo( x - s * 0.27, y + s * 0.34 );
		ctx.lineTo( x + s * 0.27, y + s * 0.34 );
		ctx.lineTo( x + s * 0.27, y - s * 0.1 );
		ctx.moveTo( x - s * 0.07, y + s * 0.34 );
		ctx.lineTo( x - s * 0.07, y + s * 0.1 );
		ctx.lineTo( x + s * 0.07, y + s * 0.1 );
		ctx.lineTo( x + s * 0.07, y + s * 0.34 );
		ctx.strokeStyle = color;
		ctx.stroke();

	},
	beach( ctx, x, y, s, color ) {

		ctx.beginPath();
		ctx.arc( x + s * 0.12, y - s * 0.12, s * 0.14, 0, TAU );
		for ( let i = 0; i < 8; i ++ ) {

			const a = i / 8 * TAU;
			ctx.moveTo( x + s * 0.12 + Math.cos( a ) * s * 0.2, y - s * 0.12 + Math.sin( a ) * s * 0.2 );
			ctx.lineTo( x + s * 0.12 + Math.cos( a ) * s * 0.27, y - s * 0.12 + Math.sin( a ) * s * 0.27 );

		}

		for ( const dy of [ 0.18, 0.32 ] ) {

			ctx.moveTo( x - s * 0.38, y + s * dy );
			for ( let i = 1; i <= 16; i ++ ) ctx.lineTo( x - s * 0.38 + i / 16 * s * 0.76, y + s * dy + Math.sin( i / 16 * TAU * 2 ) * s * 0.035 );

		}

		ctx.strokeStyle = color;
		ctx.stroke();

	},
	cafe( ctx, x, y, s, color ) {

		ctx.beginPath();
		ctx.moveTo( x - s * 0.26, y - s * 0.08 );
		ctx.lineTo( x - s * 0.22, y + s * 0.24 );
		ctx.quadraticCurveTo( x - s * 0.2, y + s * 0.3, x - s * 0.12, y + s * 0.3 );
		ctx.lineTo( x + s * 0.08, y + s * 0.3 );
		ctx.quadraticCurveTo( x + s * 0.16, y + s * 0.3, x + s * 0.18, y + s * 0.24 );
		ctx.lineTo( x + s * 0.22, y - s * 0.08 );
		ctx.closePath();
		ctx.moveTo( x + s * 0.21, y );
		ctx.bezierCurveTo( x + s * 0.4, y - s * 0.02, x + s * 0.4, y + s * 0.2, x + s * 0.18, y + s * 0.18 );
		ctx.moveTo( x - s * 0.36, y + s * 0.38 );
		ctx.lineTo( x + s * 0.32, y + s * 0.38 );
		for ( const dx of [ - 0.12, 0, 0.12 ] ) {

			ctx.moveTo( x + s * dx, y - s * 0.16 );
			ctx.bezierCurveTo( x + s * ( dx - 0.06 ), y - s * 0.24, x + s * ( dx + 0.06 ), y - s * 0.3, x + s * dx, y - s * 0.38 );

		}

		ctx.strokeStyle = color;
		ctx.stroke();

	},
	park( ctx, x, y, s, color ) {

		ctx.beginPath();
		ctx.arc( x, y - s * 0.14, s * 0.2, Math.PI * 0.75, Math.PI * 0.25 );
		ctx.arc( x + s * 0.16, y - s * 0.02, s * 0.13, Math.PI * 1.6, Math.PI * 0.6 );
		ctx.arc( x - s * 0.16, y - s * 0.02, s * 0.13, Math.PI * 0.4, Math.PI * 1.4 );
		ctx.moveTo( x - s * 0.03, y + s * 0.1 );
		ctx.lineTo( x - s * 0.04, y + s * 0.36 );
		ctx.moveTo( x + s * 0.03, y + s * 0.1 );
		ctx.lineTo( x + s * 0.04, y + s * 0.36 );
		ctx.moveTo( x - s * 0.36, y + s * 0.36 );
		ctx.lineTo( x + s * 0.36, y + s * 0.36 );
		ctx.strokeStyle = color;
		ctx.stroke();

	}
};

const PLACES = [[ 'home', 'home' ], [ 'beach', 'the beach' ], [ 'cafe', 'a café' ], [ 'park', 'the park' ]];

/** The left half of a part of the brain, as a geometry of its own. */
function leftHalf( g ) {

	const p = g.attributes.position, index = g.index.array, keep = [];
	for ( let t = 0; t < index.length; t += 3 ) if ( p.getX( index[ t ] ) > 0 && p.getX( index[ t + 1 ] ) > 0 && p.getX( index[ t + 2 ] ) > 0 ) keep.push( index[ t ], index[ t + 1 ], index[ t + 2 ] );
	const out = new BufferGeometry();
	out.setAttribute( 'position', new BufferAttribute( p.array, 3 ) );
	out.setAttribute( 'normal', g.attributes.normal );
	out.setIndex( keep );
	return out;

}

/** Points spread evenly over a geometry's vertices, each as far as it can be from those before it. */
function spreadOver( g, count, rnd ) {

	const p = g.attributes.position, n = g.attributes.normal, pool = [ ...new Set( g.index.array ) ], out = [], best = new Float32Array( pool.length ).fill( Infinity );
	let pick = pool[ Math.floor( rnd() * pool.length ) ];
	for ( let k = 0; k < count; k ++ ) {

		out.push( { point: new Vector3( p.getX( pick ), p.getY( pick ), p.getZ( pick ) ), normal: new Vector3( n.getX( pick ), n.getY( pick ), n.getZ( pick ) ).normalize() } );
		let far = - 1, next = pick;
		for ( let i = 0; i < pool.length; i ++ ) {

			const j = pool[ i ], d = ( p.getX( j ) - p.getX( pick ) ) ** 2 + ( p.getY( j ) - p.getY( pick ) ) ** 2 + ( p.getZ( j ) - p.getZ( pick ) ) ** 2;
			if ( d < best[ i ] ) best[ i ] = d;
			if ( best[ i ] > far ) {

				far = best[ i ];
				next = j;

			}

		}

		pick = next;

	}

	return out;

}

export const figures = [
	{
		id: 'hold',
		title: 'Keeping a place in mind',
		text: 'When a monkey is taught to look at the middle of a screen, see a light flash at one of eight places and, only after a few seconds of nothing, look to where the light was, some neurons of the <span class="naz-c0">prefrontal cortex</span> keep firing through those empty seconds, each for the place it prefers, as Funahashi, Bruce and Goldman-Rakic recorded in 1989, and here 96 of them stand on the measured cortex in a ring ordered by the place they prefer, each drawn far larger than life and standing for many like it, wired as Compte and others modelled them in 2000 so that those preferring nearby places excite each other and the rest hold each other back, which lets the flash start a hill of firing that keeps itself going with nothing from the eye, while the slider weakens those connections until the hill dies away and the place is forgotten.',
		controls: [ 'slider' ],
		build( container, slider ) {

			return holding( container, [ slider ] );

		}
	},
	{
		id: 'drift',
		title: 'Why a held place slips',
		text: 'The neurons that hold the place are noisy, and every chance spike nudges the hill of firing a little one way or the other, so that it wanders round the ring like a ball on a level floor and the place remembered drifts further from the place seen the longer it is held, which is how Wimmer, Compte and others explained in 2014 why monkeys and people point less exactly the longer they wait, and here the network runs trial after trial, four times faster than life, with the sliders setting the wait and the noise, the <span class="naz-c5">trail</span> on the cortex showing where the hill went in the latest trial from the <span class="naz-c2">place seen</span>, and the answers of every trial gathering on the right.',
		controls: [ 'slider', 'slider' ],
		build( container, sliderD, sliderN ) {

			const P = palette(), ring = new Ring( 96 ), rnd = random( 13 );
			const view = patch( { part: 'frontal', shift: [ 0, - 6, 4 ], spots: () => circle( 9, 96 ), groups: [ { count: 96, color: '#EEDFD8', glow: '#FF9A1F' } ] } );
			const answers = [], trail = [], spread = new Graph( { x: [ 0, 8 ], y: [ 0, 16 ], across: 'seconds held', up: 'typical error, degrees', xs: [ 0, 2, 4, 6, 8 ], ys: [ 5, 10, 15 ] } );
			const byDelay = new Map(), lift = new Vector3();
			let clock = 0, target = 0, delay = 3000, trials = 0;
			const start = ( f ) => {

				ring.clear();
				ring.noise = f.params.noise;
				ring.seed = 101 + trials * 7919;
				delay = Math.round( f.params.delay * 1000 );
				target = rnd() * TAU;
				clock = 0;
				trail.length = 0;

			};

			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.9 ),
				animated: true,
				label: 'A ring of prefrontal neurons whose hill of firing wanders while a place is held, beside the errors of many trials and how they grow with the time held',
				params: { delay: 3, noise: 2 },
				setup( f ) {

					start( f );

				},
				onParam( f, key ) {

					if ( key === 'noise' ) {

						byDelay.clear();
						answers.length = 0;

					}

					start( f );

				},
				update( f, dt ) {

					const ms = Math.min( dt, 0.05 ) * 4000;
					for ( let s = 0; s < ms; s ++ ) {

						clock += 1;
						ring.cue( target, clock < 500 ? 14 : 0 );
						ring.step( 1 );
						if ( clock % 40 === 0 && clock > 500 ) trail.push( ring.read().at );
						if ( clock >= 500 + delay ) {

							const read = ring.read();
							let error = deg( read.at - target );
							error = ( ( error + 540 ) % 360 ) - 180;
							if ( read.top > 30 ) {

								answers.push( { error, delay } );
								if ( answers.length > 160 ) answers.shift();
								const key = delay / 1000, list = byDelay.get( key ) || [];
								list.push( error );
								byDelay.set( key, list );

							}

							trials ++;
							start( f );

						}

					}

					if ( view.ready ) {

						const a = view.meshes[ 0 ].activity, step = Math.min( dt, 0.05 );
						for ( let i = 0; i < 96; i ++ ) {

							a[ i ] *= Math.exp( - step * 1000 / 30 );
							if ( rnd() < ring.r[ i ] * step ) a[ i ] = 1;

						}

						view.meshes[ 0 ].refresh();

					}

				},
				draw( f, ctx ) {

					const thin = narrow(), size = labelSize( 15 ), area = thin ? { x: 0, y: 0, w: f.width, h: f.height * 0.5 } : { x: 0, y: 0, w: f.width * 0.5, h: f.height };
					view.draw( f, ctx, area, 0.28 );
					if ( view.ready && trail.length > 1 ) {

						// the path of the hill's centre in this trial, drawn just outside the ring
						ctx.beginPath();
						for ( let i = 0; i < trail.length; i ++ ) {

							const k = Math.round( wrap( trail[ i ] ) / TAU * 96 ) % 96;
							view.project( lift.copy( view.spots[ k ].point ).addScaledVector( view.spots[ k ].normal, 1.5 ), _spot );
							i === 0 ? ctx.moveTo( area.x + _spot.x, area.y + _spot.y ) : ctx.lineTo( area.x + _spot.x, area.y + _spot.y );

						}

						ctx.strokeStyle = P.c5;
						ctx.lineWidth = 2.5;
						ctx.stroke();
						const k = Math.round( wrap( target ) / TAU * 96 ) % 96;
						view.project( lift.copy( view.spots[ k ].point ).addScaledVector( view.spots[ k ].normal, 1.5 ), _spot );
						ctx.fillStyle = P.c2;
						ctx.beginPath();
						ctx.arc( area.x + _spot.x, area.y + _spot.y, 5, 0, TAU );
						ctx.fill();

					}

					write( ctx, `held ${ ( Math.max( 0, clock - 500 ) / 1000 ).toFixed( 1 ) } of ${ delay / 1000 } s`, area.x + area.w * 0.4, area.y + area.h - size, P.text, size );
					// the answers as dots round a dial, each at its error from the place seen, and the spread against the time held
					const right = thin ? { x: 0, y: f.height * 0.5, w: f.width, h: f.height * 0.5 } : { x: f.width * 0.5, y: 0, w: f.width * 0.5, h: f.height };
					const dx = right.x + right.w * 0.24, dy = right.y + right.h * 0.36, dr = Math.min( right.w * 0.17, right.h * 0.24 );
					ctx.strokeStyle = withAlpha( P.ink, 0.35 );
					ctx.lineWidth = 1;
					ctx.beginPath();
					ctx.arc( dx, dy, dr, 0, TAU );
					ctx.stroke();
					line( ctx, dx, dy - dr - 7, dx, dy - dr + 7, P.c2, 2.5 );
					for ( let i = 0; i < answers.length; i ++ ) {

						const a = answers[ i ], ang = - Math.PI / 2 + a.error * Math.PI / 180 * 4, rr = dr * ( 1.1 + ( i % 5 ) * 0.05 );
						ctx.fillStyle = withAlpha( P.c5, a.delay === delay ? 0.85 : 0.25 );
						ctx.beginPath();
						ctx.arc( dx + Math.cos( ang ) * rr, dy + Math.sin( ang ) * rr, 2.4, 0, TAU );
						ctx.fill();

					}

					write( ctx, 'where answers fell', dx, dy - size * 0.4, P.text, labelSize( 13 ) );
					write( ctx, 'errors shown 4× larger', dx, dy + size * 0.7, P.muted, labelSize( 12 ) );
					spread.frame( ctx, { x: right.x + right.w * 0.48, y: right.y, w: right.w * 0.52, h: right.h * 0.7 }, 1 );
					for ( const [ key, list ] of byDelay ) {

						if ( list.length < 3 ) continue;
						const sd = Math.sqrt( list.reduce( ( s, x ) => s + x * x, 0 ) / list.length );
						ctx.fillStyle = key * 1000 === delay ? P.c5 : withAlpha( P.c5, 0.5 );
						ctx.beginPath();
						ctx.arc( spread.px( key ), spread.py( Math.min( 16, sd ) ), 4.5, 0, TAU );
						ctx.fill();

					}

					label( ctx, `${ trials } trials`, right.x + right.w - 8, right.y + right.h * 0.78, { color: P.muted, size: labelSize( 13 ), align: 'right', halo: 0 } );

				}
			} );
			fig.slider( sliderD, 'delay', { label: 'Time held', color: P.c0, map: ( v ) => 1 + Math.round( v * 7 ), unmap: ( v ) => ( v - 1 ) / 7, format: ( v ) => `${ 1 + Math.round( v * 7 ) } seconds` } );
			fig.slider( sliderN, 'noise', { label: 'Noise in the neurons', color: P.c5, map: ( v ) => 0.5 + v * 2.5, unmap: ( v ) => ( v - 0.5 ) / 2.5, format: ( v ) => `${ ( 0.5 + v * 2.5 ).toFixed( 1 ) } times the model's own` } );
			return fig;

		}
	},
	{
		id: 'distract',
		title: 'A second light',
		text: 'A held thought has to survive what happens next, and in the same network a second light flashed while the first is held does one of three things, as Compte and others found in their model, so that a light close to the held place drags the hill of firing part of the way towards it, which is why a memory blends with what is seen soon after, while a light far away is shut out by the inhibition the hill spreads round the ring unless it is <span class="naz-c5">bright enough</span> to start a hill of its own that wins, and then the first place is forgotten and replaced.',
		controls: [ 'segmented', 'slider' ],
		build( container, seg, slider ) {

			return holding( container, [ seg, slider ], { distract: true } );

		}
	},
	{
		id: 'recall',
		title: 'Bringing back a memory',
		text: 'A memory of a place is kept in the <span class="naz-c0">hippocampus</span> not in any one neuron but in which neurons fire together, and in the part called CA3, whose neurons are joined to each other, storing a memory strengthens the connections between those that fired together, so that when a smell or a sound brings back only some of them, they call up the rest through those connections, one after another, until the whole pattern is back, which is the network Hopfield described in 1982 and the role Marr proposed for this part of the brain in 1971, here with 60 neurons drawn on the measured hippocampus, far larger than life, storing four places, so that the lines join the firing neurons whose connection is strong and, when too much is missing, the network can settle on a mixture of two places that was never seen.',
		controls: [ 'segmented', 'slider' ],
		build( container, seg, slider ) {

			const P = palette(), rnd = random( 31 ), N = 60, s = stage( { euler: [ 0.25, - 1.1, 0.1 ] } ), view = { width: 0, height: 0 };
			const patterns = PLACES.map( () => Int8Array.from( { length: N }, () => rnd() < 0.5 ? 1 : - 1 ) );
			const net = new Recall( patterns ), centre = new Vector3(), below = { x: 0, y: 0, z: 0, visible: false };
			let mesh = null, placed = null, keep = null, settled = 0, still = 0;
			const shown = Array.from( { length: N }, () => ( { x: 0, y: 0, z: 0, visible: false } ) );
			loadBrain().then( ( brain ) => {

				const hippo = leftHalf( brain.geometries.hippocampus ), amyg = leftHalf( brain.geometries.amygdala );
				hippo.computeBoundingBox();
				hippo.boundingBox.getCenter( centre );
				s.root.add( inkedMesh( hippo, { color: PARTS.hippocampus.color, cap: 'none', threshold: 60, width: 1, lineTint: 0.5, ghost: 0.55 } ) );
				s.root.add( inkedMesh( amyg, { color: PARTS.amygdala.color, cap: 'none', threshold: 60, width: 1, lineTint: 0.5, ghost: 0.3 } ) );
				keep = keeper( s.root, centre );
				placed = spreadOver( hippo, N, rnd );
				mesh = cells( pyramidalGeometry( 60 ), N, { color: '#EEDFD8', glow: '#FF9A1F' } );
				placed.forEach( ( p, i ) => stand( mesh, i, p.point.clone().addScaledVector( p.normal, 0.1 ), p.normal, 0.032, i * 1.7 ) );
				mesh.refresh();
				s.root.add( mesh );
				fig.invalidate();

			} );
			const restart = ( f ) => {

				net.start( f.params.memory, f.params.lost );
				settled = 0;
				still = 0;

			};

			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.85 ),
				animated: true,
				control: s.control,
				label: 'The hippocampus with sixty neurons on it, of which those firing light up as the network settles from part of a stored memory into the whole of it, beside four stored places',
				params: { memory: 0, lost: 0.5 },
				setup( f ) {

					restart( f );

				},
				onParam( f ) {

					restart( f );

				},
				update( f, dt ) {

					if ( settled > 0 ) {

						settled += dt;
						if ( settled > 2.5 ) restart( f );

					} else {

						for ( let k = 0; k < 2; k ++ ) still = net.update() ? 0 : still + 1;
						if ( still >= N ) settled = 0.001;

					}

					if ( mesh ) {

						for ( let i = 0; i < N; i ++ ) mesh.activity[ i ] += ( ( net.x[ i ] > 0 ? 1 : 0 ) - mesh.activity[ i ] ) * Math.min( 1, dt * 10 );
						mesh.refresh();

					}

				},
				draw( f, ctx ) {

					if ( ! keep ) return;
					const thin = narrow(), size = labelSize( 15 ), a = thin ? { x: 0, y: 0, w: f.width, h: f.height * 0.62 } : { x: 0, y: 0, w: f.width * 0.6, h: f.height };
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ), centre );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					// the strong connections between neurons firing together
					for ( let i = 0; i < N; i ++ ) place( view, s.root, s.camera, placed[ i ].point.x, placed[ i ].point.y, placed[ i ].point.z, shown[ i ] );
					for ( let i = 0; i < N; i ++ ) {

						if ( net.x[ i ] < 0 ) continue;
						for ( let j = i + 1; j < N; j ++ ) {

							if ( net.x[ j ] < 0 || net.w[ i * N + j ] < 0.04 ) continue;
							line( ctx, a.x + shown[ i ].x, a.y + shown[ i ].y, a.x + shown[ j ].x, a.y + shown[ j ].y, withAlpha( P.c0, Math.min( 0.45, net.w[ i * N + j ] * 4 ) ), 1 );

						}

					}

					place( view, s.root, s.camera, centre.x, centre.y - 8, centre.z, below );
					write( ctx, 'hippocampus, CA3', a.x + below.x, a.y + Math.min( a.h - size, below.y + size * 2.4 ), P.c0, labelSize( 13 ) );
					// the four stored places, each with how closely the firing now matches it
					const overlaps = net.overlaps(), b = thin ? { x: 0, y: a.h, w: f.width, h: f.height - a.h } : { x: a.w, y: 0, w: f.width - a.w, h: f.height };
					const cols = thin ? 4 : 2, rowH = thin ? b.h : b.h / 2, icon = Math.min( b.w / cols, rowH ) * 0.5;
					PLACES.forEach( ( [ key, name ], k ) => {

						const cx = b.x + ( k % cols + 0.5 ) * ( b.w / cols ), cy = b.y + ( Math.floor( k / cols ) + 0.42 ) * rowH, m = Math.max( 0, overlaps[ k ] );
						const color = m > 0.97 ? P.c2 : mix( P.muted, P.c2, smoothstep( 0.3, 1, m ) );
						ctx.lineWidth = 2.2;
						ctx.lineCap = ctx.lineJoin = 'round';
						ICONS[ key ]( ctx, cx, cy - icon * 0.2, icon, color );
						ctx.fillStyle = withAlpha( P.ink, 0.1 );
						ctx.fillRect( cx - icon * 0.5, cy + icon * 0.45, icon, 5 );
						ctx.fillStyle = P.c2;
						ctx.fillRect( cx - icon * 0.5, cy + icon * 0.45, icon * m, 5 );
						write( ctx, `${ name } ${ Math.round( m * 100 ) }%`, cx, cy + icon * 0.45 + size * 1.1, color, labelSize( 13 ) );

					} );
					const text = settled > 0 ? ( overlaps.some( ( m ) => m > 0.97 ) ? 'remembered' : 'settled on a mixture' ) : 'recalling';
					label( ctx, text, a.x + 8, a.y + size, { color: settled > 0 ? P.c2 : P.text, size, align: 'left' } );

				}
			} );
			fig.segmented( seg, 'memory', PLACES.map( ( [ , n ] ) => n[ 0 ].toUpperCase() + n.slice( 1 ) ), { label: 'The place a cue brings back' } );
			fig.slider( slider, 'lost', { label: 'How much of it is missing', color: P.c2, format: ( t ) => `${ Math.round( t * 100 ) }% of the neurons wrong at first` } );
			return fig;

		}
	},
	{
		id: 'decide',
		title: 'Making up one\'s mind',
		text: 'Shown a cloud of dots of which some share drifts left or right and asked which way it goes, monkeys and people decide faster and more surely the more of the dots move together, and Shadlen and Newsome found in 2001 that neurons of the <span class="naz-c3">parietal cortex</span> gather the evidence, those for one answer rising and those for the other falling until one group reaches a level and the eyes move, which Wang modelled in 2002 as two groups that each excite themselves and hold the other back, so that here the slider sets how many dots move together, the two groups on the measured cortex light up as they fire, and the times taken pile up below with the <span class="naz-c2">right answers</span> above the line and the <span class="naz-c5">wrong</span> ones beneath it, filled out by more trials run out of sight.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), rnd = random( 17 ), live = new Decision( 5 ), batch = new Decision( 9 );
			const view = patch( {
				part: 'parietal',
				half: 22,
				spots: () => {

					// two discs of neurons side by side, each laid out like the seeds of a sunflower
					const out = [];
					for ( const side of [ - 1, 1 ] ) for ( let i = 0; i < 40; i ++ ) out.push( [ side * 7 + Math.cos( i * 2.39996 ) * 1.05 * Math.sqrt( i + 0.5 ), Math.sin( i * 2.39996 ) * 1.05 * Math.sqrt( i + 0.5 ) ] );
					return out;

				},
				groups: [ { count: 40, color: '#EEDFD8', glow: '#E8743B' }, { count: 40, color: '#EEDFD8', glow: '#4A90D6' } ]
			} );
			const bins = 30, hits = new Float32Array( bins ), misses = new Float32Array( bins ), dots = [], rates = [[], []];
			for ( let i = 0; i < 120; i ++ ) dots.push( { x: rnd(), y: rnd() } );
			const race = new Graph( { x: [ 0, 200 ], y: [ 0, 40 ], across: 'milliseconds of dots', up: 'spikes a second', xs: [ 0, 50, 100, 150, 200 ], xText: ( v ) => String( v * 5 ), ys: [ WW.threshold, 30 ] } );
			const times = new Graph( { x: [ 0, 1500 ], y: [ - 1, 1 ], across: 'time to decide, ms', up: '', xs: [ 0, 500, 1000, 1500 ], ys: [] } );
			const area = { x: 0, y: 0, w: 0, h: 0 }, lower1 = { x: 0, y: 0, w: 0, h: 0 }, lower2 = { x: 0, y: 0, w: 0, h: 0 };
			let clock = 0, phase = 'fix', right = 0, done = 0, correct = 0, rtSum = 0;
			const reset = () => {

				hits.fill( 0 );
				misses.fill( 0 );
				done = correct = rtSum = 0;

			};

			const trial = () => {

				live.reset();
				clock = 0;
				phase = 'fix';
				rates[ 0 ].length = rates[ 1 ].length = 0;
				right = rnd() < 0.5 ? 0 : 1;

			};

			const count = ( chosen, rt, wanted ) => {

				const b = Math.min( bins - 1, Math.floor( rt / 1500 * bins ) );
				if ( chosen === wanted ) {

					hits[ b ] ++;
					correct ++;

				} else misses[ b ] ++;
				done ++;
				rtSum += rt;

			};

			trial();
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.8 ),
				animated: true,
				label: 'Moving dots on a screen beside two groups of neurons on the parietal cortex that race to a decision, above graphs of their firing and of how long decisions took',
				params: { coherence: 0.128 },
				onParam() {

					reset();
					trial();

				},
				update( f, dt ) {

					// the trial on show runs at half the speed of life
					const step = Math.min( dt, 0.05 ), ms = step * 500, coh = ( right === 0 ? 1 : - 1 ) * f.params.coherence;
					for ( let s = 0; s < ms; s += 0.5 ) {

						clock += 0.5;
						if ( phase === 'fix' && clock > 300 ) {

							phase = 'dots';
							clock = 0;

						}

						if ( phase === 'dots' ) {

							live.step( 0.5, coh, true );
							if ( clock % 5 === 0 ) {

								rates[ 0 ].push( live.r[ 0 ] );
								rates[ 1 ].push( live.r[ 1 ] );

							}

							if ( live.chosen >= 0 || clock > 2000 ) {

								if ( live.chosen >= 0 ) count( live.chosen, live.rt, right );
								phase = 'done';
								clock = 0;

							}

						} else if ( phase === 'done' && clock > 900 ) trial();

					}

					// more trials run out of sight, a few each frame, so that the times build up quickly
					for ( let k = 0; k < 3; k ++ ) {

						const want = rnd() < 0.5 ? 0 : 1, c = ( want === 0 ? 1 : - 1 ) * f.params.coherence;
						batch.reset();
						for ( let t = 0; t < 2000 && batch.chosen < 0; t += 0.5 ) batch.step( 0.5, c, true );
						if ( batch.chosen >= 0 ) count( batch.chosen, batch.rt, want );

					}

					// the dots: the share that moves together goes the way of the answer, the rest jump anywhere
					for ( const d of dots ) {

						if ( rnd() < f.params.coherence * 2 ) d.x += ( right === 0 ? - 1 : 1 ) * step * 0.3;
						else if ( rnd() < 0.25 ) {

							d.x = rnd();
							d.y = rnd();

						}

						d.x = ( d.x + 1 ) % 1;

					}

					if ( view.ready ) for ( let g = 0; g < 2; g ++ ) {

						const a = view.meshes[ g ].activity;
						for ( let i = 0; i < 40; i ++ ) {

							a[ i ] *= Math.exp( - step * 1000 / 50 );
							if ( rnd() < live.r[ g ] * step * 0.5 ) a[ i ] = 1;

						}

						view.meshes[ g ].refresh();

					}

				},
				draw( f, ctx ) {

					const thin = narrow(), size = labelSize( 15 ), top = Math.round( f.height * ( thin ? 0.5 : 0.56 ) );
					const sw = thin ? f.width * 0.4 : f.width * 0.27, sh = sw * 0.82, sx = sw / 2 + 4, sy = top * 0.46;
					ctx.fillStyle = '#2E3038';
					ctx.beginPath();
					ctx.roundRect( sx - sw / 2, sy - sh / 2, sw, sh, 8 );
					ctx.fill();
					if ( phase === 'dots' ) {

						ctx.fillStyle = '#FFFFFF';
						for ( const d of dots ) ctx.fillRect( sx - sw * 0.42 + d.x * sw * 0.84, sy - sh * 0.4 + d.y * sh * 0.8, 2.5, 2.5 );

					} else {

						line( ctx, sx - 6, sy, sx + 6, sy, '#FFFFFF', 2 );
						line( ctx, sx, sy - 6, sx, sy + 6, '#FFFFFF', 2 );

					}

					for ( const k of [ 0, 1 ] ) {

						ctx.beginPath();
						ctx.arc( sx + ( k === 0 ? - 1 : 1 ) * sw * 0.44, sy, sh * 0.045, 0, TAU );
						ctx.fillStyle = phase === 'done' && live.chosen === k ? ( k === right ? P.c2 : P.c5 ) : withAlpha( '#FFFFFF', 0.3 );
						ctx.fill();

					}

					write( ctx, phase === 'dots' ? `${ Math.round( f.params.coherence * 100 ) }% moving ${ right === 0 ? 'left' : 'right' }` : phase === 'done' ? ( live.chosen < 0 ? 'no answer' : live.chosen === right ? `right, in ${ Math.round( live.rt ) } ms` : `wrong, in ${ Math.round( live.rt ) } ms` ) : 'look at the middle', sx, sy + sh / 2 + size * 1.1, P.text, labelSize( 13 ) );
					area.x = sw + 12;
					area.w = f.width - sw - 12;
					area.h = top;
					view.draw( f, ctx, area, 0.32 );
					if ( view.ready ) for ( const [ g, name, color ] of [[ 0, 'for left', P.c1 ], [ 1, 'for right', P.c3 ]] ) {

						view.project( view.spots[ g * 40 ].point, _spot );
						write( ctx, name, area.x + _spot.x, _spot.y + size * 2.4, color, labelSize( 13 ) );

					}

					// the two groups' firing in this trial, and the times taken over all trials
					Object.assign( lower1, thin ? { x: 0, y: top, w: f.width, h: ( f.height - top ) * 0.5 } : { x: 0, y: top, w: f.width * 0.5, h: f.height - top } );
					Object.assign( lower2, thin ? { x: 0, y: top + ( f.height - top ) * 0.5, w: f.width, h: ( f.height - top ) * 0.5 } : { x: f.width * 0.5, y: top, w: f.width * 0.5, h: f.height - top } );
					race.frame( ctx, lower1, 1 );
					line( ctx, race.box.x, race.py( WW.threshold ), race.box.x + race.box.w, race.py( WW.threshold ), withAlpha( P.ink, 0.4 ), 1, [ 4, 4 ] );
					for ( const [ g, color ] of [[ 0, P.c1 ], [ 1, P.c3 ]] ) {

						ctx.beginPath();
						for ( let i = 0; i < rates[ g ].length; i ++ ) i === 0 ? ctx.moveTo( race.px( i ), race.py( Math.min( 40, rates[ g ][ i ] ) ) ) : ctx.lineTo( race.px( i ), race.py( Math.min( 40, rates[ g ][ i ] ) ) );
						ctx.strokeStyle = color;
						ctx.lineWidth = 2.5;
						ctx.stroke();

					}

					times.frame( ctx, lower2, 1 );
					let most = 1;
					for ( let k = 0; k < bins; k ++ ) most = Math.max( most, hits[ k ], misses[ k ] );
					const mid = times.py( 0 ), bw = times.box.w / bins;
					for ( let k = 0; k < bins; k ++ ) {

						ctx.fillStyle = P.c2;
						ctx.fillRect( times.box.x + k * bw + 1, mid - hits[ k ] / most * times.box.h * 0.48, bw - 2, hits[ k ] / most * times.box.h * 0.48 );
						ctx.fillStyle = P.c5;
						ctx.fillRect( times.box.x + k * bw + 1, mid, bw - 2, misses[ k ] / most * times.box.h * 0.48 );

					}

					line( ctx, times.box.x, mid, times.box.x + times.box.w, mid, withAlpha( P.ink, 0.4 ), 1 );
					if ( done ) label( ctx, `${ Math.round( correct / done * 100 ) }% right, ${ Math.round( rtSum / done ) } ms on average`, times.box.x + times.box.w, times.box.y - size * 2.3, { color: P.text, size: labelSize( 13 ), align: 'right', halo: 0 } );

				}
			} );
			fig.slider( slider, 'coherence', { label: 'Dots moving together', color: P.c3, map: ( v ) => v * 0.5, unmap: ( v ) => v / 0.5, format: ( v ) => `${ ( v * 50 ).toFixed( 1 ) }% of them` } );
			return fig;

		}
	}
];
