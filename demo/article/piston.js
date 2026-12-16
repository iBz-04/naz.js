// The piston and its rings: what the parts of a piston are called, how a ring fits its bore and how the rings seal.
import { OrthographicCamera, Quaternion, Euler, Vector3 } from 'naz.js';
import { Figure, Section, palette, parts, withAlpha, label, labelSize, line, arrow, circle, smoothstep, logLerp, clamp } from 'naz.js/explain';
import { stage, part, IRON } from './common.js';

const TAU = Math.PI * 2;

// --- parts built here ----------------------------------------------------------

/**
 * A piston ring as a closed hoop turned from its cross-section, for views that cut through it.
 * The section is given about the ring's own mid-height, with the cylinder wall at `bore / 2`.
 *
 * @param {'top'|'second'|'oil'} kind - A barrel-faced top ring, a taper-faced second ring that
 *     scrapes on its lower edge, or an oil control ring with two narrow rails and a channel between them.
 * @param {Object} [o]
 * @param {number} [o.bore=86]
 * @param {number} [o.height=1.1]
 * @param {number} [o.radial=3.1] - Wall thickness of the ring.
 * @return {BufferGeometry}
 */
export function ringSectionGeometry( kind, { bore = 86, height = 1.1, radial = 3.1 } = {} ) {

	const R = bore / 2, r = R - radial, h = height / 2;
	const profile = kind === 'top' ? [[ r, - h ], [ R - 0.25, - h ], [ R, - h * 0.5 ], [ R, h * 0.5 ], [ R - 0.25, h ], [ r + 0.3, h ], [ r, h - 0.3 ], [ r, - h ]] :
		kind === 'second' ? [[ r, - h ], [ R, - h ], [ R - 0.3, h ], [ r, h ], [ r, - h ]] :
			[[ r, - h ], [ R - 0.2, - h ], [ R, - h + 0.15 ], [ R, - h + 0.5 ], [ R - 1.1, - h + 0.95 ], [ R - 1.1, h - 0.95 ], [ R, h - 0.5 ], [ R, h - 0.15 ], [ R - 0.2, h ], [ r, h ], [ r, - h ]];
	return parts.revolve( profile, 96 );

}

/**
 * A split ring that can be sprung open: the ring is modelled closed to its working gap in the bore,
 * and `open` bends it about its back to any wider gap while keeping its length, the way a real ring
 * relaxes when it is taken out of the cylinder.
 */
class FlexRing {

	/**
	 * @param {Mesh} mesh - A ring from `parts.pistonRingGeometry`, made with `inkedMesh`.
	 * @param {number} bore
	 * @param {number} gap - The working gap the geometry was built with, in millimetres round the bore.
	 */
	constructor( mesh, bore, gap ) {

		this.mesh = mesh;
		this.radius = bore / 2;
		this.length = TAU * this.radius - gap; // round the outside of the ring, which bending does not change
		this.gap = gap;
		this.position = mesh.geometry.attributes.position;
		this.normal = mesh.geometry.attributes.normal;
		this.edges = mesh.children.find( ( child ) => child.isLineSegments2 ).geometry.attributes.instanceStart.data;
		this.rest = [ this.position.array.slice(), this.normal.array.slice(), this.edges.array.slice() ];
		mesh.traverse( ( o ) => {

			o.frustumCulled = false;

		} );

	}

	/** Radius of the ring's outside when its ends stand `gap` millimetres apart. */
	radiusAt( gap ) {

		return ( this.length + gap ) / TAU;

	}

