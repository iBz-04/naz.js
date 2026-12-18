// The panel as a whole: on a roof and turned over in the hand, taken apart into its layers, its sixty cells followed along the
// one string they make with the three diodes that guard it, and, closing the article, the whole panel in sunlight.
import { BoxGeometry, Euler, Group, Matrix4, Quaternion, Vector3 } from 'naz.js';
import { Figure, circle, inkedMesh, labelSize, line, palette, parts, place, reading, sculpt, smoothstep, withAlpha, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape, turner } from '../../computers/microcontrollers/shared.js';
import { BLOCKS, CS6K, LEVELS, PanelModel, RATINGS, STRING, conditions, current, panel } from './model.js';

const HALF_L = CS6K.length / 2, HALF_W = CS6K.width / 2;

/**
 * A run of slate roof under the panel, with two mounting rails across the panel's mounting slots and the four hooks that
 * hold them to the roof, all in the panel's own coordinates. The roof is scenery, not part of the panel: its slates (500 by
 * 250 mm, laid at a 200 mm gauge), the rails and the hooks are plain generic sizes.
 *
 * @return {Group}
 */
function roof() {

	const g = new Group(), slates = [], deckTop = - 78, slate = { length: 500, width: 250, thick: 6, gauge: 200 }, run = { x: 960, z: 610 };
	const tilt = Math.atan2( slate.thick, slate.length );
	for ( let k = 0, x = - run.x; x < run.x; k ++, x += slate.gauge ) {

		// each course lies with its tail on the deck and its nose on the course below, and is offset by half a slate
		const offset = k % 2 === 0 ? 0 : slate.width / 2;
		for ( let z = - run.z - offset; z < run.z; z += slate.width ) {

			const z0 = Math.max( - run.z, z + 2 ), z1 = Math.min( run.z, z + slate.width - 2 ), length = Math.min( slate.length, run.x - x + 40 );
			if ( z1 - z0 < 20 ) continue;
			const box = parts.finish( new BoxGeometry( length, slate.thick, z1 - z0 ), 40 );
			box.translate( length / 2, slate.thick / 2, ( z0 + z1 ) / 2 );
			box.applyMatrix4( new Matrix4().makeRotationZ( - tilt ) );
			box.translate( x, deckTop + slate.thick, 0 );
			slates.push( box );

		}

	}

	g.add( inkedMesh( parts.assemble( slates ), { color: '#7E848C', cap: 'none' } ) );
	const deck = parts.finish( new BoxGeometry( 2 * run.x + 80, 22, 2 * run.z ), 40 ).translate( 40, deckTop - 11, 0 );
	g.add( inkedMesh( deck, { color: '#C2A47E', cap: 'none' } ) );
	// two rails of an extruded channel, under the frame at the inner mounting slots, and the hooks that carry them
	const rail = sculpt.polygonShape( [[ - 20, - 34 ], [ 20, - 34 ], [ 20, 0 ], [ 6, 0 ], [ 6, - 4 ], [ 12, - 4 ], [ 12, - 30 ], [ - 12, - 30 ], [ - 12, - 4 ], [ - 6, - 4 ], [ - 6, 0 ], [ - 20, 0 ]] );
	const rails = [], hooks = [];
	for ( const x of [ - CS6K.slot.inner / 2, CS6K.slot.inner / 2 ] ) {

		rails.push( parts.extrude( rail, 2 * HALF_W + 120 ).translate( x, 0, 0 ) );
		for ( const z of [ - 330, 330 ] ) {

			const path = sculpt.filletPath( [[ x - 14, - 34 ], [ x + 26, - 34 ], [ x + 26, deckTop + 9 ], [ x + 90, deckTop + 3 ], [ x + 150, deckTop + 3 ]].map( ( p ) => [ ...p, 0 ] ), 6, 0.3 ).map( ( p ) => [ p[ 0 ], p[ 1 ] ] );
			hooks.push( parts.extrude( sculpt.stripShape( path, 5 ), 30 ).translate( 0, 0, z ) );

		}

	}

	g.add( inkedMesh( parts.assemble( rails ), { color: '#B8BDC3', cap: 'none' } ), inkedMesh( parts.assemble( hooks ), { color: '#9DA3AA', cap: 'none' } ) );
	return g;

}

/**
 * Fades everything under an object made of inked parts, so that it can leave a figure without a jump.
 *
 * @param {Object3D} object
 * @param {number} a - 1 shown, 0 gone.
 */
