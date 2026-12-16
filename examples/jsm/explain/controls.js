/**
 * DOM controls for figures: slider, segmented control and icon buttons.
 * All are keyboard operable and expose ARIA roles; styling lives in explain.css.
 *
 * @module explain/controls
 */

import { clamp } from './math.js';

/**
 * Horizontal slider with a large round knob. Value is always in [0, 1];
 * map it to physical units in the callback.
 */
export class Slider {

	/**
	 * @param {HTMLElement} parent - Element the slider is appended to.
	 * @param {Object} options
	 * @param {number} [options.value=0.5]
	 * @param {function(number):void} [options.onInput]
	 * @param {string} [options.label] - Accessible name.
	 * @param {function(number):string} [options.format] - Text read by screen readers.
	 * @param {number} [options.steps=100] - Keyboard resolution.
	 * @param {string} [options.color] - Knob/fill colour (any CSS colour).
	 * @param {boolean} [options.emitInitial=true] - Call onInput once with the initial value.
	 */
	constructor( parent, { value = 0.5, onInput = null, label = 'Value', format = null, steps = 100, color = null, emitInitial = true } = {} ) {

		this.value = clamp( value, 0, 1 );
		this.onInput = onInput;
		this.format = format;
		this.steps = steps;
		this.dragging = false;

		const el = document.createElement( 'div' );
		el.className = 'naz-slider';
		el.tabIndex = 0;
		el.setAttribute( 'role', 'slider' );
		el.setAttribute( 'aria-label', label );
		el.setAttribute( 'aria-valuemin', '0' );
		el.setAttribute( 'aria-valuemax', '1' );
		if ( color ) el.style.setProperty( '--naz-slider-color', color );

		el.innerHTML = '<div class="naz-slider__track"><div class="naz-slider__fill"></div></div><div class="naz-slider__knob"></div>';
		parent.appendChild( el );

		this.element = el;
		this._fill = el.querySelector( '.naz-slider__fill' );
		this._knob = el.querySelector( '.naz-slider__knob' );
		this._grabOffset = 0;

		el.addEventListener( 'pointerdown', ( e ) => this._down( e ) );
		el.addEventListener( 'pointermove', ( e ) => this._move( e ) );
		el.addEventListener( 'pointerup', ( e ) => this._up( e ) );
		el.addEventListener( 'pointercancel', ( e ) => this._up( e ) );
		el.addEventListener( 'keydown', ( e ) => this._key( e ) );

		this._layout();
		if ( emitInitial && onInput ) onInput( this.value );

	}

	/**
	 * Sets the value without dragging; fires onInput unless `silent`.
	 *
	 * @param {number} value
	 */
	set( value, silent = false ) {

		value = clamp( value, 0, 1 );
		if ( value === this.value ) return;
		this.value = value;
		this._layout();
		if ( ! silent && this.onInput ) this.onInput( value );

	}

	_layout() {

		const p = ( this.value * 100 ) + '%';
		this._fill.style.width = p;
		this._knob.style.left = p;
		this.element.setAttribute( 'aria-valuenow', this.value.toFixed( 3 ) );
		if ( this.format ) this.element.setAttribute( 'aria-valuetext', this.format( this.value ) );

	}

	_valueAt( clientX ) {

		const r = this.element.getBoundingClientRect();
		return clamp( ( clientX - this._grabOffset - r.left ) / r.width, 0, 1 );

	}

	_down( e ) {

		if ( e.button !== 0 ) return;
		const onKnob = e.target === this._knob;
		const kr = this._knob.getBoundingClientRect();
		this._grabOffset = onKnob ? e.clientX - ( kr.left + kr.width / 2 ) : 0; // grabbing the knob off-centre must not make it jump
		this.dragging = true;
		this.element.setPointerCapture( e.pointerId );
		this.element.classList.add( 'naz-slider--active' );
		if ( ! onKnob ) this.set( this._valueAt( e.clientX ) );
		e.preventDefault();

	}

	_move( e ) {

		if ( this.dragging ) this.set( this._valueAt( e.clientX ) );

	}

