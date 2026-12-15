// Involute spur gear pair, drawn entirely in 2D.
import { Figure, palette, withAlpha, label, line, circle, fadeWindow, labelSize, gearOutline, PRESSURE_ANGLE as PRESSURE } from 'naz.js/explain';

function drawGear( ctx, g, x, y, angle, scale, fill, ink ) {

	ctx.save();
	ctx.translate( x, y );
	ctx.rotate( angle );
	ctx.beginPath();
	ctx.moveTo( g.pts[ 0 ] * scale, g.pts[ 1 ] * scale );
	for ( let i = 2; i < g.pts.length; i += 2 ) ctx.lineTo( g.pts[ i ] * scale, g.pts[ i + 1 ] * scale );
	ctx.closePath();
	ctx.moveTo( g.rf * 0.35 * scale, 0 );
	ctx.arc( 0, 0, g.rf * 0.35 * scale, 0, Math.PI * 2, true ); // bore, cut out with even-odd
	ctx.fillStyle = fill;
	ctx.fill( 'evenodd' );
	ctx.lineWidth = 1.5;
	ctx.strokeStyle = ink;
	ctx.stroke();
	// a spoke mark makes the rotation readable
	line( ctx, g.rf * 0.35 * scale, 0, g.rf * 0.8 * scale, 0, ink, 2 );
	ctx.restore();

}

export function gearsFigure( container, sliderEl ) {

	const N1 = 12, N2 = 20, m = 1;
	const g1 = gearOutline( N1, m ), g2 = gearOutline( N2, m );

	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		label: 'Two meshing involute gears with their line of action',
		params: { speed: 0.4, angle: 0 },
		update( f, dt ) {

			f.params.angle += dt * f.params.speed * 1.5;

		},
		draw( f, ctx ) {

			const P = palette();
			const W = f.width, H = f.height;
			const room = labelSize( 18 ) * 2.4; // space under the gears for their labels
			const scale = Math.min( W / ( ( g1.ra + g2.ra ) * 2 + 4 ), ( H - room ) / ( g2.ra * 2 + 1 ) );
			const a = g1.rp + g2.rp;
			const cx1 = W / 2 - ( a * scale ) / 2 - ( g2.ra - g1.ra ) * scale * 0.35;
			const cx2 = cx1 + a * scale;
			const cy = ( H - room ) / 2 + 4;

			const phi1 = f.params.angle;
			const phi2 = Math.PI + Math.PI / N2 - phi1 * N1 / N2;

			// pitch circles
			ctx.setLineDash( [ 4, 5 ] );
			circle( ctx, cx1, cy, g1.rp * scale, null, withAlpha( P.ink, 0.35 ), 1 );
			circle( ctx, cx2, cy, g2.rp * scale, null, withAlpha( P.ink, 0.35 ), 1 );
			ctx.setLineDash( [] );

			drawGear( ctx, g1, cx1, cy, phi1, scale, P.c1, P.ink );
			drawGear( ctx, g2, cx2, cy, phi2, scale, P.c2, P.ink );

			// line of action: tangent to both base circles, through the pitch point
			const px = cx1 + g1.rp * scale;
			const dx = Math.sin( PRESSURE ), dy = Math.cos( PRESSURE );
			const L = Math.min( H * 0.45, ( g1.rb + g2.rb ) * scale * 0.5 );
			line( ctx, px - dx * L, cy - dy * L, px + dx * L, cy + dy * L, P.c3, 2 );
			circle( ctx, px, cy, 4, P.c3 );

			const s = labelSize( 18 );
			label( ctx, `${ N1 } teeth`, cx1, cy + g1.ra * scale + s, { color: P.c1, size: s } );
			label( ctx, `${ N2 } teeth`, cx2, cy + g2.ra * scale + s, { color: P.c2, size: s } );
			label( ctx, 'line of action', px + dx * L + 6, cy + dy * L - 4, { color: P.c3, size: s * 0.85, align: 'left', alpha: fadeWindow( f.params.speed, - 1, 0.9, 0.2 ) } );

		}
	} );

	fig.slider( sliderEl, 'speed', { label: 'Rotation speed', value: 0.4 } );
	return fig;

}
