// The site's plates are live engravings, one per chapter.
import { gearsEngraving, armillaryEngraving } from './figures.js';

const $ = ( id ) => document.getElementById( id );

gearsEngraving( $( 'plate-gears' ) );
armillaryEngraving( $( 'plate-armillary' ) );
