/**
 * Circuit boards built from a layout: the board itself with its copper, solder mask and printing
 * on both sides, and every component standing where the layout puts it.
 *
 * @module explain/board
 */

import { Color, DoubleSide, Group, Matrix4, Mesh, Path, Shape, ShapeGeometry, Vector3 } from 'naz.js';
import { HeadlightMaterial, inkedMesh, recolor } from './materials.js';
import { extrude } from './parts.js';
import { flat, ribbon, strokes } from './lettering.js';
import { fuse, shift, solderJoint } from './electronics.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/** Colours of the materials components are made of. */
export const BOARD_COLORS = {
	plastic: '#434549', metal: '#DADCDD', steel: '#CFD3D6', gold: '#E9C25B', aluminium: '#E4E6E8', ceramic: '#EDEAE2', film: '#3A3B3F', dielectric: '#B08A63', grey: '#9A958C',
	lens: '#E6EFE2', cathode: '#5FB07A', plunger: '#D9493F', pale: '#E9E7E0', yellow: '#F2CB2E', card: '#34373C', trace: '#D9B65E', mark: '#F2F2EE', engraving: '#A9A89F', ink: '#3A3B3F', gilt: '#FFF3C4', hole: '#232427',
	substrate: '#D9CDA2', mask: '#17618F', pour: '#237BAE', track: '#2E8BBF', via: '#83B9CF', pad: '#D7D9D8', silk: '#F5F6F2', solder: '#D3D6D8'
};

// radius of the plated notches in the edge of a board
const NOTCH = 0.42;

// materials that lie flat on others and get no outline of their own
const PRINTED = new Set( [ 'mark', 'engraving', 'ink', 'gilt', 'hole', 'trace' ] );

/**
 * A circuit board and everything on it, lying in the XY plane with its components towards +Z.
 *
 * A layout is a plain object in millimetres:
 * - `outline`: flat list of x, y pairs around the board; `holes`: [ x, y, diameter, stretch ] of each, where a stretch makes it a slot that is so much longer along Y;
 * - `pads`: [ x, y, width, height, degrees, roundness (0 to 1, -1 for an octagon, 2 to round its upper end alone), drill, sides (1 top, 2 bottom, 3 both), net, 1 if nothing is soldered into
 *   it or 2 if it is soldered on top, how far up the pad the hole is if the pad ends in a plated notch in the edge of the board ];
 * - `vias`: [ x, y, drill, net ];
 * - `tracks` and `pour`: `{ top, bottom }`, lists of [ net, width, x, y, x, y, ... ] and of [ net, [ x, y, ... ] ];
 * - `bare`: [ x, y, diameter, colour, side ] of round patches without solder mask, for instance around the holes; the colour is that of the board unless given, and a side of 'top' or 'under' limits a patch to that side;
 * - `patches`: [ colour, side (1 top, 2 bottom, 3 both), [ x, y, ... ] ] of areas of one colour, such as the contacts along an edge or a printed field;
 * - `lines`: printed lines as [ width, x, y, x, y, ... ]; `linesUnder`: the same on the other side; `texts`: [ text, x, y, size, degrees, align ];
 * - `under`: text printed on the other side, turned and aligned as it is read with the board flipped over its long edge;
 * - `parts`: [ name, build, x, y, degrees, options, 'under' for a part on the other side ], where `build( options )` returns one geometry per material;
 * - `chips`: [ build, options, [ x, y, quarter turns, ... ], 'under' ] of small parts that come by the hundred; they are built once, share their meshes and get no outline.
 */
export class BoardModel {

