// The silicon: turned over to show its circuits, with the blocks that can be told apart.
import { Group, Mesh, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, electronics, inkedMesh, label, labelSize, lettering, palette, place, shade, smoothstep } from 'naz.js/explain';
import { stage } from '../../common.js';
import { keeper, shape } from '../microcontrollers/shared.js';
import { CELLS, CLUSTERS, DISPLAYS, EDGE, MEMORY, MIDDLE, SIZE, SLOT, STRIPS } from './layouts/silicon.js';

const AXIS = new Vector3( 0, 1, 0 ), COLORS = { cluster: '#E08A4A', memory: '#CF5F79', displays: '#4A86C8', slot: '#D9A92E', rest: '#8E98A8', middle: '#6F7A8C' }, THICKNESS = 0.72;

/** A colour mixed with white, or with black where the amount is negative. */
function blend( color, k ) {

	const n = parseInt( color.slice( 1 ), 16 ), to = k > 0 ? 255 : 0, a = Math.abs( k );
	return '#' + [ 16, 8, 0 ].map( ( s ) => Math.round( ( ( n >> s ) & 255 ) * ( 1 - a ) + to * a ).toString( 16 ).padStart( 2, '0' ) ).join( '' );

}

/** The silicon with its circuits on the side that faces down, long side along Y and the slot's contacts towards -Y. */
function siliconModel() {

	const [ L, W ] = SIZE, root = new Group(), flatMesh = ( g, color ) => new Mesh( g, new HeadlightMaterial( { color, cap: 'none' } ) );
	const at = ( x, y ) => [ y - W / 2, L / 2 - x ];
	root.add( inkedMesh( electronics.block( W, L, 0, THICKNESS ), { color: '#9AA3B5', cap: 'none' } ) );
	const faces = ( list, level, color, inset = 0 ) => {

		const p = [], z = - 0.006 * level;
		for ( const [ x, y, w, h ] of list ) {

			const [ x0, y1 ] = at( x + inset, y + inset ), [ x1, y0 ] = at( x + w - inset, y + h - inset );
			p.push( x0, y0, z, x1, y1, z, x1, y0, z, x0, y0, z, x0, y1, z, x1, y1, z );

		}

		root.add( flatMesh( lettering.flat( p, true ), color ) );

	};

	const rules = ( list, along, pitch, level, color, width = 0.04 ) => {

		const lines = [];
		for ( const [ x, y, w, h ] of list ) {

			const n = Math.max( 2, Math.round( ( along ? w : h ) / pitch ) );
			for ( let i = 1; i < n; i ++ ) lines.push( along ? [ ...at( x + w * i / n, y ), ...at( x + w * i / n, y + h ) ] : [ ...at( x, y + h * i / n ), ...at( x + w, y + h * i / n ) ] );

		}

		root.add( flatMesh( lettering.ribbon( lines, width, { z: - 0.006 * level, down: true, round: 4 } ), color ) );

	};

	faces( [[ 0.08, 0.08, L - 0.16, W - 0.16 ]], 1, blend( COLORS.rest, 0.25 ) );
	faces( CLUSTERS.map( ( c ) => [ c.x, c.y, c.w, c.h ] ), 2, blend( COLORS.cluster, 0.35 ) );
	const groups = CLUSTERS.flatMap( ( c ) => c.groups );
	faces( groups, 3, COLORS.cluster, 0.04 );
	// the photograph shows two square arrays with cut corners in each group, and the rest of it lies between the rows
	const arrays = groups.flatMap( ( [ x, y, w, h ] ) => [[ x + 0.28, y + 0.3, w - 0.56, h - 0.6 ]] );
	faces( arrays, 4, blend( COLORS.cluster, 0.3 ) );
	faces( arrays, 5, COLORS.cluster, 0.1 );
	rules( arrays.map( ( [ x, y, w, h ] ) => [ x + 0.1, y + 0.1, w - 0.2, h - 0.2 ] ), true, 0.33, 6, blend( COLORS.cluster, 0.22 ), 0.05 );
	faces( CLUSTERS.map( ( c ) => c.shared ), 3, blend( COLORS.cluster, 0.18 ) );
	rules( CLUSTERS.map( ( c ) => c.shared ), true, 0.4, 4, blend( COLORS.cluster, 0.34 ), 0.06 );
	faces( STRIPS, 2, blend( COLORS.rest, - 0.05 ) );
	rules( STRIPS, true, 0.42, 3, blend( COLORS.rest, 0.18 ), 0.06 );
	faces( MIDDLE, 3, COLORS.middle );
	faces( EDGE, 2, blend( COLORS.rest, - 0.02 ) );
	rules( EDGE, false, 1.15, 3, blend( COLORS.rest, 0.2 ), 0.07 );
	faces( MEMORY, 2, COLORS.memory );
	rules( MEMORY.slice( 0, 1 ), false, 0.586, 3, blend( COLORS.memory, 0.4 ), 0.06 );
	rules( MEMORY.slice( 1 ), true, 0.59, 3, blend( COLORS.memory, 0.4 ), 0.06 );
	faces( DISPLAYS, 3, COLORS.displays, 0.03 );
	rules( DISPLAYS, false, 0.205, 4, blend( COLORS.displays, 0.45 ), 0.05 );
	faces( CELLS, 3, blend( COLORS.displays, 0.35 ) );
	faces( SLOT, 3, COLORS.slot );
	rules( SLOT, false, 0.655, 4, blend( COLORS.slot, 0.5 ), 0.08 );
	rules( SLOT, true, 0.375, 4, blend( COLORS.slot, 0.5 ), 0.06 );
	return { root, at };

}

