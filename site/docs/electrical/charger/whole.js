// The charger: the whole board as it comes, with the plug on its lead and a USB cable in its socket, beside a photograph of
// the board inside a charger from a shop, and then the board taken apart in the order the current meets its parts.
import { Box3, Matrix4, Quaternion, Vector3 } from 'naz.js';
import { Figure, label, labelSize, line, circle, palette, place, smoothstep, withAlpha } from 'naz.js/explain';
import { stage } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { ChargerModel, ORDER, PARTS } from './model.js';

/** Short names for the parts, as they are named on the whole board. */
const NAMES = {
	J1: 'mains terminal', F1: 'fuse', RT1: 'thermistor', C3: 'bulk capacitor', C4: 'bulk capacitor', L1: 'choke', Q1: 'transistor', T1: 'transformer', C6: 'safety capacitor',
	U2: 'optocoupler', C8: 'output capacitor', C10: 'output capacitor', J2: 'USB socket', D2: 'bridge rectifier', U1: 'controller', D5: 'rectifier', D6: 'rectifier',
	L2: 'output choke', U3: 'reference'
};

/** What is written over each group of parts as it comes away: its designators and names, then each part's number and size. */
const TITLES = ORDER.map( ( group ) => {

	const first = PARTS[ group[ 0 ] ].name, same = group.every( ( name ) => PARTS[ name ].name === first );
	return group.join( ' and ' ) + ', ' + ( same ? first + ( group.length > 1 ? 's' : '' ) : group.map( ( name ) => PARTS[ name ].name ).join( ' and ' ) );

} );
const LINES = ORDER.map( ( group ) => group.map( ( name ) => PARTS[ name ].number + ', ' + PARTS[ name ].size + ( PARTS[ name ].under ? ', under the board' : '' ) ) );

/** Parts left unnamed on a phone: the second of each pair, and the small parts. */
const FEW = new Set( [ 'C4', 'C10', 'RT1', 'L1', 'D6', 'L2', 'U3' ] );

/**
 * The point on a part that its name leads to, the middle of the face furthest from the board, in the part's own
 * coordinates, where +Z points away from the board for the parts on both of its sides.
 *
 * @param {Group} group
 * @return {Array<number>}
 */
function tip( group ) {

	const box = new Box3();
	for ( const mesh of group.children ) {

		mesh.geometry.computeBoundingBox();
		box.union( mesh.geometry.boundingBox );

	}

	return [ ( box.min.x + box.max.x ) / 2, ( box.min.y + box.max.y ) / 2, box.max.z ];

}

/** Draws a photograph to fit a rectangle without cropping it, with its credit underneath; returns the rectangle it took. */
function photograph( ctx, image, x, y, w, h, credit, alpha ) {

	const P = palette(), size = labelSize( 12 ), room = h - size * 3.4;
	if ( ! image.complete || image.naturalWidth === 0 || room <= 0 ) return;
	const k = Math.min( w / image.naturalWidth, room / image.naturalHeight ), iw = image.naturalWidth * k, ih = image.naturalHeight * k;
	const ix = x + ( w - iw ) / 2, iy = y + ( room - ih ) / 2;
	ctx.save();
	ctx.globalAlpha *= alpha;
	ctx.drawImage( image, ix, iy, iw, ih );
	ctx.strokeStyle = withAlpha( P.ink, 0.25 );
	ctx.lineWidth = 1;
	ctx.strokeRect( ix + 0.5, iy + 0.5, iw - 1, ih - 1 );
	ctx.restore();
	label( ctx, credit[ 0 ], x + w / 2, iy + ih + size * 1.0, { size, color: P.muted, alpha } );
	label( ctx, credit[ 1 ], x + w / 2, iy + ih + size * 2.2, { size, color: P.muted, alpha } );

}

/**
 * An orientation that shows the board from beyond its left edge, the USB socket to the right, tilted towards you.
 *
 * @param {number} elevation - How far it is tilted towards you, radians.
 * @param {number} yaw - A turn about the screen's vertical, radians.
 * @return {Quaternion}
 */
function view( elevation, yaw ) {

	const c = Math.cos( elevation ), s = Math.sin( elevation );
	const basis = new Matrix4().makeBasis( new Vector3( 0, s, - c ), new Vector3( - 1, 0, 0 ), new Vector3( 0, c, s ) );
	return new Quaternion().setFromAxisAngle( new Vector3( 0, 1, 0 ), yaw ).multiply( new Quaternion().setFromRotationMatrix( basis ) );

}

