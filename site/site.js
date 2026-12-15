// The site's plates are live engravings: the engine in the masthead, gears beside the preface, an armillary sphere beside the principles.
import { engineEngraving, gearsEngraving, armillaryEngraving } from './figures.js';

const $ = ( id ) => document.getElementById( id );

engineEngraving( $( 'hero' ) );
gearsEngraving( $( 'preface-art' ) );
armillaryEngraving( $( 'principles-art' ) );