	/**
	 * @param {Object} layout
	 * @param {Object} [o]
	 * @param {Array<string>} [o.separate=[]] - Names of the parts that can be moved, hidden or lit; the others are merged into one mesh per material.
	 * @param {Object<string, string>} [o.colors] - Replaces some of `BOARD_COLORS`.
	 * @param {number} [o.thickness=1.6]
	 * @param {number} [o.clearance=0.2] - Gap between the copper of different nets.
	 * @param {number} [o.width=1] - Outline width, CSS px.
	 */
	constructor( layout, { separate = [], colors = {}, thickness = 1.6, clearance = 0.2, width = 1 } = {} ) {

		this.layout = layout;
		this.colors = Object.assign( {}, BOARD_COLORS, colors );
		this.thickness = thickness;
		this.clearance = clearance;
		this.inkWidth = width;
		this.root = new Group();
		this.board = new Group();
		this.root.add( this.board );
		/** @type {Map<string, Group>} */
		this.parts = new Map();
		/** Everything that does not move by itself. */
		this.rest = new Group();
		this.root.add( this.rest );

		const xs = layout.outline.filter( ( _, i ) => i % 2 === 0 ), ys = layout.outline.filter( ( _, i ) => i % 2 === 1 );
		this.size = { x: Math.max( ...xs ) - Math.min( ...xs ), y: Math.max( ...ys ) - Math.min( ...ys ) };
		this.centre = new Vector3( ( Math.max( ...xs ) + Math.min( ...xs ) ) / 2, ( Math.max( ...ys ) + Math.min( ...ys ) ) / 2, 0 );
		this._buildBoard();
		this._placeParts( separate );

	}

	/**
	 * Where a part stands, in the board's own coordinates.
	 *
	 * @param {string} name
	 * @param {Vector3} [out]
	 * @return {Vector3}
	 */
	locate( name, out = new Vector3() ) {

		const p = this.layout.parts.find( ( part ) => part[ 0 ] === name );
		const group = this.parts.get( name );
		return group ? out.copy( group.position ) : out.set( p[ 2 ], p[ 3 ], 0 );

	}

	/**
	 * Lifts a separate part off the board.
	 *
	 * @param {string} name
	 * @param {number} height
	 */
	lift( name, height ) {

		const group = this.parts.get( name );
		group.position.z = group.userData.home.z + height;

	}

	/**
	 * Lights a separate light-emitting diode, or lets it go dark.
	 *
	 * @param {string} name
	 * @param {number} level - 0 to 1.
	 * @param {Color|string} color
	 */
	light( name, level, color ) {

		const lens = this.parts.get( name ).userData.materials.lens;
		_glow.set( this.colors.lens ).lerp( _lamp.set( color ), Math.min( 1, Math.max( 0, level ) ) );
		recolor( lens, _glow );

	}

	/**
	 * Marks every track, via and pad of some nets in one colour, on both sides of the board, so that they show
	 * through the board and the parts on it.
	 *
	 * @param {Array<string>} nets
	 * @param {Color|string} color
	 * @param {number} [swell=0.15] - How much wider than the copper the mark is.
	 * @return {Group} Already in place; change its `visible` to show or hide it.
	 */
	trace( nets, color, swell = 0.15 ) {

		const { layout, thickness } = this, group = new Group();
		for ( const side of [ 'bottom', 'top' ] ) {

			const down = side === 'bottom', z = down ? - thickness - 0.1 : 0.11, lines = [], widths = [], faces = [];
			for ( const t of layout.tracks[ side ] ) {

				if ( ! nets.includes( t[ 0 ] ) ) continue;
				lines.push( t.slice( 2 ) );
				widths.push( t[ 1 ] + swell );

			}

			for ( const v of layout.vias ) {

				if ( ! nets.includes( v[ 3 ] ) ) continue;
				lines.push( [ v[ 0 ], v[ 1 ] ] );
				widths.push( v[ 2 ] + 0.4 + swell );

			}

			for ( const p of layout.pads ) if ( nets.includes( p[ 8 ] ) && p[ 7 ] & ( down ? 2 : 1 ) ) padFace( faces, p, swell / 2, z, down );
			for ( const g of [ ribbon( lines, widths, { z, down, round: 12 } ), flat( faces, down ) ] ) {

				const mesh = this._flat( g, color, down ? 2 : 3 );
				mesh.material.side = DoubleSide; // the copper under the board is seen from above as well
				mesh.material.uniforms.capColor.value.set( color );
				mesh.material.uniforms.capStyle.value = 1;
				mesh.material.depthTest = false; // it shows through whatever stands on it, so that it can be followed from end to end
				mesh.material.transparent = true;
				mesh.material.uniforms.opacity.value = down ? 0.7 : 0.9;

				group.add( mesh );

			}

		}

		this.root.add( group );
		return group;

	}