const _at = { x: 0, y: 0, z: 0, visible: false }, _toward = new Vector3(), _taken = new Float32Array( 64 );

export const figures = [
	{
		id: 'charger-board',
		title: 'The charger',
		text: 'Inside the white box of a phone charger there is a board like this one, which takes the mains from the plug at one end and gives five volts to a USB socket at the other, and the photograph below it, of the board from a charger bought in a shop, shows the same tall capacitors, the same transformer and the same small four-legged optocoupler, so you can turn this one, switch on its names, and know that it stands for the charger in your drawer.',
		controls: [ 'segmented' ],
		build( container, segEl ) {

			const P = palette(), s = stage(), model = new ChargerModel();
			s.control.quaternion.copy( view( 0.62, 0.42 ) );
			s.root.add( model.root );
			const image = new Image();
			image.src = PHOTO;
			const credit = [ 'Photograph: Suyash Dwivedi,', 'CC BY-SA 4.0, cropped' ];
			// names on both sides of the board; the parts under it are named only while the underside faces you
			// on a phone only the parts the current passes through on its main way are named, so that the names leave room for the board
			const named = Object.keys( NAMES ).filter( ( name ) => window.innerWidth >= 560 || ! FEW.has( name ) ), top = [], under = [];
			for ( const name of named ) {

				const group = model.parts.get( name );
				( PARTS[ name ].under ? under : top ).push( [ NAMES[ name ], group, ...tip( group ) ] );

			}

			const plugEnd = [ 'Europlug', model.plug, 92, 40, 2.5 ], cableEnd = [ 'USB cable', model.cable, 23.07, - 4, 36 ];
			const topNames = columns( [ ...top, plugEnd, cableEnd ] ), underNames = columns( [ ...under, plugEnd, cableEnd ] );
			const pane = { width: 0, height: 0, left: 0, top: 0 }, photo = { x: 0, y: 0, w: 0, h: 0 }, fade = { value: 0, time: 0 };
			image.onload = () => fig.invalidate();
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.02,
				control: s.control,
				label: 'The charger board with its plug and USB cable, which can be turned and its parts named, beside a photograph of a shop charger’s board',
				params: { names: 0 },
				draw( f, ctx, time ) {

					// the model above, the photograph below it
					pane.width = f.width;
					pane.height = Math.round( f.width / ( f.width < 560 ? 1.05 : 1.6 ) );
					photo.x = 0;
					photo.y = pane.height;
					photo.w = f.width;
					photo.h = f.height - pane.height;
					s.frame( pane, model.extent * 1.03 / Math.min( 1, pane.width / pane.height ), model.centre );
					f.renderScene( s.scene, s.camera, 0, 0, pane.width, pane.height );
					photograph( ctx, image, photo.x, photo.y, photo.w, photo.h, credit, 1 );
					// which face of the board is towards you decides which parts are named
					_toward.set( 0, 0, 1 ).applyQuaternion( s.root.quaternion );
					// the names fade in and out over a third of a second
					const dt = Math.min( 0.1, Math.max( 0, ( time - fade.time ) / 1000 ) );
					fade.time = time;
					fade.value += Math.sign( f.params.names - fade.value ) * Math.min( Math.abs( f.params.names - fade.value ), dt * 3 );
					if ( fade.value !== f.params.names ) f.invalidate();
					const up = _toward.z > 0, alpha = smoothstep( 0, 1, fade.value );
					( up ? topNames : underNames )( pane, ctx, s.camera, alpha );
					label( ctx, 'drag to turn it', pane.width / 2, pane.height - labelSize( 14 ), { size: labelSize( 14 ), color: P.muted, alpha: 1 - alpha } );

				}
			} );
			fig.segmented( segEl, 'names', [ 'The charger', 'Its parts named' ], { label: 'Whether the parts are named' } );
			return fig;

		}
	},
	{
		id: 'charger-apart',
		title: 'Taking it apart',
		text: 'The slider lifts the parts off the board in the order the current meets them, from the screw terminal where the mains comes in, through the fuse, the bridge of diodes and the two big capacitors, the transistor and the controller under the board that drives it, and the transformer, to the rectifiers, the output capacitors and the USB socket, and then back along the feedback through the optocoupler and the reference, with the maker’s part number and the size of each part as it comes away.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), s = stage(), model = new ChargerModel( { plug: false, cable: false } ), middle = new Vector3();
			s.control.quaternion.copy( view( 0.78, 0.35 ) );
			s.root.add( model.root );
			const rest = new Vector3( model.boardCentre.x, model.boardCentre.y, 4 ), keepRest = keeper( model.root, rest );
			model.explode( 1 );
			const apart = new Vector3( model.boardCentre.x, model.boardCentre.y, 8 ), keepApart = keeper( model.root, apart );
			model.explode( 0 );
			const tips = {};
			for ( const name in PARTS ) tips[ name ] = tip( model.parts.get( name ) );
			const fig = new Figure( container, {
				aspect: shape( 1.3 ),
				control: s.control,
				label: 'The charger board with its parts lifted off one after another and labelled with their part numbers and sizes',
				params: { t: 0.32 },
				draw( f, ctx ) {

					const t = f.params.t, now = model.explode( t ), k = smoothstep( 0, 1, Math.min( 1, t * 3 ) );
					middle.lerpVectors( rest, apart, k );
					s.frame( f, keepRest( f, 0, keepApart, k ), middle );
					f.renderScene( s.scene, s.camera );
					// a small tag on every part already off the board, and the full label for the group coming away now
					const size = labelSize( 13 ), facing = _toward.set( 0, 0, 1 ).applyQuaternion( s.root.quaternion ).z > 0;
					let tags = 0;
					for ( let i = 0; i < ORDER.length; i ++ ) {

						const lifted = ChargerModel.lifted( t, i );
						if ( lifted < 0.5 || i === now ) continue;
						for ( const name of ORDER[ i ] ) {

							if ( !! PARTS[ name ].under === facing ) continue;
							place( f, model.parts.get( name ), s.camera, tips[ name ][ 0 ], tips[ name ][ 1 ], tips[ name ][ 2 ], _at );
							// a tag that would land on one already drawn is left out
							let clear = true;
							for ( let k = 0; k < tags; k ++ ) if ( Math.abs( _taken[ 2 * k ] - _at.x ) < size * 2.4 && Math.abs( _taken[ 2 * k + 1 ] - _at.y ) < size * 1.2 ) clear = false;
							if ( ! clear || tags >= 32 ) continue;
							_taken[ 2 * tags ] = _at.x;
							_taken[ 2 * tags ++ + 1 ] = _at.y;
							label( ctx, name, _at.x, _at.y - size * 0.9, { size, color: P.muted, alpha: smoothstep( 0.5, 0.9, lifted ) } );

						}

					}

					const group = ORDER[ now ], fade = Math.min( smoothstep( now / ORDER.length, now / ORDER.length + 0.025, t ), 1 ), big = labelSize( 16 ), small = labelSize( 13 );
					const tx = f.width / 2, ty = f.height - big * 0.9 - group.length * small * 1.3 - big * 0.6;
					label( ctx, TITLES[ now ], tx, ty, { size: big, color: P.c3, alpha: fade, weight: 600 } );
					for ( let j = 0; j < group.length; j ++ ) label( ctx, LINES[ now ][ j ], tx, ty + big * 1.15 + j * small * 1.3, { size: small, color: P.text, alpha: fade } );
					const below = ty - big * 0.75;
					for ( const name of group ) {

						place( f, model.parts.get( name ), s.camera, tips[ name ][ 0 ], tips[ name ][ 1 ], tips[ name ][ 2 ], _at );
						ctx.save();
						ctx.globalAlpha *= fade;
						line( ctx, tx, below, _at.x, _at.y, withAlpha( P.ink, 0.4 ), 1 );
						circle( ctx, _at.x, _at.y, 2.4, P.ink );
						ctx.restore();

					}

				}
			} );
			fig.slider( sliderEl, 't', { label: 'How far the board is taken apart', color: P.c3 } );
			return fig;

		}
	}
];

// A photograph of the board of a five volt charger bought in a shop, by Suyash Dwivedi, licensed CC BY-SA 4.0, cropped to
// the board and made smaller; it is shown as a photograph only, and none of its parts is modelled.
const PHOTO = new URL( './retail-board.jpg', import.meta.url ).href;
