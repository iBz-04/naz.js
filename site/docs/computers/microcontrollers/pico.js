// The Pico: the whole board, its parts lifted off and named.
import { palette } from 'naz.js/explain';
import { PICO } from './layouts/pico.js';
import { boardFigure, partsFigure } from './shared.js';

const GREEN = { thickness: 1, colors: { mask: '#125A37', pour: '#1E7B4B', track: '#2A8F5A', via: '#6FB38C', pad: '#E6B75A', substrate: '#CDBB6C' } };

const PARTS = [
	[ 'usb', 6, 'USB socket', [ 0, - 1, 2.5 ]], [ 'mcu', 12, 'microcontroller', [ 0, 0, 0.9 ], palette().c5 ], [ 'flash', 8, 'flash memory', [ 0, 0, 0.6 ]], [ 'crystal', 7, 'crystal', [ 0, 0, 0.75 ]],
	[ 'button', 8, 'button', [ 0, 0, 2.4 ]], [ 'LED', 5, 'light', [ 0, 0, 0.6 ]], [ 'regulator', 8, 'voltage regulator', [ 0, 0, 0.75 ]], [ 'inductor', 5, 'coil', [ 0, 0, 1.2 ]], [ 'diode', 4, 'diode', [ 0, 0, 0.95 ]]
];

export const figures = [
	{
		id: 'pico-board',
		title: 'The Raspberry Pi Pico',
		text: 'The Raspberry Pi Pico does the same work as the Uno on a board less than a third of its size, and it can also be soldered flat onto a larger board, because every contact along its edge is a hole for a pin and a plated half-round notch at the same time.',
		controls: [ 'segmented' ],
		build: ( container, viewEl ) => boardFigure( container, viewEl, {
			layout: PICO, options: GREEN, lights: [[ 'LED', '#63E06A', 0.5 ]], half: 17, centre: [ 26, 10.5, 0 ], aspect: 1.7, label: 'A Raspberry Pi Pico board with its light blinking'
		} )
	},
	{
		id: 'pico-parts',
		title: 'What is on the Pico',
		text: 'The microcontroller here keeps no program of its own, so the board gives it a separate flash memory to read one from, and a small regulator with a coil beside it makes the three volts the chips need out of anything from two to five, which lets the board run from two batteries.',
		controls: [ 'slider' ],
		build: ( container, slider ) => partsFigure( container, slider, {
			layout: PICO, options: GREEN, parts: PARTS, euler: [ - 0.8, 0.14, 0.2 ], half: 19.5, centre: [ 26, 10.5, 4 ], aspect: 1.7, split: 0.62, label: 'A Raspberry Pi Pico board whose parts are lifted off it and named'
		} )
	}
];