	/**
	 * Springs the ring to an end gap of `gap` millimetres.
	 *
	 * @param {number} gap
	 */
	open( gap ) {

		if ( gap === this.gap ) return;
		this.gap = gap;
		const grow = this.radiusAt( gap ) - this.radius, k = this.radius / ( this.radius + grow );
		const [ p0, n0, e0 ] = this.rest, p = this.position.array, n = this.normal.array, e = this.edges.array;
		for ( let i = 0; i < p0.length; i += 3 ) {

			// angle from the back of the ring, which stays where it is; the gap is at +X
			const a = Math.atan2( p0[ i + 2 ], - p0[ i ] ), r = Math.hypot( p0[ i ], p0[ i + 2 ] ) + grow, c = Math.cos( a * k - a ), s = Math.sin( a * k - a );
			p[ i ] = - r * Math.cos( a * k );
			p[ i + 2 ] = r * Math.sin( a * k );
			n[ i ] = n0[ i ] * c + n0[ i + 2 ] * s;
			n[ i + 2 ] = n0[ i + 2 ] * c - n0[ i ] * s;

		}

		for ( let i = 0; i < e0.length; i += 3 ) {

			const a = Math.atan2( e0[ i + 2 ], - e0[ i ] ), r = Math.hypot( e0[ i ], e0[ i + 2 ] ) + grow;
			e[ i ] = - r * Math.cos( a * k );
			e[ i + 2 ] = r * Math.sin( a * k );

		}

		this.position.needsUpdate = this.normal.needsUpdate = this.edges.needsUpdate = true;

	}

}

// --- helpers -------------------------------------------------------------------

const _p = /*@__PURE__*/ new Vector3();

/** Projects a point given in `root`'s coordinates to the figure's pixels, into `out`. */
function toScreen( root, camera, f, x, y, z, out ) {

	_p.set( x, y, z ).applyMatrix4( root.matrixWorld ).project( camera );
	out.x = ( _p.x * 0.5 + 0.5 ) * f.width;
	out.y = ( - _p.y * 0.5 + 0.5 ) * f.height;
	return out;

}

// The features of a piston that the first figure names. Each can be pointed at in several places that look
// alike, as [ point, the way its surface faces, the way its leader runs ], and the best placed one is used:
// the one facing the reader most squarely, or, given an `aim`, the one turned that far away and leaning to the right.
const S = Math.SQRT1_2, R = 42.8, EIGHTHS = [ 0, 1, 2, 3, 4, 5, 6, 7 ].map( ( i ) => i * Math.PI / 4 );
const FEATURES = [
	{ text: 'crown', spots: [[[ 0, 34.9, 0 ], [ 0, 1, 0 ], [ 0, 1, 0 ]]] },
	{ text: 'ring grooves', aim: 0.5, spots: EIGHTHS.map( ( a ) => [[ R * Math.cos( a ), 25.3, R * Math.sin( a ) ], [ Math.cos( a ), 0, Math.sin( a ) ], [ Math.cos( a ), 0.5, Math.sin( a ) ]] ) },
	{ text: 'skirt', spots: [ 1, - 1 ].map( ( side ) => [[ side * R, - 5, 0 ], [ side, 0, 0 ], [ side, - 0.6, 0 ]] ) },
	{ text: 'pin boss', spots: [ 1, - 1 ].map( ( side ) => [[ - side * 12.5 * S, - 12.5 * S, side * 27 ], [ 0, 0, side ], [ - side * 0.45, - 0.7, side ]] ) }
];

// --- figures ---------------------------------------------------------------------

