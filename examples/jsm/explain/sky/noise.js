import { Data3DTexture, LinearFilter, RGFormat, RepeatWrapping, UnsignedByteType } from 'naz.js';

/**
 * A tiling 3D noise texture for clouds, made once on the CPU and shared.
 *
 * The red channel is Perlin–Worley noise: gradient noise for billowing shapes, eroded by
 * inverted cellular (Worley) noise, which gives the rounded cauliflower tops of cumulus. The
 * green channel is Worley noise three octaves finer, used to wear away the edges. Both wrap
 * on every axis, so the texture repeats without seams, and each channel is stretched to span
 * the whole range from 0 to 1.
 *
 * @module explain/sky/noise
 */

let shared = null;

/**
 * @param {number} [size=64] - Texels along each edge.
 * @return {Data3DTexture}
 */
export function cloudNoise( size = 64 ) {

	if ( shared && shared.image.width === size ) return shared;

	const n = size;
	const shape = new Float32Array( n * n * n ), detail = new Float32Array( n * n * n );
	const g4 = gradients( 4 ), g8 = gradients( 8 ), g16 = gradients( 16 );
	const f4 = features( 4 ), f8 = features( 8 ), f16 = features( 16 ), f32 = features( 32 );
	let i = 0;
	for ( let z = 0; z < n; z ++ ) for ( let y = 0; y < n; y ++ ) for ( let x = 0; x < n; x ++ ) {

		const u = ( x + 0.5 ) / n, v = ( y + 0.5 ) / n, w = ( z + 0.5 ) / n;
		// gradient noise, three octaves on periods 4, 8 and 16
		const perlin = 0.5 + 0.5 * ( 0.57 * gradient( u, v, w, g4 ) + 0.29 * gradient( u, v, w, g8 ) + 0.14 * gradient( u, v, w, g16 ) );
		const w4 = worley( u, v, w, f4 ), w8 = worley( u, v, w, f8 ), w16 = worley( u, v, w, f16 ), w32 = worley( u, v, w, f32 );
		const cells = 0.625 * w4 + 0.25 * w8 + 0.125 * w16;
		// Perlin–Worley: stretch the gradient noise so the cellular noise carves rounded lobes into it
		shape[ i ] = remap( perlin, cells - 1, 1, 0, 1 );
		detail[ i ++ ] = 0.625 * w8 + 0.25 * w16 + 0.125 * w32;

	}

	// stretch each channel so that its 2nd and 98th percentiles span the full range
	const data = new Uint8Array( n * n * n * 2 );
	for ( const [ channel, values ] of [[ 0, shape ], [ 1, detail ]] ) {

		const sorted = Float32Array.from( values ).sort();
		const lo = sorted[ Math.floor( sorted.length * 0.02 ) ], hi = sorted[ Math.floor( sorted.length * 0.98 ) ];
		for ( let k = 0; k < values.length; k ++ ) data[ k * 2 + channel ] = Math.round( clamp01( ( values[ k ] - lo ) / ( hi - lo ) ) * 255 );

	}

	const texture = new Data3DTexture( data, n, n, n );
	texture.format = RGFormat;
	texture.type = UnsignedByteType;
	texture.minFilter = texture.magFilter = LinearFilter;
	texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
	texture.unpackAlignment = 1;
	texture.needsUpdate = true;
	shared = texture;
	return texture;

}

const clamp01 = ( x ) => x < 0 ? 0 : x > 1 ? 1 : x;
const remap = ( x, a, b, c, d ) => c + ( x - a ) / ( b - a ) * ( d - c );
const fade = ( t ) => t * t * t * ( t * ( t * 6 - 15 ) + 10 );

// integer hash to [0, 1), repeatable
function hash( x, y, z, s ) {

	let h = ( x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177 ) | 0;
	h = Math.imul( h ^ ( h >>> 13 ), 1274126177 );
	h ^= h >>> 16;
	return ( h >>> 0 ) / 4294967296;

}

// A random unit gradient at every lattice point of a p × p × p lattice that wraps.
function gradients( p ) {

	const g = new Float32Array( p * p * p * 3 );
	for ( let c = 0; c < p * p * p; c ++ ) {

		const th = hash( c, p, 1, 3 ) * Math.PI * 2, z = 2 * hash( c, p, 2, 5 ) - 1, r = Math.sqrt( 1 - z * z );
		g[ c * 3 ] = r * Math.cos( th );
		g[ c * 3 + 1 ] = r * Math.sin( th );
		g[ c * 3 + 2 ] = z;

	}

	return { p, g };

}

// One random feature point in every cell of a p × p × p grid that wraps.
function features( p ) {

	const f = new Float32Array( p * p * p * 3 );
	for ( let c = 0; c < p * p * p * 3; c ++ ) f[ c ] = hash( c, p, 3, 7 );
	return { p, f };

}

const wrap = ( a, p ) => a < 0 ? a + p : a >= p ? a - p : a;

// Tiling gradient noise in about [-1, 1].
function gradient( u, v, w, { p, g } ) {

	const x = u * p, y = v * p, z = w * p;
	const x0 = Math.floor( x ), y0 = Math.floor( y ), z0 = Math.floor( z );
	const fx = x - x0, fy = y - y0, fz = z - z0;
	const dot = ( i, j, k ) => {

		const c = ( ( wrap( z0 + k, p ) * p + wrap( y0 + j, p ) ) * p + wrap( x0 + i, p ) ) * 3;
		return g[ c ] * ( fx - i ) + g[ c + 1 ] * ( fy - j ) + g[ c + 2 ] * ( fz - k );

	};

	const ux = fade( fx ), uy = fade( fy ), uz = fade( fz );
	const lerp = ( a, b, t ) => a + ( b - a ) * t;
	const x00 = lerp( dot( 0, 0, 0 ), dot( 1, 0, 0 ), ux ), x10 = lerp( dot( 0, 1, 0 ), dot( 1, 1, 0 ), ux );
	const x01 = lerp( dot( 0, 0, 1 ), dot( 1, 0, 1 ), ux ), x11 = lerp( dot( 0, 1, 1 ), dot( 1, 1, 1 ), ux );
	return lerp( lerp( x00, x10, uy ), lerp( x01, x11, uy ), uz ) * 1.6;

}

// Tiling inverted Worley noise in [0, 1]: 1 at a feature point, falling to 0 between them.
function worley( u, v, w, { p, f } ) {

	const x = u * p, y = v * p, z = w * p;
	const cx = Math.floor( x ), cy = Math.floor( y ), cz = Math.floor( z );
	let best = 9;
	for ( let k = - 1; k <= 1; k ++ ) for ( let j = - 1; j <= 1; j ++ ) for ( let i = - 1; i <= 1; i ++ ) {

		const a = cx + i, b = cy + j, c = cz + k;
		const o = ( ( wrap( c, p ) * p + wrap( b, p ) ) * p + wrap( a, p ) ) * 3;
		const dx = a + f[ o ] - x, dy = b + f[ o + 1 ] - y, dz = c + f[ o + 2 ] - z;
		const d = dx * dx + dy * dy + dz * dz;
		if ( d < best ) best = d;

	}

	return 1 - Math.min( Math.sqrt( best ), 1 );

}
