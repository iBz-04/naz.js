// Live figures in place of illustrations: the engine in the masthead, gears beside the preface, a globe beside the principles.
import { engineFigure } from '../demo/engine.js';
import { gearsFigure } from '../demo/gears.js';
import { globeFigure } from '../demo/globe.js';

const $ = ( id ) => document.getElementById( id );
const offstage = () => document.createElement( 'div' ); // controls the page does not show

engineFigure( $( 'hero' ), offstage(), offstage() );
gearsFigure( $( 'preface-art' ), offstage() );
globeFigure( $( 'principles-art' ) );
