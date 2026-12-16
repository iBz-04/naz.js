import { smoothstep } from '../math.js';

/**
 * A fixed pool of markers, each with a short record of where it has been, kept in the wing's
 * axes. What moves a marker is up to the figure; this keeps the records and draws them.
 */
export class Streaks {

	/**
	 * @param {number} count - Markers in the pool.
	 * @param {number} [trail=22] - Places remembered per marker.
	 */
	constructor( count, trail = 22 ) {

		this.count = count;
		this.trail = trail;
		this.x = new Float32Array( count );
		this.y = new Float32Array( count );
		this.age = new Float32Array( count ).fill( - 1 ); // negative: not in use
		this.life = new Float32Array( count );
		this.a = new Float64Array( count ); // four numbers of state for whatever moves the marker
		this.b = new Float64Array( count );
		this.c = new Float64Array( count );
		this.d = new Float64Array( count );
		this.flag = new Uint8Array( count );
		this.tx = new Float32Array( count * trail );
		this.ty = new Float32Array( count * trail );
		this.head = new Uint16Array( count );
		this.length = new Uint16Array( count );

	}

	/**
	 * Puts a marker somewhere and starts its record afresh.
	 *
	 * @param {number} m - Which marker.
	 * @param {number} x
	 * @param {number} y
	 * @param {number} life - Seconds until it is withdrawn.
	 */
	start( m, x, y, life ) {

		this.x[ m ] = x;
		this.y[ m ] = y;
		this.age[ m ] = 0;
		this.life[ m ] = life;
		this.head[ m ] = 0;
		this.length[ m ] = 0;
		this.flag[ m ] = 0;

	}

	/**
	 * Adds the marker's present place to its record.
	 *
	 * @param {number} m
	 */
	record( m ) {

		const T = this.trail, h = this.head[ m ];
		this.tx[ m * T + h ] = this.x[ m ];
		this.ty[ m * T + h ] = this.y[ m ];
		this.head[ m ] = ( h + 1 ) % T;
		if ( this.length[ m ] < T ) this.length[ m ] ++;

	}

	/** Withdraws every marker. */
	clear() {

		this.age.fill( - 1 );

	}

	/**
	 * How visible a marker is: it fades in when released and out before it is withdrawn.
	 *
	 * @param {number} m
	 */
	fade( m ) {

		const age = this.age[ m ];
		return age < 0 ? 0 : smoothstep( 0, 0.12, age ) * ( 1 - smoothstep( this.life[ m ] - 0.35, this.life[ m ], age ) );

	}

	_path( ctx, view, m, from, to ) {

		const T = this.trail, n = this.length[ m ], h = this.head[ m ];
		if ( from >= n ) return;
		// the streak runs from the marker back through its record, newest first
		if ( from === 0 ) {

			view.put( this.x[ m ], this.y[ m ] );
			ctx.moveTo( view.X, view.Y );

		}

		for ( let i = from === 0 ? 0 : from - 1; i < Math.min( to, n ); i ++ ) {

			const k = m * T + ( h - 1 - i + 2 * T ) % T;
			view.put( this.tx[ k ], this.ty[ k ] );
			if ( i === from - 1 ) ctx.moveTo( view.X, view.Y ); else ctx.lineTo( view.X, view.Y );

		}

	}

	/**
	 * Draws markers `first` to `last - 1`: streaks that thin out towards their old end, then the dots.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {Object} view - Has `put( x, y )`, which leaves the place on the figure in its `X` and `Y`, as `wingView` does.
	 * @param {string} color
	 * @param {number} [first=0]
	 * @param {number} [last=this.count]
	 * @param {number} [radius=1.7]
	 * @param {number} [strength=0.5]
	 * @param {number} [stride=1] - Draw only every so many markers, for figures too small to hold them all.
	 */
	draw( ctx, view, color, first = 0, last = this.count, radius = 1.7, strength = 0.5, stride = 1 ) {

		const T = this.trail, bands = 3;
		ctx.lineWidth = radius * 0.8;
		ctx.strokeStyle = color;
		ctx.fillStyle = color;
		for ( let band = 0; band < bands; band ++ ) {

			const from = Math.floor( band * T / bands ), to = Math.floor( ( band + 1 ) * T / bands ), alpha = strength * ( 1 - band / bands );
			// markers at full strength share one path; the few that are fading are stroked on their own
			ctx.globalAlpha = alpha;
			ctx.beginPath();
			for ( let m = first; m < last; m += stride ) if ( this.age[ m ] >= 0 && this.fade( m ) > 0.98 ) this._path( ctx, view, m, from, to );
			ctx.stroke();
			for ( let m = first; m < last; m += stride ) {

				if ( this.age[ m ] < 0 ) continue;
				const fade = this.fade( m );
				if ( fade > 0.98 || fade <= 0 ) continue;
				ctx.globalAlpha = alpha * fade;
				ctx.beginPath();
				this._path( ctx, view, m, from, to );
				ctx.stroke();

			}

		}

		for ( let m = first; m < last; m += stride ) {

			if ( this.age[ m ] < 0 ) continue;
			view.put( this.x[ m ], this.y[ m ] );
			ctx.globalAlpha = this.fade( m ) * Math.min( 1, strength * 1.7 );
			ctx.beginPath();
			ctx.arc( view.X, view.Y, radius, 0, Math.PI * 2 );
			ctx.fill();

		}

		ctx.globalAlpha = 1;

	}

}