	_flat( geometry, color, order = 0 ) {

		const mesh = new Mesh( geometry, new HeadlightMaterial( { color, cap: 'none' } ) );
		mesh.renderOrder = order;
		return mesh;

	}

	/** Everything drilled right through and left open: the mounting holes and the empty pin holes. */
	_holes() {

		return [ ...this.layout.holes, ...this.layout.pads.filter( ( p ) => p[ 6 ] > 0 && p[ 9 ] === 1 ).map( ( p ) => [ ...holeOf( p ), p[ 6 ] ] ) ];

	}

	_outline() {

		const o = this.layout.outline, s = new Shape();
		for ( let i = 0; i < o.length; i += 2 ) i === 0 ? s.moveTo( o[ 0 ], o[ 1 ] ) : s.lineTo( o[ i ], o[ i + 1 ] );
		s.closePath();
		for ( const [ x, y, d, stretch ] of this._holes() ) s.holes.push( circle( x, y, d / 2, stretch ) );
		return s;

	}

	_buildBoard() {

		const { layout, colors, thickness, clearance } = this;
		// one sheet of glass fibre, then on each side thin sheets that each cover the one below:
		// bare mask, the poured copper, the gap around every other net, the tracks, pads and printing
		const core = extrude( this._outline(), thickness ).translate( 0, 0, - thickness / 2 );
		this.board.add( inkedMesh( core, { color: colors.substrate, cap: 'none', width: this.inkWidth } ) );
		for ( const side of [ 'top', 'bottom' ] ) {

			const down = side === 'bottom', bit = down ? 2 : 1, level = ( n ) => down ? - thickness - n * 0.012 : n * 0.012;
			const sheet = ( shape, n, color ) => {

				const g = new ShapeGeometry( shape, 24 ), p = g.toNonIndexed().attributes.position.array, out = [];
				for ( let i = 0; i < p.length; i += 9 ) for ( const k of down ? [ 0, 6, 3 ] : [ 0, 3, 6 ] ) out.push( p[ i + k ], p[ i + k + 1 ], level( n ) );
				g.dispose();
				this.board.add( this._flat( flat( out, down ), color ) );

			};

			sheet( this._outline(), 1, colors.mask );
			const pours = layout.pour[ side ], grounds = new Set( pours.map( ( p ) => p[ 0 ] ) );
			for ( const [ , points ] of pours ) {

				const s = new Shape();
				for ( let i = 0; i < points.length; i += 2 ) i === 0 ? s.moveTo( points[ 0 ], points[ 1 ] ) : s.lineTo( points[ i ], points[ i + 1 ] );
				s.closePath();
				for ( const [ x, y, d ] of this._holes() ) {

					// the copper keeps clear of a hole, as far as its own edge leaves room for that
					const room = margin( points, x, y ) - 0.02;
					if ( room > d / 2 ) s.holes.push( circle( x, y, Math.min( d / 2 + 0.45, room ) ) );

				}

				sheet( s, 2, colors.pour );

			}

			const tracks = layout.tracks[ side ], lines = tracks.map( ( t ) => t.slice( 2 ) ), gaps = [], gapWidths = [];
			tracks.forEach( ( t, i ) => {

				if ( grounds.has( t[ 0 ] ) ) return;
				gaps.push( lines[ i ] );
				gapWidths.push( t[ 1 ] + 2 * clearance );

			} );
			for ( const [ x, y, drill, net ] of layout.vias ) {

				if ( grounds.has( net ) ) continue;
				gaps.push( [ x, y ] );
				gapWidths.push( drill + 0.36 + 2 * clearance );

			}

			const pads = layout.pads.filter( ( p ) => p[ 7 ] & bit );
			const flats = [ ribbon( gaps, gapWidths, { z: level( 3 ), down, round: 12 } ), ribbon( lines, tracks.map( ( t ) => t[ 1 ] ), { z: level( 4 ), down } ) ];
			const moats = [], copper = [], rings = [], trenches = [];
			for ( const p of pads ) {

				if ( ! grounds.has( p[ 8 ] ) && ! ( p[ 6 ] > 0 && p[ 9 ] === 1 ) ) padFace( moats, p, clearance, level( 3 ), down );
				if ( p[ 6 ] > 0 && p[ 9 ] === 1 ) {

					const face = new Shape();
					( p[ 10 ] ? notched( p, NOTCH ) : padRing( p, 0 ) ).forEach( ( [ x, y ], i ) => i === 0 ? face.moveTo( x, y ) : face.lineTo( x, y ) );
					face.holes.push( circle( ...holeOf( p ), p[ 6 ] / 2 ) );
					rings.push( face );
					if ( grounds.has( p[ 8 ] ) || p[ 10 ] ) continue; // the pour stops short of the contacts along an edge
					const moat = new Shape();
					padRing( p, clearance ).forEach( ( [ x, y ], i ) => i === 0 ? moat.moveTo( x, y ) : moat.lineTo( x, y ) );
					moat.holes.push( circle( ...holeOf( p ), p[ 6 ] / 2 ) );
					trenches.push( moat );

				} else padFace( copper, p, 0, level( 6 ), down );

			}

			this.board.add( this._flat( flats[ 0 ], colors.mask ), this._flat( flat( moats, down ), colors.mask ), this._flat( flats[ 1 ], colors.track ), this._flat( flat( copper, down ), colors.pad ) );
			if ( trenches.length > 0 ) sheet( trenches, 3, colors.mask );
			if ( rings.length > 0 ) sheet( rings, 6, colors.pad );
			const patches = {};
			for ( const [ x, y, d, color, only ] of layout.bare || [] ) {

				if ( only === ( down ? 'top' : 'under' ) ) continue;
				const patch = new Shape();
				patch.absarc( x, y, d / 2, 0, TAU, false );
				for ( const h of layout.holes ) if ( h[ 0 ] === x && h[ 1 ] === y ) patch.holes.push( circle( x, y, h[ 2 ] / 2 ) );
				( patches[ color || colors.substrate ] = patches[ color || colors.substrate ] || [] ).push( patch );

			}

			for ( const [ color, sides, points ] of layout.patches || [] ) {

				if ( ! ( sides & bit ) ) continue;
				const patch = new Shape();
				for ( let i = 0; i < points.length; i += 2 ) i === 0 ? patch.moveTo( points[ 0 ], points[ 1 ] ) : patch.lineTo( points[ i ], points[ i + 1 ] );
				patch.closePath();
				( patches[ color ] = patches[ color ] || [] ).push( patch );

			}

			for ( const color in patches ) sheet( patches[ color ], 6.5, color );

			const vias = layout.vias.map( ( v ) => [ v[ 0 ], v[ 1 ] ] );
			this.board.add( this._flat( ribbon( vias, layout.vias.map( ( v ) => v[ 2 ] + 0.36 ), { z: level( 5 ), down, round: 16 } ), colors.via ) );
			this.board.add( this._flat( ribbon( vias, layout.vias.map( ( v ) => v[ 2 ] ), { z: level( 7 ), down, round: 16 } ), colors.hole ) );

		}

		const printed = layout.lines.map( ( l ) => l.slice( 1 ) ), widths = layout.lines.map( ( l ) => l[ 0 ] );
		for ( const [ text, x, y, size, angle = 0, align = 'center' ] of layout.texts ) {

			for ( const s of strokes( text, { x, y, size, angle, align } ) ) {

				printed.push( s );
				widths.push( Math.max( 0.12, size * 0.13 ) );

			}

		}

		const below = ( layout.linesUnder || [] ).map( ( l ) => l.slice( 1 ) ), belowWidths = ( layout.linesUnder || [] ).map( ( l ) => l[ 0 ] );
		for ( const [ text, x, y, size, angle = 0, align = 'center' ] of layout.under || [] ) {

			for ( const l of strokes( text, { x, y: - y, size, angle, align } ) ) {

				below.push( l.map( ( v, i ) => i % 2 === 1 ? - v : v ) );
				belowWidths.push( Math.max( 0.1, size * 0.13 ) );

			}

		}

		if ( below.length > 0 ) this.board.add( this._flat( ribbon( below, belowWidths, { z: - thickness - 0.1, down: true } ), colors.silk ) );
		if ( printed.length > 0 ) this.board.add( this._flat( ribbon( printed, widths, { z: 0.1 } ), colors.silk ) );

	}

