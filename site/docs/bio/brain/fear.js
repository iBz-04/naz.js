// Being afraid: the circuit of fear in the measured brain, the fast and slow roads to the amygdala, the body answering through its
// nerves and adrenaline, the hormones that follow over the next hour, the prefrontal brake that anxiety weakens, and fear being
// learned on the synapses of the amygdala's neurons.
import { Box3, CatmullRomCurve3, Group, SphereGeometry, TubeGeometry, Vector3 } from 'naz.js';
import { mergeGeometries } from 'naz.js/addons/utils/BufferGeometryUtils.js';
import { Figure, inkedMesh, label, labelSize, line, mix, palette, place, smoothstep, withAlpha, write } from 'naz.js/explain';
import { caption, stage } from '../../common.js';
import { columns, keeper } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, narrow, panes, wide } from '../../computers/panes.js';
import { BODY, loadBody } from './body.js';
import { CORTEX, PARTS, anchor, brainModel, loadBrain, opacity } from './brain.js';
import { ROUTE, canal, hormones, inflate, leftover, middleOf, nuclei, road, sighting, slice } from './fear-model.js';
import { Conditioning } from './model.js';
import { seeded } from './plots.js';

const TAU = Math.PI * 2, HOT = '#FF2E1F';

/** The colours of the amygdala's nuclei and of the grey matter around the aqueduct. */
const NUCLEI = { lateral: '#E0665A', basal: '#C4475F', central: '#8E2F4F', rest: '#E9A49A' };
const PAG = '#7AA7C9';

// scratch objects for the drawing done every frame
const _p = new Vector3(), _spot = { x: 0, y: 0, z: 0, visible: false };

// --- one scene for every figure ------------------------------------------------------------------

/** The middle of the points of a geometry that lie in its left half (x > 0). */
function leftMiddle( g ) {

	const p = g.attributes.position, sum = new Vector3();
	let n = 0;
	for ( let i = 0; i < p.count; i ++ ) if ( p.getX( i ) > 0 ) {

		sum.x += p.getX( i );
		sum.y += p.getY( i );
		sum.z += p.getZ( i );
		n ++;

	}

	return sum.divideScalar( Math.max( 1, n ) ).toArray();

}

/**
 * The brain, with its amygdalae divided into their nuclei and the grey matter around the aqueduct added, and if asked the body, all
 * in one group that fills in once the files have loaded.
 *
 * @param {Object} o
 * @param {Array<string>} o.brain - Brain parts besides the amygdala.
 * @param {number} [o.ghost=0.1] - Opacity of the cortex.
 * @param {Array<string>} [o.body] - Body parts to add.
 * @param {function(Object):void} o.ready - Called with the scene once everything is in place.
 * @return {Object} The scene: `root`, and once ready `meshes`, `nuclei`, `pag`, `body` and `points`.
 */
function fearScene( { brain, ghost = 0.1, body = [], ready } ) {

	const root = new Group(), scene = { root, nuclei: {}, body: {}, points: {}, meshes: null };
	const model = brainModel( { parts: brain, ghost: 1 } );
	root.add( model.root );
	scene.meshes = model.meshes;
	Promise.all( [ loadBrain(), loadBody(), model.ready ] ).then( ( [ b, bd ] ) => {

		const pieces = nuclei( b.geometries.amygdala );
		for ( const key of Object.keys( pieces ) ) {

			const mesh = inkedMesh( pieces[ key ], { color: NUCLEI[ key ], cap: 'none', threshold: 50, width: 1, lineTint: 0.45 } );
			scene.nuclei[ key ] = mesh;
			root.add( mesh );

		}

		scene.pag = inkedMesh( inflate( bd.geometries.aqueduct, 3 ), { color: PAG, cap: 'none', threshold: 60, width: 1, lineTint: 0.5 } );
		root.add( scene.pag );
		for ( const key of body ) {

			const skin = key === 'skin', mesh = inkedMesh( bd.geometries[ key ], { color: BODY[ key ].color, cap: 'none', threshold: skin || key === 'eyes' || key === 'spine' ? 85 : 55, width: 1, lineTint: 0.5, ghost: skin ? 0.09 : undefined } );
			// the skin, thinned on a grid, is drawn as a veil alone, since inked edges would only trace the thinning
			if ( skin ) for ( const child of [ ...mesh.children ] ) if ( child.isLineSegments2 || child.isLineSegments ) mesh.remove( child );
			scene.body[ key ] = mesh;
			root.add( mesh );

		}

		for ( const key of CORTEX ) opacity( model.meshes[ key ], ghost );
		opacity( model.meshes.cerebellum, ghost * 1.2 );
		// the places the paths run between, all in the left half
		const P = scene.points, at = ( key ) => anchor( b.geometries[ key ], false ), g = bd.geometries;
		for ( const key of [ 'thalamus', 'geniculate', 'colliculus', 'hippocampus', 'hypothalamus', 'fusiform', 'orbital', 'occipital', 'medulla', 'midbrain' ] ) if ( b.geometries[ key ] ) P[ key ] = at( key );
		P.orbital[ 0 ] *= 0.45; // the inner, lower part of the prefrontal cortex that holds the amygdala back
		P.occipital[ 0 ] *= 0.75;
		for ( const key of [ 'lateral', 'basal', 'central' ] ) P[ key ] = middleOf( pieces[ key ] ).toArray();
		P.itc = new Vector3( ...P.basal ).lerp( new Vector3( ...P.central ), 0.5 ).toArray();
		P.itc[ 0 ] -= 1.5;
		P.eye = leftMiddle( g.eyes );
		P.pag = bd.centres.aqueduct.toArray();
		P.pituitary = bd.centres.pituitary.toArray();
		P.heart = new Vector3().addVectors( bd.centres.ventricles, bd.centres.atria ).multiplyScalar( 0.5 ).toArray();
		P.canal = canal( g.spine ).map( ( v ) => v.toArray() );
		P.adrenal = leftMiddle( g.adrenals );
		P.kidney = leftMiddle( g.kidneys );
		const y = P.adrenal[ 1 ], top = g.aorta.boundingBox.max.y, neck = g.carotids.boundingBox.max.y;
		P.cavaLow = slice( g.cava, y - 8, y + 8 ).toArray();
		P.cavaHigh = slice( g.cava, bd.centres.atria.y + 20, bd.centres.atria.y + 60 ).toArray();
		P.arch = slice( g.aorta, top - 12, top ).toArray();
		P.aortaLow = slice( g.aorta, y - 8, y + 8 ).toArray();
		P.carotid = slice( g.carotids, neck - 40, neck - 20 ).toArray();
		ready( scene );

	} );
	return scene;

}

/** Moves `middle` to the middle of the box around everything in a group that is not a veil, and returns it. */
function centre( root, middle ) {

	const box = new Box3();
	root.updateMatrixWorld( true );
	root.traverse( ( o ) => {

		if ( o.isMesh && ! o.isLineSegments2 && o.geometry.boundingBox !== undefined && o.visible && ! ( o.material.uniforms && o.material.uniforms.opacity && o.material.uniforms.opacity.value < 0.2 ) ) {

			if ( ! o.geometry.boundingBox ) o.geometry.computeBoundingBox();
			box.union( o.geometry.boundingBox.clone().applyMatrix4( o.matrixWorld ) );

		}

	} );
	return box.isEmpty() ? middle : box.getCenter( middle );

}

