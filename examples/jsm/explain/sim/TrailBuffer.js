/**
 * Fixed-length history of positions for several moving things, sampled on a fixed
 * interval of simulated time (never per frame, so trails look the same at any
 * refresh rate). A ring buffer: pushing is O(1) and nothing is copied.
 *
 * Breaks (teleports, respawns) are stored as NaN and split the trail.
 */
export class TrailBuffer {

	/**
	 * @param {number} tracks - Number of independent trails.
	 * @param {number} length - Samples kept per trail.
	 * @param {number} [dimensions=2]
	 * @param {number} [interval=0] - Simulated seconds between samples; 0 = sample on every `record`.
	 */
	constructor( tracks, length, dimensions = 2, interval = 0 ) {

		this.tracks = tracks;
		this.length = length;
		this.dimensions = dimensions;
		this.interval = interval;
		this.data = new Float32Array( tracks * length * dimensions ).fill( NaN );
		this.head = 0; // index of the newest sample
		this.filled = 0;
		this._clock = 0;

	}

	clear() {

		this.data.fill( NaN );
		this.head = 0;
		this.filled = 0;
		this._clock = 0;

	}

	/**
	 * Offers the current positions after `dt` simulated seconds; stores a sample when
	 * the interval has elapsed. `positions` is interleaved per track.
	 *
	 * @param {ArrayLike<number>} positions
	 * @param {number} [dt=0]
	 * @return {boolean} Whether a sample was stored.
	 */
	record( positions, dt = 0 ) {

		if ( this.interval > 0 ) {

			this._clock += dt;
			if ( this._clock < this.interval && this.filled > 0 ) return false;
			this._clock = this.filled > 0 ? this._clock % this.interval : 0;

		}

		this.push( positions );
		return true;

	}

	/**
	 * Stores one sample for every track unconditionally.
	 *
	 * @param {ArrayLike<number>} positions
	 */
	push( positions ) {

		const d = this.dimensions;
		this.head = ( this.head + 1 ) % this.length;
		for ( let t = 0; t < this.tracks; t ++ ) {

			const o = ( t * this.length + this.head ) * d;
			for ( let k = 0; k < d; k ++ ) this.data[ o + k ] = positions[ t * d + k ];

		}

		this.filled = Math.min( this.filled + 1, this.length );

	}

	/**
	 * Marks a break in one track's trail (the next sample starts a new piece).
	 *
	 * @param {number} track
	 */
	breakTrack( track ) {

		const d = this.dimensions;
		const o = ( track * this.length + this.head ) * d;
		for ( let k = 0; k < d; k ++ ) this.data[ o + k ] = NaN;

	}

	/**
	 * Sample `age` (0 = newest) of `track`, written into `out`.
	 *
	 * @param {number} track
	 * @param {number} age
	 * @param {Array<number>|Float32Array} out
	 * @return {boolean} False if the sample is missing or a break.
	 */
	get( track, age, out ) {

		if ( age >= this.filled ) return false;
		const d = this.dimensions;
		const i = ( this.head - age + this.length ) % this.length;
		const o = ( track * this.length + i ) * d;
		for ( let k = 0; k < d; k ++ ) out[ k ] = this.data[ o + k ];
		return ! Number.isNaN( out[ 0 ] );

	}

	/**
	 * Calls `fn(points, ages)` for each unbroken piece of `track`, newest first.
	 * `points` is a flat array of `dimensions`-tuples; `ages` are sample ages in [0, 1).
	 *
	 * @param {number} track
	 * @param {Function} fn
	 */
	forEachPiece( track, fn ) {

		const p = new Float32Array( this.dimensions );
		let pts = [], ages = [];
		for ( let a = 0; a < this.filled; a ++ ) {

			if ( this.get( track, a, p ) ) {

				for ( let k = 0; k < this.dimensions; k ++ ) pts.push( p[ k ] );
				ages.push( a / this.length );

			} else if ( pts.length ) {

				fn( pts, ages );
				pts = [];
				ages = [];

			}

		}

		if ( pts.length ) fn( pts, ages );

	}

}
