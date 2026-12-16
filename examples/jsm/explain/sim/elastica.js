const _elliptic = { K: 0, E: 0 };

/**
 * Complete elliptic integrals of the first and second kind by the arithmetic-geometric mean.
 *
 * @param {number} k - Modulus, below 1.
 * @param {{K: number, E: number}} out
 * @return {{K: number, E: number}}
 */
export function elliptic( k, out ) {

	let a = 1, b = Math.sqrt( 1 - k * k ), c = k, sum = c * c / 2, power = 0.5;
	for ( let i = 0; i < 12 && Math.abs( c ) > 1e-15; i ++ ) {

		const an = ( a + b ) / 2;
		c = ( a - b ) / 2;
		b = Math.sqrt( a * b );
		a = an;
		power *= 2;
		sum += power * c * c;

	}

	out.K = Math.PI / ( 2 * a );
	out.E = out.K * ( 1 - sum );
	return out;

}

/**
 * The exact shape of a slender rod, free to turn at both ends, whose ends have been pushed
 * towards each other: the elastica.
 *
 * @param {number} shortening - How far the ends have approached, as a fraction of the rod's length ( 0 to about 0.6 ).
 * @param {Float32Array} out - Receives x, y pairs along the rod for a rod of length 1 that starts at the origin.
 * @return {number} The force the rod pushes back with, as a multiple of the force at which it first buckles.
 */
export function elastica( shortening, out ) {

	const n = out.length / 2 - 1, e = _elliptic;
	if ( shortening <= 1e-7 ) {

		for ( let i = 0; i <= n; i ++ ) {

			out[ i * 2 ] = i / n;
			out[ i * 2 + 1 ] = 0;

		}

		return shortening > 0 ? 1 : 0;

	}

	let lo = 0, hi = 0.999;
	for ( let i = 0; i < 40; i ++ ) {

		const k = ( lo + hi ) / 2;
		elliptic( k, e );
		if ( 2 - 2 * e.E / e.K < shortening ) lo = k;
		else hi = k;

	}

	elliptic( lo, e );
	// the slope swings like a pendulum along the rod, starting from its largest value at the end
	const lambda = 2 * e.K, h = 1 / n / 4;
	let theta = 2 * Math.asin( lo ), rate = 0, x = 0, y = 0;
	out[ 0 ] = out[ 1 ] = 0;
	for ( let i = 1; i <= n; i ++ ) {

		for ( let s = 0; s < 4; s ++ ) {

			rate -= lambda * lambda * Math.sin( theta ) * h / 2;
			x += Math.cos( theta + rate * h / 2 ) * h;
			y += Math.sin( theta + rate * h / 2 ) * h;
			theta += rate * h;
			rate -= lambda * lambda * Math.sin( theta ) * h / 2;

		}

		out[ i * 2 ] = x;
		out[ i * 2 + 1 ] = y;

	}

	return ( 2 * e.K / Math.PI ) ** 2;

}