/** Sets a mesh's colour between its own and the colour of alarm. */
function tint( mesh, base, value ) {

	if ( mesh ) mesh.material.uniforms.color.value.set( mix( base, HOT, Math.max( 0, Math.min( 1, value ) ) ) );

}

/** A thin tube along a curve, for a bundle of nerve fibres. */
function tract( curve, color, radius = 0.7 ) {

	return inkedMesh( new TubeGeometry( curve, 64, radius, 6, false ), { color, cap: 'none', threshold: 89, width: 0.8, silhouettes: false, lineTint: 0.7 } );

}

/** Beads running along a curve, drawn into the figure: `u` is how far the first bead has gone, 0 to 1. */
function beads( ctx, view, root, camera, curve, u, color, size = 4, count = 4, alpha = 1 ) {

	if ( u <= 0 || alpha <= 0 ) return;
	ctx.save();
	ctx.fillStyle = color;
	for ( let k = 0; k < count; k ++ ) {

		const v = u - k * 0.06;
		if ( v < 0 || v > 1 ) continue;
		curve.getPointAt( v, _p );
		place( view, root, camera, _p.x, _p.y, _p.z, _spot );
		ctx.globalAlpha = alpha * ( 1 - k * 0.2 );
		ctx.beginPath();
		ctx.arc( _spot.x, _spot.y, size - k * 0.5, 0, TAU );
		ctx.fill();

	}

	ctx.restore();

}

/** Dots spread along a curve and moving along it, `shown` of them out of `count`. */
function stream( ctx, view, root, camera, curve, shift, shown, count, color, alpha = 1 ) {

	ctx.save();
	ctx.fillStyle = color;
	ctx.globalAlpha = alpha;
	for ( let i = 0; i < shown; i ++ ) {

		curve.getPointAt( ( i / count + shift ) % 1, _p );
		place( view, root, camera, _p.x, _p.y, _p.z, _spot );
		ctx.beginPath();
		ctx.arc( _spot.x, _spot.y, 2.6, 0, TAU );
		ctx.fill();

	}

	ctx.restore();

}

/** A column of readings: [ text, colour ] pairs. */
function readings( ctx, x, y, rows ) {

	const size = labelSize( 15 );
	rows.forEach( ( [ text, color ], i ) => label( ctx, text, x, y + size * 1.35 * i, { color, size, align: 'left' } ) );

}

