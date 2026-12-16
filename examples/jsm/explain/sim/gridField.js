import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, OrthographicCamera, Scene, ShaderMaterial } from 'naz.js';
import { palette } from '../overlay.js';
import { ROCKET, glslColormap, glslPressureMap } from './colormaps.js';

const FIELD_VERTEX = /* glsl */`
attribute float value;
varying float vValue;
void main() {
	vValue = value;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const fieldFragment = ( high, low ) => /* glsl */`
uniform float uMode;
uniform float uPixel;
varying float vValue;
${ glslPressureMap( high, low ) }
${ glslColormap( 'speedColor', ROCKET ) }
void main() {
	vec4 colour = uMode < 0.5 ? pressureColor( vValue, 0.25, 0.42, uPixel ) : vec4( speedColor( vValue ), 1.0 );
	gl_FragColor = colour;
	#include <colorspace_fragment>
	gl_FragColor.rgb *= gl_FragColor.a;
}
`;

/**
 * A mesh over a flow's grid that shows one number per node: pressure, in two inks that fade to
 * nothing where the pressure is that of the free stream and with a contour line at every equal
 * step, or speed, from dark to light.
 *
 * @param {AirfoilFlow} flow
 * @param {string} [high] - Ink for pressure above the free stream's.
 * @param {string} [low] - Ink for pressure below it.
 * @return {{scene: Scene, camera: OrthographicCamera, group: Group, values: Float32Array, place: Function, show: Function}}
 *     Fill `values`, then call `show( 'pressure' | 'speed', pixelRatio )`; call `place` after the grid changes.
 */
export function gridField( flow, high = palette().c5, low = palette().c3 ) {

	const N = flow.ns * flow.nt;
	const geometry = new BufferGeometry();
	const position = new BufferAttribute( new Float32Array( N * 3 ), 3 ), value = new BufferAttribute( new Float32Array( N ), 1 );
	geometry.setAttribute( 'position', position );
	geometry.setAttribute( 'value', value );
	geometry.setIndex( new BufferAttribute( flow.triangles(), 1 ) );
	const material = new ShaderMaterial( {
		uniforms: { uMode: { value: 0 }, uPixel: { value: 1 } },
		vertexShader: FIELD_VERTEX,
		fragmentShader: fieldFragment( high, low ),
		transparent: true,
		premultipliedAlpha: true,
		depthWrite: false,
		depthTest: false,
		side: DoubleSide
	} );
	const mesh = new Mesh( geometry, material ), group = new Group(), scene = new Scene();
	mesh.frustumCulled = false;
	group.add( mesh );
	scene.add( group );

	function place() {

		const a = position.array;
		for ( let k = 0; k < N; k ++ ) {

			a[ 3 * k ] = flow.x[ k ];
			a[ 3 * k + 1 ] = flow.y[ k ];

		}

		position.needsUpdate = true;

	}

	function show( mode, pixelRatio ) {

		material.uniforms.uMode.value = mode === 'speed' ? 1 : 0;
		material.uniforms.uPixel.value = 0.6 * pixelRatio;
		value.needsUpdate = true;

	}

	place();
	return { scene, camera: new OrthographicCamera( - 1, 1, 1, - 1, - 1, 1 ), group, values: value.array, place, show };

}
