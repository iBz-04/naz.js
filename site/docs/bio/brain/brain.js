// The brain as measured, from the BodyParts3D meshes of an adult man (© The Database Center for Life Science, CC BY 4.0), packed into
// brain.bin by handoff-tools: each part's points in steps of five micrometres about the middle of the brain, and its triangles.
import { BufferAttribute, BufferGeometry, Group, Vector3 } from 'naz.js';
import { inkedMesh } from 'naz.js/explain';

/** The colours of the parts, and the names the article gives them. */
export const PARTS = {
	frontal: { color: '#E9CFC6', name: 'frontal lobe' },
	orbital: { color: '#E9CFC6', name: 'orbital cortex' },
	motor: { color: '#E6CBC5', name: 'motor cortex' },
	touch: { color: '#E6CBC5', name: 'touch cortex' },
	parietal: { color: '#E4CDC8', name: 'parietal lobe' },
	temporal: { color: '#E8D0C3', name: 'temporal lobe' },
	fusiform: { color: '#E8D0C3', name: 'temporal lobe' },
	occipital: { color: '#E3CCCB', name: 'occipital lobe' },
	insula: { color: '#E6CEC6', name: 'insula' },
	cingulate: { color: '#E6CEC6', name: 'cingulate cortex' },
	white: { color: '#F4EEE6', name: 'white matter' },
	callosum: { color: '#F4EEE6', name: 'corpus callosum' },
	thalamus: { color: '#8FB3DA', name: 'thalamus' },
	geniculate: { color: '#6E9BCE', name: 'visual thalamus' },
	colliculus: { color: '#6E9BCE', name: 'superior colliculus' },
	amygdala: { color: '#E0665A', name: 'amygdala' },
	hippocampus: { color: '#E7B33E', name: 'hippocampus' },
	hypothalamus: { color: '#7DBE8E', name: 'hypothalamus' },
	striatum: { color: '#C7B4D9', name: 'striatum' },
	cerebellum: { color: '#DCC2B9', name: 'cerebellum' },
	midbrain: { color: '#D5BFB2', name: 'midbrain' },
	pons: { color: '#D5BFB2', name: 'pons' },
	medulla: { color: '#D5BFB2', name: 'medulla' }
};

export const CORTEX = [ 'frontal', 'orbital', 'motor', 'touch', 'parietal', 'temporal', 'fusiform', 'occipital', 'insula', 'cingulate' ];
export const DEEP = [ 'thalamus', 'geniculate', 'colliculus', 'amygdala', 'hippocampus', 'hypothalamus' ];
export const HIND = [ 'cerebellum', 'midbrain', 'pons', 'medulla' ];

let loading = null;

/**
 * Loads the brain once for the whole page.
 *
 * @return {Promise<{geometries: Object<string, BufferGeometry>, centres: Object<string, Vector3>, size: Array<number>}>} Millimetres,
 *     with x to the brain's left, y up and z forward.
 */
export function loadBrain() {

	return loading || ( loading = fetch( new URL( './brain.bin', import.meta.url ) ).then( ( r ) => r.arrayBuffer() ).then( unpack ) );

}

function unpack( buffer ) {

	const length = new DataView( buffer ).getUint32( 0, true ), head = JSON.parse( new TextDecoder().decode( new Uint8Array( buffer, 4, length ) ) );
	const geometries = {}, centres = {};
	let at = 4 + length;
	for ( const part of head.parts ) {

		const raw = new Int16Array( buffer, at, part.vertices * 3 ), position = new Float32Array( raw.length );
		for ( let i = 0; i < raw.length; i ++ ) position[ i ] = raw[ i ] * head.scale;
		at += raw.byteLength + ( raw.byteLength % 4 );
		const Index = part.wide ? Uint32Array : Uint16Array, index = new Index( buffer, at, part.triangles * 3 );
		at += index.byteLength + ( index.byteLength % 4 );
		const g = new BufferGeometry();
		g.setAttribute( 'position', new BufferAttribute( position, 3 ) );
		g.setIndex( new BufferAttribute( index.slice(), 1 ) );
		g.computeVertexNormals();
		g.computeBoundingBox();
		geometries[ part.key ] = g;
		centres[ part.key ] = g.boundingBox.getCenter( new Vector3() );

	}

	return { geometries, centres, size: head.size };

}

/**
 * The brain's parts as inked meshes in one group, filled in once the file has loaded.
 *
 * @param {Object} [o]
 * @param {Array<string>} [o.parts] - Which parts, all of them if left out.
 * @param {number} [o.ghost] - Draw the cortex as a veil with this opacity, so the parts inside show through it.
 * @param {function} [o.ready] - Called once the meshes are in place.
 * @return {{root: Group, meshes: Object<string, Mesh>, centres: Object<string, Vector3>, ready: Promise}}
 */
export function brainModel( { parts = Object.keys( PARTS ), ghost, ready } = {} ) {

	const root = new Group(), meshes = {}, centres = {};
	const done = loadBrain().then( ( brain ) => {

		for ( const key of parts ) {

			const veil = ghost !== undefined && ( CORTEX.includes( key ) || key === 'cerebellum' );
			const mesh = inkedMesh( brain.geometries[ key ], { color: PARTS[ key ].color, cap: 'none', threshold: veil ? 70 : 58, width: 1, lineTint: 0.5, ghost: veil ? ghost : undefined } );
			meshes[ key ] = mesh;
			root.add( mesh );

		}

		Object.assign( centres, brain.centres );
		if ( ready ) ready();

	} );
	return { root, meshes, centres, ready: done };

}

/** A part's opacity, for parts drawn as a veil. */
export function opacity( mesh, value ) {

	if ( ! mesh ) return;
	mesh.material.uniforms.opacity.value = value;
	mesh.visible = value > 0.005;

}

/**
 * A point to hang a label on in the left half of a part: the middle of that half, or, with `outside`, the point of its surface
 * that faces out to the left nearest that middle.
 *
 * @param {BufferGeometry} g
 * @param {boolean} [outside=false]
 * @return {Array<number>}
 */
export function anchor( g, outside = false ) {

	const p = g.attributes.position, c = [ 0, 0, 0 ];
	let n = 0;
	for ( let i = 0; i < p.count; i ++ ) if ( p.getX( i ) > 0 ) {

		c[ 0 ] += p.getX( i );
		c[ 1 ] += p.getY( i );
		c[ 2 ] += p.getZ( i );
		n ++;

	}

	if ( n === 0 ) return [ 0, 0, 0 ];
	c[ 0 ] /= n;
	c[ 1 ] /= n;
	c[ 2 ] /= n;
	if ( ! outside ) return c;
	let best = c, score = - Infinity;
	for ( let i = 0; i < p.count; i ++ ) {

		const x = p.getX( i ), d = Math.hypot( p.getY( i ) - c[ 1 ], p.getZ( i ) - c[ 2 ] ), s = x - d * 1.5;
		if ( s > score ) {

			score = s;
			best = [ x, p.getY( i ), p.getZ( i ) ];

		}

	}

	return best;

}