/** Draws one series as a line on a graph. */
function series( ctx, graph, list, key, color, upto = list.length, width = 2.5 ) {

	ctx.beginPath();
	for ( let i = 0; i < Math.min( upto, list.length ); i ++ ) {

		const x = graph.px( i ), y = graph.py( key ? list[ i ][ key ] : list[ i ] );
		i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.stroke();

}

/** A legend in a row above a graph, from its right end. */
function legend( ctx, graph, items ) {

	const size = labelSize( 14 );
	let x = graph.box.x + graph.box.w;
	ctx.font = `500 ${ size }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
	for ( const [ text, color ] of items ) {

		label( ctx, text, x, graph.box.y - size * 2.3, { color, size, align: 'right', halo: 0 } );
		x -= ctx.measureText( text ).width + size * 1.1;

	}

}

/** Labels for parts of a scene: [ text, point, colour ] triples. */
const tags = ( root, list ) => columns( list.map( ( [ text, at, color ] ) => [ text, root, ...at, color ] ) );

/** Renders a scene into one area of a figure and leaves the canvas moved to that area; call `ctx.restore()` after. */
function render( f, ctx, s, keep, middle, area, view ) {

	view.width = area.w;
	view.height = area.h;
	s.frame( view, keep( view, 0 ), middle );
	f.renderScene( s.scene, s.camera, area.x, area.y, area.w, area.h );
	ctx.save();
	ctx.translate( area.x, area.y );

}

const BRAIN = [ ...CORTEX, 'cerebellum', 'thalamus', 'geniculate', 'colliculus', 'hippocampus', 'hypothalamus', 'midbrain', 'pons', 'medulla' ];
const DEEP = [ 'orbital', 'thalamus', 'geniculate', 'colliculus', 'hippocampus', 'hypothalamus', 'midbrain' ];

// --- the figures ------------------------------------------------------------------------------

/** The steps of the circuit, as positions of the slider in the first figure. */
const STEPS = [
	[ 0, 0.25, 'the senses reach the lateral nucleus through the thalamus' ],
	[ 0.25, 0.5, 'the basal nucleus adds where it is happening, from the hippocampus' ],
	[ 0.5, 0.75, 'the central nucleus sends the alarm out to the body' ],
	[ 0.75, 1.001, 'the prefrontal cortex can hold the central nucleus back' ]
];
const SHORT = [
	[ 0, 0.25, 'the senses reach the lateral nucleus' ],
	[ 0.25, 0.5, 'the hippocampus adds the place' ],
	[ 0.5, 0.75, 'the central nucleus sends the alarm' ],
	[ 0.75, 1.001, 'the prefrontal cortex holds it back' ]
];

export const figures = [
	{
		id: 'fear-circuit',
		title: 'The circuit of fear',
		text: 'Fear is run by a circuit whose hub is the <span class="naz-c5">amygdala</span>, which is not one thing but a cluster of nuclei, coloured here where they lie in the measured amygdala by the proportions Schumann and Amaral found in human brains in 2005, so that what the senses report arrives through the thalamus at the <span class="naz-c5">lateral nucleus</span>, passes to the <span class="naz-c4">basal nucleus</span>, which also hears from the <span class="naz-c0">hippocampus</span> where the animal is and whether that place has been dangerous, and reaches the <span class="naz-c5">central nucleus</span>, the way out, whose fibres drive the hypothalamus that sets the body racing and the <span class="naz-c3">periaqueductal grey</span> in the brainstem that freezes it, while the <span class="naz-c2">prefrontal cortex</span> can hold the central nucleus back, and the slider walks through these steps one at a time.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.2, - 1.15, 0.04 ] } ), middle = new Vector3( 0, - 12, - 4 ), view = { width: 0, height: 0 };
			let keep = null, names = null, paths = null, moved = 0;
			const scene = fearScene( { brain: DEEP, ghost: 0.3, ready: ( sc ) => {

				const p = sc.points;
				paths = [
					{ curve: road( [ p.geniculate, p.thalamus, p.lateral ], 3 ), step: 0, color: P.c5 },
					{ curve: road( [ p.hippocampus, p.basal ] ), step: 1, color: P.c0 },
					{ curve: road( [ p.lateral, p.basal ] ), step: 1, color: P.c5 },
					{ curve: road( [ p.basal, p.central ] ), step: 2, color: P.c5 },
					{ curve: road( [ p.central, p.hypothalamus ], 2 ), step: 2, color: P.c5 },
					{ curve: road( [ p.central, p.pag ], 4 ), step: 2, color: P.c5 },
					{ curve: road( [ p.orbital, p.itc, p.central ], 3 ), step: 3, color: P.c2 }
				];
				for ( const path of paths ) sc.root.add( path.tube = tract( path.curve, mix( path.color, '#FFFFFF', 0.35 ), 0.6 ) );
				keep = keeper( sc.root, centre( sc.root, middle ) );
				names = tags( sc.root, [[ 'thalamus', p.thalamus ], [ 'hippocampus', p.hippocampus, P.c0 ], [ 'lateral nucleus', p.lateral, P.c5 ], [ 'basal nucleus', p.basal, P.c4 ], [ 'central nucleus', p.central, P.c5 ], [ 'hypothalamus', p.hypothalamus ], [ 'periaqueductal grey', p.pag, P.c3 ], [ 'prefrontal cortex', p.orbital, P.c2 ]] );
				fig.invalidate();

			} } );
			s.root.add( scene.root );
			const fig = new Figure( container, {
				aspect: wide( 1.5, 0.95 ),
				animated: true,
				control: s.control,
				label: 'A see-through brain with the amygdala divided into its nuclei and the paths of the fear circuit between the eye, the thalamus, the hippocampus, the amygdala, the hypothalamus, the brainstem and the prefrontal cortex',
				params: { step: 0.1 },
				update( f, dt ) {

					moved = ( moved + dt * 0.7 ) % 1.4;

				},
				draw( f, ctx ) {

					if ( ! keep ) return;
					const t = f.params.step, now = Math.min( 3, Math.floor( t * 4 ) );
					tint( scene.nuclei.lateral, NUCLEI.lateral, now === 0 ? 0.6 : 0 );
					tint( scene.nuclei.basal, NUCLEI.basal, now === 1 ? 0.6 : 0 );
					tint( scene.nuclei.central, NUCLEI.central, now === 2 ? 0.7 : now === 3 ? 0.2 : 0 );
					opacity( scene.meshes.orbital, now === 3 ? 0.6 : 0.2 );
					for ( const path of paths ) path.tube.visible = path.step <= now;
					view.width = f.width;
					view.height = f.height;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera );
					for ( const path of paths ) if ( path.step === now ) beads( ctx, view, scene.root, s.camera, path.curve, moved, path.color );
					names( view, ctx, s.camera, 1 );
					caption( f, ctx, narrow() ? SHORT : STEPS, t, P.text );

				}
			} );
			fig.slider( slider, 'step', { label: 'Step through the circuit', color: P.c5, format: ( v ) => `step ${ Math.min( 4, Math.floor( v * 4 ) + 1 ) } of 4` } );
			return fig;

		}
	},
	{
		id: 'fear-roads',
		title: 'A fast road and a slow one',
		text: 'When a long curved shape appears on a path, the signal from the eye splits, and a coarse picture takes a <span class="naz-c5">fast road</span> from the thalamus straight to the lateral nucleus, where in people the amygdala answers within about 75 milliseconds (Méndez-Bértolo and others, 2016), before the visual cortex has worked out what the shape is, so that the alarm goes out on a guess, while the detailed picture takes the <span class="naz-c3">slow road</span> through the visual cortex, where by about 150 milliseconds the shape is known for what it is, and if it is only a stick the <span class="naz-c2">prefrontal cortex</span> holds the central nucleus back, which this figure runs fourteen times slower than life, although whether the fast road carries fear in particular is still argued, since McFadyen and others (2017) found that it carried faces of every kind, and the timings from the thalamus and from the prefrontal cortex are this model\'s assumptions.',
		controls: [ 'segmented' ],
		build( container, seg ) {

			const P = palette(), s = stage( { euler: [ 0.2, - 1.15, 0.04 ] } ), middle = new Vector3( 0, 0, 10 ), two = areas(), view = { width: 0, height: 0 };
			let keep = null, names = null, roads = null, run = null, clock = 0;
			const SLOW = 14, END = 600;
			const scene = fearScene( { brain: BRAIN, ready: ( sc ) => {

				const p = sc.points;
				roads = [
					{ curve: road( [ p.eye, p.colliculus, p.thalamus, p.lateral ], 3 ), from: 0, to: ROUTE.fast, color: P.c5 },
					{ curve: road( [ p.eye, p.geniculate, p.occipital ], - 4 ), from: 0, to: ROUTE.cortex, color: P.c3 },
					{ curve: road( [ p.occipital, p.fusiform ], - 3 ), from: ROUTE.cortex, to: ROUTE.known, color: P.c3 },
					{ curve: road( [ p.fusiform, p.lateral ] ), from: ROUTE.known, to: ROUTE.slow, color: P.c3, threat: true },
					{ curve: road( [ p.fusiform, p.orbital ], 6 ), from: ROUTE.known, to: ROUTE.slow, color: P.c3, safe: true },
					{ curve: road( [ p.orbital, p.itc, p.central ], 3 ), from: ROUTE.slow, to: ROUTE.judged, color: P.c2, safe: true },
					{ curve: road( [ p.central, p.hypothalamus ], 2 ), from: ROUTE.fast + 40, to: ROUTE.fast + 110, color: P.c5, alarm: true },
					{ curve: road( [ p.central, p.pag ], 4 ), from: ROUTE.fast + 40, to: ROUTE.fast + 120, color: P.c5, alarm: true }
				];
				for ( const r of roads ) sc.root.add( r.tube = tract( r.curve, mix( r.color, '#FFFFFF', 0.45 ), 0.5 ) );
				keep = keeper( sc.root, centre( sc.root, middle ) );
				names = tags( sc.root, [[ 'thalamus', p.thalamus ], [ 'amygdala', p.lateral, P.c5 ], [ 'visual cortex', p.occipital, P.c3 ], [ 'temporal cortex', p.fusiform, P.c3 ], [ 'prefrontal cortex', p.orbital, P.c2 ], [ 'hypothalamus', p.hypothalamus ], [ 'brainstem', p.pag ]] );
				fig.invalidate();

			} } );
			s.root.add( scene.root );
			const early = new Graph( { x: [ 0, END / 2 ], y: [ 0, 1.1 ], across: 'milliseconds after it appears', up: 'activity', xs: [ 0, 50, 100, 150, 200, 250, 300 ], xText: ( v ) => String( v * 2 ), ys: [ 0.5, 1 ] } );
			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.62 ),
				animated: true,
				control: s.control,
				label: 'A see-through brain in which the signal from the eye runs to the amygdala by a fast road and through the visual cortex by a slow one, beside a graph of the activity of each region',
				params: { thing: 1 },
				setup( f ) {

					run = sighting( f.params.thing === 0, 1 );

				},
				onParam( f ) {

					run = sighting( f.params.thing === 0, 1 );
					clock = 0;

				},
				update( f, dt ) {

					clock += dt * 1000 / SLOW;
					if ( clock > END + 120 ) clock = 0;

				},
				draw( f, ctx ) {

					if ( ! keep || ! run ) return;
					const [ a, b ] = panes( two, f, 0.6, 0.55 ), t = Math.min( clock, END - 1 ), threat = f.params.thing === 0, now = run.early[ Math.floor( t / 2 ) ];
					for ( const key of [ 'lateral', 'basal', 'central' ] ) tint( scene.nuclei[ key ], NUCLEI[ key ], now[ key ] );
					tint( scene.pag, PAG, now.pag * 0.7 );
					tint( scene.meshes.hypothalamus, PARTS.hypothalamus.color, now.hypothalamus * 0.8 );
					opacity( scene.meshes.occipital, 0.1 + 0.4 * now.cortex );
					opacity( scene.meshes.orbital, 0.1 + 0.5 * now.prefrontal );
					for ( const r of roads ) r.tube.visible = ! ( r.threat && ! threat ) && ! ( r.safe && threat );
					render( f, ctx, s, keep, middle, a, view );
					for ( const r of roads ) if ( r.tube.visible ) beads( ctx, view, scene.root, s.camera, r.curve, ( t - r.from ) / ( r.to - r.from ), r.color, 4, 4, r.alarm ? smoothstep( 0.2, 0.6, now.central ) : 1 );
					names( view, ctx, s.camera, 1 );
					const ow = Math.min( a.w * 0.26, 140 ), ox = a.w / 2, oy = ow * 0.3;
					shape( ctx, ox, oy, ow, smoothstep( ROUTE.cortex, ROUTE.known, t ), threat );
					write( ctx, t < ROUTE.known ? 'a shape on the path' : threat ? 'a snake' : 'a stick', ox, oy + ow * 0.24, P.text, labelSize( 13 ) );
					ctx.restore();
					early.frame( ctx, { x: b.x, y: b.y + labelSize( 14 ), w: b.w, h: b.h - labelSize( 14 ) }, 1 );
					const upto = Math.floor( t / 2 ) + 1;
					series( ctx, early, run.early, 'cortex', P.c3, upto );
					series( ctx, early, run.early, 'prefrontal', P.c2, upto );
					series( ctx, early, run.early, 'lateral', withAlpha( P.c5, 0.45 ), upto, 1.8 );
					series( ctx, early, run.early, 'central', P.c5, upto );
					legend( ctx, early, [[ 'central nucleus', P.c5 ], [ 'prefrontal', P.c2 ], [ 'visual cortex', P.c3 ]] );

				}
			} );
			fig.segmented( seg, 'thing', [ 'A snake', 'A stick' ], { label: 'What is on the path' } );
			return fig;

		}
	},
	{
		id: 'fear-body',
		title: 'The body answers',
		text: 'The alarm reaches the body in two ways, first along the <span class="naz-c5">sympathetic nerves</span>, which run from the hypothalamus down through the brainstem and the spinal cord and out to the heart, which beats harder and faster within a second, and then through the <span class="naz-c0">adrenal glands</span> on top of the kidneys, whose core the same nerves make pour adrenaline into the blood, so that over the next seconds it reaches every organ and keeps the heart racing for a while after the danger has passed, and this figure runs at the speed of life on the measured body of the same man whose brain this is, with the heart beating at the rate the model gives, while the nerves are drawn along the spinal canal found from his vertebrae, because the meshes do not include them, and the size of the rise in heart rate and in the pupils is this model\'s assumption.',
		controls: [ 'segmented' ],
		build( container, seg ) {

			const P = palette(), s = stage( { euler: [ 0.08, - 0.7, 0.02 ] } ), middle = new Vector3( 0, - 200, 0 ), two = areas(), view = { width: 0, height: 0 }, heart = new Vector3();
			let keep = null, names = null, nerves = null, blood = null, run = null, clock = 0, beat = 0;
			const scene = fearScene( { brain: BRAIN, ghost: 0.14, body: [ 'skin', 'ventricles', 'atria', 'aorta', 'pulmonary', 'cava', 'carotids', 'adrenals', 'kidneys', 'spine', 'eyes', 'irises' ], ready: ( sc ) => {

				const p = sc.points, cord = p.canal.filter( ( q ) => q[ 1 ] < p.medulla[ 1 ] - 10 && q[ 1 ] > p.adrenal[ 1 ] + 30 ), level = Math.max( 2, cord.findIndex( ( q ) => q[ 1 ] < p.heart[ 1 ] + 60 ) );
				nerves = [
					road( [ p.hypothalamus, p.medulla, ...cord, [ p.adrenal[ 0 ] * 0.4, p.adrenal[ 1 ] + 25, p.adrenal[ 2 ] - 10 ], p.adrenal ] ),
					road( [ p.hypothalamus, p.medulla, ...cord.slice( 0, level ), [ p.heart[ 0 ] * 0.5, p.heart[ 1 ] + 30, p.heart[ 2 ] - 20 ], p.heart ] )
				];
				blood = road( [ p.adrenal, p.cavaLow, p.cavaHigh, p.heart, p.arch, p.carotid ] );
				for ( const n of nerves ) sc.root.add( tract( n, mix( P.c5, '#FFFFFF', 0.3 ), 1.2 ) );
				heart.set( ...p.heart );
				keep = keeper( sc.root, centre( sc.root, middle ) );
				names = tags( sc.root, [[ 'amygdala', p.lateral, P.c5 ], [ 'hypothalamus', p.hypothalamus ], [ 'heart', p.heart, P.c5 ], [ 'adrenal glands', p.adrenal, P.c0 ], [ 'kidneys', p.kidney ], [ 'spinal cord', p.canal[ Math.floor( p.canal.length * 0.45 ) ] ], [ 'aorta', p.arch ], [ 'eyes', p.eye ]] );
				fig.invalidate();

			} } );
			s.root.add( scene.root );
			const graph = new Graph( { x: [ 0, 500 ], y: [ 60, 130 ], across: 'seconds after it appears', up: 'heartbeats a minute', xs: [ 0, 100, 200, 300, 400, 500 ], xText: ( v ) => String( v / 20 ), ys: [ 70, 100, 130 ] } );
			const squeeze = ( phase, width, depth ) => 1 - depth * Math.sin( Math.min( 1, Math.max( 0, ( beat - phase ) / width ) ) * Math.PI );
			const fig = new Figure( container, {
				aspect: wide( 1.2, 0.5 ),
				animated: true,
				control: s.control,
				label: 'The measured body and brain of one man, with the sympathetic nerves running from the brain down the spinal cord to the heart and the adrenal glands, the heart beating faster and adrenaline flowing in the blood, beside a graph of the heart rate',
				params: { thing: 0 },
				setup( f ) {

					run = sighting( f.params.thing === 0, 1 );

				},
				onParam( f ) {

					run = sighting( f.params.thing === 0, 1 );
					clock = 0;

				},
				update( f, dt ) {

					clock += dt * 1000;
					if ( clock > 27000 ) clock = 0;
					beat = ( beat + dt * run.late[ Math.floor( Math.min( clock, 24999 ) / 50 ) ].heart / 60 ) % 1;

				},
				draw( f, ctx ) {

					if ( ! keep || ! run ) return;
					const [ a, b ] = panes( two, f, 0.62, 0.66 ), t = Math.min( clock, 24999 ), now = run.late[ Math.floor( t / 50 ) ];
					const alarm = run.early[ Math.min( run.early.length - 1, Math.floor( t / 2 ) ) ].central;
					tint( scene.nuclei.central, NUCLEI.central, alarm );
					tint( scene.nuclei.lateral, NUCLEI.lateral, alarm * 0.6 );
					tint( scene.meshes.hypothalamus, PARTS.hypothalamus.color, now.nerves );
					tint( scene.body.adrenals, BODY.adrenals.color, now.adrenaline );
					// the heart squeezes about its own middle, the atria first and then the ventricles
					for ( const [ key, k ] of [[ 'atria', squeeze( 0, 0.15, 0.05 ) ], [ 'ventricles', squeeze( 0.15, 0.3, 0.07 ) ]] ) {

						const m = scene.body[ key ];
						m.scale.setScalar( k );
						m.position.copy( heart ).multiplyScalar( 1 - k );

					}

					render( f, ctx, s, keep, middle, a, view );
					const firing = smoothstep( 0.05, 0.5, now.nerves );
					for ( const n of nerves ) for ( let k = 0; k < 3; k ++ ) beads( ctx, view, scene.root, s.camera, n, ( clock / 1400 + k / 3 ) % 1, P.c5, 3.5, 3, firing );
					stream( ctx, view, scene.root, s.camera, blood, clock / 6000, Math.round( 60 * now.adrenaline ), 60, P.c0, 0.9 );
					names( view, ctx, s.camera, 1 );
					ctx.restore();
					const size = labelSize( 15 );
					readings( ctx, b.x + 8, b.y + size, [[ `${ Math.round( now.heart ) } beats a minute`, P.c5 ], [ `adrenaline ${ Math.round( now.adrenaline * 100 ) }% of its most`, P.c0 ], [ `pupils ${ now.pupil.toFixed( 1 ) } mm across`, P.text ], [ `${ ( t / 1000 ).toFixed( 1 ) } s after it appears`, P.muted ]] );
					graph.frame( ctx, { x: b.x, y: b.y + size * 5.6, w: b.w, h: b.h - size * 5.6 }, 0 );
					series( ctx, graph, run.late, 'heart', P.c5, Math.floor( t / 50 ) + 1 );

				}
			} );
			fig.segmented( seg, 'thing', [ 'A snake', 'A stick' ], { label: 'What is on the path' } );
			return fig;

		}
	},
	{
		id: 'fear-hormones',
		title: 'An hour of cortisol',
		text: 'A fright that goes on, such as being lost or being chased, sets off a slower chain, in which the hypothalamus releases a hormone called <span class="naz-c4">CRH</span> into tiny vessels that carry it to the <span class="naz-c4">pituitary gland</span> just below, which releases <span class="naz-c3">ACTH</span> into the blood, which reaches the outer layer of the adrenal glands and makes them release <span class="naz-c0">cortisol</span>, which frees sugar for the muscles and also returns to the brain to quiet the hypothalamus and the pituitary, so that the chain switches itself off, and across 208 studies Dickerson and Kemeny (2004) found that cortisol peaks 20 to 40 minutes after a stress begins and settles 40 to 60 minutes after it ends, which is what this model\'s assumed rates were tuned to, while the slider sets how long the stress lasts and two hours pass in a few seconds.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.08, - 0.75, 0.02 ] } ), middle = new Vector3( 0, - 200, 0 ), two = areas(), view = { width: 0, height: 0 };
			let keep = null, names = null, flows = null, run = null, clock = 0;
			const scene = fearScene( { brain: BRAIN, ghost: 0.14, body: [ 'skin', 'ventricles', 'atria', 'aorta', 'cava', 'carotids', 'adrenals', 'kidneys', 'spine', 'pituitary' ], ready: ( sc ) => {

				const p = sc.points;
				flows = {
					crh: road( [ p.hypothalamus, p.pituitary ] ),
					acth: road( [ p.pituitary, p.carotid, p.cavaHigh, p.heart, p.arch, p.aortaLow, p.adrenal ] ),
					cortisol: road( [ p.adrenal, p.cavaLow, p.cavaHigh, p.heart, p.arch, p.carotid, p.hypothalamus ] )
				};
				keep = keeper( sc.root, centre( sc.root, middle ) );
				names = tags( sc.root, [[ 'hypothalamus', p.hypothalamus ], [ 'pituitary gland', p.pituitary, P.c4 ], [ 'hippocampus', p.hippocampus, P.c0 ], [ 'heart', p.heart ], [ 'adrenal glands', p.adrenal, P.c0 ], [ 'kidneys', p.kidney ]] );
				fig.invalidate();

			} } );
			s.root.add( scene.root );
			const graph = new Graph( { x: [ 0, 240 ], y: [ 0, 1.1 ], across: 'minutes after the stress begins', up: 'level, each to its own peak', xs: [ 0, 60, 120, 180, 240 ], xText: ( v ) => String( v / 2 ) } );
			const level = ( v ) => smoothstep( 0.15, 0.85, v );
			const fig = new Figure( container, {
				aspect: wide( 1.2, 0.5 ),
				animated: true,
				control: s.control,
				label: 'The measured body and brain with the hypothalamus, the pituitary gland and the adrenal glands, and hormones flowing between them in the blood, beside a graph of CRH, ACTH and cortisol over two hours',
				params: { length: 15 },
				setup( f ) {

					run = scaled( hormones( f.params.length ) );

				},
				onParam( f ) {

					run = scaled( hormones( f.params.length ) );
					clock = 0;

				},
				update( f, dt ) {

					clock += dt * 14;
					if ( clock > 132 ) clock = 0;

				},
				draw( f, ctx ) {

					if ( ! keep || ! run ) return;
					const [ a, b ] = panes( two, f, 0.62, 0.66 ), t = Math.min( clock, 120 ), now = run[ Math.min( run.length - 1, Math.round( t * 2 ) ) ];
					tint( scene.body.pituitary, BODY.pituitary.color, level( now.acth ) );
					tint( scene.body.adrenals, BODY.adrenals.color, level( now.cortisol ) );
					tint( scene.meshes.hypothalamus, PARTS.hypothalamus.color, level( now.crh ) * 0.8 );
					render( f, ctx, s, keep, middle, a, view );
					stream( ctx, view, scene.root, s.camera, flows.crh, clock * 0.05, Math.round( 6 * level( now.crh ) ), 6, P.c4 );
					stream( ctx, view, scene.root, s.camera, flows.acth, clock * 0.02, Math.round( 26 * level( now.acth ) ), 26, P.c3 );
					stream( ctx, view, scene.root, s.camera, flows.cortisol, clock * 0.02, Math.round( 34 * level( now.cortisol ) ), 34, P.c0 );
					names( view, ctx, s.camera, 1 );
					ctx.restore();
					const size = labelSize( 15 );
					graph.frame( ctx, { x: b.x, y: b.y + size, w: b.w, h: b.h - size }, 1 );
					const upto = Math.round( t * 2 ) + 1, stressed = graph.px( Math.min( 240, f.params.length * 2 ) );
					ctx.fillStyle = withAlpha( P.c5, 0.08 );
					ctx.fillRect( graph.box.x, graph.box.y, stressed - graph.box.x, graph.box.h );
					ctx.fillStyle = withAlpha( P.c0, 0.12 );
					ctx.fillRect( graph.px( 40 ), graph.box.y, graph.px( 80 ) - graph.px( 40 ), graph.box.h );
					label( ctx, 'cortisol peaks', graph.px( 60 ), graph.box.y + graph.box.h - size * 1.9, { color: P.c0, size: labelSize( 12 ), halo: 2 } );
					label( ctx, 'in 20–40 min', graph.px( 60 ), graph.box.y + graph.box.h - size * 0.9, { color: P.c0, size: labelSize( 12 ), halo: 2 } );
					label( ctx, 'stress', ( graph.box.x + stressed ) / 2, graph.box.y + size * 0.7, { color: P.c5, size: labelSize( 12 ), halo: 2 } );
					series( ctx, graph, run, 'crh', P.c4, upto, 1.8 );
					series( ctx, graph, run, 'acth', P.c3, upto, 1.8 );
					series( ctx, graph, run, 'cortisol', P.c0, upto );
					legend( ctx, graph, [[ 'cortisol', P.c0 ], [ 'ACTH', P.c3 ], [ 'CRH', P.c4 ]] );
					label( ctx, `${ Math.round( t ) } min`, graph.box.x + graph.box.w - 4, graph.box.y + graph.box.h - size * 0.6, { color: P.muted, size: labelSize( 13 ), align: 'right', halo: 2 } );

				}
			} );
			fig.slider( slider, 'length', { label: 'How long the stress lasts', color: P.c5, map: ( t ) => 2 + t * 28, unmap: ( v ) => ( v - 2 ) / 28, format: ( t ) => `${ Math.round( 2 + t * 28 ) } minutes` } );
			return fig;

		}
	},
	{
		id: 'fear-brake',
		title: 'The brake, and anxiety',
		text: 'Between the basal and central nuclei lie small clusters of inhibitory neurons, the <span class="naz-c2">intercalated cells</span>, through which the inner part of the <span class="naz-c2">prefrontal cortex</span> works the amygdala\'s brake, so that once the cortex has decided the shape is a stick they silence the central nucleus and the alarm stops (Quirk and Mueller, 2008), and in people with anxiety disorders this hold is weaker and the amygdala more active (Etkin and Wager, 2007), which the slider imitates by weakening the brake while the same stick is seen again and again, and the graph shows how much alarm is left a second later at each strength of the brake, with a sudden step where the brake stops being able to win, which is a property of this model that the measurements only suggest, while the clusters are drawn larger than their real fraction of a millimetre so that they can be seen.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.35, - 0.9, 0.1 ] } ), two = areas(), view = { width: 0, height: 0 }, middle = new Vector3();
			let keep = null, names = null, paths = null, run = null, clock = 0, cells = null;
			const curve = [];
			for ( let i = 0; i <= 60; i ++ ) curve.push( leftover( i / 40 ) );
			const scene = fearScene( { brain: [ 'orbital', 'hippocampus', 'hypothalamus', 'thalamus' ], ghost: 0.5, ready: ( sc ) => {

				const p = sc.points, random = seeded( 12 ), ball = new SphereGeometry( 0.45, 10, 8 );
				middle.set( ...p.basal ).lerp( new Vector3( ...p.orbital ), 0.35 );
				// the intercalated cells, small clusters of cell bodies along the boundary between the basal and central nuclei
				cells = new Group();
				for ( let k = 0; k < 4; k ++ ) {

					const c = new Vector3( ...p.basal ).lerp( new Vector3( ...p.central ), 0.35 + k * 0.1 ).add( new Vector3( - 2 + random() * 1.5, k * 0.8 - 1, random() * 2 - 1 ) );
					for ( let i = 0; i < 7; i ++ ) {

						const m = inkedMesh( ball, { color: '#4FA88F', cap: 'none', threshold: 89, width: 0.6, lineTint: 0.5 } );
						m.position.copy( c ).add( new Vector3( random() - 0.5, random() - 0.5, random() - 0.5 ).multiplyScalar( 1.6 ) );
						cells.add( m );

					}

				}

				sc.root.add( cells );
				paths = [
					{ curve: road( [ p.thalamus, p.lateral ], 3 ), from: ROUTE.fast - 30, to: ROUTE.fast, color: P.c5 },
					{ curve: road( [ p.lateral, p.basal, p.central ] ), from: ROUTE.fast, to: ROUTE.fast + 50, color: P.c5 },
					{ curve: road( [ p.central, p.hypothalamus ], 2 ), from: ROUTE.fast + 50, to: ROUTE.fast + 120, color: P.c5, alarm: true },
					{ curve: road( [ p.orbital, p.itc, p.central ], 3 ), from: ROUTE.slow, to: ROUTE.judged, color: P.c2, brake: true }
				];
				for ( const path of paths ) sc.root.add( path.tube = tract( path.curve, mix( path.color, '#FFFFFF', 0.4 ), 0.35 ) );
				keep = keeper( sc.root, centre( sc.root, middle ) );
				names = tags( sc.root, [[ 'prefrontal cortex', p.orbital, P.c2 ], [ 'intercalated cells', p.itc, P.c2 ], [ 'lateral nucleus', p.lateral, P.c5 ], [ 'basal nucleus', p.basal, P.c4 ], [ 'central nucleus', p.central, P.c5 ], [ 'hippocampus', p.hippocampus, P.c0 ], [ 'hypothalamus', p.hypothalamus ], [ 'thalamus', p.thalamus ]] );
				fig.invalidate();

			} } );
			s.root.add( scene.root );
			const graph = new Graph( { x: [ 0, 60 ], y: [ 0, 1.1 ], across: 'strength of the brake', up: 'alarm left a second after a stick', xs: [ 0, 20, 40, 60 ], xText: ( v ) => [ 'none', 'weak', 'calm adult', 'strong' ][ v / 20 ], ys: [ 0.5, 1 ], yText: ( v ) => `${ v * 100 }%` } );
			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.9 ),
				animated: true,
				control: s.control,
				label: 'A close view of the amygdala\'s nuclei with the intercalated cells and the prefrontal cortex, beside a graph of how much alarm is left after a stick for each strength of the prefrontal brake',
				params: { control: 1 },
				setup( f ) {

					run = sighting( false, f.params.control );

				},
				onParam( f ) {

					run = sighting( false, f.params.control );
					clock = 0;

				},
				update( f, dt ) {

					clock += dt * 1000 / 6;
					if ( clock > 700 ) clock = 0;

				},
				draw( f, ctx ) {

					if ( ! keep || ! run ) return;
					const [ a, b ] = panes( two, f, 0.55, 0.55 ), t = Math.min( clock, 599 ), now = run.early[ Math.floor( t / 2 ) ];
					for ( const key of [ 'lateral', 'basal', 'central' ] ) tint( scene.nuclei[ key ], NUCLEI[ key ], now[ key ] );
					for ( const m of cells.children ) m.material.uniforms.color.value.set( mix( '#4FA88F', '#1F6E58', now.itc ) );
					opacity( scene.meshes.orbital, 0.2 + 0.5 * now.prefrontal );
					render( f, ctx, s, keep, middle, a, view );
					for ( const path of paths ) beads( ctx, view, scene.root, s.camera, path.curve, ( t - path.from ) / ( path.to - path.from ), path.color, 3.5, 4, path.alarm ? smoothstep( 0.2, 0.6, now.central ) : path.brake ? Math.min( 1, f.params.control ) : 1 );
					names( view, ctx, s.camera, 1 );
					write( ctx, `${ Math.round( t ) } ms after a stick`, a.w / 2, a.h - labelSize( 14 ), P.muted, labelSize( 13 ) );
					ctx.restore();
					graph.frame( ctx, { x: b.x, y: b.y + labelSize( 14 ), w: b.w, h: b.h - labelSize( 14 ) }, 1 );
					series( ctx, graph, curve, null, P.c5 );
					graph.point( ctx, f.params.control * 40, leftover( f.params.control ), P.c2 );

				}
			} );
			fig.slider( slider, 'control', { label: 'Prefrontal brake', color: P.c2, map: ( t ) => t * 1.5, unmap: ( v ) => v / 1.5, format: ( t ) => t < 0.1 ? 'barely any' : t < 0.4 ? 'weak, as in anxiety' : t < 0.8 ? 'as in a calm adult' : 'strong' } );
			return fig;

		}
	},
	{
		id: 'fear-learn',
		title: 'Learning what to fear',
		text: 'Nobody is born afraid of a dentist\'s drill, and fear is learned on the neurons of the <span class="naz-c5">lateral nucleus</span>, drawn here in a piece a third of a millimetre across, where fibres carrying a <span class="naz-c0">sound</span> from the auditory thalamus and fibres carrying a <span class="naz-c5">pain</span> end on the same cells, and the pain always makes them fire while the sound at first reaches them through synapses too weak to matter, but each time the sound comes just before a shock its synapses grow, because they were active while the cells fired (Blair and others, 2001), until the sound alone fires them, and when the sound keeps coming with no shock it is not those synapses that shrink but the <span class="naz-c2">prefrontal cortex</span> that learns to hold the central nucleus back (Milad and Quirk, 2002), which is why a day later the fear partly comes back, while the neurons are grown by a fixed rule to the sizes these cells are described with and the size of each synapse is the model\'s strength rather than a measurement.',
		controls: [ 'segmented' ],
		build( container, seg ) {

			const P = palette(), s = stage( { euler: [ 0.25, - 0.4, 0.05 ] } ), two = areas(), view = { width: 0, height: 0 };
			const learning = new Conditioning(), anim = { t: 2, shock: false, fear: 0 }, micro = microcircuit( P ), middle = new Vector3( 0, - 20, 0 ), keep = keeper( micro.root, middle );
			s.root.add( micro.root );
			const act = ( kind ) => {

				if ( kind === 2 ) {

					learning.rest();
					learning.trials.push( { rest: true } );
					anim.t = 2;

				} else {

					anim.fear = learning.trial( kind === 1 );
					anim.shock = kind === 1;
					anim.t = 0;

				}

				fig.wake();
				fig.invalidate();

			};

			const fig = new Figure( container, {
				aspect: wide( 1.6, 0.85 ),
				animated: true,
				control: s.control,
				label: 'Neurons of the lateral nucleus of the amygdala with fibres carrying a sound and a pain ending on them, synapses that grow as fear is learned, and the prefrontal fibres that hold the output back, beside a bar for each trial',
				update( f, dt ) {

					anim.t = Math.min( 2, anim.t + dt * 0.7 );

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.58, 0.6 ), size = labelSize( 15 ), t = anim.t, sound = learning.tone, hold = learning.extinction;
					micro.set( sound );
					const fire = t < 1.4 ? smoothstep( 0.45, 0.55, t ) * smoothstep( 1.3, 1, t ) * ( anim.shock ? 1 : anim.fear ) : 0;
					for ( const cell of micro.cells ) cell.material.uniforms.color.value.set( mix( '#E9CFC6', HOT, fire ) );
					micro.output.material.uniforms.color.value.set( mix( '#E3C1C8', HOT, fire * ( 1 - hold * 0.95 ) ) );
					render( f, ctx, s, keep, middle, a, view );
					for ( const fibre of micro.tone ) beads( ctx, view, micro.root, s.camera, fibre, t / 0.5, P.c0, 3.5, 3 );
					if ( anim.shock ) for ( const fibre of micro.pain ) beads( ctx, view, micro.root, s.camera, fibre, ( t - 0.3 ) / 0.25, P.c5, 3.5, 3 );
					if ( hold > 0.05 ) for ( const fibre of micro.prefrontal ) beads( ctx, view, micro.root, s.camera, fibre, ( t * 0.8 ) % 1, P.c2, 3, 3, hold );
					micro.names( view, ctx, s.camera );
					write( ctx, `the sound's synapses at ${ Math.round( sound * 100 ) }%, the brake at ${ Math.round( hold * 100 ) }%`, a.w / 2, a.h - size * 0.8, P.muted, labelSize( 13 ) );
					ctx.restore();
					// how afraid the sound made the animal on each trial
					const bx = b.x + ( narrow() ? 36 : 24 ), by = b.y + size * 2.2, bw = b.w - ( narrow() ? 48 : 36 ), bh = b.h - size * 4.4;
					line( ctx, bx, by + bh, bx + bw, by + bh, withAlpha( P.ink, 0.5 ), 1 );
					line( ctx, bx, by, bx, by + bh, withAlpha( P.ink, 0.5 ), 1 );
					label( ctx, 'fear the sound brings', bx, by - size * 0.9, { color: P.text, size, align: 'left', halo: 0 } );
					const shown = learning.trials.slice( - 16 ), step = bw / 16;
					shown.forEach( ( trial, i ) => {

						const x = bx + i * step + step * 0.18;
						if ( trial.rest ) {

							line( ctx, x + step * 0.3, by, x + step * 0.3, by + bh, withAlpha( P.ink, 0.35 ), 1, [ 3, 3 ] );
							return;

						}

						const h = trial.fear * bh * ( i === shown.length - 1 ? smoothstep( 0, 0.4, t ) : 1 );
						ctx.fillStyle = trial.shock ? P.c5 : P.c0;
						ctx.fillRect( x, by + bh - h, step * 0.64, h );

					} );
					label( ctx, `now ${ Math.round( learning.fear() * 100 ) }%`, bx + bw, by + size * 0.4, { color: P.c5, size, align: 'right', halo: 2 } );
					if ( shown.length === 0 ) write( ctx, 'press a button below', bx + bw / 2, by + bh / 2, P.muted, size );
					label( ctx, 'sound, then shock', bx, by + bh + size * 0.9, { color: P.c5, size: labelSize( 13 ), align: 'left', halo: 0 } );
					label( ctx, 'sound alone', bx + bw, by + bh + size * 0.9, { color: P.c0, size: labelSize( 13 ), align: 'right', halo: 0 } );

				}
			} );
			const row = document.createElement( 'div' );
			row.className = 'naz-segmented';
			[ 'Sound alone', 'Sound, then shock', 'A day passes' ].forEach( ( text, i ) => {

				const button = document.createElement( 'button' );
				button.className = 'naz-segmented__item';
				button.type = 'button';
				button.textContent = text;
				button.addEventListener( 'click', () => act( i ) );
				row.appendChild( button );

			} );
			seg.appendChild( row );
			return fig;

		}
	}
];