function fade( object, a ) {

	object.visible = a > 0.01;
	object.traverse( ( o ) => {

		const m = o.material;
		if ( ! m ) return;
		if ( m.uniforms && m.uniforms.opacity ) m.uniforms.opacity.value = a;
		else m.opacity = a;
		m.transparent = a < 1;

	} );

}

/** Readings in a column at the upper left: [ text, colour ] pairs. */
function readings( ctx, rows, size = labelSize( 16 ) ) {

	for ( let i = 0; i < rows.length; i += 2 ) write( ctx, rows[ i ], 12, size * ( 1.1 + 0.75 * i ), rows[ i + 1 ], size, 'left' );

}

/** How the panel is first seen: from in front, above the top end and a little to one side. */
const FRONT = new Quaternion().setFromEuler( new Euler( 0.62, - 0.5, 0.12 ) );

/** The back, as when it is lifted off the roof and turned over in the hand. */
const BACK = new Quaternion().setFromEuler( new Euler( - 2.45, - 0.45, - 0.1 ) );

export const figures = [
	{
		id: 'pv-roof',
		title: 'The panel on a roof',
		text: 'This is the Canadian Solar CS6K-300MS, a panel 1650 by 992 millimetres and 35 deep that weighs 18.2 kilograms, sixty dark cells behind a sheet of glass in a silver aluminium frame, rated by its maker at 300 watts, 32.5 volts and 9.24 amps in sunlight of 1000 watts on every square metre with its cells at 25 °C, and if you lift it off the roof and turn it over you find the junction box with its two cables and their connectors, the eight mounting slots and the maker\'s label on its white back.',
		controls: [ 'segmented' ],
		build( container, viewEl ) {

			const P = palette(), s = stage(), model = new PanelModel(), scenery = roof(), turn = turner( s.control );
			s.control.quaternion.copy( FRONT );
			s.root.add( model.root, scenery );
			const middle = model.centre, keepAll = keeper( s.root, middle ), keepPanel = keeper( model.root, middle );
			const box = CS6K.box, x0 = HALF_L - box.fromTop - box.along, names = columns( [
				[ 'junction box, 3 diodes', model.groups.box, x0 + 20, LEVELS.boxBottom, 40, P.text ],
				[ '(−) cable, 4 mm²', model.groups.box, x0 - 400, LEVELS.rear - 3, CS6K.cable.apart / 2, P.c3 ],
				[ '(+) cable', model.groups.box, x0 - 600, LEVELS.rear - 3, - CS6K.cable.apart / 2, P.c5 ],
				[ 'T4 connectors', model.groups.box, x0 - 1040, LEVELS.rear - 8, 0, P.text ],
				[ 'mounting slot 14 × 9', model.groups.frame, CS6K.slot.outer / 2, 0, - HALF_W + CS6K.slot.from, P.text ],
				[ 'label', model.groups.backsheet, HALF_L - 120, LEVELS.rear, - HALF_W + 106, P.text ],
				[ 'grounding hole Ø5', model.groups.frame, HALF_L - CS6K.ground.from, 0, HALF_W - CS6K.ground.at, P.text ]
			] );
			const rated = reading( '{0} W at 1000 W/m², 25 °C', 0 ), electric = reading( '{0} V × {1} A', 1, 2 );
			const size = '1650 × 992 × 35 mm, 18.2 kg';
			let hand = 0;
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				animated: true,
				control: s.control,
				label: 'A solar panel on a run of slate roof, which can be lifted off and turned over to show its back',
				params: { hand: 0 },
				onParam( f, key, value ) {

					if ( f.playing ) turn.to( value === 1 ? BACK : FRONT );
					else {

						s.control.setQuaternion( value === 1 ? BACK : FRONT );
						hand = value;

					}

				},
				update( f, dt ) {

					turn.step( dt );
					hand += Math.sign( f.params.hand - hand ) * Math.min( Math.abs( f.params.hand - hand ), dt / 0.8 );

				},
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, hand );
					fade( scenery, 1 - smoothstep( 0, 0.6, hand ) );
					s.frame( f, keepAll( f, 0, keepPanel, t ), middle );
					model.update();
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.7, 1, hand ) );
					readings( ctx, [ rated( RATINGS.stc.P ), P.c1, electric( RATINGS.stc.Vmp, RATINGS.stc.Imp ), P.text, size, P.muted ] );
					if ( t > 1 ) hand = 1;

				}
			} );
			fig.model = model;
			fig.segmented( viewEl, 'hand', [ 'On the roof', 'In the hand' ], { label: 'Where the panel is' } );
			return fig;

		}
	},
	{
		id: 'pv-layers',
		title: 'Taking it apart',
		text: 'Slide the panel apart and it comes away in the layers it was built from, the aluminium frame, the 3.2 millimetre sheet of toughened glass, a sheet of clear encapsulant that melts in the press and glues everything together, the sixty cells joined by thin copper ribbons, a second sheet of encapsulant, the white polymer backsheet and the junction box glued on behind, and since the maker prints only the glass and the frame, the thicknesses in millimetres marked with a star are assumed, the usual values for panels of this kind.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage(), model = new PanelModel( { glass: 0.22, eva: 0.2 } ), G = model.groups;
			s.control.quaternion.set( 0.33, - 0.45, - 0.12, 0.82 ).normalize();
			s.root.add( model.root );
			const middle = model.centre, keep = keeper( model.root, middle );
			model.explode( 1 );
			const apart = keeper( model.root, middle );
			model.explode( 0 );
			const e = CS6K.frame.inset, x = - HALF_L + 60, z = HALF_W - e;
			const names = columns( [
				[ 'frame, 35 deep', G.frame, - HALF_L, CS6K.depth, 120, P.text ],
				[ 'glass 3.2', G.glass, HALF_L - e, LEVELS.glassTop, - 260, P.c3 ],
				[ 'encapsulant 0.45*', G.frontEva, x, LEVELS.glassBottom, z, P.text ],
				[ 'cells 0.18*, ribbons 0.2*', G.cells, STRING[ 9 ].x, LEVELS.cellTop, STRING[ 9 ].z + 60, P.c1 ],
				[ 'encapsulant 0.45*', G.backEva, HALF_L - e, LEVELS.cellBottom, - 300, P.text ],
				[ 'backsheet 0.3*', G.backsheet, x, LEVELS.evaBottom, z, P.text ],
				[ 'junction box 20 deep*', G.box, HALF_L - CS6K.box.fromTop - CS6K.box.along, LEVELS.boxBottom, - 60, P.text ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 1.25 ),
				control: s.control,
				label: 'The panel taken apart into its frame, glass, encapsulant, cells, encapsulant, backsheet and junction box, each layer named',
				params: { t: 0.8 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t );
					model.explode( t );
					s.frame( f, keep( f, 0, apart, t ), middle );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.3, 0.65, f.params.t ) );

				}
			} );
			fig.model = model;
			fig.slider( sliderEl, 't', { label: 'How far the panel is taken apart', color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'pv-string',
		title: 'Sixty cells in one string',
		text: 'Seen from behind with the backsheet peeled away, the sixty cells are joined front to back in a single string that runs down one column and up the next, so that their half volts add up, cell by cell, to 32.5 volts at the panel\'s best working point while the same 9.24 amps flows through every one of them, and the string is split into <span class="naz-c0">three</span> <span class="naz-c2">blocks</span> of <span class="naz-c4">twenty</span>, each with a diode across it in the junction box that stays idle in full sun.',
		controls: [ 'slider' ],
		build( container, countEl ) {

			const P = palette(), s = stage(), model = new PanelModel();
			s.control.quaternion.setFromEuler( new Euler( - 2.62, - 0.3, - 0.12 ) );
			s.root.add( model.root );
			model.show( { glass: false, frontEva: false, backEva: false, backsheet: false, lid: false } );
			const middle = model.centre, keep = keeper( model.root, middle ), route = model.path(), n = route.points.length;
			const screen = route.points.map( () => ( { x: 0, y: 0, z: 0, visible: false } ) ), lengths = new Float32Array( n );
			const colors = [ P.c0, P.c2, P.c4 ], names = columns( BLOCKS.map( ( b, d ) => [ `diode ${ d + 1 }, cells ${ b.cells[ 0 ] + 1 } to ${ b.cells[ 1 ] + 1 }`, model.groups.box, model.diodes[ d ].x, model.diodes[ d ].y, model.diodes[ d ].z, colors[ d ] ] ).concat( [
				[ '(−) end', model.groups.box, model.connectors[ 0 ].x, model.connectors[ 0 ].y, model.connectors[ 0 ].z, P.text ],
				[ '(+) end', model.groups.box, model.connectors[ 1 ].x, model.connectors[ 1 ].y, model.connectors[ 1 ].z, P.text ]
			] ) );
			const count = reading( '{0} cells in series', 0 ), working = reading( '{0} V at 9.24 A', 1 ), open = reading( 'open circuit {0} V', 1 );
			const perCell = RATINGS.stc.Vmp / 60, perOpen = RATINGS.stc.Voc / 60;
			let flow = 0;
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				animated: true,
				control: s.control,
				label: 'The back of the panel with its sixty cells lit one after another along the series string, and the three bypass diodes in the junction box',
				params: { n: 60 },
				update( f, dt ) {

					flow = ( flow + dt * 260 ) % 1e6;

				},
				draw( f, ctx ) {

					const k = f.params.n;
					for ( let i = 0; i < 60; i ++ ) model.paint( i, colors[ STRING[ i ].block ], 0.85 * smoothstep( i, i + 1, k ) );
					s.frame( f, keep( f ), middle );
					model.update();
					f.renderScene( s.scene, s.camera );
					// the current's path, as far as the cells counted, with marks moving along it
					let total = 0;
					for ( let i = 0; i < n; i ++ ) {

						const p = route.points[ i ];
						place( f, model.root, s.camera, p.x, p.y, p.z, screen[ i ] );
						lengths[ i ] = total;
						if ( i + 1 < n ) {

							const q = route.points[ i + 1 ];
							total += Math.hypot( q.x - p.x, q.y - p.y, q.z - p.z );

						}

					}

					const whole = Math.floor( k ), reach = whole >= 60 ? n - 1 : whole > 0 ? route.cells[ whole - 1 ] : 0;
					ctx.save();
					ctx.lineJoin = ctx.lineCap = 'round';
					ctx.strokeStyle = withAlpha( P.c1, 0.85 );
					ctx.lineWidth = 2.2;
					ctx.beginPath();
					for ( let i = 0; i <= reach; i ++ ) i === 0 ? ctx.moveTo( screen[ i ].x, screen[ i ].y ) : ctx.lineTo( screen[ i ].x, screen[ i ].y );
					ctx.stroke();
					ctx.restore();
					const spacing = 120, end = lengths[ reach ];
					for ( let d = flow % spacing, j = 0; d < end; d += spacing ) {

						while ( j + 1 < n && lengths[ j + 1 ] < d ) j ++;
						const a = screen[ j ], b = screen[ Math.min( j + 1, n - 1 ) ], span = lengths[ Math.min( j + 1, n - 1 ) ] - lengths[ j ] || 1, u = ( d - lengths[ j ] ) / span;
						circle( ctx, a.x + ( b.x - a.x ) * u, a.y + ( b.y - a.y ) * u, 2.6, P.c1 );

					}

					// each diode is drawn across the two rails it joins
					for ( let d = 0; d < 3; d ++ ) {

						const path = route.diodes[ d ];
						place( f, model.root, s.camera, path[ 0 ].x, path[ 0 ].y, path[ 0 ].z, _a );
						place( f, model.root, s.camera, path[ 3 ].x, path[ 3 ].y, path[ 3 ].z, _b );
						line( ctx, _a.x, _a.y, _b.x, _b.y, withAlpha( colors[ d ], 0.9 ), 2 );

					}

					names( f, ctx, s.camera, 1 );
					readings( ctx, [ count( Math.floor( k ) ), P.c1, working( Math.floor( k ) * perCell ), P.text, open( Math.floor( k ) * perOpen ), P.muted ] );

				}
			} );
			fig.model = model;
			fig.slider( countEl, 'n', { label: 'Cells counted along the string', map: ( t ) => t * 60, unmap: ( x ) => x / 60, format: ( t ) => `${ Math.floor( t * 60 ) } cells`, color: P.c1 } );
			return fig;

		}
	},
	{
		id: 'pv-sun',
		title: 'The whole panel in sunlight',
		text: 'Here is the whole panel back on its roof in the sun, and as you turn the light up from dusk to the full 1000 watts on every square metre the current it gives at its best working point rises almost in proportion while the voltage hardly moves, so that the power climbs to its rated 300 watts, all of it worked out live from one model of a single cell copied sixty times and fitted to the maker\'s own curves, with the cells held at 25 °C.',
		controls: [ 'slider' ],
		build( container, lightEl ) {

			const P = palette(), s = stage(), model = new PanelModel(), scenery = roof();
			s.control.quaternion.copy( FRONT );
			s.root.add( model.root, scenery );
			const middle = model.centre, keep = keeper( s.root, middle );
			const best = {}, c = {}, curve = new Float32Array( 48 );
			const watts = reading( '{0} W', 0 ), volts = reading( '{0} V', 1 ), amps = reading( '{0} A', 2 ), light = reading( '{0} W/m²', 0 ), share = reading( 'efficiency {0} %', 1 );
			const targets = [];
			for ( let i = 0; i < 6; i ++ ) for ( let j = 0; j < 3; j ++ ) targets.push( new Vector3( ( i - 2.5 ) * 260, LEVELS.glassTop, ( j - 1 ) * 300 ) );
			const at = targets.map( () => ( { x: 0, y: 0, z: 0, visible: false } ) );
			let shown = - 1, time = 0;
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				animated: true,
				control: s.control,
				label: 'A solar panel on a roof in sunlight of adjustable strength, with its power, voltage and current at the maximum power point',
				params: { G: 800 },
				update( f, dt ) {

					time += dt;

				},
				draw( f, ctx ) {

					const G = f.params.G;
					if ( G !== shown ) {

						shown = G;
						panel( G, 25, best );
						conditions( Math.max( G, 1 ), 25, undefined, 1, c );
						for ( let i = 0; i < curve.length; i ++ ) curve[ i ] = Math.max( 0, current( 42 * i / ( curve.length - 1 ), c ) );

					}

					s.frame( f, keep( f ), middle );
					model.update();
					f.renderScene( s.scene, s.camera );
					// sunlight: rays falling on the glass from the upper left, as many and as bright as the light is strong
					const strength = G / 1000, size = labelSize( 16 ), dx = - 0.42 * f.height, dy = - 0.62 * f.height;
					ctx.save();
					ctx.lineCap = 'round';
					for ( let i = 0; i < targets.length; i ++ ) {

						if ( ( i * 7 ) % targets.length >= Math.ceil( strength * targets.length ) ) continue;
						const p = targets[ i ];
						place( f, model.root, s.camera, p.x, p.y, p.z, at[ i ] );
						const x1 = at[ i ].x, y1 = at[ i ].y, x0 = x1 + dx * 0.24, y0 = y1 + dy * 0.24;
						line( ctx, x0, y0, x1, y1, withAlpha( P.c0, 0.25 + 0.5 * strength ), 1.6 );
						const u = ( time * 0.9 + i * 0.37 ) % 1;
						circle( ctx, x0 + ( x1 - x0 ) * u, y0 + ( y1 - y0 ) * u, 2.6, withAlpha( P.c0, 0.9 ) );

					}

					ctx.restore();
					readings( ctx, [ light( G ), P.c0, watts( best.P ), P.c1, volts( best.V ), P.c3, amps( best.I ), P.c5, share( best.efficiency * 100 ), P.muted ], size );
					// the current against the voltage, with the best working point on it
					const w = Math.min( 190, f.width * 0.3 ), h = w * 0.6, x = f.width - w - 12, y = f.height - h - size * 1.6, small = labelSize( 13 );
					ctx.fillStyle = withAlpha( P.paper, 0.85 );
					ctx.beginPath();
					ctx.roundRect( x - small * 3.2, y - small * 1.8, w + small * 3.2 + 8, h + small * 3.4, 6 );
					ctx.fill();
					line( ctx, x, y + h, x + w, y + h, withAlpha( P.ink, 0.45 ), 1 );
					line( ctx, x, y, x, y + h, withAlpha( P.ink, 0.45 ), 1 );
					ctx.save();
					ctx.strokeStyle = P.c5;
					ctx.lineWidth = 2;
					ctx.beginPath();
					for ( let i = 0; i < curve.length; i ++ ) {

						const px = x + w * i / ( curve.length - 1 ), py = y + h - h * curve[ i ] / 10.5;
						i === 0 ? ctx.moveTo( px, py ) : ctx.lineTo( px, py );

					}

					ctx.stroke();
					ctx.restore();
					if ( best.P > 0.5 ) {

						const px = x + w * best.V / 42, py = y + h - h * best.I / 10.5;
						line( ctx, px, py, px, y + h, withAlpha( P.c3, 0.5 ), 1, [ 3, 3 ] );
						line( ctx, x, py, px, py, withAlpha( P.c5, 0.5 ), 1, [ 3, 3 ] );
						circle( ctx, px, py, 4, P.c1 );

					}

					write( ctx, '40 V', x + w * 40 / 42, y + h + small, P.muted, small, 'center' );
					write( ctx, '10 A', x - 4, y + h - h * 10 / 10.5, P.muted, small, 'right' );
					write( ctx, 'volts', x + w * 0.5, y + h + small, P.muted, small, 'center' );
					write( ctx, 'amps', x + 4, y - small * 0.6, P.muted, small, 'left' );

				}
			} );
			fig.model = model;
			fig.slider( lightEl, 'G', { label: 'Sunlight on the panel', map: ( t ) => t * 1000, unmap: ( g ) => g / 1000, format: ( t ) => `${ Math.round( t * 1000 ) } W/m²`, color: P.c0 } );
			return fig;

		}
	}
];

const _a = { x: 0, y: 0, z: 0, visible: false }, _b = { x: 0, y: 0, z: 0, visible: false };