export const figures = [
	{
		id: 'gpu-silicon',
		title: 'The face of the silicon',
		text: 'Turn the silicon over and what makes a graphics processor different comes into view, because where a desktop processor has a handful of large cores this one has six clusters that are copies of each other, each with five groups of 128 small cores, which makes thirty groups in all, and since two of them are switched off on this card, as is often done so that a chip with a flaw can still be used, that leaves the 3,584 cores that its maker lists.',
		controls: [ 'slider' ],
		build( container, slider ) {

			const P = palette(), s = stage( { euler: [ - 0.4, 0, Math.PI / 2 ] } ), { root: chip, at } = siliconModel(), middle = new Vector3(), spot = { x: 0, y: 0, z: 0, visible: false };
			s.root.add( chip );
			const keep = keeper( chip );
			const names = CLUSTERS.map( ( c ) => [[ 'cluster' ], at( c.shared[ 0 ] + c.shared[ 2 ] / 2, c.shared[ 1 ] + c.shared[ 3 ] / 2 ), shade( COLORS.cluster, 0.6 ) ] );
			names.push( [[ 'memory' ], at( 11, 0.42 ), '#FFFFFF' ], [[ 'memory' ], at( 11, 19 ), '#FFFFFF' ], [[ 'displays' ], at( 22.2, 7.6 ), shade( COLORS.displays, 0.62 ) ], [[ 'slot' ], at( 22.2, 16.2 ), shade( COLORS.slot, 0.55 ) ] );
			const fig = new Figure( container, {
				aspect: shape( 1.5 ),
				control: s.control,
				label: 'The silicon of a graphics processor turned over to show its circuits, with its clusters and contacts named',
				params: { t: 1 },
				draw( f, ctx ) {

					const t = f.params.t;
					chip.quaternion.setFromAxisAngle( AXIS, Math.PI * smoothstep( 0, 1, t ) );
					s.frame( f, keep( f, s.control.quaternion, middle, 11 ), middle );
					f.renderScene( s.scene, s.camera );
					const alpha = smoothstep( 0.85, 1, t ), size = labelSize( 15 );
					for ( const [ lines, [ x, y ], color ] of names ) {

						place( f, chip, s.camera, x, y, - 0.05, spot );
						for ( let i = 0; i < lines.length; i ++ ) label( ctx, lines[ i ], spot.x, spot.y + ( i - ( lines.length - 1 ) / 2 ) * size * 1.15, { color, size, alpha, halo: color === '#FFFFFF' ? 0 : 2 } );

					}

				}
			} );
			fig.slider( slider, 't', { label: 'How far the silicon is turned over', color: P.c3 } );
			return fig;

		}
	}
];