/** Each hormone in a run divided by its own largest value, so that three hormones on very different scales share one graph. */
function scaled( run ) {

	const top = { crh: 0, acth: 0, cortisol: 0 };
	for ( const r of run ) for ( const k of Object.keys( top ) ) top[ k ] = Math.max( top[ k ], r[ k ] );
	return run.map( ( r ) => ( { crh: r.crh / top.crh, acth: r.acth / top.acth, cortisol: r.cortisol / top.cortisol } ) );

}

// --- the long curved shape on the path --------------------------------------------------------

/** A long curved shape as the eye sees it: coarse at first, and once the cortex has looked, a snake or a stick. */
function shape( ctx, x, y, w, detail, threat ) {

	const curve = ( u ) => y + Math.sin( u * TAU * 1.1 + 0.4 ) * w * 0.09;
	const path = () => {

		ctx.beginPath();
		for ( let i = 0; i <= 40; i ++ ) i === 0 ? ctx.moveTo( x - w / 2, curve( 0 ) ) : ctx.lineTo( x - w / 2 + i / 40 * w, curve( i / 40 ) );

	};

	ctx.save();
	ctx.lineCap = ctx.lineJoin = 'round';
	ctx.globalAlpha = 1 - detail * 0.85;
	ctx.filter = 'blur(3px)';
	path();
	ctx.lineWidth = w * 0.09;
	ctx.strokeStyle = '#6F6A60';
	ctx.stroke();
	ctx.filter = 'none';
	ctx.globalAlpha = detail;
	path();
	if ( threat ) {

		ctx.lineWidth = w * 0.075;
		ctx.strokeStyle = '#7A7442';
		ctx.stroke();
		ctx.setLineDash( [ w * 0.035, w * 0.035 ] );
		ctx.lineWidth = w * 0.03;
		ctx.strokeStyle = '#3E3A22';
		ctx.stroke();
		ctx.setLineDash( [] );
		const hx = x + w / 2, hy = curve( 1 );
		ctx.fillStyle = '#6A6438';
		ctx.beginPath();
		ctx.ellipse( hx, hy, w * 0.06, w * 0.045, 0.3, 0, TAU );
		ctx.fill();
		line( ctx, hx + w * 0.055, hy, hx + w * 0.1, hy + 3, '#CC3F55', 1.5 );

	} else {

		ctx.lineWidth = w * 0.06;
		ctx.strokeStyle = '#8A6A45';
		ctx.stroke();
		ctx.lineWidth = 1.2;
		ctx.strokeStyle = '#5E4530';
		for ( const u of [ 0.2, 0.47, 0.75 ] ) {

			ctx.beginPath();
			ctx.ellipse( x - w / 2 + u * w, curve( u ), w * 0.018, w * 0.012, 0, 0, TAU );
			ctx.stroke();

		}

	}

	ctx.restore();

}

