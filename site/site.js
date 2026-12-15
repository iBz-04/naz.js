// The site's plates are live engravings, one per chapter.
import { engineEngraving, gearsEngraving, armillaryEngraving } from './figures.js';

const $ = ( id ) => document.getElementById( id );

gearsEngraving( $( 'plate-gears' ) );
armillaryEngraving( $( 'plate-armillary' ) );
engineEngraving( $( 'plate-engine' ) );