	_placeParts( separate ) {

		const { layout, colors } = this, merged = {}, matrix = new Matrix4(), turn = new Matrix4();
		for ( const [ name, build, x, y, angle = 0, options, side ] of layout.parts ) {

			const pieces = build( options );
			if ( separate.includes( name ) ) {

				const group = new Group();
				group.name = name;
				group.position.set( x, y, side === 'under' ? - this.thickness : 0 );
				group.rotation.set( side === 'under' ? Math.PI : 0, 0, angle * DEG, 'ZXY' );
				group.userData.home = group.position.clone();
				group.userData.materials = {};
				for ( const key in pieces ) group.add( group.userData.materials[ key ] = this._mesh( pieces[ key ], key, ( options && options.colors && options.colors[ key ] ) || colors[ key ] ) );
				this.parts.set( name, group );
				this.root.add( group );
				continue;

			}

			matrix.makeTranslation( x, y, side === 'under' ? - this.thickness : 0 ).multiply( turn.makeRotationZ( angle * DEG ) );
			if ( side === 'under' ) matrix.multiply( turn.makeRotationX( Math.PI ) );
			for ( const key in pieces ) {

				const color = ( options && options.colors && options.colors[ key ] ) || colors[ key ], id = `${ key }|${ color }`;
				( merged[ id ] = merged[ id ] || [] ).push( shift( pieces[ key ], matrix ) );

			}

		}

		for ( const [ build, options, places, side ] of layout.chips || [] ) {

			const pieces = build( options ), under = side === 'under';
			for ( const key in pieces ) {

				const color = ( options && options.colors && options.colors[ key ] ) || colors[ key ], copies = [];
				for ( let i = 0; i < places.length; i += 3 ) {

					matrix.makeTranslation( places[ i ], places[ i + 1 ], under ? - this.thickness : 0 ).multiply( turn.makeRotationZ( places[ i + 2 ] * 90 * DEG ) );
					if ( under ) matrix.multiply( turn.makeRotationX( Math.PI ) );
					copies.push( shift( pieces[ key ].clone(), matrix ) );

				}

				if ( copies.length > 0 ) this.rest.add( this._flat( fuse( copies ), color ) );

			}

		}

		// every through-hole contact ends in a mound of solder under the board
		const joints = layout.pads.filter( ( p ) => p[ 6 ] > 0 && ! p[ 9 ] ).map( ( p ) => solderJoint( Math.min( p[ 2 ], p[ 3 ] ) * 0.5, p[ 6 ] > 1.2 ? 1.2 : 1.5, Math.min( 0.6, p[ 6 ] * 0.4 ) ).translate( p[ 0 ], p[ 1 ], - this.thickness - 0.09 ) );
		if ( joints.length > 0 ) this.rest.add( this._mesh( fuse( joints ), 'solder', colors.solder ) );
		for ( const id in merged ) {

			const [ key, color ] = id.split( '|' );
			this.rest.add( this._mesh( fuse( merged[ id ] ), key, color ) );

		}

	}