// --- a piece of the lateral nucleus -----------------------------------------------------------

/**
 * Three principal neurons of the lateral nucleus with their dendrites, in micrometres, with cell bodies about 20 µm across and
 * dendrites reaching about 150 µm as these neurons are described (Faber, Callister and Sah, 2001), grown here as branching tubes by a
 * fixed random rule, together with a neuron of the central nucleus below them and the fibres of the sound, the pain and the
 * prefrontal cortex with the synapses they make.
 *
 * @param {Object} P - The palette.
 * @return {Object}
 */
function microcircuit( P ) {

	const root = new Group(), random = seeded( 31 ), cells = [], toneSyn = [], painSyn = [], tone = [], pain = [], prefrontal = [], tips = [];
	const ink = ( g, color ) => inkedMesh( g, { color, cap: 'none', threshold: 70, width: 0.8, lineTint: 0.5 } );
	const jitter = () => new Vector3( random() - 0.5, random() - 0.5, random() - 0.5 );
	const grow = ( start, dir, radius, length, depth, out ) => {

		const pts = [ start.clone() ], d = dir.clone(), p = start.clone();
		for ( let i = 0; i < 5; i ++ ) {

			d.add( jitter().multiplyScalar( 0.5 ) ).normalize();
			p.addScaledVector( d, length / 5 );
			pts.push( p.clone() );

		}

		out.push( new TubeGeometry( new CatmullRomCurve3( pts ), 10, radius, 6, false ) );
		if ( depth > 0 ) {

			const turn = jitter().multiplyScalar( 1.2 ).add( d ).normalize();
			grow( p, turn, radius * 0.7, length * 0.75, depth - 1, out );
			grow( p, d.clone().multiplyScalar( 2 ).sub( turn ).normalize(), radius * 0.7, length * 0.75, depth - 1, out );

		} else tips.push( p.clone() );

	};

	const body = ( c, r, branches, color ) => {

		const pieces = [ new SphereGeometry( r, 18, 14 ).translate( c.x, c.y, c.z ) ];
		for ( let i = 0; i < branches; i ++ ) {

			const a = i / branches * TAU + random(), d = new Vector3( Math.cos( a ), Math.sin( a ) * 0.8, random() - 0.5 ).normalize();
			grow( c.clone().addScaledVector( d, r * 0.8 ), d, 2.2, 45, 2, pieces );

		}

		const mesh = ink( mergeGeometries( pieces.map( ( g ) => {

			g.deleteAttribute( 'uv' );
			return g;

		} ) ), color );
		root.add( mesh );
		return mesh;

	};

	const bodies = [ new Vector3( - 70, 20, 0 ), new Vector3( 10, - 30, 25 ), new Vector3( 80, 30, - 15 ) ];
	for ( const c of bodies ) cells.push( body( c, 10, 5, '#E9CFC6' ) );
	const tipsOfCells = tips.splice( 0 );
	const output = body( new Vector3( 20, - 125, 0 ), 9, 3, '#E3C1C8' );
	// fibres, each ending in a synapse on a dendrite
	const fibre = ( from, to, color, list, synapses ) => {

		const mid = from.clone().lerp( to, 0.5 ).add( new Vector3( 0, 25, 20 ) ), curve = new CatmullRomCurve3( [ from, mid, to ] );
		list.push( curve );
		root.add( ink( new TubeGeometry( curve, 30, 0.9, 5, false ), mix( color, '#FFFFFF', 0.25 ) ) );
		if ( synapses ) {

			const knob = ink( new SphereGeometry( 1, 12, 10 ), color );
			knob.position.copy( to );
			synapses.push( knob );
			root.add( knob );

		}

	};

	tipsOfCells.sort( ( p, q ) => p.x - q.x );
	const n = tipsOfCells.length;
	for ( let i = 0; i < 6; i ++ ) fibre( new Vector3( - 190, 120 - i * 8, - 40 + i * 12 ), tipsOfCells[ 1 + Math.floor( i * n * 0.08 ) ], P.c0, tone, toneSyn );
	for ( let i = 0; i < 6; i ++ ) fibre( new Vector3( 190, 110 - i * 10, - 30 + i * 10 ), tipsOfCells[ n - 2 - Math.floor( i * n * 0.08 ) ], P.c5, pain, painSyn );
	for ( let i = 0; i < 3; i ++ ) fibre( new Vector3( - 170, - 150 + i * 10, 30 ), new Vector3( 10 + i * 5, - 130 + i * 4, 7 ), P.c2, prefrontal, null );
	// the lateral cells' axons run down to the central nucleus
	for ( const c of bodies ) root.add( ink( new TubeGeometry( new CatmullRomCurve3( [ c.clone().add( new Vector3( 0, - 10, 0 ) ), c.clone().lerp( new Vector3( 20, - 115, 0 ), 0.6 ).add( new Vector3( 10, 0, 10 ) ), new Vector3( 20, - 116, 0 ) ] ), 24, 0.8, 5, false ), '#D9B8B0' ) );
	root.add( ink( new TubeGeometry( new CatmullRomCurve3( [ new Vector3( - 50, - 185, 0 ), new Vector3( 50, - 185, 0 ) ] ), 2, 0.8, 4, false ), '#888888' ) );
	const names = columns( [[ 'lateral nucleus neurons', ...bodies[ 0 ].toArray(), P.c5 ], [ 'fibres carrying the sound', - 150, 110, - 30, P.c0 ], [ 'fibres carrying the pain', 150, 100, - 20, P.c5 ], [ 'central nucleus neuron', 20, - 125, 0, P.c5 ], [ 'prefrontal fibres', - 130, - 140, 30, P.c2 ]].map( ( [ text, x, y, z, color ] ) => [ text, root, x, y, z, color ] ) );
	return {
		root, cells, output, tone, pain, prefrontal,
		names( view, ctx, camera ) {

			names( view, ctx, camera, 1 );
			place( view, root, camera, 0, - 185, 0, _spot );
			label( ctx, '100 µm', _spot.x, _spot.y + labelSize( 12 ), { color: palette().muted, size: labelSize( 12 ) } );

		},
		/** Sizes the synapses for the strength of the sound's, while the pain's stay strong. */
		set( sound ) {

			for ( const k of toneSyn ) k.scale.setScalar( 1.2 + sound * 4.5 );
			for ( const k of painSyn ) k.scale.setScalar( 4.5 );

		}
	};

}
