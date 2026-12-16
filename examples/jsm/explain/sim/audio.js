/**
 * Web Audio for sound figures: one context per page, unlocked by the first user
 * gesture, a master limiter so stacked voices never clip, band-limited custom
 * waveforms, one-shot buffers, propagation delay (time-of-flight and Doppler fall
 * out of a moving delay line), and a microphone spectrum.
 *
 * Use `audio.now()` as the clock for anything drawn in sync with sound.
 *
 * @module explain/sim/audio
 */
export class AudioEngine {

	/**
	 * @param {Object} [options]
	 * @param {BaseAudioContext} [options.context] - Supply one (e.g. OfflineAudioContext for tests).
	 * @param {number} [options.volume=0.5]
	 */
	constructor( { context = null, volume = 0.5 } = {} ) {

		this._ctx = context;
		this._volume = volume;
		this._master = null;
		this.muted = false;
		if ( context ) this._wire();
		else if ( typeof window !== 'undefined' ) {

			const unlock = () => {

				this.unlock();
				for ( const e of [ 'pointerdown', 'keydown', 'touchend' ] ) window.removeEventListener( e, unlock, true );

			};

			for ( const e of [ 'pointerdown', 'keydown', 'touchend' ] ) window.addEventListener( e, unlock, true );

		}

	}

	/** The AudioContext, created on first access. */
	get context() {

		if ( this._ctx === null ) {

			const Ctor = window.AudioContext || window.webkitAudioContext;
			this._ctx = new Ctor( { latencyHint: 'interactive' } );
			this._wire();

		}

		return this._ctx;

	}

	/** True once the context runs (browsers start it suspended until a gesture). */
	get running() {

		return this._ctx !== null && this._ctx.state === 'running';

	}

	/** Resumes the context; call from inside a user gesture handler. */
	unlock() {

		const ctx = this.context;
		if ( ctx.state !== 'running' && ctx.resume ) ctx.resume();
		// iOS: a silent buffer started inside the gesture fully unlocks output
		const b = ctx.createBuffer( 1, 1, ctx.sampleRate );
		const s = ctx.createBufferSource();
		s.buffer = b;
		s.connect( ctx.destination );
		s.start();

	}

	_wire() {

		const ctx = this._ctx;
		this._master = ctx.createGain();
		this._master.gain.value = this._volume;
		const limiter = ctx.createDynamicsCompressor();
		limiter.threshold.value = - 6;
		limiter.knee.value = 6;
		limiter.ratio.value = 12;
		limiter.attack.value = 0.003;
		limiter.release.value = 0.1;
		this._master.connect( limiter );
		limiter.connect( ctx.destination );

	}

	/** Audio clock in seconds. */
	now() {

		return this._ctx ? this._ctx.currentTime : 0;

	}

	/** Node voices connect to. */
	get output() {

		return this.context && this._master; // touching the context creates and wires it

	}

	/**
	 * @param {number} v
	 */
	setVolume( v ) {

		this._volume = v;
		if ( this._master ) this._master.gain.setTargetAtTime( this.muted ? 0 : v, this.now(), 0.02 );

	}

	/**
	 * @param {boolean} m
	 */
	setMuted( m ) {

		this.muted = m;
		this.setVolume( this._volume );

	}

	/**
	 * Starts a continuous tone.
	 *
	 * @param {Object} opts
	 * @param {number} opts.frequency - Hz.
	 * @param {string} [opts.type='sine'] - Oscillator type, or 'custom' with `wave`.
	 * @param {PeriodicWave} [opts.wave]
	 * @param {number} [opts.gain=0.3]
	 * @param {number} [opts.attack=0.02] - Seconds; ramps avoid clicks.
	 * @param {AudioNode} [opts.destination] - Defaults to the master output.
	 * @return {Voice}
	 */
	tone( { frequency, type = 'sine', wave = null, gain = 0.3, attack = 0.02, destination = null } ) {

		const ctx = this.context;
		const osc = ctx.createOscillator();
		if ( wave ) osc.setPeriodicWave( wave );
		else osc.type = type;
		osc.frequency.value = frequency;
		const g = ctx.createGain();
		const t = ctx.currentTime;
		g.gain.setValueAtTime( 0, t );
		g.gain.linearRampToValueAtTime( gain, t + attack );
		osc.connect( g );
		g.connect( destination || this._master );
		osc.start( t );
		return new Voice( this, osc, g );

	}

	/**
	 * A band-limited oscillator waveform from one period of samples (any length).
	 * Built from the samples' Fourier series, so it never aliases at any pitch.
	 *
	 * @param {ArrayLike<number>} period - One period, values in [-1, 1].
	 * @param {number} [harmonics] - Defaults to half the sample count.
	 * @return {PeriodicWave}
	 */
	waveFromPeriod( period, harmonics = Math.floor( period.length / 2 ) ) {

		const n = period.length;
		const real = new Float32Array( harmonics + 1 ), imag = new Float32Array( harmonics + 1 );
		for ( let k = 1; k <= harmonics; k ++ ) {

			let re = 0, im = 0;
			for ( let i = 0; i < n; i ++ ) {

				const a = 2 * Math.PI * k * i / n;
				re += period[ i ] * Math.cos( a );
				im += period[ i ] * Math.sin( a );

			}

			real[ k ] = 2 * re / n;
			imag[ k ] = 2 * im / n;

		}

		return this.context.createPeriodicWave( real, imag, { disableNormalization: true } );

	}