	_mesh( geometry, key, color ) {

		return PRINTED.has( key ) ? this._flat( geometry, color, 0 ) : inkedMesh( geometry, { color, cap: 'none', width: this.inkWidth } );

	}

}

const _glow = /*@__PURE__*/ new Color(), _lamp = /*@__PURE__*/ new Color();

function circle( x, y, r, stretch = 0 ) {

	const p = new Path();
	if ( stretch > 0 ) {

		p.absarc( x, y - stretch / 2, r, 0, - Math.PI, true );
		p.absarc( x, y + stretch / 2, r, Math.PI, 0, true );
		p.closePath();

	} else p.absarc( x, y, r, 0, TAU, true );
	return p;

}

/** Distance from a point to the nearest edge of a polygon around it. */
function margin( points, x, y ) {

	let best = Infinity;
	for ( let i = 0; i < points.length; i += 2 ) {

		const ax = points[ i ], ay = points[ i + 1 ], j = ( i + 2 ) % points.length, dx = points[ j ] - ax, dy = points[ j + 1 ] - ay;
		const t = Math.min( 1, Math.max( 0, ( ( x - ax ) * dx + ( y - ay ) * dy ) / ( dx * dx + dy * dy ) ) );
		best = Math.min( best, Math.hypot( ax + t * dx - x, ay + t * dy - y ) );

	}

	return best;

}

