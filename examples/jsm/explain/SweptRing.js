import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { HeadlightMaterial, silhouette, tint } from './materials.js';
import { getStage } from './Stage.js';
import { smoothstep } from './math.js';

const TAU = Math.PI * 2;

/**
 * A ring swept from a cross-section: closed outlines carried round an axle that lies along Z, shaded smooth where
 * the outline is smooth and inked along its corners. The cross-section may differ from station to
 * station, so the same ring can be a rigid rim or a tyre flattened where it meets the ground, and
 * it stays a closed solid that a `Section` can cut.
 */
export class SweptRing {

	/**
	 * @param {Array<{points: Array<Array<number>>, hole: (boolean|undefined)}>} loops - Outlines of [ z, radius ] pairs; mark the outline of a hollow as a hole.
	 * @param {Object} [o]
	 * @param {string} [o.color]
	 * @param {number|Array<number>} [o.stations=96] - How many cross-sections, evenly spaced, or their angles from the lowest point of the wheel.
	 * @param {number} [o.crease=35] - Corners of the outline sharper than this many degrees are inked.
	 * @param {number} [o.width=1.2] - Line width, CSS px.
	 */
	constructor( loops, { color = '#cccccc', stations = 96, crease = 35, width = 1.2 } = {} ) {

		const angles = typeof stations === 'number' ? Array.from( { length: stations }, ( _, i ) => i * TAU / stations ) : stations, S = angles.length;
		let count = 0;
		for ( const loop of loops ) count += loop.points.length;
		const base = new Float32Array( count * 2 ), source = [], incoming = new Int32Array( count ), outgoing = new Int32Array( count ), creased = [], index = [];
		const limit = Math.cos( crease * Math.PI / 180 );
		let start = 0;
		for ( const loop of loops ) {

			const pts = loop.points, n = pts.length;
			let area = 0;
			for ( let j = 0; j < n; j ++ ) {

				const p = pts[ j ], q = pts[ ( j + 1 ) % n ], o = pts[ ( j + n - 1 ) % n ];
				base[ ( start + j ) * 2 ] = p[ 0 ];
				base[ ( start + j ) * 2 + 1 ] = p[ 1 ];
				area += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ];
				const ax = p[ 0 ] - o[ 0 ], ay = p[ 1 ] - o[ 1 ], bx = q[ 0 ] - p[ 0 ], by = q[ 1 ] - p[ 1 ];
				incoming[ start + j ] = source.length;
				source.push( start + j );
				if ( ( ax * bx + ay * by ) / ( Math.hypot( ax, ay ) * Math.hypot( bx, by ) ) < limit ) {

					creased.push( source.length );
					source.push( start + j ); // a corner: one vertex for each of the faces that meet in it

				}

				outgoing[ start + j ] = source.length - 1;

			}

			loop._start = start;
			loop._flip = ( area > 0 ) === !! loop.hole; // faces must look out of the solid and into its hollows
			start += n;

		}

		const V = source.length;
		for ( const loop of loops ) {

			const n = loop.points.length;
			for ( let i = 0; i < S; i ++ ) {

				const i1 = ( i + 1 ) % S;
				for ( let j = 0; j < n; j ++ ) {

					const a = i * V + outgoing[ loop._start + j ], b = i * V + incoming[ loop._start + ( j + 1 ) % n ];
					const c = i1 * V + incoming[ loop._start + ( j + 1 ) % n ], d = i1 * V + outgoing[ loop._start + j ];
					if ( loop._flip ) index.push( a, c, b, a, d, c );
					else index.push( a, b, c, a, c, d );

				}

			}

		}