	/**
	 * Plays samples once (e.g. a plucked string from `ModalString.samples`).
	 *
	 * @param {Float32Array} samples
	 * @return {AudioBufferSourceNode}
	 */
	play( samples, { gain = 0.5, when = 0, destination = null } = {} ) {

		const ctx = this.context;
		const buffer = ctx.createBuffer( 1, samples.length, ctx.sampleRate );
		buffer.copyToChannel( samples instanceof Float32Array ? samples : Float32Array.from( samples ), 0 );
		const src = ctx.createBufferSource();
		src.buffer = buffer;
		const g = ctx.createGain();
		g.gain.value = gain;
		src.connect( g );
		g.connect( destination || this._master );
		src.start( when || ctx.currentTime );
		src.onended = () => g.disconnect();
		return src;

	}

	/**
	 * A path from a moving source to a listener: delay = distance / speed of sound,
	 * gain falls with distance. Move either end with `setDistance` every frame and
	 * the delay line's changing length produces the Doppler shift by itself.
	 *
	 * @param {Object} [opts]
	 * @param {number} [opts.speedOfSound=343]
	 * @param {number} [opts.maxDelay=5] - Seconds.
	 * @param {number} [opts.referenceDistance=1] - Distance at full gain.
	 * @return {Propagation}
	 */
	propagation( { speedOfSound = 343, maxDelay = 5, referenceDistance = 1 } = {} ) {

		return new Propagation( this, speedOfSound, maxDelay, referenceDistance );

	}

	/**
	 * Opens the microphone and returns an analyser. Ask only from a user gesture.
	 *
	 * @param {number} [fftSize=8192]
	 * @return {Promise<{analyser: AnalyserNode, spectrum: function(Float32Array): Float32Array, stop: function()}>}
	 */
	async microphone( fftSize = 8192 ) {

		const stream = await navigator.mediaDevices.getUserMedia( { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } } );
		const ctx = this.context;
		const source = ctx.createMediaStreamSource( stream );
		const analyser = ctx.createAnalyser();
		analyser.fftSize = fftSize;
		analyser.smoothingTimeConstant = 0.6;
		source.connect( analyser ); // not to the output: no feedback
		return {
			analyser,
			binFrequency: ctx.sampleRate / fftSize,
			spectrum: ( out = new Float32Array( analyser.frequencyBinCount ) ) => {

				analyser.getFloatFrequencyData( out );
				return out;

			},
			stop: () => {

				source.disconnect();
				for ( const t of stream.getTracks() ) t.stop();

			}
		};

	}

}

/** A running tone. */
export class Voice {

	/**
	 * @param {AudioEngine} engine
	 * @param {AudioScheduledSourceNode} osc
	 * @param {GainNode} gain
	 */
	constructor( engine, osc, gain ) {

		this.engine = engine;
		this.oscillator = osc;
		this.gain = gain;
		this.stopped = false;

	}

	/**
	 * @param {Figure} f
	 * @param {number} [smoothing=0.01]
	 */
	setFrequency( f, smoothing = 0.01 ) {

		this.oscillator.frequency.setTargetAtTime( f, this.engine.now(), smoothing );

	}

	/**
	 * @param {number} g
	 * @param {number} [smoothing=0.01]
	 */
	setGain( g, smoothing = 0.01 ) {

		this.gain.gain.setTargetAtTime( g, this.engine.now(), smoothing );

	}

	/** Fades out over `release` seconds, then frees the nodes. */
	stop( release = 0.05 ) {

		if ( this.stopped ) return;
		this.stopped = true;
		const t = this.engine.now();
		const g = this.gain.gain;
		g.cancelScheduledValues( t );
		g.setValueAtTime( g.value, t );
		g.linearRampToValueAtTime( 0, t + release );
		this.oscillator.stop( t + release + 0.01 );
		this.oscillator.onended = () => this.gain.disconnect();

	}

}

/** See AudioEngine.propagation. Connect sources to `input`. */
export class Propagation {

	/**
	 * @param {AudioEngine} engine
	 * @param {number} speed
	 * @param {number} maxDelay
	 * @param {number} reference
	 */
	constructor( engine, speed, maxDelay, reference ) {

		const ctx = engine.context;
		this.engine = engine;
		this.speed = speed;
		this.reference = reference;
		this.input = ctx.createGain();
		this.delay = ctx.createDelay( maxDelay );
		this.gain = ctx.createGain();
		this.input.connect( this.delay );
		this.delay.connect( this.gain );
		this.gain.connect( engine.output );
		this.distance = reference;

	}

	/**
	 * @param {number} d - Current distance (same units as the speed of sound).
	 * @param {number} [ramp=0.03] - Seconds over which to glide (about one or two frames).
	 */
	setDistance( d, ramp = 0.03 ) {

		this.distance = d;
		const t = this.engine.now();
		const delay = Math.min( d / this.speed, this.delay.delayTime.maxValue );
		this.delay.delayTime.cancelScheduledValues( t );
		this.delay.delayTime.setValueAtTime( this.delay.delayTime.value, t );
		this.delay.delayTime.linearRampToValueAtTime( delay, t + ramp );
		this.gain.gain.setTargetAtTime( Math.min( 1, this.reference / Math.max( d, 1e-3 ) ), t, ramp );

	}

	disconnect() {

		this.input.disconnect();
		this.delay.disconnect();
		this.gain.disconnect();

	}

}

let defaultEngine = null;

/**
 * The page's shared audio engine (created on first call; context created on first gesture or use).
 *
 * @return {AudioEngine}
 */
export function getAudio() {

	if ( defaultEngine === null ) defaultEngine = new AudioEngine();
	return defaultEngine;

}