export const figures = [
	{
		id: 'piston',
		title: 'The piston',
		text: 'A piston is a light aluminium cup turned upside down: the gas pushes on its <span class="naz-c0">crown</span>, three grooves below the crown hold the rings that seal it against the cylinder, the two curved faces of its skirt keep it square in the bore, and the bosses inside its flat sides carry the pin that joins it to the rod.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ 0.32, - 0.62, 0 ] } ), centre = new Vector3( 0, 9, 0 ), a = { x: 0, y: 0 }, b = { x: 0, y: 0 }, v = new Vector3(), leader = withAlpha( P.ink, 0.8 );
			s.root.add( part( parts.pistonGeometry(), P.c0 ) );
			return new Figure( container, {
				aspect: 1.3,
				control: s.control,
				label: 'A piston on its own, with its crown, ring grooves, skirt and pin boss named',
				draw( f, ctx ) {

					s.frame( f, 74, centre );
					f.renderScene( s.scene, s.camera );
					const size = labelSize( 18 );
					for ( const feature of FEATURES ) {

						// the best placed spot; the name fades as it turns away, or as another spot takes over
						let best = null, facing = 0, score = - 9, next = - 9;
						for ( const spot of feature.spots ) {

							v.fromArray( spot[ 1 ] ).applyQuaternion( s.root.quaternion );
							const rank = feature.aim === undefined ? v.z : 0.25 * v.x - Math.abs( v.z - feature.aim );
							if ( rank > score ) {

								next = score;
								score = rank;
								facing = v.z;
								best = spot;

							} else if ( rank > next ) next = rank;

						}

						const alpha = smoothstep( 0.05, 0.28, facing ) * smoothstep( 0, 0.12, score - next );
						if ( alpha <= 0 ) continue;
						const at = best[ 0 ], along = best[ 2 ], reach = 30;
						toScreen( s.root, s.camera, f, at[ 0 ], at[ 1 ], at[ 2 ], a );
						toScreen( s.root, s.camera, f, at[ 0 ] + along[ 0 ] * reach, at[ 1 ] + along[ 1 ] * reach, at[ 2 ] + along[ 2 ] * reach, b );
						b.x = clamp( b.x, 30, f.width - 30 );
						b.y = clamp( b.y, size * 2, f.height - size * 2 );
						// the name sits just beyond the end of its leader, and never leaves the figure
						const d = Math.hypot( b.x - a.x, b.y - a.y ), ux = d > 1 ? ( b.x - a.x ) / d : 0, uy = d > 1 ? ( b.y - a.y ) / d : - 1, half = feature.text.length * size * 0.27;
						const x = clamp( b.x + ux * ( half + 8 ), half + 6, f.width - half - 6 ), y = clamp( b.y + uy * ( size * 0.5 + 8 ), size, f.height - size );
						ctx.globalAlpha = alpha;
						line( ctx, a.x, a.y, b.x, b.y, leader, 1.3 );
						circle( ctx, a.x, a.y, 3, P.ink );
						ctx.globalAlpha = 1;
						label( ctx, feature.text, x, y, { color: P.text, size, alpha } );

					}

				}
			} );

		}
	},
	{
		id: 'ring-gap',
		title: 'Fitting a ring',
		text: 'A <span class="naz-c5">piston ring</span> is a springy hoop of iron with a split in it, made a little larger than the bore, so that squeezing it into the cylinder, as the slider does here with a short length of bore cut away, leaves it pressing outwards against the wall all the way round, with its ends almost touching across a small gap that gives the ring room to grow as it heats up.',
		controls: [ 'slider' ],
		build( container, squeezeEl ) {

			const P = palette(), BORE = 86, FREE = 10, WORKING = 0.35, HEIGHT = 1.5;
			const s = stage( { euler: [ 0.5, - 1.02, 0 ], drag: false } ), section = new Section( s.root, { normal: new Vector3( - 1, 0, 0 ) } ), centre = new Vector3( 0, 31, 0 ), close = new Vector3();
			const sleeve = part( parts.revolve( [[ 43, 0 ], [ 52, 0 ], [ 52, 40 ], [ 44.6, 40 ], [ 43, 37.6 ], [ 43, 0 ]], 96 ), IRON );
			section.add( sleeve, { angle: 45, spacing: 3 } );
			const ring = new FlexRing( part( parts.pistonRingGeometry( { bore: BORE, height: HEIGHT, radial: 3.3, gap: WORKING / ( BORE / 2 ) * 180 / Math.PI } ), P.c5 ), BORE, WORKING );
			s.root.add( sleeve, ring.mesh );
			// a second camera looks at the gap from outside the ring and a little above, so that the far side of the ring is not seen through it
			const zoom = new OrthographicCamera( - 1, 1, 1, - 1, 1, 4000 ), TILT = 0.4, square = new Quaternion().setFromEuler( new Euler( TILT, - Math.PI / 2, 0 ) ), spot = { x: 0, y: 0 }, rule = withAlpha( P.ink, 0.7 );
			zoom.position.set( 0, 0, 2000 );

			const fig = new Figure( container, {
				aspect: 1.5,
				label: 'A piston ring being squeezed into a short length of bore, with a close view of its end gap closing',
				params: { t: 0 },
				draw( f, ctx ) {

					const t = f.params.t, squeezed = smoothstep( 0, 0.56, t ), lowered = smoothstep( 0.5, 1, t );
					// the gap closes fast at first and slowly at the end, as it would to the eye
					const gap = FREE + ( WORKING - FREE ) * ( 1 - ( 1 - squeezed ) * ( 1 - squeezed ) ), radius = ring.radiusAt( gap ), y = 66 - 44 * lowered;
					ring.open( gap );
					ring.mesh.position.y = y;

					// the whole scene, set to the left to leave room for the close view
					s.frame( f, 60, centre );
					const shift = 0.17 * ( s.camera.right - s.camera.left );
					s.camera.left += shift;
					s.camera.right += shift;
					s.camera.updateProjectionMatrix();
					section.update();
					f.renderScene( s.scene, s.camera );
					toScreen( s.root, s.camera, f, radius, y, 0, spot );

					// the close view, in a frame of its own
					const w = Math.round( f.width * 0.37 ), h = Math.round( w / 1.45 ), x = f.width - w - 8, top = 8, half = logLerp( 8, 2, squeezed ), k = h / 2 / half;
					zoom.left = - half * w / h;
					zoom.right = half * w / h;
					zoom.top = half;
					zoom.bottom = - half;
					zoom.updateProjectionMatrix();
					s.frame( f, half, close.set( radius, y - 0.36 * half, 0 ), square );
					section.update();
					line( ctx, spot.x, spot.y, x, top + h, rule, 1.2 );
					circle( ctx, spot.x, spot.y, 9, null, rule, 1.2 );
					ctx.fillStyle = P.paper;
					ctx.fillRect( x, top, w, h );
					f.renderScene( s.scene, zoom, x, top, w, h );
					ctx.strokeStyle = rule;
					ctx.lineWidth = 1.2;
					ctx.strokeRect( x, top, w, h );

					// the gap, measured between the two ends
					const cx = x + w / 2, x0 = cx - gap / 2 * k, x1 = cx + gap / 2 * k, bottom = top + h / 2 + ( HEIGHT / 2 - 0.36 * half ) * Math.cos( TILT ) * k, ya = bottom + 15, size = labelSize( 17 );
					line( ctx, x0, bottom + 4, x0, ya + 7, rule, 1.2 );
					line( ctx, x1, bottom + 4, x1, ya + 7, rule, 1.2 );
					arrow( ctx, x0 - 26, ya, x0, ya, P.ink, { width: 1.5, headWidth: 7, headLength: 9 } );
					arrow( ctx, x1 + 26, ya, x1, ya, P.ink, { width: 1.5, headWidth: 7, headLength: 9 } );
					label( ctx, `${ gap.toFixed( gap < 1 ? 2 : 1 ) } mm`, cx, ya + size * 1.15, { color: P.ink, size, weight: 600 } );

				}
			} );
			fig.slider( squeezeEl, 't', { label: 'Squeezing the ring into the bore', value: 0, color: P.c5, format: ( t ) => `${ Math.round( t * 100 ) } percent` } );
			return fig;

		}
	},
	{
		id: 'ring-seal',
		title: 'How the rings seal',
		text: 'Cut through the side of the piston and you can see the rings at work in their grooves: the <span class="naz-c5">top ring</span> and the <span class="naz-c1">second ring</span> hold the gas above the piston, the <span class="naz-c3">oil ring</span> below them wipes all but a film of oil off the wall with its two thin rails, and because each ring has a little room in its groove, the wall drags it from one side of the groove to the other every time the piston turns round.',
		controls: [],
		build( container ) {

			const P = palette(), CX = 47.5, CY = 27, HALF = 12, PLAY = 0.3;
			const s = stage( { euler: [ 0, 0, 0 ], drag: false } ), section = new Section( s.root ), centre = new Vector3( CX, CY, 0 );
			const pistonG = parts.pistonGeometry(), piston = part( pistonG, P.c0 ), liner = part( parts.revolve( [[ 43, - 60 ], [ 51, - 60 ], [ 51, 90 ], [ 43, 90 ], [ 43, - 60 ]], 96 ), IRON );
			section.add( piston, { angle: 45, spacing: 1.1 } ).add( liner, { angle: 60, spacing: 1.5 } );
			s.root.add( piston, liner );
			// oil ring, second ring, top ring: the order of the piston's grooves, from the lowest up
			const rings = [[ 'oil', P.c3, 'oil control ring' ], [ 'second', P.c1, 'second compression ring' ], [ 'top', P.c5, 'top compression ring' ]].map( ( [ kind, color, text ], i ) => {

				const groove = pistonG.userData.rings[ i ], mesh = part( ringSectionGeometry( kind, { height: groove.height - PLAY } ), color );
				section.add( mesh, { angle: - 45, spacing: 0.45, contrast: 0.22 } );
				s.root.add( mesh );
				return { mesh, seat: groove.y, color, text, row: groove.y + ( i - 1 ) * 1.3 };

			} );
			const leader = withAlpha( P.ink, 0.75 );

			return new Figure( container, {
				aspect: 1.5,
				animated: true,
				label: 'A section through the side of a piston, its three rings shuttling in their grooves against the cylinder wall',
				params: { phase: 0, lift: 0, top: 0, second: 0, oil: 0 },
				update( f, dt ) {

					// the wall holds each ring still until a side of its groove comes up against it
					const p = f.params, lift = 1.7 * Math.sin( p.phase += dt * 2.1 ), moved = lift - p.lift, limit = PLAY / 2;
					p.lift = lift;
					p.top = clamp( p.top - moved, - limit, limit );
					p.second = clamp( p.second - moved, - limit, limit );
					p.oil = clamp( p.oil - moved, - limit, limit );

				},
				draw( f, ctx ) {

					const p = f.params, k = f.height / 2 / HALF, ox = f.width / 2 - CX * k, oy = f.height / 2 + CY * k, size = labelSize( 16 );
					piston.position.y = p.lift;
					rings[ 0 ].mesh.position.y = p.lift + rings[ 0 ].seat + p.oil;
					rings[ 1 ].mesh.position.y = p.lift + rings[ 1 ].seat + p.second;
					rings[ 2 ].mesh.position.y = p.lift + rings[ 2 ].seat + p.top;
					s.frame( f, HALF, centre );
					section.update();
					f.renderScene( s.scene, s.camera );

					// names beside the wall, each tied to its ring as it moves
					const xl = ox + 52.6 * k;
					for ( const ring of rings ) {

						const xa = ox + 41.6 * k, ya = oy - ring.mesh.position.y * k, yl = oy - ring.row * k;
						line( ctx, xa, ya, xl - 5, yl, leader, 1.3 );
						circle( ctx, xa, ya, 3, P.ink );
						label( ctx, ring.text, xl, yl, { color: ring.color, size, align: 'left' } );

					}

					label( ctx, 'piston', ox + 33.2 * k, oy - ( p.lift + 32.4 ) * k, { color: P.text, size, haloColor: P.c0 } );
					label( ctx, 'cylinder wall', ox + 52.6 * k, oy - 36.5 * k, { color: P.text, size, align: 'left' } );
					line( ctx, ox + 49 * k, oy - 36.5 * k, ox + 52.6 * k - 5, oy - 36.5 * k, leader, 1.3 );
					circle( ctx, ox + 49 * k, oy - 36.5 * k, 3, P.ink );

				}
			} );

		}
	}
];