	_up( e ) {

		if ( ! this.dragging ) return;
		this.dragging = false;
		this.element.classList.remove( 'naz-slider--active' );
		if ( this.element.hasPointerCapture( e.pointerId ) ) this.element.releasePointerCapture( e.pointerId );

	}

	_key( e ) {

		const small = 1 / this.steps, big = 10 / this.steps;
		const delta = { ArrowRight: small, ArrowUp: small, ArrowLeft: - small, ArrowDown: - small, PageUp: big, PageDown: - big }[ e.key ];

		if ( delta !== undefined ) this.set( this.value + delta );
		else if ( e.key === 'Home' ) this.set( 0 );
		else if ( e.key === 'End' ) this.set( 1 );
		else return;

		e.preventDefault();

	}

}

/** Row of mutually exclusive options. */
export class SegmentedControl {

	/**
	 * @param {HTMLElement} parent
	 * @param {Array<string>} labels
	 * @param {Object} options
	 * @param {number} [options.index=0]
	 * @param {function(number):void} [options.onChange]
	 * @param {string} [options.label] - Accessible group name.
	 * @param {boolean} [options.emitInitial=true]
	 */
	constructor( parent, labels, { index = 0, onChange = null, label = 'Options', emitInitial = true } = {} ) {

		this.index = index;
		this.onChange = onChange;

		const el = document.createElement( 'div' );
		el.className = 'naz-segmented';
		el.setAttribute( 'role', 'radiogroup' );
		el.setAttribute( 'aria-label', label );

		this.buttons = labels.map( ( text, i ) => {

			const b = document.createElement( 'button' );
			b.type = 'button';
			b.className = 'naz-segmented__item';
			b.setAttribute( 'role', 'radio' );
			b.textContent = text;
			b.addEventListener( 'click', () => this.set( i ) );
			b.addEventListener( 'keydown', ( e ) => {

				const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: - 1, ArrowUp: - 1 }[ e.key ];
				if ( d === undefined ) return;
				const j = ( this.index + d + labels.length ) % labels.length;
				this.set( j );
				this.buttons[ j ].focus();
				e.preventDefault();

			} );
			el.appendChild( b );
			return b;

		} );

		parent.appendChild( el );
		this.element = el;
		this._sync();
		if ( emitInitial && onChange ) onChange( index );

	}

	/**
	 * @param {number} index
	 */
	set( index, silent = false ) {

		if ( index === this.index ) return;
		this.index = index;
		this._sync();
		if ( ! silent && this.onChange ) this.onChange( index );

	}

	_sync() {

		this.buttons.forEach( ( b, i ) => {

			const on = i === this.index;
			b.setAttribute( 'aria-checked', on ? 'true' : 'false' );
			b.tabIndex = on ? 0 : - 1;
			b.classList.toggle( 'naz-segmented__item--on', on );

		} );

	}

}

const ICONS = {
	play: '<path d="M16 12 L34 22 L16 32 Z"/>',
	pause: '<rect x="14" y="12" width="6" height="20" rx="1.5"/><rect x="24" y="12" width="6" height="20" rx="1.5"/>',
	reset: '<path d="M22 12a10 10 0 1 1-9.4 6.6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M10 11 L16 19 L7 20 Z"/>',
	undo: '<path d="M15 18h11a7 7 0 0 1 0 14h-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M9 18 L17 11 L17 25 Z"/>'
};

/**
 * 44 x 44 px icon button pinned inside a figure.
 *
 * @param {string} icon - One of play, pause, reset, undo.
 * @param {string} label - Accessible name.
 * @param {function():void} onClick
 * @return {HTMLButtonElement}
 */
export function iconButton( icon, label, onClick ) {

	const b = document.createElement( 'button' );
	b.type = 'button';
	b.className = 'naz-button naz-button--' + icon;
	b.setAttribute( 'aria-label', label );
	setIcon( b, icon );
	b.addEventListener( 'click', ( e ) => {

		e.stopPropagation();
		onClick();

	} );
	return b;

}

/**
 * Swaps a button's icon in place (play <-> pause).
 *
 * @param {HTMLButtonElement} button
 * @param {string} icon
 */
export function setIcon( button, icon ) {

	button.innerHTML = `<svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true" fill="currentColor">${ ICONS[ icon ] }</svg>`;

}
