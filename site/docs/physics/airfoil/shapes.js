// The shapes of wings: what thickness, an uneven profile, a thickest point moved back and no
// profile at all do to the pressure round a section, each on the same live simulation.
import { numeral } from 'naz.js/explain';
import { AirfoilFlow } from 'naz.js/explain/sim';
import { flowFigure, LIFT_CAMBERED } from './wing.js';

const DEG = Math.PI / 180;
const ANGLE = ( min, max ) => ( { key: 'angle', label: 'Angle of attack', min, max } );
const angleCaption = ( params, flow ) => `angle of attack ${ numeral( flow.angle / DEG, 1 ) }°`;

/** The classic section used through most of the article, with a mean line that rises to 2 % of the chord. */
const cambered = () => AirfoilFlow.naca( { camber: 0.02 } );

export const figures = [
	{
		id: 'shape-thickness',
		title: 'Thickness',
		text: 'The slider makes the symmetric wing thinner or thicker, and a thicker wing forces the air further out of its way, so the <span class="naz-c3">pull</span> on its upper and lower sides deepens, but the two still cancel, and all that the extra thickness changes about the force is to add a little to the <span class="naz-c1">drag</span>, which is drawn here much enlarged.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'A symmetric wing section of adjustable thickness, with the pressure round it and the pressure arrows on its surface',
			params: { thickness: 15 },
			shape: ( p ) => AirfoilFlow.naca( { thickness: p.thickness / 100 } ),
			shapeKeys: [ 'thickness' ],
			sliders: [ { key: 'thickness', label: 'Thickness', min: 8, max: 26, unit: 'per cent of the chord' } ],
			rake: false,
			taps: 0.5,
			force: 'parts',
			forceScale: 30,
			span: 2.5,
			cx: 0.5,
			caption: ( p ) => `thickness ${ p.thickness.toFixed( 0 ) } % of the chord`
		} )
	},
	{
		id: 'shape-upper',
		title: 'An uneven profile',
		text: 'When the slider thickens only the upper half of the wing, the symmetry is broken without any tilt, the air above has further to be pushed aside than the air below, the <span class="naz-c3">pull</span> on the upper side outgrows the one on the lower side, and the wing makes <span class="naz-c2">lift</span> while still pointing straight into the wind.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'A wing section whose upper half can be made thicker than its lower half, which produces lift at zero angle of attack',
			params: { upper: 1 },
			shape: ( p ) => AirfoilFlow.naca( { thickness: 0.13, upper: p.upper } ),
			shapeKeys: [ 'upper' ],
			sliders: [ { key: 'upper', label: 'Thickness of the upper half', min: 1, max: 2.2, unit: 'times the lower half', digits: 2 } ],
			rake: false,
			taps: 0.42,
			force: 'parts',
			forceScale: 4.5,
			span: 2.5,
			cx: 0.5,
			caption: ( p ) => `upper half ${ ( 6.5 * p.upper ).toFixed( 1 ) } %, lower half 6.5 % of the chord`
		} )
	},
	{
		id: 'shape-camber',
		title: 'A cambered wing',
		text: 'A gentler version of that uneven shape, with a slightly arched middle line, is the profile most aeroplanes use, and its curve of <span class="naz-c2">lift</span> against angle looks like that of the symmetric wing shifted upwards, so that it already lifts at zero degrees, lifts more at every angle up to the stall, and has to be pointed a little downwards to make no lift at all.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'An arched wing section tilted from minus five to nineteen degrees beside a plot of its lift against the angle of attack',
			aspect: 2.2,
			params: { angle: 0 },
			shape: cambered,
			sliders: [ ANGLE( - 5, 19 ) ],
			rake: false,
			taps: 0.2,
			protractor: true,
			span: 2.3,
			cx: 0.5,
			cy: - 0.08,
			plot: { curve: LIFT_CAMBERED, range: [ - 5, 19 ], limits: [ - 0.35, 1.8 ] },
			caption: angleCaption
		} )
	},
	{
		id: 'shape-laminar',
		title: 'The thickest point moved back',
		text: 'Where the profile is thickest decides where the <span class="naz-c3">pressure is lowest</span>, and this thinner section, whose thickest point lies halfway along the chord instead of near the nose, keeps the pressure falling over a much longer stretch of its surface, which helps the thin layer of air next to the skin to stay smooth and so keeps the friction on the wing low.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'A thin wing section with its thickest point at mid chord, with the lowest pressure lying further back than on the classic section',
			params: { angle: 0 },
			shape: () => AirfoilFlow.naca( { thickness: 0.12, thickest: 0.5, camber: 0.015, camberPosition: 0.5 } ),
			sliders: [ ANGLE( 0, 7 ) ],
			taps: 0.5,
			span: 2.6,
			cx: 0.5,
			caption: angleCaption
		} )
	},
	{
		id: 'shape-speed',
		title: 'The speed of the air',
		text: 'Colouring the same flow by speed instead of pressure, from dark for still air to pale for the fastest, shows the air racing over the upper surface faster than the wind itself and creeping in a thin slow layer along the skin, so that markers released side by side in one row leave the wing with those that went over the top well ahead of those that went underneath.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'The flow round an arched wing section coloured by speed, fastest over the upper surface, with rows of markers',
			params: { angle: 5 },
			shape: cambered,
			sliders: [ ANGLE( 0, 10 ) ],
			field: 'speed',
			span: 2.9,
			cx: 0.6,
			caption: angleCaption
		} )
	},
	{
		id: 'shape-plate',
		title: 'No profile at all',
		text: 'A flat plate with rounded ends has no profile to speak of, and yet as soon as it is tilted the same <span class="naz-c3">pull</span> above and <span class="naz-c5">push</span> below appear and it makes <span class="naz-c2">lift</span>, as every paper aeroplane shows, although the air has to turn so sharply round its thin nose that the flow breaks away at a much smaller angle than on a rounded wing.',
		controls: [ 'slider' ],
		build: ( container, a ) => flowFigure( container, [ a ], {
			label: 'A flat plate tilted against the wind, with the pressure round it, the pressure arrows on its surface and its lift and drag',
			params: { angle: 4 },
			shape: () => AirfoilFlow.plate( { thickness: 0.04 } ),
			sliders: [ ANGLE( 0, 10 ) ],
			rake: false,
			taps: 0.3,
			force: 'parts',
			forceScale: 2.6,
			protractor: true,
			span: 2.6,
			cx: 0.5,
			caption: angleCaption
		} )
	}
];