/** Where the hole of a pad is. */
function holeOf( p ) {

	const up = p[ 10 ] || 0, a = p[ 4 ] * DEG;
	return [ p[ 0 ] - up * Math.sin( a ), p[ 1 ] + up * Math.cos( a ) ];

}

/** Corners of a pad whose lower end is cut by a half-round notch. */
function notched( p, r ) {

	const ring = padRing( p, 0 ), a = p[ 4 ] * DEG, c = Math.cos( a ), s = Math.sin( a );
	for ( let i = 0; i <= 10; i ++ ) {

		const t = Math.PI * ( 1 - i / 10 ), x = r * Math.cos( t ), y = r * Math.sin( t ) - p[ 3 ] / 2;
		ring.push( [ p[ 0 ] + x * c - y * s, p[ 1 ] + x * s + y * c ] );

	}

	return ring;

}

/** Corners of a pad, grown by `grow` all round, anticlockwise. A roundness above 1 rounds its upper end alone. */
function padRing( [ x, y, w, h, angle, round ], grow ) {

	const a = w / 2 + grow, b = h / 2 + grow, c = Math.cos( angle * DEG ), s = Math.sin( angle * DEG ), ring = [], k = Math.min( a, b );
	for ( const [ sx, sy, a0 ] of [[ 1, - 1, - 90 ], [ 1, 1, 0 ], [ - 1, 1, 90 ], [ - 1, - 1, 180 ]] ) {

		const r = k * ( round < 0 ? 2 - Math.SQRT2 : round > 1 ? ( sy > 0 ? 1 : 0 ) : round ), steps = round < 0 ? 1 : r > 0 ? 6 : 0;
		for ( let i = 0; i <= steps; i ++ ) {

			const t = ( a0 + ( steps > 0 ? 90 * i / steps : 45 ) ) * DEG, px = sx * ( a - r ) + r * Math.cos( t ), py = sy * ( b - r ) + r * Math.sin( t );
			ring.push( [ x + px * c - py * s, y + px * s + py * c ] );

		}

	}

	return ring;

}

/** Adds the face of a pad, grown by `grow` all round, to a list of triangle corners. */
function padFace( out, pad, grow, z, down ) {

	const ring = padRing( pad, grow );
	for ( let i = 1; i + 1 < ring.length; i ++ ) {

		const [ p, q ] = down ? [ ring[ i + 1 ], ring[ i ] ] : [ ring[ i ], ring[ i + 1 ] ];
		out.push( ring[ 0 ][ 0 ], ring[ 0 ][ 1 ], z, p[ 0 ], p[ 1 ], z, q[ 0 ], q[ 1 ], z );

	}

}
