/**
 * Lettering and lines laid flat on a surface as geometry: the single-stroke letters printed on
 * circuit boards and engraved on parts, and the copper tracks between them. Everything stays
 * sharp at any zoom, because it is drawn as a mesh and not as a picture.
 *
 * @module explain/lettering
 */

import { BufferGeometry, Float32BufferAttribute } from 'naz.js';

// Each letter is a set of strokes separated by bars, and each stroke a run of points given as two
// digits: across from 0 to 4, and up from 0, with the baseline at 2 and the top of a capital at 8.
const GLYPHS = {
	A: '0206284642|0444', B: '02083847463505|3544433202', C: '4738180703123243', D: '02083847433202', E: '48080242|0535', F: '480802|0535',
	G: '47381807031232434525', H: '0208|4248|0545', I: '1838|2822|1232', J: '4843321203', K: '0208|480542', L: '080242', M: '0208264842',
	N: '02084248', O: '180703123243473818', P: '02083847463505', Q: '180703123243473818|2442', R: '02083847463505|2542', S: '473818070615354443321203',
	T: '0848|2822', U: '080312324348', V: '082248', W: '0802244248', X: '0248|0842', Y: '082548|2522', Z: '08480242',
	a: '1636454212031444', b: '08023243453606', c: '461605031242', d: '48421203051646', e: '044445361605031242', f: '382722|1636', g: '421203051646413010',
	h: '0802|0516364542', i: '162622|2728', j: '262110|2728', k: '0802|460442', l: '18282332', m: '0206|05162522|25364542', n: '0206|0516364542',
	o: '160503123243453616', p: '0600|063645433202', q: '4640|461605031242', r: '0206|042646', s: '46160514344332' + '02', t: '28233242|1636',
	u: '06031242|4642', v: '062246', w: '0612243246', x: '0246|0642', y: '06031242|46413010', z: '06460242',
	0: '180703123243473818', 1: '172822|1232', 2: '07183847460242', 3: '07183847463515|354443321203', 4: '32380444', 5: '480805354443321203',
	6: '473818070312324344' + '3505', 7: '084822', 8: '180706153546473818|1504031232434435', 9: '031232434738180706' + '1545',
	'-': '1535', '+': '0545|2723', '.': '2223', ',': '2311', ':': '2223|2526', '~': '05163445', '(': '38272332', ')': '18272312', '/': '0248', '_': '0242',
	'=': '0646|0444', '#': '1218|3238|0646|0444', '→': '0545|374533', '←': '0545|170513', 'Δ': '02284202'
};

/**
 * The strokes of a line of text, as flat lists of x, y pairs ready for `ribbon`.
 *
 * @param {string} text
 * @param {Object} [o]
 * @param {number} [o.x=0] - The anchor, which `align` and `baseline` place the text against.
 * @param {number} [o.y=0]
 * @param {number} [o.size=1] - Height of a capital letter.
 * @param {number} [o.angle=0] - Degrees, anticlockwise.
 * @param {'left'|'center'|'right'} [o.align='center']
 * @param {'middle'|'bottom'} [o.baseline='middle']
 * @param {number} [o.stretch=1] - Width of the letters relative to their height.
 * @param {number} [o.spacing=2] - Gap between letters, in quarters of a letter's width.
 * @return {Array<Array<number>>}
 */
export function strokes( text, { x = 0, y = 0, size = 1, angle = 0, align = 'center', baseline = 'middle', stretch = 1, spacing = 2 } = {} ) {

	const u = size / 6, ux = u * stretch, advance = 4 + spacing, length = text.length * advance - spacing;
	const left = align === 'left' ? 0 : align === 'right' ? - length : - length / 2, low = baseline === 'middle' ? - 5 : - 2;
	const c = Math.cos( angle * Math.PI / 180 ), s = Math.sin( angle * Math.PI / 180 ), out = [];
	for ( let i = 0; i < text.length; i ++ ) {

		const glyph = GLYPHS[ text[ i ] ];
		if ( glyph === undefined ) continue;
		for ( const stroke of glyph.split( '|' ) ) {

			const line = [];
			for ( let k = 0; k < stroke.length; k += 2 ) {

				const px = ( left + i * advance + Number( stroke[ k ] ) ) * ux, py = ( low + Number( stroke[ k + 1 ] ) ) * u;
				line.push( x + px * c - py * s, y + px * s + py * c );

			}

			out.push( line );

		}

	}

	return out;

}

/**
 * Lines of a given width with round ends and joints, lying flat at height `z`: a circuit board's
 * tracks, the printing on it, or engraved letters.
 *
 * @param {Array<Array<number>>} lines - Flat lists of x, y pairs.
 * @param {number|Array<number>} width - One width for all lines, or one for each.
 * @param {Object} [o]
 * @param {number} [o.z=0]
 * @param {boolean} [o.down=false] - Face -Z instead of +Z, for the underside of a board.
 * @param {number} [o.round=8] - Sides of the rounded ends.
 * @return {BufferGeometry}
 */
export function ribbon( lines, width, { z = 0, down = false, round = 8 } = {} ) {

	const position = [];
	const face = ( ax, ay, bx, by, cx, cy ) => down ? position.push( ax, ay, z, cx, cy, z, bx, by, z ) : position.push( ax, ay, z, bx, by, z, cx, cy, z );
	lines.forEach( ( line, n ) => {

		const r = ( Array.isArray( width ) ? width[ n ] : width ) / 2;
		for ( let i = 0; i + 1 < line.length; i += 2 ) {

			const x = line[ i ], y = line[ i + 1 ];
			for ( let k = 1; k < round - 1; k ++ ) {

				const a = Math.PI * 2 / round, p = a / 2;
				face( x + r * Math.cos( p ), y + r * Math.sin( p ), x + r * Math.cos( p + k * a ), y + r * Math.sin( p + k * a ), x + r * Math.cos( p + ( k + 1 ) * a ), y + r * Math.sin( p + ( k + 1 ) * a ) );

			}

			if ( i + 3 >= line.length ) continue;
			const X = line[ i + 2 ], Y = line[ i + 3 ], l = Math.hypot( X - x, Y - y );
			if ( l < 1e-9 ) continue;
			const nx = - ( Y - y ) / l * r, ny = ( X - x ) / l * r;
			face( x - nx, y - ny, X - nx, Y - ny, X + nx, Y + ny );
			face( x - nx, y - ny, X + nx, Y + ny, x + nx, y + ny );

		}

	} );
	return flat( position, down );

}

/**
 * Flat geometry from a list of triangle corners, all facing up or all facing down.
 *
 * @param {Array<number>} position
 * @param {boolean} [down=false]
 * @return {BufferGeometry}
 */
export function flat( position, down = false ) {

	const g = new BufferGeometry(), normal = new Float32Array( position.length );
	for ( let i = 2; i < normal.length; i += 3 ) normal[ i ] = down ? - 1 : 1;
	g.setAttribute( 'position', new Float32BufferAttribute( position, 3 ) );
	g.setAttribute( 'normal', new Float32BufferAttribute( normal, 3 ) );
	g.userData.creased = true;
	return g;

}