		this.base = base;
		this.points = new Float32Array( count * 2 ); // the cross-section being laid down, for `shape` to fill
		this.angles = angles;
		this.source = source;
		this.creased = creased;
		this.perStation = V;
		const geometry = this.geometry = new BufferGeometry();
		geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( S * V * 3 ), 3 ).setUsage( DynamicDrawUsage ) );
		geometry.setAttribute( 'normal', new BufferAttribute( new Float32Array( S * V * 3 ), 3 ).setUsage( DynamicDrawUsage ) );
		geometry.setIndex( new BufferAttribute( new Uint32Array( index ), 1 ) );
		geometry.userData.creased = true;

		const ink = tint( color, 0.6 );
		const mesh = this.mesh = new Mesh( geometry, new HeadlightMaterial( { color, cap: 'none' } ) );
		mesh.add( silhouette( geometry, { width, color: ink } ) );
		const lines = new LineSegmentsGeometry();
		lines.setPositions( new Float32Array( Math.max( 1, creased.length ) * S * 6 ) );
		lines.attributes.instanceStart.data.setUsage( DynamicDrawUsage );
		this.lines = new LineSegments2( lines, new LineMaterial( { color: ink, linewidth: width * getStage().pixelRatio, worldUnits: false, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 2 } ) );
		this.lines.renderOrder = 1;
		mesh.add( this.lines );
		mesh.userData.ink = ink;
		for ( const o of [ mesh, ...mesh.children ] ) o.frustumCulled = false;
		this.sections = [];
		this.update();

	}

	/**
	 * Lays the ring down again.
	 *
	 * @param {function(number, number, Float32Array, Float32Array):void} [shape] - Called for every station with its index, its angle,
	 *     the z, radius pairs to fill and the outlines the ring was made from; without it the ring is the same all the way round.
	 * @return {SweptRing}
	 */
	update( shape = null ) {

		const { base, points, angles, source, perStation: V, geometry } = this, position = geometry.attributes.position.array, S = angles.length;
		for ( let i = 0; i < S; i ++ ) {

			if ( shape ) shape( i, angles[ i ], points, base );
			const from = shape ? points : base, sin = Math.sin( angles[ i ] ), cos = Math.cos( angles[ i ] );
			for ( let v = 0; v < V; v ++ ) {

				const z = from[ source[ v ] * 2 ], r = from[ source[ v ] * 2 + 1 ], o = ( i * V + v ) * 3;
				position[ o ] = r * sin;
				position[ o + 1 ] = - r * cos;
				position[ o + 2 ] = z;

			}

		}

		geometry.attributes.position.needsUpdate = true;
		geometry.computeVertexNormals();
		geometry.attributes.normal.needsUpdate = true;
		const data = this.lines.geometry.attributes.instanceStart.data, out = data.array;
		let m = 0;
		for ( const v of this.creased ) for ( let i = 0; i < S; i ++ ) {

			const a = ( i * V + v ) * 3, b = ( ( i + 1 ) % S * V + v ) * 3;
			for ( let c = 0; c < 3; c ++ ) {

				out[ m + c ] = position[ a + c ];
				out[ m + 3 + c ] = position[ b + c ];

			}

			m += 6;

		}

		data.needsUpdate = true;
		for ( const section of this.sections ) for ( const e of section.entries ) if ( e.mesh === this.mesh ) e.key[ 0 ] = NaN; // its contour must be traced again
		return this;

	}

	/**
	 * Has a section cut the ring open, and keeps the cut's outline true when the ring changes shape.
	 *
	 * @param {Section} section
	 * @param {Object} [options]
	 */
	cut( section, options ) {

		section.add( this.mesh, options );
		this.sections.push( section );
		return this;

	}

}

/**
 * Angles for the stations of a ring, close together near one place and far apart elsewhere, so
 * that a close view of that place shows a round ring without the whole of it being finely made.
 *
 * @param {number} at - Angle from the lowest point of the wheel, radians.
 * @param {number} [span=0.4] - Half the stretch that is finely made.
 * @param {number} [fine=0.02] - Spacing there.
 * @param {number} [coarse=0.09] - Spacing far away.
 * @return {Array<number>}
 */
export function stationsNear( at, span = 0.4, fine = 0.02, coarse = 0.09 ) {

	const steps = [];
	let sum = 0;
	for ( let d = - Math.PI; d < Math.PI; ) {

		const step = fine + ( coarse - fine ) * smoothstep( span, span * 2.5, Math.abs( d ) );
		steps.push( step );
		d += step;
		sum += step;

	}

	let a = at - Math.PI;
	return steps.map( ( step ) => {

		const here = a;
		a += step * TAU / sum;
		return here;

	} );

}
