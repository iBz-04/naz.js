// The ESP32 board: the whole board, its parts lifted off and named.
import { palette } from 'naz.js/explain';
import { ESP32 } from './layouts/esp32.js';
import { boardFigure, partsFigure } from './shared.js';

const BLACK = { colors: { mask: '#202226', pour: '#33363B', track: '#454A51', via: '#7C828A', pad: '#E0C27A', substrate: '#B9AD84' } };

const PARTS = [
	[ 'module', 12, 'radio module', [ 0, - 3, 3.1 ], palette().c5 ], [ 'usb', 5, 'USB socket', [ 0, 0, 2.5 ]], [ 'usbchip', 9, 'USB chip', [ 0, 0, 0.9 ]], [ 'regulator', 8, 'voltage regulator', [ 0, 0, 1.6 ]],
	[ 'EN', 7, 'reset button', [ 0, 0, 2.2 ]], [ 'BOOT', 7, 'boot button', [ 0, 0, 2.2 ]], [ 'Q1', 7, 'transistors', [ 0, 0, 1 ]], [ 'Q2', 7, null ], [ 'LED', 5, 'power light', [ 0, 0, 0.6 ]]
];

export const figures = [
	{
		id: 'esp32-board',
		title: 'The ESP32',
		text: 'The ESP32 adds a radio to the microcontroller, so that a program running on it can join a wireless network or talk to a phone, and you can see the aerial as the folded strip of copper at the end of the module that hangs over the edge of the board, where no other metal can get in its way.',
		controls: [ 'segmented' ],
		build: ( container, viewEl ) => boardFigure( container, viewEl, {
			layout: ESP32, options: BLACK, lights: [[ 'LED', '#FF5A4A', 0 ]], half: 21.5, centre: [ 22, 13.9, - 2 ], aspect: 1.5, label: 'An ESP32 development board with its radio module at one end'
		} )
	},
	{
		id: 'esp32-parts',
		title: 'What is on the ESP32 board',
		text: 'The microcontroller hides under the steel lid of the module together with its memory and its crystal, because a radio has to be shielded from everything around it, and the rest of the board is there to power it and to let a computer talk to it, with two small transistors that press the two buttons by themselves whenever a new program is sent.',
		controls: [ 'slider' ],
		build: ( container, slider ) => partsFigure( container, slider, {
			layout: ESP32, options: BLACK, parts: PARTS, euler: [ - 0.8, 0.14, 0.2 ], half: 23, centre: [ 22, 13.9, 4 ], aspect: 1.5, split: 0.55, label: 'An ESP32 development board whose parts are lifted off it and named'
		} )
	}
];
