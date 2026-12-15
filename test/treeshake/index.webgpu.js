import * as NAZ from '../../src/Naz.WebGPU.js';

let camera, scene, renderer;

init();

function init() {

	camera = new NAZ.PerspectiveCamera( 70, window.innerWidth / window.innerHeight, 0.01, 10 );

	scene = new NAZ.Scene();

	renderer = new NAZ.WebGPURenderer( { antialias: true } );
	renderer.setSize( window.innerWidth, window.innerHeight );
	renderer.setAnimationLoop( animation );
	document.body.appendChild( renderer.domElement );

}

function animation( ) {

	renderer.render( scene, camera );

}
