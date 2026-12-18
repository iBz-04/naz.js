// The synapse: where one neuron hands its spike to the next, built in the sizes electron microscopy has measured, and run from the
// spike arriving to the voltage it leaves behind in the next cell.
import { Group, Matrix4, Vector3 } from 'naz.js';
import { Figure, Section, inkedInstances, inkedMesh, label, labelSize, line, palette, place, sculpt, smoothstep, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { Graph, areas, narrow, panes, wide } from '../../computers/panes.js';
import { Neuron, SYNAPSE, Synapses } from './model.js';
import { Trace, seeded } from './plots.js';
import { AMPA, COLORS, Cleft, NMDA, PLACES, ballGeometry, calciumChannels, currents, fusion, membraneGeometry, put, receptorGeometry, receptorMeshes, release, spineSolidGeometry, synapseModel, unblocked } from './synapse-model.js';

const TAU = Math.PI * 2;

/** How many units of the stage one nanometre is: the synapse is drawn at half size so that it fits the stage's depth. */
const UNIT = 0.5;

/**
 * A bar showing a length at the foot of an area of a figure, sized from the camera.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} area
 * @param {OrthographicCamera} camera
 * @param {number} length - In model units.
 * @param {number} unit - Stage units per model unit.
 * @param {string} text
 */
export function scaleBar( ctx, area, camera, length, unit, text ) {

	const P = palette(), px = area.h / ( camera.top - camera.bottom ) * unit * length, x = area.x + 16, y = area.y + area.h - 16;
	line( ctx, x, y, x + px, y, P.ink, 2 );
	line( ctx, x, y - 4, x, y + 4, P.ink, 1.5 );
	line( ctx, x + px, y - 4, x + px, y + 4, P.ink, 1.5 );
	label( ctx, text, x + px + 8, y, { color: P.text, size: labelSize( 13 ), align: 'left', halo: 2 } );

}

/** A small round dot. */
export function dot( ctx, x, y, r, color, alpha = 1 ) {

	if ( alpha <= 0.01 ) return;
	ctx.globalAlpha = alpha;
	ctx.fillStyle = color;
	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.fill();
	ctx.globalAlpha = 1;

}

/** A soft glow around a point. */
export function glow( ctx, x, y, r, color, alpha = 1 ) {

	if ( alpha <= 0.01 ) return;
	const g = ctx.createRadialGradient( x, y, 0, x, y, r );
	g.addColorStop( 0, withAlpha( color, 0.9 * alpha ) );
	g.addColorStop( 1, withAlpha( color, 0 ) );
	ctx.fillStyle = g;
	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.fill();

}

/** Draws samples, `ys[ i ]` at `xs[ i ]`, into a graph. */
export function curveOf( ctx, graph, xs, ys, color, width = 2.5, upto = xs.length ) {

	const b = graph.box;
	ctx.save();
	ctx.beginPath();
	ctx.rect( b.x - 2, b.y - 4, b.w + 4, b.h + 8 );
	ctx.clip();
	ctx.beginPath();
	for ( let i = 0; i < upto; i ++ ) {

		const x = graph.px( xs[ i ] ), y = graph.py( ys[ i ] );
		i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.lineJoin = 'round';
	ctx.stroke();
	ctx.restore();

}

/** A label joined by a short line to the point it names. */
function tag( ctx, text, x, y, dx, dy, color ) {

	const P = palette();
	line( ctx, x, y, x + dx, y + dy, withAlpha( P.ink, 0.45 ), 1 );
	label( ctx, text, x + dx + ( dx < 0 ? - 4 : dx > 0 ? 4 : 0 ), y + dy + ( dx === 0 ? ( dy < 0 ? - 8 : 8 ) : 0 ), { color, size: labelSize( 13 ), align: dx < 0 ? 'right' : dx > 0 ? 'left' : 'center' } );

}

const _spot = { x: 0, y: 0, z: 0, visible: false };

export const figures = [
	{
		id: 'synapse-whole',
		title: 'A synapse',
		text: 'Where an axon passes a dendrite it swells into a <span class="naz-c3">bouton</span> about 0.8 micrometres across, which presses against the head of a <span class="naz-c4">spine</span>, a small mushroom the dendrite puts out to meet it, and the two cells never touch, because a cleft 20 nanometres wide, a five-thousandth of the width of a hair, runs between them, while the slider cuts the synapse open to show what fills the bouton, some 200 <span class="naz-c0">vesicles</span> 40 nanometres across, each full of the chemical messenger glutamate and a few of them already touching the membrane at the <span class="naz-c5">active zone</span>, a mitochondrion making the energy all this costs, and across the cleft the dark <span class="naz-c4">postsynaptic density</span>, where the receptors that catch the glutamate are anchored, every size being one that electron microscopy has measured at synapses in the hippocampus except the membranes, which are drawn twice their real thickness of 5 nanometres so that they show.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.32, - 0.62, 0.05 ] } ), section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 3000 } );
			const model = synapseModel( { clip: [ section.plane ] } ), group = new Group();
			group.scale.setScalar( UNIT );
			group.add( model.root );
			s.root.add( group );
			for ( const [ mesh, angle ] of model.solids ) section.add( mesh, { angle, spacing: 9 } );
			const middle = new Vector3( 0, PLACES.dendriteY * 0.55 * UNIT, 0 ), keep = keeper( group, middle );
			const outside = columns( [[ 'axon', model.root, - 1000, PLACES.boutonY, 0 ], [ 'bouton', model.root, - 180, PLACES.boutonY + 300, 200, P.c3 ], [ 'spine head', model.root, 240, PLACES.headY, 120, P.c4 ], [ 'spine neck', model.root, 70, PLACES.neckTop - 200, 0 ], [ 'dendrite', model.root, 800, PLACES.dendriteY + 300, 200 ]] );
			const v = model.places.docked.find( ( p ) => p[ 2 ] < 0 ) || model.places.docked[ 0 ], q = model.places.pool.find( ( p ) => p[ 2 ] < - 40 && p[ 1 ] > 250 ) || model.places.pool[ 0 ];
			const inside = columns( [[ 'vesicles', model.root, q[ 0 ], q[ 1 ], q[ 2 ], P.c0 ], [ 'docked vesicle', model.root, v[ 0 ], v[ 1 ], v[ 2 ], P.c0 ], [ 'mitochondrion', model.root, model.mitoAt.x + 150, model.mitoAt.y, 0 ], [ 'active zone', model.root, - 120, PLACES.top + 4, 0, P.c5 ], [ 'postsynaptic density', model.root, 60, - PLACES.top - 26, 0, P.c4 ], [ 'membrane', model.root, - 1000, PLACES.boutonY + 60, 0 ]] );
			const whole = { x: 0, y: 0, w: 0, h: 0 };
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'A synapse between an axon and the spine of a dendrite, which can be turned and cut open to show the vesicles, the mitochondrion, the cleft and the postsynaptic density',
				params: { cut: 0 },
				draw( f, ctx ) {

					const t = f.params.cut;
					section.local.constant = 520 * ( 1 - smoothstep( 0, 1, t ) );
					section.enabled = t >= 0.01;
					s.frame( f, keep( f, 0 ), middle );
					section.update();
					f.renderScene( s.scene, s.camera );
					outside( f, ctx, s.camera, 1 - smoothstep( 0.3, 0.6, t ) );
					inside( f, ctx, s.camera, smoothstep( 0.7, 1, t ) );
					whole.w = f.width;
					whole.h = f.height;
					scaleBar( ctx, whole, s.camera, 500, UNIT, '500 nanometres' );

				}
			} );
			fig.slider( slider, 'cut', { label: 'Cut it open', color: P.c3, format: ( v ) => v < 0.02 ? 'whole' : v > 0.98 ? 'cut through the middle' : 'cutting' } );
			return fig;

		}
	},
	{
		id: 'release',
		title: 'Calcium lets the vesicles go',
		text: 'When a spike reaches the bouton, the voltage opens the <span class="naz-c2">calcium channels</span> that stand in the active zone a few tens of nanometres from each docked vesicle, calcium rushes in from outside, where there is ten thousand times more of it, and for a fraction of a millisecond the calcium around each channel is high enough to bind the sensors on the vesicles, and a vesicle that binds four calcium ions fuses with the membrane and empties its <span class="naz-c0">glutamate</span> into the cleft, which is why release follows the fourth power of the calcium outside, as Dodge and Rahamimoff found in 1967, so that halving the calcium cuts release by sixteen times, and why even at the usual 2 millimolar each of the ten docked vesicles goes only about one time in twenty, so that most spikes release nothing at all, a gamble the slider lets you load.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.2, - 0.32, 0 ], drag: false } ), section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 22 * UNIT } );
			const model = synapseModel( { clip: [ section.plane ] } ), group = new Group(), channels = calciumChannels( model.places.docked, [ section.plane ] );
			group.scale.setScalar( UNIT );
			model.root.add( channels.mesh );
			group.add( model.root );
			s.root.add( group );
			for ( const [ mesh, angle ] of model.solids ) section.add( mesh, { angle, spacing: 4 } );
			const middle = new Vector3( 0, 70 * UNIT, 0 ), two = areas(), random = seeded( 4 ), view = { width: 0, height: 0 }, frame = { x: 0, y: 0, w: 0, h: 0 };
			const graph = new Graph( { x: [ 0.25, 8 ], y: [ 0, 1 ], log: true, across: 'calcium outside, millimolar', up: 'chance a spike releases glutamate', xs: [ 0.25, 0.5, 1, 2, 4, 8 ], ys: [ 0.5, 1 ], yText: ( v ) => `${ v * 100 }%` } );
			const docked = model.places.docked, gone = new Float32Array( docked.length ).fill( - 10 ), state = { clock: 0, spikes: 0, released: 0, last: 0, cycle: 1.6 };
			const ions = [], puffs = [];
			const channel = channels.places.find( ( p ) => p[ 2 ] < 0 ) || channels.places[ 0 ], shown = docked.find( ( p ) => p[ 2 ] < 0 ) || docked[ 0 ];
			const fire = ( f ) => {

				state.spikes ++;
				let n = 0;
				docked.forEach( ( p, i ) => {

					if ( random() < fusion( f.params.ca ) ) {

						gone[ i ] = state.clock;
						n ++;
						for ( let k = 0; k < 40; k ++ ) puffs.push( { x: p[ 0 ], z: p[ 2 ], a: random() * TAU, d: random(), born: state.clock } );

					}

				} );
				for ( const c of channels.places ) for ( let k = 0; k < 7; k ++ ) ions.push( { x: c[ 0 ], z: c[ 2 ], a: random() * TAU, u: random(), h: random(), born: state.clock } );
				if ( n > 0 ) state.released ++;
				state.last = n;

			};

			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.95 ),
				animated: true,
				label: 'The active zone of a synapse cut open, where a spike opens calcium channels and docked vesicles fuse and empty glutamate into the cleft, beside a graph of the chance of release against the calcium outside',
				params: { ca: 2 },
				onParam() {

					state.spikes = state.released = 0;

				},
				update( f, dt ) {

					state.clock += dt;
					state.cycle += dt;
					if ( state.cycle > 2.2 ) {

						state.cycle = 0;
						fire( f );

					}

					while ( ions.length && state.clock - ions[ 0 ].born > 0.9 ) ions.shift();
					while ( puffs.length && state.clock - puffs[ 0 ].born > 1.2 ) puffs.shift();
					// a vesicle that fused sinks into the membrane, and a new one docks in its place
					docked.forEach( ( p, i ) => {

						const age = state.clock - gone[ i ];
						if ( age < 1.4 ) {

							const u = smoothstep( 0, 0.3, age );
							put( model.docked, i, p[ 0 ], p[ 1 ] - u * 14, p[ 2 ], 1 - 0.85 * u, 1 - 0.95 * u, 1 - 0.85 * u );

						} else {

							const back = Math.max( 0.001, smoothstep( 1.4, 1.8, age ) );
							put( model.docked, i, p[ 0 ], p[ 1 ], p[ 2 ], back );

						}

					} );
					model.docked.updateInk();

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.58, 0.58 ), size = labelSize( 15 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, 215 * UNIT, middle );
					section.update();
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					ctx.save();
					ctx.translate( a.x, a.y );
					// calcium spreading from each channel into the bouton, gone within a millisecond as it is buffered and pumped away
					for ( const c of ions ) {

						const age = state.clock - c.born, r = 8 + 55 * Math.sqrt( smoothstep( 0, 0.6, age ) ) * c.u, z = c.z + Math.sin( c.a ) * r;
						if ( z > 22 ) continue;
						place( view, model.root, s.camera, c.x + Math.cos( c.a ) * r, PLACES.top + 8 + r * 0.7 * c.h, z, _spot );
						dot( ctx, _spot.x, _spot.y, 2.2, P.c2, 1 - smoothstep( 0.4, 0.9, age ) );

					}

					for ( const g of puffs ) {

						const age = state.clock - g.born, r = 10 + 160 * Math.sqrt( smoothstep( 0.15, 1.2, age ) ) * g.d, z = g.z + Math.sin( g.a ) * r;
						if ( age < 0.15 || z > 22 ) continue;
						place( view, model.root, s.camera, g.x + Math.cos( g.a ) * r, ( g.d - 0.5 ) * 14, z, _spot );
						dot( ctx, _spot.x, _spot.y, 1.8, P.c0, 1 - smoothstep( 0.6, 1.2, age ) );

					}

					place( view, model.root, s.camera, channel[ 0 ], PLACES.top + 12, channel[ 2 ], _spot );
					tag( ctx, 'calcium channel', _spot.x, _spot.y, 40, - size * 3.2, P.c2 );
					place( view, model.root, s.camera, shown[ 0 ], shown[ 1 ] + 15, shown[ 2 ], _spot );
					tag( ctx, 'docked vesicle', _spot.x, _spot.y, 30, - size * 5, P.c0 );
					place( view, model.root, s.camera, - 165, 0, 0, _spot );
					label( ctx, 'cleft', _spot.x, _spot.y, { color: P.text, size: labelSize( 13 ), align: 'right' } );
					place( view, model.root, s.camera, - 40, - PLACES.top - 40, 0, _spot );
					tag( ctx, 'postsynaptic density', _spot.x, _spot.y, 0, size * 2, P.c4 );
					label( ctx, state.cycle < 0.6 ? 'a spike arrives' : state.last > 0 ? `${ state.last } vesicle${ state.last > 1 ? 's' : '' } released` : 'nothing released this time', 14, size * 1.1, { color: state.cycle < 0.6 ? P.c5 : P.text, size, align: 'left' } );
					frame.w = a.w;
					frame.h = a.h;
					scaleBar( ctx, frame, s.camera, 50, UNIT, '50 nm' );
					ctx.restore();
					graph.frame( ctx, { x: b.x + 6, y: b.y, w: b.w - 6, h: b.h }, 1 );
					graph.curve( ctx, ( ca ) => release( ca ), P.c0, { steps: 160 } );
					graph.curve( ctx, ( ca ) => fusion( ca ), withAlpha( P.c0, 0.55 ), { width: 1.5, dash: [ 4, 4 ], steps: 160 } );
					graph.point( ctx, f.params.ca, release( f.params.ca ), P.c0 );
					label( ctx, 'each vesicle', graph.px( 5.6 ), graph.py( fusion( 5.6 ) ) + size * 0.9, { color: P.muted, size: labelSize( 13 ), halo: 2 } );
					label( ctx, 'any of the ten', graph.px( 1.1 ), graph.py( release( 1.6 ) ) - size * 0.4, { color: P.c0, size: labelSize( 13 ), halo: 2 } );
					if ( state.spikes > 0 ) label( ctx, `${ state.released } of ${ state.spikes } spikes released glutamate`, graph.box.x + graph.box.w, graph.box.y - size * 2.3, { color: P.c0, size: labelSize( 13 ), align: 'right', halo: 0 } );

				}
			} );
			fig.slider( slider, 'ca', { label: 'Calcium outside the cell', color: P.c2, map: ( t ) => 0.25 * Math.pow( 32, t ), unmap: ( v ) => Math.log( v / 0.25 ) / Math.log( 32 ), format: ( t ) => `${ ( 0.25 * Math.pow( 32, t ) ).toFixed( 2 ) } mM` } );
			return fig;

		}
	},
	{
		id: 'cleft',
		title: 'Across the gap',
		text: 'The 4,000 molecules of <span class="naz-c0">glutamate</span> that a vesicle lets out are left to wander, each knocked about by the water so that it spreads across the cleft in a random walk at 0.33 square micrometres a millisecond, the rate measured in the narrow cleft, and this figure follows every one of them as seen from above the spine with the bouton taken away, so you can watch the concentration flash up to several millimolar over the release site and fall away within a millisecond as the molecules escape past the edge of the cleft, which leaves the receptors only a moment to catch two molecules each and open, and the slider moves the release site away from the middle of the receptors to show what has been found with microscopes that see single molecules, that a synapse is stronger when its vesicles are released straight across from its receptors.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.92, - 0.18, 0 ], drag: false } ), cleft = new Cleft();
			const model = synapseModel(), group = new Group(), receptors = receptorMeshes( cleft.receptors );
			for ( const key of [ 'bouton', 'pool', 'docked', 'mito', 'folds', 'dense' ] ) model[ key ].visible = false;
			model.root.add( receptors.ampa, receptors.nmda );
			group.scale.setScalar( UNIT );
			group.add( model.root );
			s.root.add( group );
			const middle = new Vector3( 0, - PLACES.top * UNIT, 0 ), two = areas(), view = { width: 0, height: 0 }, frame = { x: 0, y: 0, w: 0, h: 0 }, g1 = { x: 0, y: 0, w: 0, h: 0 }, g2 = { x: 0, y: 0, w: 0, h: 0 };
			const conc = new Graph( { x: [ 0, 3 ], y: [ 0, 6 ], across: 'milliseconds after release', up: 'glutamate over the site, mM', xs: [ 0, 1, 2, 3 ], ys: [ 2, 4, 6 ] } );
			const open = new Graph( { x: [ 0, 3 ], y: [ 0, 0.6 ], across: 'milliseconds after release', up: 'AMPA receptors open', xs: [ 0, 1, 2, 3 ], ys: [ 0.25, 0.5 ], yText: ( v ) => `${ v * 100 }%` } );
			const times = [], levels = [], opens = [], ampa = cleft.receptors.filter( ( r ) => r.kind === 'ampa' ).length;
			let pause = 0, peak = 0;
			const restart = ( f ) => {

				cleft.release( f.params.offset );
				times.length = levels.length = opens.length = 0;
				pause = peak = 0;

			};

			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.55 ),
				animated: true,
				label: 'The top of a spine seen from above with its receptors, as 4,000 molecules of glutamate spread from a release site across the cleft, beside graphs of the concentration and the share of receptors open',
				params: { offset: 0 },
				setup( f ) {

					restart( f );

				},
				onParam( f ) {

					restart( f );

				},
				update( f, dt ) {

					if ( cleft.t >= 3000 ) {

						pause += dt;
						if ( pause > 1.2 ) restart( f );
						return;

					}

					// about 400 microseconds of the cleft for each second, in fixed steps of two microseconds
					const steps = Math.max( 1, Math.round( Math.min( dt, 0.05 ) * 200 ) );
					for ( let i = 0; i < steps && cleft.t < 3000; i ++ ) {

						cleft.step( 2 );
						if ( Math.round( cleft.t ) % 20 === 0 ) {

							const o = cleft.opened( 'ampa' ) / ampa;
							times.push( cleft.t / 1000 );
							levels.push( cleft.concentration() );
							opens.push( o );
							peak = Math.max( peak, o );

						}

					}

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.58, 0.45 ), size = labelSize( 15 );
					view.width = a.w;
					view.height = a.h;
					s.frame( view, 215 * UNIT / Math.min( 1, a.w / a.h ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					ctx.save();
					ctx.translate( a.x, a.y );
					// the release site, on the membrane of the bouton that has been taken away
					ctx.strokeStyle = withAlpha( P.c5, 0.8 );
					ctx.lineWidth = 1.5;
					ctx.setLineDash( [ 3, 3 ] );
					ctx.beginPath();
					for ( let i = 0; i <= 32; i ++ ) {

						place( view, model.root, s.camera, f.params.offset + Math.cos( i / 32 * TAU ) * 22, PLACES.top, Math.sin( i / 32 * TAU ) * 22, _spot );
						i === 0 ? ctx.moveTo( _spot.x, _spot.y ) : ctx.lineTo( _spot.x, _spot.y );

					}

					ctx.stroke();
					ctx.setLineDash( [] );
					ctx.fillStyle = P.c0;
					for ( let i = 0; i < cleft.n; i ++ ) {

						if ( ! cleft.alive[ i ] ) continue;
						place( view, model.root, s.camera, cleft.x[ i ], cleft.y[ i ], cleft.z[ i ], _spot );
						ctx.fillRect( _spot.x - 1, _spot.y - 1, 2.2, 2.2 );

					}

					for ( const r of cleft.receptors ) if ( r.open ) {

						place( view, model.root, s.camera, r.x, - PLACES.top + 14, r.z, _spot );
						glow( ctx, _spot.x, _spot.y, 11, r.kind === 'ampa' ? P.c3 : P.c4, 0.9 );

					}

					place( view, model.root, s.camera, PLACES.flat * 0.7, - PLACES.top, PLACES.flat * 0.6, _spot );
					tag( ctx, 'receptors', _spot.x, _spot.y, 30, size * 2.2, P.c3 );
					label( ctx, `${ ( cleft.t / 1000 ).toFixed( 2 ) } ms, ${ cleft.left ?? cleft.n } molecules still in the cleft`, 14, size * 1.1, { color: P.text, size: labelSize( 14 ), align: 'left' } );
					frame.w = a.w;
					frame.h = a.h;
					scaleBar( ctx, frame, s.camera, 100, UNIT, '100 nm' );
					ctx.restore();
					Object.assign( g1, { x: b.x + 6, y: b.y, w: b.w - 6, h: b.h / 2 } );
					Object.assign( g2, { x: b.x + 6, y: b.y + b.h / 2, w: b.w - 6, h: b.h / 2 } );
					conc.frame( ctx, g1, 1 );
					curveOf( ctx, conc, times, levels, P.c0 );
					open.frame( ctx, g2, 1 );
					curveOf( ctx, open, times, opens, P.c3 );
					label( ctx, `most open at once ${ Math.round( peak * ampa ) } of ${ ampa }`, open.box.x + open.box.w, open.box.y - size * 2.3, { color: P.c3, size: labelSize( 13 ), align: 'right', halo: 0 } );

				}
			} );
			fig.slider( slider, 'offset', { label: 'Release site off the middle', color: P.c5, map: ( t ) => t * 250, unmap: ( v ) => v / 250, format: ( t ) => `${ Math.round( t * 250 ) } nm` } );
			return fig;

		}
	},
	{
		id: 'receptors',
		title: 'Two kinds of receptor',
		text: 'Glutamate opens two kinds of receptor, and while the <span class="naz-c3">AMPA receptor</span> lets sodium in as soon as it has caught two molecules and closes again within a few milliseconds, the <span class="naz-c4">NMDA receptor</span> holds its glutamate for a tenth of a second but stays plugged by a magnesium ion from outside for as long as the inside of the cell is near its resting voltage, as Jahr and Stevens measured in 1990, and only when the cell is already pushed upwards is the magnesium driven out, letting sodium and <span class="naz-c2">calcium</span> in through the NMDA receptor too, so that this receptor answers only when a synapse is active at the same moment as the cell it belongs to, which makes it the detector of coincidence that learning is built on, as the slider shows by setting the voltage inside the cell.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ 0.18, - 0.5, 0 ] } ), group = new Group(), model = new Group(), random = seeded( 8 );
			const membrane = inkedMesh( membraneGeometry( 74, 40, 5 ), { color: COLORS.membrane, cap: 'none', threshold: 30, width: 1 } );
			const geometry = receptorGeometry(), ampa = inkedMesh( geometry, { color: COLORS.ampa, cap: 'none', threshold: 80, width: 1 } ), nmda = inkedMesh( geometry.clone(), { color: COLORS.nmda, cap: 'none', threshold: 80, width: 1 } );
			ampa.position.set( - 17, - 1.5, 0 );
			nmda.position.set( 17, - 1.5, 0 );
			const mg = inkedMesh( ballGeometry( 0.9, 10 ), { color: '#7A8A99', cap: 'none', width: 1 } );
			const bound = inkedInstances( ballGeometry( 0.7, 8 ), 4, { color: COLORS.vesicle, width: 0.6 } );
			model.add( membrane, ampa, nmda, mg, bound );
			group.scale.setScalar( 9 );
			group.add( model );
			s.root.add( group );
			// the clamshells where glutamate binds, two to each receptor for the two molecules it needs
			const clams = [];
			for ( const rx of [ - 17, 17 ] ) for ( const k of [ 0, 3 ] ) clams.push( [ rx + ( k % 2 ? 1 : - 1 ) * 2.9, - 1.5 + 6.2 + 2.7, ( k < 2 ? 1 : - 1 ) * 2.3 ] );
			const middle = new Vector3( 0, 5 * 9, 0 ), keep = keeper( group, middle ), two = areas(), flow = [], view = { width: 0, height: 0 }, g1 = { x: 0, y: 0, w: 0, h: 0 }, g2 = { x: 0, y: 0, w: 0, h: 0 };
			const trace = new Graph( { x: [ 0, 150 ], y: [ - 40, 25 ], across: 'milliseconds after release', up: 'current, picoamperes', xs: [ 0, 50, 100, 150 ], ys: [ - 40, - 20, 0, 20 ] } );
			const iv = new Graph( { x: [ - 90, 40 ], y: [ - 40, 25 ], across: 'voltage inside, millivolts', up: 'largest current', xs: [ - 80, - 40, 0, 40 ], ys: [ - 40, - 20, 0, 20 ] } );
			const peaks = { ampa: new Float32Array( 131 ), nmda: new Float32Array( 131 ) };
			for ( let v = - 90; v <= 40; v ++ ) for ( const kind of [ 'ampa', 'nmda' ] ) {

				let best = 0;
				for ( let t = 0; t < 150; t += 0.25 ) {

					const c = currents( t, v )[ kind ];
					if ( Math.abs( c ) > Math.abs( best ) ) best = c;

				}

				peaks[ kind ][ v + 90 ] = best;

			}

			const peak = ( kind, v ) => {

				const k = Math.max( 0, Math.min( 129.999, v + 90 ) ), i = Math.floor( k );
				return peaks[ kind ][ i ] + ( peaks[ kind ][ i + 1 ] - peaks[ kind ][ i ] ) * ( k - i );

			};

			let clock = 0, plugged = true, held = 0;
			const fig = new Figure( container, {
				aspect: wide( 1.7, 0.55 ),
				animated: true,
				control: s.control,
				label: 'An AMPA and an NMDA receptor in a membrane, the NMDA receptor plugged by a magnesium ion at rest, beside graphs of their currents over time and against voltage',
				params: { v: - 70 },
				update( f, dt ) {

					clock = ( clock + Math.min( dt, 0.05 ) * 60 ) % 200;
					const c = currents( clock, f.params.v );
					// ions through each open pore, as many as its current
					for ( const [ kind, x ] of [[ 'ampa', - 17 ], [ 'nmda', 17 ]] ) if ( random() < Math.abs( c[ kind ] ) / 12 ) flow.push( { x, born: clock, inward: c[ kind ] < 0, calcium: kind === 'nmda' && random() < 0.3 } );
					while ( flow.length && ( clock - flow[ 0 ].born > 12 || clock < flow[ 0 ].born ) ) flow.shift();
					// the magnesium ion hops in and out of the pore, spending in it the share of time the block gives
					held -= dt;
					if ( held <= 0 ) {

						plugged = random() < 1 - unblocked( f.params.v );
						held = 0.25 + random() * 0.4;

					}

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( two, f, 0.5, 0.42 ), size = labelSize( 15 ), v = f.params.v, t = clock;
					mg.position.set( 17, plugged ? - 0.9 : 8, plugged ? 0 : 6 );
					clams.forEach( ( p, i ) => {

						const on = i < 2 ? t < 3 * AMPA.fall + 2 : t < NMDA.fall * 2;
						put( bound, i, p[ 0 ], p[ 1 ], p[ 2 ], on ? 1 : 0.001 );

					} );
					bound.updateInk();
					view.width = a.w;
					view.height = a.h;
					s.frame( view, keep( view, 0 ), middle );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					ctx.save();
					ctx.translate( a.x, a.y );
					for ( const p of flow ) {

						const u = ( clock - p.born ) / 12, y = p.inward ? 16 - u * 30 : - 14 + u * 30;
						place( view, model, s.camera, p.x + Math.sin( u * 9 + p.born ) * 1.5, y, 0, _spot );
						dot( ctx, _spot.x, _spot.y, 2.4, p.calcium ? P.c2 : P.c1, Math.sin( Math.PI * u ) );

					}

					place( view, model, s.camera, - 17, 17, 0, _spot );
					label( ctx, 'AMPA', _spot.x, _spot.y - size, { color: P.c3, size } );
					place( view, model, s.camera, 17, 17, 0, _spot );
					label( ctx, 'NMDA', _spot.x, _spot.y - size, { color: P.c4, size } );
					place( view, model, s.camera, mg.position.x, mg.position.y, mg.position.z, _spot );
					tag( ctx, plugged ? 'magnesium in the pore' : 'magnesium driven out', _spot.x, _spot.y, - 24, size * 2.6, P.text );
					place( view, model, s.camera, - 36, 0, 18, _spot );
					label( ctx, 'membrane', _spot.x, _spot.y + size, { color: P.muted, size: labelSize( 13 ), align: 'left' } );
					label( ctx, 'sodium in', 12, size * 1.1, { color: P.c1, size: labelSize( 13 ), align: 'left' } );
					label( ctx, 'calcium in', 12, size * 2.3, { color: P.c2, size: labelSize( 13 ), align: 'left' } );
					ctx.restore();
					Object.assign( g1, { x: b.x + 6, y: b.y, w: b.w - 6, h: b.h / 2 } );
					Object.assign( g2, { x: b.x + 6, y: b.y + b.h / 2, w: b.w - 6, h: b.h / 2 } );
					trace.frame( ctx, g1, 1 );
					trace.curve( ctx, ( x ) => currents( x, v ).ampa, P.c3, { steps: 200 } );
					trace.curve( ctx, ( x ) => currents( x, v ).nmda, P.c4, { steps: 200 } );
					if ( t < 150 ) line( ctx, trace.px( t ), trace.box.y, trace.px( t ), trace.box.y + trace.box.h, withAlpha( P.ink, 0.3 ), 1 );
					label( ctx, 'AMPA', trace.box.x + trace.box.w - size * 4.5, trace.box.y - size * 2.3, { color: P.c3, size, align: 'right', halo: 0 } );
					label( ctx, 'NMDA', trace.box.x + trace.box.w, trace.box.y - size * 2.3, { color: P.c4, size, align: 'right', halo: 0 } );
					iv.frame( ctx, g2, 1 );
					iv.curve( ctx, ( x ) => peak( 'ampa', x ), P.c3, { steps: 80 } );
					iv.curve( ctx, ( x ) => peak( 'nmda', x ), P.c4, { steps: 80 } );
					iv.point( ctx, v, peak( 'nmda', v ), P.c4 );

				}
			} );
			fig.slider( slider, 'v', { label: 'Voltage inside the cell', color: P.c4, map: ( t ) => - 90 + t * 130, unmap: ( v ) => ( v + 90 ) / 130, format: ( t ) => `${ Math.round( - 90 + t * 130 ) } mV` } );
			return fig;

		}
	},
	{
		id: 'adding-up',
		title: 'Many synapses at once',
		text: 'One synapse moves the voltage of the cell it lands on by only a millivolt or two, far too little to make it fire, but a neuron in the cortex has thousands of them, and this length of dendrite, 20 micrometres long with 40 spines, about the two to a micrometre found on dendrites in the hippocampus, shows what happens when their axons fire at random at the rate of the first slider, each <span class="naz-c4">spine</span> lighting up as its synapse is used, the small rises adding up in the cell until together they reach the threshold and the cell fires, while ten <span class="naz-c3">inhibitory synapses</span> on the shaft of the dendrite, set by the second slider, open channels that pull the voltage down, so that the cell fires only when excitation outweighs inhibition, which is the sum every neuron is doing all the time, here worked out by the Hodgkin and Huxley membrane of the first chapter as if all the synapses sat at one point.',
		controls: [ 'slider', 'slider' ],
		build( container, excite, inhibit ) {

			const P = palette(), s = stage( { euler: [ 0.45, - 0.2, 0 ], drag: false } ), group = new Group(), model = new Group(), random = seeded( 12 );
			const LENGTH = 20000, R = 420, pts = [];
			for ( let i = 0; i <= 50; i ++ ) {

				const x = - LENGTH / 2 + LENGTH * i / 50;
				pts.push( [ x, Math.sin( x / 4200 ) * 380, Math.cos( x / 5100 ) * 200 ] );

			}

			const thick = ( u ) => R * ( 1.1 - 0.25 * u );
			const shaft = inkedMesh( sculpt.sweep( pts, ( u ) => thick( u ) * ( 1 + 0.05 * Math.sin( u * 31 ) ), { around: 40, crease: 70, startRound: true, endRound: true } ), { color: COLORS.spine, cap: 'none', threshold: 70, width: 1 } );
			// the spine is built standing on a dendrite of 400 nm radius whose axis is at the origin
			const spineGeom = spineSolidGeometry().translate( 0, - PLACES.dendriteY, 0 );
			const COUNT = 40, spines = inkedInstances( spineGeom, COUNT, { color: COLORS.spine, width: 0.8, threshold: 70 } ), heads = [];
			const at = ( u ) => {

				const k = Math.min( 49.999, u * 50 ), i = Math.floor( k ), w = k - i;
				return [ 0, 1, 2 ].map( ( c ) => pts[ i ][ c ] + ( pts[ i + 1 ][ c ] - pts[ i ][ c ] ) * w );

			};

			const m = new Matrix4(), r = new Matrix4(), sc = new Matrix4(), lift = new Matrix4(), tip = new Vector3();
			for ( let i = 0; i < COUNT; i ++ ) {

				const u = 0.03 + 0.94 * ( i + random() * 0.8 ) / COUNT, p = at( u ), angle = random() * TAU, size = 0.75 + random() * 0.45, out = thick( u ) - 400 * size;
				m.makeTranslation( p[ 0 ], p[ 1 ], p[ 2 ] ).multiply( r.makeRotationX( angle ) ).multiply( lift.makeTranslation( 0, out, 0 ) ).multiply( sc.makeScale( size, size, size ) );
				spines.setMatrixAt( i, m );
				heads.push( tip.set( 0, - PLACES.top - PLACES.dendriteY, 0 ).applyMatrix4( m ).toArray() );

			}

			spines.updateInk();
			const INHIBIT = 10, boutons = inkedInstances( ballGeometry( 260, 10 ), INHIBIT, { color: '#9DB5D8', width: 0.8, threshold: 80 } ), shafts = [];
			for ( let i = 0; i < INHIBIT; i ++ ) {

				const u = 0.06 + 0.88 * ( i + 0.5 ) / INHIBIT, p = at( u ), angle = random() * TAU, radius = thick( u ) + 150;
				const q = [ p[ 0 ], p[ 1 ] + Math.cos( angle ) * radius, p[ 2 ] + Math.sin( angle ) * radius ];
				m.makeTranslation( ...q ).multiply( r.makeRotationX( angle ) ).multiply( sc.makeScale( 1.3, 0.75, 1.1 ) );
				boutons.setMatrixAt( i, m );
				shafts.push( q );

			}

			boutons.updateInk();
			model.add( shaft, spines, boutons );
			group.scale.setScalar( 0.075 );
			group.add( model );
			s.root.add( group );
			const middle = new Vector3(), view = { width: 0, height: 0 }, frame = { x: 0, y: 0, w: 0, h: 0 }, low = { x: 0, y: 0, w: 0, h: 0 };
			const cell = new Neuron(), ex = new Synapses( 0.015, SYNAPSE.excite ), inh = new Synapses( 0.2, SYNAPSE.inhibit ), trace = new Trace( 2000 );
			const lit = new Float32Array( COUNT ).fill( - 1e9 ), dim = new Float32Array( INHIBIT ).fill( - 1e9 ), fired = [];
			const graph = new Graph( { x: [ 0, 2000 ], y: [ - 85, 50 ], across: 'the last 200 milliseconds', up: 'millivolts in the cell', ys: [ - 65, 0, 40 ], yText: ( v ) => v === 0 ? '0' : v > 0 ? `+${ v }` : `−${ - v }` } );
			let clock = 0, steps = 0;
			trace.fill( - 65 );
			const fig = new Figure( container, {
				aspect: wide( 1.55, 0.9 ),
				animated: true,
				label: 'A length of dendrite with forty spines and ten inhibitory synapses that light up as they are used, above the voltage of the cell they add up in',
				params: { excite: 12, inhibit: 0 },
				update( f, dt ) {

					// 100 milliseconds of the cell for each second, in fixed steps of 25 microseconds
					const h = 0.025, n = Math.round( Math.min( dt, 0.05 ) * 100 / h );
					for ( let k = 0; k < n; k ++ ) {

						clock += h;
						for ( let i = 0; i < COUNT; i ++ ) if ( random() < f.params.excite * h / 1000 ) {

							ex.spike();
							lit[ i ] = clock;

						}

						for ( let i = 0; i < INHIBIT; i ++ ) if ( random() < f.params.inhibit * h / 1000 ) {

							inh.spike();
							dim[ i ] = clock;

						}

						ex.step( h );
						inh.step( h );
						const g = ex.g + inh.g;
						if ( cell.step( h, 0, g, g > 0 ? inh.g * SYNAPSE.inhibit.E / g : 0 ) ) fired.push( clock );
						if ( ++ steps % 4 === 0 ) trace.push( cell.v );

					}

					while ( fired.length && clock - fired[ 0 ] > 1000 ) fired.shift();

				},
				draw( f, ctx ) {

					const top = Math.round( f.height * ( narrow() ? 0.55 : 0.58 ) ), size = labelSize( 15 );
					view.width = f.width;
					view.height = top;
					// a fixed view that fills the width with the dendrite, which is long and thin
					s.frame( view, Math.max( 80, LENGTH / 2 * 0.075 * 1.04 * top / f.width ), middle );
					f.renderScene( s.scene, s.camera, 0, 0, f.width, top );
					for ( let i = 0; i < COUNT; i ++ ) {

						const age = clock - lit[ i ];
						if ( age > 25 ) continue;
						place( view, model, s.camera, heads[ i ][ 0 ], heads[ i ][ 1 ], heads[ i ][ 2 ], _spot );
						glow( ctx, _spot.x, _spot.y, 16, P.c4, 1 - age / 25 );

					}

					for ( let i = 0; i < INHIBIT; i ++ ) {

						const age = clock - dim[ i ];
						if ( age > 30 ) continue;
						place( view, model, s.camera, shafts[ i ][ 0 ], shafts[ i ][ 1 ], shafts[ i ][ 2 ], _spot );
						glow( ctx, _spot.x, _spot.y, 18, P.c3, 1 - age / 30 );

					}

					frame.w = f.width;
					frame.h = top;
					scaleBar( ctx, frame, s.camera, 5000, 0.075, '5 micrometres' );
					Object.assign( low, { x: 0, y: top, w: f.width, h: f.height - top } );
					graph.frame( ctx, low, 1 );
					line( ctx, graph.box.x, graph.py( - 55 ), graph.box.x + graph.box.w, graph.py( - 55 ), withAlpha( P.c5, 0.6 ), 1, [ 5, 4 ] );
					trace.draw( ctx, graph, 0, P.c0 );
					label( ctx, `${ fired.length } spikes a second`, graph.box.x + graph.box.w, graph.box.y - size * 2.3, { color: P.c0, size, align: 'right', halo: 0 } );

				}
			} );
			fig.slider( excite, 'excite', { label: 'Excitatory inputs, each', color: P.c4, map: ( t ) => t * 25, unmap: ( v ) => v / 25, format: ( t ) => `${ ( t * 25 ).toFixed( 1 ) } spikes a second` } );
			fig.slider( inhibit, 'inhibit', { label: 'Inhibitory inputs, each', color: P.c3, map: ( t ) => t * 40, unmap: ( v ) => v / 40, format: ( t ) => `${ ( t * 40 ).toFixed( 0 ) } spikes a second` } );
			return fig;

		}
	}
];
