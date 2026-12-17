// Inside the battery: the E95 cell cut open, the two reactions that drive charge round the torch, and the resistance
// inside the cell that makes its voltage sag under load.
import { Vector3 } from 'naz.js';
import { Figure, Section, circle, circuit as draw2d, faded, hash, labelSize, line, palette, place, reading, smoothstep, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { stage } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { CELL, cellModel, reacted, emf, resistance } from './battery.js';

const TAU = Math.PI * 2;
const SEPARATOR_INK = '#9C7C10'; // the separator's yellow, darkened so that its name reads on the paper
const { wire, charge, resistor, lamp } = draw2d;

// --- small drawing helpers ------------------------------------------------------------

/**
 * The frame of a plot: a box with ticks and numbers along the bottom and the left, and the names of its axes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {Array<number>} xs - Values along the bottom that get a tick and a number.
 * @param {Array<number>} ys - Values up the side.
 * @param {Array<number>} range - [ x0, x1, y0, y1 ].
 * @param {Array<string>} xText - The numbers written under the ticks.
 * @param {Array<string>} yText
 * @param {string} xName
 * @param {string} yName
 */
function axes( ctx, box, xs, ys, range, xText, yText, xName, yName ) {

	const P = palette(), size = labelSize( 13 ), grid = faded( P.ink, 0.1 ), ink = faded( P.ink, 0.45 );
	for ( let i = 0; i < xs.length; i ++ ) {

		const x = box.x + box.w * ( xs[ i ] - range[ 0 ] ) / ( range[ 1 ] - range[ 0 ] );
		line( ctx, x, box.y, x, box.y + box.h, grid, 1 );
		write( ctx, xText[ i ], x, box.y + box.h + size * 0.9, P.muted, size );

	}

	for ( let i = 0; i < ys.length; i ++ ) {

		const y = box.y + box.h - box.h * ( ys[ i ] - range[ 2 ] ) / ( range[ 3 ] - range[ 2 ] );
		line( ctx, box.x, y, box.x + box.w, y, grid, 1 );
		write( ctx, yText[ i ], box.x - 5, y, P.muted, size, 'right' );

	}

	line( ctx, box.x, box.y + box.h, box.x + box.w, box.y + box.h, ink, 1.2 );
	line( ctx, box.x, box.y, box.x, box.y + box.h, ink, 1.2 );
	write( ctx, xName, box.x + box.w, box.y + box.h + size * 2.2, P.text, size, 'right' );
	write( ctx, yName, box.x, box.y - size * 0.9, P.text, size, 'left' );

}

/**
 * A cell's symbol, a long plate for its positive side and a short one for its negative, standing on a vertical wire.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y - Middle between the plates.
 * @param {number} size - Half the width of the long plate, px.
 * @param {string} color
 */
function cellSymbol( ctx, x, y, size, color ) {

	const g = size * 0.32;
	line( ctx, x - size, y - g, x + size, y - g, color, 3 );
	line( ctx, x - size * 0.5, y + g, x + size * 0.5, y + g, color, 5 );

}

/**
 * Text turned to read upwards, for the name of a narrow band.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} size
 */
function upright( ctx, text, x, y, color, size ) {

	ctx.save();
	ctx.translate( x, y );
	ctx.rotate( - Math.PI / 2 );
	write( ctx, text, 0, 0, color, size );
	ctx.restore();

}

// --- the cell cut open -------------------------------------------------------------------

/**
 * The cell on a stage of its own, its middle on the origin, with a section that opens it lengthwise.
 *
 * @param {Array<number>} euler
 * @param {boolean} [drag=true]
 * @return {{s: Object, cell: Object, section: Section}}
 */
function cutCell( euler, drag = true ) {

	const s = stage( { euler, drag } ), cell = cellModel(), section = new Section( s.root, { normal: new Vector3( 0, 0, - 1 ), constant: 0 } );
	cell.root.position.y = - CELL.height / 2;
	s.root.add( cell.root );
	cell.cut( section );
	return { s, cell, section };

}

// --- the reactions, as a drawing of the layers either side of the separator ----------------

const GRAINS = 30, FLAKES = 16, ZINC = 22, SLOTS = 64, STOPS = 7;
const ELECTRON = 0, ION = 1;

/** Places of the grains and particles in the drawing, as fractions of its width and height, fixed once. */
function layers() {

	const grains = new Float32Array( GRAINS * 3 ), flakes = new Float32Array( FLAKES * 3 ), zinc = new Float32Array( ZINC * 3 );
	// rows of manganese dioxide grains pressed into the ring, with graphite flakes between them
	for ( let i = 0; i < GRAINS; i ++ ) {

		const row = Math.floor( i / 5 ), col = i % 5;
		grains[ i * 3 ] = 0.1 + col * 0.068 + ( row % 2 ) * 0.03 + ( hash( i * 3.1 ) - 0.5 ) * 0.022;
		grains[ i * 3 + 1 ] = 0.08 + row * 0.165 + ( hash( i * 7.7 ) - 0.5 ) * 0.05;
		grains[ i * 3 + 2 ] = 0.024 + 0.008 * hash( i * 1.9 );

	}

	for ( let i = 0; i < FLAKES; i ++ ) {

		flakes[ i * 3 ] = 0.11 + hash( i * 5.3 + 1 ) * 0.3;
		flakes[ i * 3 + 1 ] = 0.05 + hash( i * 2.9 + 4 ) * 0.9;
		flakes[ i * 3 + 2 ] = hash( i * 4.1 ) * Math.PI;

	}

	for ( let i = 0; i < ZINC; i ++ ) {

		const row = Math.floor( i / 4 ), col = i % 4;
		zinc[ i * 3 ] = 0.56 + col * 0.088 + ( row % 2 ) * 0.035 + ( hash( i * 6.3 + 2 ) - 0.5 ) * 0.03;
		zinc[ i * 3 + 1 ] = 0.08 + row * 0.165 + ( hash( i * 3.7 + 5 ) - 0.5 ) * 0.06;
		zinc[ i * 3 + 2 ] = 0.026 + 0.01 * hash( i * 8.1 );

	}

	return { grains, flakes, zinc };

}

// where the layers lie across the drawing, as fractions of its width
const CAN = [ 0, 0.06 ], CATHODE = [ 0.06, 0.44 ], SEPARATOR = [ 0.44, 0.5 ], ANODE = [ 0.5, 0.92 ], COLLECTOR = [ 0.92, 1 ];
const LOOP = - 0.24; // the height of the wire above the drawing that stands for the rest of the torch

/**
 * Electrons and hydroxide ions moving through the drawing along paths of a few straight pieces, in fixed arrays.
 */
class Carriers {

	constructor() {

		this.kind = new Uint8Array( SLOTS );
		this.alive = new Uint8Array( SLOTS );
		this.stops = new Float32Array( SLOTS * STOPS * 2 );
		this.count = new Uint8Array( SLOTS );
		this.length = new Float32Array( SLOTS );
		this.travelled = new Float32Array( SLOTS );
		this.speed = new Float32Array( SLOTS );
		this.target = new Int16Array( SLOTS );
		this.flash = new Float32Array( GRAINS + ZINC ); // how brightly each grain or particle shows that it has just reacted

	}

	/** Takes a free slot and starts a path at ( u, v ); returns the slot, or -1 when every slot is busy. */
	start( kind, u, v, speed, target ) {

		for ( let i = 0; i < SLOTS; i ++ ) {

			if ( this.alive[ i ] ) continue;
			this.alive[ i ] = 1;
			this.kind[ i ] = kind;
			this.count[ i ] = 0;
			this.length[ i ] = this.travelled[ i ] = 0;
			this.speed[ i ] = speed;
			this.target[ i ] = target;
			this.to( i, u, v );
			return i;

		}

		return - 1;

	}

	/** Adds a corner to a path. */
	to( i, u, v ) {

		const n = this.count[ i ], o = ( i * STOPS + n ) * 2, s = this.stops;
		if ( n >= STOPS ) return;
		s[ o ] = u;
		s[ o + 1 ] = v;
		if ( n > 0 ) this.length[ i ] += Math.hypot( u - s[ o - 2 ], v - s[ o - 1 ] );
		this.count[ i ] = n + 1;

	}

	/** Where a carrier is now, into `out` as [ u, v ]. */
	at( i, out ) {

		const s = this.stops, base = i * STOPS * 2;
		let left = this.travelled[ i ];
		for ( let k = 1; k < this.count[ i ]; k ++ ) {

			const o = base + k * 2, l = Math.hypot( s[ o ] - s[ o - 2 ], s[ o + 1 ] - s[ o - 1 ] );
			if ( left <= l || k === this.count[ i ] - 1 ) {

				const t = l > 0 ? Math.min( 1, left / l ) : 1;
				out[ 0 ] = s[ o - 2 ] + ( s[ o ] - s[ o - 2 ] ) * t;
				out[ 1 ] = s[ o - 1 ] + ( s[ o + 1 ] - s[ o - 1 ] ) * t;
				return out;

			}

			left -= l;

		}

		out[ 0 ] = s[ base ];
		out[ 1 ] = s[ base + 1 ];
		return out;

	}

}

// --- figures -------------------------------------------------------------------------------

const STATES = [ 0.5, 5, 11 ]; // A h drawn: fresh, half used and nearly flat, where the lighting curves give E and r

export const figures = [
	{
		id: 'cell-cut',
		title: 'The cell cut open',
		text: 'Each of the torch’s two cells is a steel can packed with a thick ring of <span class="naz-c3">manganese dioxide mixed with graphite</span> pressed against its wall, a thin <span class="naz-c0">separator</span>, a core of <span class="naz-c2">zinc powder in a jelly of potash lye</span> and a <span class="naz-c1">brass collector</span> down the middle that is welded to the negative cover, with a nylon seal closing the open end, and while the outside follows the maker’s drawing, the thickness of every layer inside is worked out from the volumes of a D cell and is only an estimate.',
		controls: [ 'slider' ],
		build( container, cutEl ) {

			const P = palette(), { s, cell, section } = cutCell( [ 0.32, - 0.62, 0 ] ), keep = keeper( cell.root );
			const y = ( v ) => v - CELL.height / 2;
			const names = columns( [
				[ 'positive cover', s.root, 2.5, y( 60.35 ), 0 ],
				[ 'steel can', s.root, 16.4, y( 52 ), 0 ],
				[ window.innerWidth < 600 ? 'MnO₂ and graphite' : 'manganese dioxide and graphite', s.root, 14, y( 44 ), 0, P.c3 ],
				[ 'separator', s.root, 11.5, y( 30 ), 0, SEPARATOR_INK ],
				[ 'zinc gel', s.root, - 7, y( 38 ), 0, P.c2 ],
				[ 'brass collector', s.root, 0, y( 24 ), 0, P.c1 ],
				[ 'gas space', s.root, - 6, y( 10.4 ), 0 ],
				[ 'nylon seal', s.root, - 9, y( 7.9 ), 0 ],
				[ 'negative cover', s.root, - 5, y( 0.15 ), 0 ],
				[ 'label', s.root, - 16.58, y( 20 ), 0 ]
			], 0.5 );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'An alkaline D cell cut open along its axis, showing its can, cathode ring, separator, zinc gel, collector and seal',
				params: { cut: 1 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.cut );
					section.local.constant = ( CELL.radius + 0.5 ) * ( 1 - t );
					s.frame( f, keep( f ) * ( f.width < 500 ? 1.75 : 1.35 ) );
					section.update();
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera, smoothstep( 0.75, 1, f.params.cut ) );

				}
			} );
			fig.slider( cutEl, 'cut', { label: 'How far the cell is cut open', color: P.c3, format: ( v ) => v < 0.02 ? 'whole' : v > 0.98 ? 'cut in half' : 'cutting' } );
			return fig;

		}
	},
	{
		id: 'cell-reaction',
		title: 'Zinc gives, manganese dioxide takes',
		text: 'Close up at the separator, which is drawn far wider than it is, each <span class="naz-c2">zinc</span> atom that meets two <span class="naz-c4">hydroxide ions</span> turns into zinc oxide and water and leaves two <span class="naz-c0">electrons</span> behind, which cannot cross the separator and must leave by the collector, run round the torch through the lamp and come back through the steel can, where each unit of <span class="naz-c3">manganese dioxide</span> takes one of them together with some water and gives a hydroxide ion back, so that the slider can count, by Faraday’s law, the grams of each that have reacted for any charge the cell has delivered.',
		controls: [ 'slider' ],
		build( container, chargeEl ) {

			const P = palette(), { s, cell, section } = cutCell( [ 0.12, - 0.3, 0 ], false ), { grains, flakes, zinc } = layers(), go = new Carriers();
			const pane = { width: 0, height: 0, left: 0, top: 0 }, box = { x: 0, y: 0, w: 0, h: 0 }, p = [ 0, 0 ], spot = { x: 0, y: 0, z: 0, visible: false }, corner = { x: 0, y: 0, z: 0, visible: false };
			const used = {}, ahText = reading( '{0} A h drawn, which is {1} coulombs', 1, 0 ), zincText = reading( '{0} g of zinc', 1 ), manganeseText = reading( '{0} g of manganese dioxide', 1 ), waterText = reading( '{0} g of water', 1 );
			const brown = '#8A6A4E', oxide = '#ECE8DE', zincTone = P.c2, gel = faded( P.c2, 0.16 ), wash = faded( P.c3, 0.08 );
			const tonesGrain = [], tonesShell = [];
			for ( let i = 0; i < 2; i ++ ) tonesGrain.push( i ? brown : P.c3 );
			for ( let i = 0; i < 2; i ++ ) tonesShell.push( i ? oxide : zincTone );
			let clock = 0, next = 0, wide = true;
			const size = () => labelSize( wide ? 15 : 13 );

			/** Sends two electrons from a zinc particle out through the collector and round to two grains of manganese dioxide. */
			function release( k ) {

				const u = zinc[ k * 3 ], v = zinc[ k * 3 + 1 ];
				go.flash[ GRAINS + k ] = 1;
				for ( let e = 0; e < 2; e ++ ) {

					const g = Math.floor( hash( clock * 13.1 + e * 7.3 + k ) * GRAINS ), i = go.start( ELECTRON, u, v, 0.55, g );
					if ( i < 0 ) return;
					const lane = 0.955 + e * 0.02;
					go.to( i, lane, v - 0.02 * e );
					go.to( i, lane, LOOP + 0.02 * e );
					go.to( i, 0.03 - 0.008 * e, LOOP + 0.02 * e );
					go.to( i, 0.03 - 0.008 * e, grains[ g * 3 + 1 ] );
					go.to( i, grains[ g * 3 ], grains[ g * 3 + 1 ] );

				}

			}

			/** A grain that has taken an electron gives a hydroxide ion back, which drifts through the separator to the zinc. */
			function arrive( g ) {

				go.flash[ g ] = 1;
				const z = Math.floor( hash( clock * 5.7 + g ) * ZINC ), u = grains[ g * 3 ], v = grains[ g * 3 + 1 ], i = go.start( ION, u, v, 0.13, z );
				if ( i < 0 ) return;
				const cross = 0.2 + 0.6 * hash( g * 2.3 + clock );
				go.to( i, SEPARATOR[ 0 ], v + ( cross - v ) * 0.5 );
				go.to( i, SEPARATOR[ 1 ], cross );
				go.to( i, zinc[ z * 3 ], zinc[ z * 3 + 1 ] );

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.7 : 1.4,
				animated: true,
				fixedStep: 1 / 60,
				label: 'The layers either side of a cell’s separator, with electrons leaving the zinc through the collector and hydroxide ions crossing to it',
				params: { ah: 4 },
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					clock += h;
					if ( clock >= next ) {

						next = clock + 0.7;
						release( Math.floor( hash( clock * 3.3 ) * ZINC ) );

					}

					for ( let i = 0; i < go.flash.length; i ++ ) go.flash[ i ] = Math.max( 0, go.flash[ i ] - h * 1.6 );
					for ( let i = 0; i < SLOTS; i ++ ) {

						if ( ! go.alive[ i ] ) continue;
						go.travelled[ i ] += go.speed[ i ] * h;
						if ( go.travelled[ i ] < go.length[ i ] ) continue;
						go.alive[ i ] = 0;
						if ( go.kind[ i ] === ELECTRON ) arrive( go.target[ i ] );
						else go.flash[ GRAINS + go.target[ i ] ] = Math.max( go.flash[ GRAINS + go.target[ i ] ], 0.5 );

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = size(), used01 = f.params.ah / 17.5;
					// where the small cut cell goes and where the close-up goes
					if ( wide ) {

						pane.left = 0;
						pane.top = H * 0.02;
						pane.width = W * 0.25;
						pane.height = H * 0.66;
						box.x = W * 0.33;
						box.y = H * 0.17;
						box.w = W * 0.64;
						box.h = H * 0.5;

					} else {

						pane.left = W * 0.02;
						pane.top = H * 0.01;
						pane.width = W * 0.3;
						pane.height = H * 0.27;
						box.x = W * 0.04;
						box.y = H * 0.37;
						box.w = W * 0.92;
						box.h = H * 0.34;

					}

					cell.use( used01 );
					s.frame( pane, Math.max( CELL.height * 0.56, 21 * pane.height / pane.width ), null );
					section.update();
					f.renderScene( s.scene, s.camera, pane.left, pane.top, pane.width, pane.height );

					// the part of the cell that the close-up shows, at the separator halfway up
					place( pane, s.root, s.camera, 9.2, 3, 0, spot );
					place( pane, s.root, s.camera, 13.8, - 3, 0, corner );
					ctx.strokeStyle = P.ink;
					ctx.lineWidth = 1.4;
					ctx.strokeRect( spot.x, spot.y, corner.x - spot.x, corner.y - spot.y );
					line( ctx, corner.x, spot.y, box.x, box.y, faded( P.ink, 0.35 ), 1 );
					line( ctx, corner.x, corner.y, box.x, box.y + box.h, faded( P.ink, 0.35 ), 1 );

					const X = ( u ) => box.x + box.w * u, Y = ( v ) => box.y + box.h * v, unit = Math.min( box.w, box.h * 1.6 );
					ctx.save();
					ctx.beginPath();
					ctx.rect( box.x, box.y, box.w, box.h );
					ctx.clip();
					ctx.fillStyle = '#C9CDD2';
					ctx.fillRect( X( CAN[ 0 ] ), box.y, X( CAN[ 1 ] ) - X( CAN[ 0 ] ), box.h );
					ctx.fillStyle = wash;
					ctx.fillRect( X( CATHODE[ 0 ] ), box.y, X( CATHODE[ 1 ] ) - X( CATHODE[ 0 ] ), box.h );
					ctx.fillStyle = gel;
					ctx.fillRect( X( ANODE[ 0 ] ), box.y, X( ANODE[ 1 ] ) - X( ANODE[ 0 ] ), box.h );
					ctx.fillStyle = faded( P.c0, 0.55 );
					ctx.fillRect( X( SEPARATOR[ 0 ] ), box.y, X( SEPARATOR[ 1 ] ) - X( SEPARATOR[ 0 ] ), box.h );
					// the separator's fibres
					ctx.strokeStyle = faded( SEPARATOR_INK, 0.45 );
					ctx.lineWidth = 1;
					for ( let i = 0; i < 18; i ++ ) {

						const v = i / 17, a = X( SEPARATOR[ 0 ] ), b = X( SEPARATOR[ 1 ] );
						ctx.beginPath();
						ctx.moveTo( a, Y( v ) );
						ctx.quadraticCurveTo( ( a + b ) / 2, Y( v + 0.05 * ( hash( i ) - 0.5 ) ) + 6, b, Y( v + 0.03 ) );
						ctx.stroke();

					}

					ctx.fillStyle = P.c1;
					ctx.fillRect( X( COLLECTOR[ 0 ] ), box.y, X( COLLECTOR[ 1 ] ) - X( COLLECTOR[ 0 ] ), box.h );
					ctx.restore();
					ctx.strokeStyle = faded( P.ink, 0.6 );
					ctx.lineWidth = 1.2;
					ctx.strokeRect( box.x, box.y, box.w, box.h );

					// graphite flakes between the grains carry the electrons through the ring
					ctx.lineCap = 'round';
					for ( let i = 0; i < FLAKES; i ++ ) {

						const x = X( flakes[ i * 3 ] ), y = Y( flakes[ i * 3 + 1 ] ), a = flakes[ i * 3 + 2 ], l = unit * 0.035;
						line( ctx, x - Math.cos( a ) * l, y - Math.sin( a ) * l, x + Math.cos( a ) * l, y + Math.sin( a ) * l, '#3A3A3A', 3 );

					}

					// grains of manganese dioxide: the ones that have taken electrons have turned to brown oxyhydroxide
					for ( let i = 0; i < GRAINS; i ++ ) {

						const x = X( grains[ i * 3 ] ), y = Y( grains[ i * 3 + 1 ] ), r = unit * grains[ i * 3 + 2 ], done = hash( i * 9.7 + 0.3 ) < used01 ? 1 : 0;
						ctx.beginPath();
						for ( let k = 0; k < 7; k ++ ) {

							const a = k / 7 * TAU + i, rr = r * ( 0.82 + 0.3 * hash( i * 11 + k ) );
							k === 0 ? ctx.moveTo( x + rr * Math.cos( a ), y + rr * Math.sin( a ) ) : ctx.lineTo( x + rr * Math.cos( a ), y + rr * Math.sin( a ) );

						}

						ctx.closePath();
						ctx.fillStyle = tonesGrain[ done ];
						ctx.fill();
						ctx.lineWidth = 1;
						ctx.strokeStyle = faded( P.ink, 0.5 );
						ctx.stroke();
						if ( go.flash[ i ] > 0 ) circle( ctx, x, y, r * ( 1.2 + 0.6 * ( 1 - go.flash[ i ] ) ), null, faded( P.c0, 0.8 ), 2 * go.flash[ i ] );

					}

					// zinc particles in the gel: zinc oxide grows over them as they give up electrons
					for ( let i = 0; i < ZINC; i ++ ) {

						const x = X( zinc[ i * 3 ] ), y = Y( zinc[ i * 3 + 1 ] ), r = unit * zinc[ i * 3 + 2 ], left = Math.sqrt( Math.max( 0, 1 - used01 * ( 0.75 + 0.5 * hash( i * 4.4 ) ) ) );
						circle( ctx, x, y, r, tonesShell[ 1 ], faded( P.ink, 0.4 ), 1 );
						if ( left > 0.05 ) circle( ctx, x, y, r * left, tonesShell[ 0 ], faded( P.ink, 0.5 ), 1 );
						const glow = go.flash[ GRAINS + i ];
						if ( glow > 0 ) circle( ctx, x, y, r * ( 1.25 + 0.7 * ( 1 - glow ) ), null, faded( P.c0, 0.8 ), 2.2 * glow );

					}

					// the wire round the torch, from the collector over the top to the can, with the lamp on it
					const top = Y( LOOP ), lampGlow = 0.85;
					ctx.lineJoin = 'round';
					ctx.beginPath();
					ctx.moveTo( X( 0.965 ), box.y );
					ctx.lineTo( X( 0.965 ), top );
					ctx.lineTo( X( 0.025 ), top );
					ctx.lineTo( X( 0.025 ), box.y );
					ctx.strokeStyle = P.ink;
					ctx.lineWidth = 2.2;
					ctx.stroke();
					lamp( ctx, X( 0.5 ), top, fs * 0.55, lampGlow, P.c0 );
					write( ctx, 'round the torch and through its lamp', X( 0.5 ), top + fs * 1.45, P.text, fs );

					// the carriers
					for ( let i = 0; i < SLOTS; i ++ ) {

						if ( ! go.alive[ i ] ) continue;
						go.at( i, p );
						const x = X( p[ 0 ] ), y = Y( p[ 1 ] );
						if ( go.kind[ i ] === ELECTRON ) circle( ctx, x, y, 3.4, P.c0, '#7A5E00', 1.1 );
						else circle( ctx, x, y, 3.2, P.c4, '#7A3456', 1.1 );

					}

					// the names of the layers: the wide ones along the bottom of their bands, the narrow ones standing up in theirs
					const foot = box.y + box.h - fs * 0.85;
					write( ctx, wide ? 'manganese dioxide and graphite' : 'MnO₂ and graphite', X( 0.25 ), foot, P.c3, fs );
					write( ctx, 'zinc gel', X( 0.71 ), foot, P.c2, fs );
					upright( ctx, 'separator', X( 0.47 ), box.y + box.h * 0.5, SEPARATOR_INK, fs );
					upright( ctx, 'steel can', X( 0.03 ), box.y + box.h * 0.5, P.text, fs );
					upright( ctx, 'brass collector', X( 0.96 ), box.y + box.h * 0.5, P.ink, fs );
					const eq = box.y + box.h + fs * 2.1;
					write( ctx, 'at the manganese dioxide   2 MnO₂ + 2 H₂O + 2 e⁻ → 2 MnOOH + 2 OH⁻', W / 2, eq, P.c3, fs );
					write( ctx, 'at the zinc   Zn + 2 OH⁻ → ZnO + H₂O + 2 e⁻', W / 2, eq + fs * 1.45, P.c2, fs );

					// what Faraday's law says has reacted
					reacted( f.params.ah, used );
					const rows = eq + fs * 3.1;
					write( ctx, ahText( f.params.ah, used.coulombs ), W / 2, rows, P.text, fs );
					write( ctx, zincText( used.zinc ), W * ( wide ? 0.3 : 0.2 ), rows + fs * 1.45, P.c2, fs );
					write( ctx, manganeseText( used.manganese ), W * ( wide ? 0.56 : 0.58 ), rows + fs * 1.45, P.c3, fs );
					write( ctx, waterText( used.water ), W * ( wide ? 0.8 : 0.9 ), rows + fs * 1.45, P.muted, fs );
					write( ctx, 'not to scale', box.x + box.w, box.y + box.h + fs * 0.75, P.muted, labelSize( 12 ), 'right' );

				}
			} );
			fig.slider( chargeEl, 'ah', { label: 'Charge drawn from the cell', color: P.c0, map: ( t ) => t * 17.5, unmap: ( v ) => v / 17.5, format: ( v ) => `${ ( v * 17.5 ).toFixed( 1 ) } A h` } );
			return fig;

		}
	},
	{
		id: 'cell-sag',
		title: 'Why the voltage sags',
		text: 'A cell behaves as if a fixed <span class="naz-c5">voltage</span> sat behind a small <span class="naz-c3">resistance</span> inside it, so that the more current a load draws the more of that voltage is lost inside before it reaches the terminals, which you can see by turning the load from an open circuit, where the terminals show the whole voltage, down to a short circuit, where it is all lost inside, and that inner resistance grows as the cell is used, which is why a tired cell still reads well on a meter but gives up as soon as the torch is switched on.',
		controls: [ 'slider', 'segmented' ],
		build( container, loadEl, stateEl ) {

			const P = palette(), circuit = new Circuit(), box = { x: 0, y: 0, w: 0, h: 0 }, points = new Float32Array( 12 );
			const eText = reading( 'E = {0} V', 2 ), rText = reading( 'r = {0} Ω', 2 ), vText = reading( '{0} V at the terminals', 3 ), iText = reading( '{0} A', 2 ), dropText = reading( 'I r = {0} V lost inside', 3 ), pText = reading( '{0} W into the load', 2 ), loadText = reading( 'load {0} Ω', 2 );
			let battery = 0, gate = 0, load = 0, node = 0, phase = 0, wide = true;
			const state = { e: 0, r: 0, ohms: 1, open: true, short: false };

			/** Builds the cell and its load again for the state the cell is in, and solves the circuit. */
			function rebuild( f ) {

				const ah = STATES[ f.params.state ];
				state.e = emf( ah );
				state.r = resistance( ah );
				circuit.clear();
				node = circuit.node();
				const out = circuit.node();
				battery = circuit.battery( node, 0, { voltage: state.e, resistance: state.r, capacity: 1e6 } );
				gate = circuit.switch( node, out, ! state.open );
				load = circuit.resistor( out, 0, state.ohms );
				circuit.step( 1e-3 );

			}

			/** Sets the load from the slider: open at the left, a wire at the right, and a sweep of resistances between. */
			function setLoad( f ) {

				const t = f.params.load;
				state.open = t < 0.02;
				state.short = t > 0.98;
				state.ohms = state.short ? 0.001 : 30 * Math.pow( 0.01 / 30, ( t - 0.02 ) / 0.96 );
				circuit.setSwitch( gate, ! state.open );
				circuit.setValue( load, state.ohms );
				circuit.step( 1e-3 );

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.78 : 1.7,
				animated: true,
				label: 'A cell drawn as a voltage behind a resistance driving a load, with its terminal voltage plotted against the current',
				params: { load: 0.38, state: 0 },
				setup( f ) {

					rebuild( f );
					setLoad( f );

				},
				onParam( f, key ) {

					if ( key === 'state' ) rebuild( f );
					setLoad( f );

				},
				resize( f ) {

					wide = f.width >= 600;

				},
				update( f, dt ) {

					phase += dt * Math.min( 60, 14 * Math.sqrt( Math.abs( circuit.current[ battery ] ) ) * 6 );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), current = - circuit.current[ battery ], volts = circuit.voltage[ node ];
					// the circuit on the left, or on top on a phone
					const cx = wide ? W * 0.2 : W * 0.3, cy = wide ? H * 0.5 : H * 0.24, half = wide ? H * 0.3 : H * 0.17, right = wide ? W * 0.43 : W * 0.82;
					const left = cx - half * 0.55;
					// the dashed outline of the cell, with the voltage and the resistance inside it
					ctx.setLineDash( [ 5, 5 ] );
					ctx.strokeStyle = faded( P.ink, 0.45 );
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					ctx.roundRect( left - half * 0.3, cy - half * 1.05, half * 1.3, half * 2.1, 10 );
					ctx.stroke();
					ctx.setLineDash( [] );
					write( ctx, 'inside the cell', left + half * 0.35, cy + half * 1.05 + fs * 0.9, P.muted, fs );
					// wire from the negative terminal at the bottom, up through r and E, out of the positive terminal at the top, round the load
					const top = cy - half, bottom = cy + half;
					points[ 0 ] = left;
					points[ 1 ] = bottom;
					points[ 2 ] = right;
					points[ 3 ] = bottom;
					points[ 4 ] = right;
					points[ 5 ] = top;
					points[ 6 ] = left;
					points[ 7 ] = top;
					wire( ctx, points.subarray( 0, 8 ), P.ink );
					line( ctx, left, top, left, cy - half * 0.4, P.ink, 2.5 );
					line( ctx, left, cy - half * 0.15, left, cy + half * 0.12, P.ink, 2.5 );
					line( ctx, left, cy + half * 0.68, left, bottom, P.ink, 2.5 );
					cellSymbol( ctx, left, cy - half * 0.28, half * 0.2, P.c5 );
					resistor( ctx, left, cy + half * 0.12, left, cy + half * 0.68, half * 0.07, P.c3 );
					write( ctx, eText( state.e ), left + half * 0.26, cy - half * 0.28, P.c5, fs, 'left' );
					write( ctx, rText( state.r ), left + half * 0.16, cy + half * 0.4, P.c3, fs, 'left' );
					// the load, a resistor that can be turned
					const ly0 = cy - half * 0.35, ly1 = cy + half * 0.35;
					ctx.fillStyle = P.paper;
					ctx.fillRect( right - 3, ly0 + 2, 6, ly1 - ly0 - 4 );
					if ( state.open ) {

						line( ctx, right, ly0, right + half * 0.18, ly0 + half * 0.22, P.ink, 2.5 );
						write( ctx, 'open', wide ? right + fs * 0.4 : right - half * 0.25, cy, P.text, fs, wide ? 'left' : 'right' );

					} else if ( state.short ) {

						line( ctx, right, ly0, right, ly1, P.ink, 2.5 );
						write( ctx, 'short', wide ? right + fs * 0.4 : right - half * 0.25, cy, P.text, fs, wide ? 'left' : 'right' );

					} else {

						resistor( ctx, right, ly0, right, ly1, half * 0.07, P.ink );
						line( ctx, right - half * 0.16, ly1 - half * 0.05, right + half * 0.16, ly0 + half * 0.05, faded( P.ink, 0.6 ), 1.5 );
						write( ctx, loadText( state.ohms ), wide ? right + fs * 0.6 : right - half * 0.25, cy, P.text, fs, wide ? 'left' : 'right' );

					}

					// electrons run out of the negative terminal, round the load and back into the positive one
					points[ 0 ] = left;
					points[ 1 ] = bottom;
					points[ 2 ] = right;
					points[ 3 ] = bottom;
					points[ 4 ] = right;
					points[ 5 ] = top;
					points[ 6 ] = left;
					points[ 7 ] = top;
					charge( ctx, points.subarray( 0, 8 ), phase, P.c0, { gap: 22, radius: 3.2, alpha: smoothstep( 0, 0.02, current ) } );
					circle( ctx, left, top, 4, P.paper, P.ink, 1.8 );
					circle( ctx, left, bottom, 4, P.paper, P.ink, 1.8 );
					write( ctx, '+', left - fs * 0.8, top, P.text, fs );
					write( ctx, '−', left - fs * 0.8, bottom, P.text, fs );
					write( ctx, iText( current ), ( left + half * 1.0 + right ) / 2, bottom + fs * 1.1, P.text, fs );
					write( ctx, vText( volts ), ( left + right ) / 2, top - half * 0.05 - fs * 1.1, P.c2, fs );

					// the cell's line: the terminal voltage for every current, from open circuit to short circuit
					box.x = wide ? W * 0.58 : W * 0.15;
					box.y = wide ? H * 0.12 : H * 0.53;
					box.w = wide ? W * 0.38 : W * 0.78;
					box.h = wide ? H * 0.68 : H * 0.33;
					const iMax = 12, vMax = 1.7, X = ( i ) => box.x + box.w * i / iMax, Y = ( v ) => box.y + box.h * ( 1 - v / vMax );
					axes( ctx, box, AMPS, VOLTS, PLOT, AMPS_TEXT, VOLTS_TEXT, 'current, A', 'volts at the terminals' );
					const isc = state.e / state.r;
					ctx.save();
					ctx.beginPath();
					ctx.rect( box.x, box.y - 2, box.w, box.h + 4 );
					ctx.clip();
					// the load's own line, V = I R, through the origin
					if ( ! state.open ) line( ctx, X( 0 ), Y( 0 ), X( Math.min( iMax, vMax / state.ohms ) ), Y( Math.min( vMax, iMax * state.ohms ) ), faded( P.ink, 0.35 ), 1.2, DASH );
					line( ctx, X( 0 ), Y( state.e ), X( Math.min( isc, iMax ) ), Y( Math.max( 0, state.e - iMax * state.r ) ), P.c2, 2.5 );
					line( ctx, X( 0 ), Y( state.e ), X( iMax ), Y( state.e ), faded( P.c5, 0.6 ), 1.2, DASH );
					ctx.restore();
					// the part of the voltage lost inside, between the cell's line and E
					line( ctx, X( current ), Y( volts ), X( current ), Y( state.e ), P.c3, 3 );
					circle( ctx, X( current ), Y( volts ), 5.5, P.c2, P.paper, 2 );
					const tag = X( current ) + ( current < iMax * 0.6 ? 10 : - 10 ), align = current < iMax * 0.6 ? 'left' : 'right';
					write( ctx, dropText( current * state.r ), tag, Y( ( volts + state.e ) / 2 ), P.c3, fs, align );
					write( ctx, pText( volts * current ), box.x + box.w, box.y + fs * 0.2, P.text, fs, 'right' );
					write( ctx, 'E', X( iMax ) - 4, Y( state.e ) - fs * 0.7, P.c5, fs, 'right' );

				}
			} );
			fig.slider( loadEl, 'load', { label: 'Load, from open circuit to short circuit', color: P.c2, format: ( t ) => t < 0.02 ? 'open circuit' : t > 0.98 ? 'short circuit' : `${ ( 30 * Math.pow( 0.01 / 30, ( t - 0.02 ) / 0.96 ) ).toFixed( 2 ) } Ω` } );
			fig.segmented( stateEl, 'state', [ 'Fresh', 'Half used', 'Nearly flat' ], { label: 'How much the cell has been used' } );
			return fig;

		}
	},
	{
		id: 'cell-pulse',
		title: 'Measuring the resistance inside',
		text: 'The maker finds a cell’s inner resistance by letting it supply a small steady current and then, for a tenth of a second, half an ampere more, so that the <span class="naz-c2">voltage</span> drops by the extra current times the resistance, and the same test run on this model of a fresh E95 gives 0.14 ohms, a little under the 0.15 to 0.3 ohms the maker gives for a fresh cell, while a used one shows its resistance climbing.',
		controls: [ 'segmented' ],
		build( container, stateEl ) {

			const P = palette(), circuit = new Circuit(), N = 240, trace = new Float32Array( N ), amps = new Float32Array( N ), box = { x: 0, y: 0, w: 0, h: 0 }, low = { x: 0, y: 0, w: 0, h: 0 };
			const PERIOD = 0.4, START = 0.15, LENGTH = 0.1, STEP = PERIOD / N;
			const baseText = reading( '{0} V at 5 mA', 3 ), pulseText = reading( '{0} V at 505 mA', 3 ), dropText = reading( 'drop {0} mV for 500 mA', 1 ), rText = reading( 'r = {0} mΩ', 0 );
			let node = 0, source = 0, slot = 0, base = 0, pulsed = 0, wide = true;
			const drive = ( t ) => {

				const u = t % PERIOD;
				return u >= START && u < START + LENGTH ? 0.505 : 0.005;

			};

			/** The cell for the state chosen, with a current source drawing the test current from it. */
			function rebuild( f ) {

				const ah = STATES[ f.params.state ];
				circuit.clear();
				node = circuit.node();
				circuit.battery( node, 0, { voltage: emf( ah ), resistance: resistance( ah ), capacity: 1e6 } );
				source = circuit.currentSource( node, 0, drive );
				for ( let i = 0; i < N; i ++ ) {

					circuit.step( STEP );
					trace[ i ] = circuit.voltage[ node ];
					amps[ i ] = circuit.current[ source ];

				}

				slot = 0;
				base = trace[ Math.floor( START / STEP ) - 2 ];
				pulsed = trace[ Math.floor( ( START + LENGTH ) / STEP ) - 2 ];

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.85 : 1.9,
				animated: true,
				fixedStep: STEP * 4, // the test runs a quarter as fast as it really does
				label: 'A cell’s terminal voltage dropping while a pulse of current is drawn from it, with the resistance worked out from the drop',
				params: { state: 0 },
				setup: rebuild,
				onParam: rebuild,
				resize( f ) {

					wide = f.width >= 600;

				},
				step() {

					circuit.step( STEP );
					trace[ slot ] = circuit.voltage[ node ];
					amps[ slot ] = circuit.current[ source ];
					slot = ( slot + 1 ) % N;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), r = ( base - pulsed ) / 0.5;
					box.x = wide ? W * 0.09 : W * 0.15;
					box.y = H * 0.1;
					box.w = wide ? W * 0.5 : W * 0.78;
					box.h = wide ? H * 0.5 : H * 0.36;
					low.x = box.x;
					low.y = box.y + box.h + fs * 3.4;
					low.w = box.w;
					low.h = wide ? H * 0.16 : H * 0.12;
					const top = Math.ceil( ( base + 0.01 ) * 50 ) / 50, bottom = Math.floor( ( pulsed - 0.02 ) * 50 ) / 50;
					RANGE[ 2 ] = bottom;
					RANGE[ 3 ] = top;
					for ( let i = 0; i < 3; i ++ ) {

						VTICKS[ i ] = bottom + ( top - bottom ) * i / 2;
						VTICK_TEXT[ i ] = VTICKS[ i ].toFixed( 2 );

					}

					axes( ctx, box, TTICKS, VTICKS, RANGE, TTICK_TEXT, VTICK_TEXT, 'time, ms', 'volts at the terminals' );
					const X = ( i ) => box.x + box.w * i / ( N - 1 ), Y = ( v ) => box.y + box.h * ( 1 - ( v - bottom ) / ( top - bottom ) );
					// the trace, written from the left like a recorder, with the newest sample at the cursor
					ctx.beginPath();
					for ( let i = 0; i < N; i ++ ) i === 0 ? ctx.moveTo( X( i ), Y( trace[ i ] ) ) : ctx.lineTo( X( i ), Y( trace[ i ] ) );
					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 2.4;
					ctx.stroke();
					line( ctx, X( slot ), box.y, X( slot ), box.y + box.h, faded( P.ink, 0.3 ), 1 );
					// the current drawn, under it
					ctx.beginPath();
					for ( let i = 0; i < N; i ++ ) {

						const y = low.y + low.h * ( 1 - amps[ i ] / 0.6 );
						i === 0 ? ctx.moveTo( X( i ), y ) : ctx.lineTo( X( i ), y );

					}

					ctx.strokeStyle = P.c0;
					ctx.lineWidth = 2.2;
					ctx.stroke();
					line( ctx, low.x, low.y + low.h, low.x + low.w, low.y + low.h, faded( P.ink, 0.45 ), 1.2 );
					write( ctx, 'current drawn: 5 mA, then 505 mA for 100 ms', low.x, low.y - fs * 0.7, SEPARATOR_INK, fs, 'left' );
					write( ctx, baseText( base ), X( 8 ), Y( base ) + fs * 1.0, P.c2, fs, 'left' );
					write( ctx, pulseText( pulsed ), X( Math.round( ( START + LENGTH ) / STEP ) ) + 6, Y( pulsed ) + fs * 0.2, P.c2, fs, 'left' );

					// the resistance this gives, on a scale with the maker's range for a fresh cell
					const sx = wide ? W * 0.67 : W * 0.15, sw = wide ? W * 0.29 : W * 0.78, sy = wide ? H * 0.42 : H * 0.86, S = ( ohm ) => sx + sw * ohm / 0.6;
					write( ctx, dropText( ( base - pulsed ) * 1000 ), wide ? sx : W / 2, wide ? H * 0.16 : low.y + low.h + fs * 1.6, P.text, fs, wide ? 'left' : 'center' );
					write( ctx, rText( r * 1000 ), wide ? sx : W / 2, wide ? H * 0.16 + fs * 1.5 : low.y + low.h + fs * 3, P.c3, labelSize( wide ? 18 : 15 ), wide ? 'left' : 'center' );
					ctx.fillStyle = faded( P.c3, 0.18 );
					ctx.fillRect( S( 0.15 ), sy - 9, S( 0.3 ) - S( 0.15 ), 18 );
					line( ctx, sx, sy, sx + sw, sy, faded( P.ink, 0.5 ), 1.2 );
					for ( let k = 0; k <= 6; k ++ ) {

						line( ctx, S( k / 10 ), sy - 4, S( k / 10 ), sy + 4, faded( P.ink, 0.5 ), 1 );
						write( ctx, SCALE_TEXT[ k ], S( k / 10 ), sy + fs * 1.1, P.muted, labelSize( 12 ) );

					}

					write( ctx, 'maker, fresh', S( 0.225 ), sy - fs * 1.2, P.c3, labelSize( 12 ) );
					ctx.save();
					ctx.translate( S( 0.214 ), sy );
					ctx.rotate( Math.PI / 4 );
					ctx.fillStyle = P.muted;
					ctx.fillRect( - 4, - 4, 8, 8 );
					ctx.restore();
					write( ctx, 'the maker’s AA example', S( 0.214 ), sy + fs * 2.4, P.muted, labelSize( 12 ) );
					circle( ctx, S( Math.min( 0.6, r ) ), sy, 6, P.c3, P.paper, 2 );
					write( ctx, 'ohms', sx + sw, sy - fs * 1.2, P.muted, labelSize( 12 ), 'right' );

				}
			} );
			fig.segmented( stateEl, 'state', [ 'Fresh', 'Half used', 'Nearly flat' ], { label: 'How much the cell has been used' } );
			return fig;

		}
	}
];

const DASH = [ 5, 5 ];
const AMPS = [ 0, 2, 4, 6, 8, 10, 12 ], AMPS_TEXT = AMPS.map( String ), VOLTS = [ 0, 0.5, 1, 1.5 ], VOLTS_TEXT = [ '0', '0.5', '1.0', '1.5' ], PLOT = [ 0, 12, 0, 1.7 ];
const TTICKS = [ 0, 100, 200, 300, 400 ], TTICK_TEXT = TTICKS.map( String ), RANGE = [ 0, 400, 0, 1 ], VTICKS = [ 0, 0, 0 ], VTICK_TEXT = [ '', '', '' ];
const SCALE_TEXT = [ '0', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6' ];

