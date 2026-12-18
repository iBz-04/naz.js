// The parts of the body that fear acts on, from the BodyParts3D meshes of the same adult man as the brain (© The Database Center
// for Life Science, CC BY 4.0), packed into body.bin by handoff-tools in the brain's frame: millimetres from the middle of the brain,
// with x to the man's left, y up and z forward, so that the body and the brain can stand in one scene.
import { BufferAttribute, BufferGeometry, Vector3 } from 'naz.js';

/** The colours of the body's parts and the names the article gives them. */
export const BODY = {
	skin: { color: '#EBD9CC', name: 'skin' },
	ventricles: { color: '#C9675F', name: 'heart' },
	atria: { color: '#D98078', name: 'atria' },
	aorta: { color: '#D46A5E', name: 'aorta' },
	pulmonary: { color: '#8CA6CC', name: 'pulmonary artery' },
	cava: { color: '#7F97C2', name: 'vena cava' },
	carotids: { color: '#D46A5E', name: 'carotid arteries' },
	adrenals: { color: '#E3B04B', name: 'adrenal glands' },
	kidneys: { color: '#B9867A', name: 'kidneys' },
	spine: { color: '#E8E1D2', name: 'spine' },
	eyes: { color: '#F2EFEA', name: 'eyes' },
	irises: { color: '#6E8A6A', name: 'irises' },
	pituitary: { color: '#B58BC9', name: 'pituitary gland' },
	aqueduct: { color: '#9CB8D6', name: 'cerebral aqueduct' }
};

let loading = null;

/**
 * Loads the body once for the whole page.
 *
 * @return {Promise<{geometries: Object<string, BufferGeometry>, centres: Object<string, Vector3>}>}
 */
export function loadBody() {

	return loading || ( loading = fetch( new URL( './body.bin', import.meta.url ) ).then( ( r ) => r.arrayBuffer() ).then( unpack ) );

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

	return { geometries, centres };

}
