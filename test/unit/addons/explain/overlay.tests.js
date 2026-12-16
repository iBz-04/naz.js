import { withAlpha, shade } from '../../../../examples/jsm/explain/overlay.js';

export default QUnit.module( 'Explain overlay', () => {

	QUnit.test( 'colours may be written with three or six digits', ( assert ) => {

		assert.strictEqual( withAlpha( '#1af', 0.5 ), withAlpha( '#11aaff', 0.5 ) );
		assert.strictEqual( withAlpha( '#fff', 1 ), 'rgba(255,255,255,1)' );
		assert.strictEqual( shade( '#f80', 0.5 ), shade( '#ff8800', 0.5 ) );
		assert.strictEqual( shade( '#fff', 1 ), '#ffffff' );

	} );

} );
