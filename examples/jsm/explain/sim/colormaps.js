import { Color } from 'naz.js';
import { label, labelSize, palette } from '../overlay.js';

/**
 * Colour maps for scalar fields, as GLSL functions and as JS lookups.
 *
 * @module explain/sim/colormaps
 */

/** Perceptually uniform dark-to-light map (seaborn "rocket" stops). */
export const ROCKET = [
	'#030510', '#1C112C', '#36183E', '#521E4D', '#701F57', '#8E1E5B', '#AD1758', '#CA1A50',
	'#E13243', '#EE543F', '#F37752', '#F5966D', '#F6B48E', '#F7D0B6', '#F9ECDD'
];

/** Blue-to-teal-to-yellow map for magnitudes on light backgrounds. */
export const OCEAN = [ '#0B1F3A', '#123F6B', '#1C6596', '#2A8BB0', '#3FAFB8', '#6CCBB0', '#A8DFA4', '#E8EFA2' ];

function stopsToVec3( stops ) {

	const c = new Color();
	return stops.map( ( s ) => {

		c.set( s );
		return `vec3( ${ c.r.toFixed( 5 ) }, ${ c.g.toFixed( 5 ) }, ${ c.b.toFixed( 5 ) } )`;

	} );

}

/**
 * GLSL source for `vec3 name( float t )`, a piecewise-linear map over `stops` for t in [0, 1].
 * Stops are converted with naz's colour management, so the output is linear-sRGB
 * like every other naz material colour.
 *
 * @param {string} name
 * @param {Array<string>} stops - CSS colours.
 * @return {string}
 */
export function glslColormap( name, stops ) {

	const v = stopsToVec3( stops );
	const n = v.length;
	let src = `vec3 ${ name }( float t ) {\n\tt = clamp( t, 0.0, 1.0 ) * ${ ( n - 1 ).toFixed( 1 ) };\n`;
	src += `\tconst vec3 c[ ${ n } ] = vec3[ ${ n } ]( ${ v.join( ', ' ) } );\n`;
	src += `\tint i = min( int( t ), ${ n - 2 } );\n\treturn mix( c[ i ], c[ i + 1 ], t - float( i ) );\n}\n`;
	return src;

}

/**
 * GLSL for a diverging pressure map that fades to transparent at zero, with
 * anti-aliased isolines. Returns straight (not premultiplied) RGBA; a field at
 * rest is transparent, so the page shows through it.
 *
 * `vec4 pressureColor( float p, float isolineSpacing, float isolineStrength, float pixelScale )`
 */
export function glslPressureMap( positive = '#E12C11', negative = '#2885C8' ) {

	const [ cp, cn ] = stopsToVec3( [ positive, negative ] );
	return /* glsl */`
vec4 pressureColor( float p, float spacing, float strength, float pixelScale ) {
	float a = min( 1.0, abs( p ) );
	a = a * a * ( 3.0 - 2.0 * a );
	float f = 1.0 / spacing;
	float l = fract( p * f );
	float d = length( vec2( dFdx( p ), dFdy( p ) ) ) * f * pixelScale;
	a += strength * ( smoothstep( 0.5 - 2.0 * d, 0.5 - d, l ) - smoothstep( 0.5 + d, 0.5 + 2.0 * d, l ) ) * step( 1e-4, abs( p ) );
	vec3 c = p > 0.0 ? ${ cp } : ${ cn };
	return vec4( c, min( 1.0, a ) );
}
`;

}

/**
 * JS lookup over `stops`, for 2D overlays and legends.
 *
 * @param {Array<string>} stops
 * @return {function(number): string} t in [0, 1] -> CSS colour.
 */
export function colormap( stops ) {

	const cols = stops.map( ( s ) => new Color( s ) );
	const out = new Color();
	return ( t ) => {

		const x = Math.min( Math.max( t, 0 ), 1 ) * ( cols.length - 1 );
		const i = Math.min( Math.floor( x ), cols.length - 2 );
		out.copy( cols[ i ] ).lerp( cols[ i + 1 ], x - i );
		return '#' + out.getHexString();

	};

}

const _bytes = new WeakMap(), _strips = new WeakMap();

/**
 * A colour map as bytes, for fields that are coloured on the CPU. It is made once for each map.
 *
 * @param {Array<string>} stops - CSS colours.
 * @return {Uint8ClampedArray} 256 triples of red, green and blue.
 */
export function colormapBytes( stops ) {

	let bytes = _bytes.get( stops );
	if ( bytes !== undefined ) return bytes;
	bytes = new Uint8ClampedArray( 768 );
	const a = new Color(), b = new Color(), n = stops.length - 1;
	for ( let i = 0; i < 256; i ++ ) {

		const x = i / 255 * n, k = Math.min( n - 1, Math.floor( x ) ), hex = a.set( stops[ k ] ).lerp( b.set( stops[ k + 1 ] ), x - k ).getHex();
		bytes[ 3 * i ] = hex >> 16;
		bytes[ 3 * i + 1 ] = ( hex >> 8 ) & 255;
		bytes[ 3 * i + 2 ] = hex & 255;

	}

	_bytes.set( stops, bytes );
	return bytes;

}

/** A colour map as a canvas one pixel high, to stretch into a bar. */
function strip( stops ) {

	let canvas = _strips.get( stops );
	if ( canvas !== undefined ) return canvas;
	canvas = document.createElement( 'canvas' );
	canvas.width = 256;
	canvas.height = 1;
	const ctx = canvas.getContext( '2d' ), image = ctx.createImageData( 256, 1 ), bytes = colormapBytes( stops );
	for ( let i = 0; i < 256; i ++ ) {

		for ( let c = 0; c < 3; c ++ ) image.data[ 4 * i + c ] = bytes[ 3 * i + c ];
		image.data[ 4 * i + 3 ] = 255;

	}

	ctx.putImageData( image, 0, 0 );
	_strips.set( stops, canvas );
	return canvas;

}

/**
 * The scale of a colour map as a rounded bar with a word at each end.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<string>} stops - CSS colours, such as `ROCKET`.
 * @param {number} x - Left of the bar, px.
 * @param {number} y - Top.
 * @param {number} w
 * @param {number} h
 * @param {Object} [o]
 * @param {string} [o.low] - Written before the bar.
 * @param {string} [o.high] - Written after it.
 * @param {string} [o.color] - Of the words; muted text by default.
 * @param {number} [o.size] - Of the words, px.
 * @param {?string} [o.border=null] - Outline of the bar.
 * @param {number} [o.halo=0] - Width of the words' halo, for a bar that lies on a picture.
 * @param {string} [o.haloColor]
 */
export function colorBar( ctx, stops, x, y, w, h, { low, high, color = palette().muted, size = labelSize( 15 ), border = null, halo = 0, haloColor = palette().paper } = {} ) {

	ctx.save();
	ctx.beginPath();
	ctx.roundRect( x, y, w, h, 3 );
	ctx.clip();
	ctx.drawImage( strip( stops ), x, y, w, h );
	ctx.restore();
	if ( border !== null ) {

		ctx.beginPath();
		ctx.roundRect( x, y, w, h, 3 );
		ctx.lineWidth = 1;
		ctx.strokeStyle = border;
		ctx.stroke();

	}

	if ( low ) label( ctx, low, x - 7, y + h / 2 + 0.5, { color, size, align: 'right', halo, haloColor } );
	if ( high ) label( ctx, high, x + w + 7, y + h / 2 + 0.5, { color, size, align: 'left', halo, haloColor } );

}
