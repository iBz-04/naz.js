// The STM32 board: the whole board, its parts lifted off and named.
import { palette } from 'naz.js/explain';
import { BLUE_PILL } from './layouts/stm32.js';
import { boardFigure, partsFigure } from './shared.js';

const BLUE = { colors: { mask: '#123F73', pour: '#1C5796', track: '#2A6BB0', via: '#86A6CC', pad: '#D7D9D8', plunger: '#E9E7E0' } };

const PARTS = [
	[ 'mcu', 12, 'microcontroller', [ 0, 0, 1.5 ], palette().c5 ], [ 'usb', 5, 'USB socket', [ 0, 0, 2.5 ]], [ 'boot', 6, 'start-up pins', [ 2.54, 0, 8.5 ]], [ 'cap0', 12, 'jumpers', [ 0, 0, 8.6 ]], [ 'cap1', 12, null ],
	[ 'reset', 8, 'reset button', [ 0, 0, 3.2 ]], [ 'crystal', 9, 'fast crystal', [ 0, 0, 3.6 ]], [ 'watch', 9, 'slow crystal', [ 0, 0, 2.5 ]], [ 'PWR', 5, 'power light', [ 0, 0, 0.6 ]], [ 'PC13', 5, 'light', [ 0, 0, 0.6 ]],
	[ 'swd', 5, 'programming pins', [ 0, 5, 2 ]]
];

export const figures = [
	{
		id: 'stm32-board',
		title: 'The Blue Pill',
		text: 'This small board carries an STM32, from a family of microcontrollers that you are more likely to own without knowing it, because they run inside washing machines, drones and keyboards, and it is sold as little more than the chip, its two crystals and a way to reach every pin, with the regulator and most of the small parts soldered to the underside.',
		controls: [ 'segmented' ],
		build: ( container, viewEl ) => boardFigure( container, viewEl, {
			layout: BLUE_PILL, options: BLUE, lights: [[ 'PWR', '#FF5A4A', 0 ], [ 'PC13', '#63E06A', 0.5 ]], half: 20, centre: [ 28.5, 11.3, - 1 ], aspect: 1.65, label: 'A Blue Pill board with an STM32 microcontroller'
		} )
	},
	{
		id: 'stm32-parts',
		title: 'What is on the Blue Pill',
		text: 'The two crystals keep two kinds of time, since the fast one beats eight million times a second to drive the processor while the slow one beats 32,768 times a second, which is two multiplied by itself fifteen times, so that a counter of fifteen bits turns it into exactly one tick a second for a clock, and the jumpers choose whether the chip starts your program or waits for a new one.',
		controls: [ 'slider' ],
		build: ( container, slider ) => partsFigure( container, slider, {
			layout: BLUE_PILL, options: BLUE, parts: PARTS, euler: [ - 0.8, 0.14, 0.2 ], half: 22, centre: [ 28, 11.3, 5 ], aspect: 1.6, label: 'A Blue Pill board whose parts are lifted off it and named'
		} )
	}
];
