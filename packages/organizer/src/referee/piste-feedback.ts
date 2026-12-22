/**
 * Browser piste-side feedback helpers for the referee phone scorer:
 * Screen Wake Lock (keeps phone awake mid-bout), Web Audio signals, haptics, and sound settings.
 */

const SOUND_KEY = 'fency-referee-sound';

type WakeLockSentinelLike = {
	released: boolean;
	release: () => Promise<void>;
	addEventListener?: (type: 'release', listener: () => void) => void;
};

type NavigatorWithWakeLock = Navigator & {
	wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
};

type NavigatorWithAudioSession = Navigator & { audioSession?: { type: string } };

export const SOUND_TONES = ['buzzer', 'beep', 'whistle'] as const;
export type SoundTone = (typeof SOUND_TONES)[number];
/** `volume` is a percentage, on top of the phone's own volume. */
export type SoundSettings = { on: boolean; volume: number; tone: SoundTone };
export type SoundKind = 'end' | 'passivity' | 'warn';

export const MIN_VOLUME = 10;

let audioCtx: AudioContext | undefined;

export function readSound(): SoundSettings {
	const sound: SoundSettings = { on: true, volume: 100, tone: 'buzzer' };
	try {
		sound.on = localStorage.getItem(SOUND_KEY) !== 'off';
		const volume = Number(localStorage.getItem(`${SOUND_KEY}-volume`) ?? 100);
		if (volume >= MIN_VOLUME && volume <= 100) sound.volume = volume;
		const tone = localStorage.getItem(`${SOUND_KEY}-tone`);
		sound.tone = SOUND_TONES.find((one) => one === tone) ?? 'buzzer';
	} catch {
		// Ignore storage errors: the defaults are the loudest.
	}
	return sound;
}

export function writeSound(sound: SoundSettings): void {
	try {
		localStorage.setItem(SOUND_KEY, sound.on ? 'on' : 'off');
		localStorage.setItem(`${SOUND_KEY}-volume`, String(sound.volume));
		localStorage.setItem(`${SOUND_KEY}-tone`, sound.tone);
	} catch {
		// Ignore storage errors (private browsing / quota).
	}
}

/** Told apart by ear: one long for the end of time, two for passivity, one short for a break. */
const PULSES: Record<SoundKind, { at: number; dur: number }[]> = {
	end: [{ at: 0, dur: 1.4 }],
	passivity: [
		{ at: 0, dur: 0.35 },
		{ at: 0.5, dur: 0.35 }
	],
	warn: [{ at: 0, dur: 0.3 }]
};

/**
 * Waves with strong harmonics between 2 and 4 kHz, where a phone's speaker is loudest and an ear
 * most sensitive. A sine under 1 kHz is lost in a venue.
 */
const VOICES: Record<SoundTone, { type: OscillatorType; freq: number }[]> = {
	buzzer: [
		{ type: 'sawtooth', freq: 740 },
		{ type: 'square', freq: 932 }
	],
	beep: [{ type: 'square', freq: 2_600 }],
	whistle: [
		{ type: 'triangle', freq: 2_850 },
		{ type: 'triangle', freq: 2_885 }
	]
};

/** Schedules one signal on a context, starting at `start` on its clock. */
export function scheduleSignal(
	ctx: BaseAudioContext,
	kind: SoundKind,
	{ volume, tone }: Pick<SoundSettings, 'volume' | 'tone'>,
	start: number
): void {
	const voices = VOICES[tone];
	// Loudness is heard on a curve: squared, half the slider sounds about half as loud.
	const peak = (volume / 100) ** 2 / voices.length;
	for (const { at, dur } of PULSES[kind]) {
		const from = start + at;
		const to = from + dur;
		const gain = ctx.createGain();
		// A few ms of ramp each end, so that it doesn't click.
		gain.gain.setValueAtTime(0, from);
		gain.gain.linearRampToValueAtTime(peak, from + 0.008);
		gain.gain.setValueAtTime(peak, to - 0.02);
		gain.gain.linearRampToValueAtTime(0, to);
		gain.connect(ctx.destination);
		for (const voice of voices) {
			const osc = ctx.createOscillator();
			osc.type = voice.type;
			osc.frequency.setValueAtTime(voice.freq, from);
			osc.connect(gain);
			osc.start(from);
			osc.stop(to);
		}
	}
}

/** The context, asked to run. Phones only grant that during a tap, so taps ask ahead of time. */
function wakeAudio(): Promise<AudioContext | null> {
	if (typeof window === 'undefined' || typeof AudioContext === 'undefined')
		return Promise.resolve(null);
	try {
		// iOS: heard with the ring switch on silent, as a video is.
		const session = (navigator as NavigatorWithAudioSession).audioSession;
		if (session) session.type = 'playback';
		const ctx = (audioCtx ??= new AudioContext());
		// 'suspended', or iOS's 'interrupted' after a call.
		if (ctx.state === 'running') return Promise.resolve(ctx);
		return ctx.resume().then(
			() => ctx,
			() => null
		);
	} catch {
		return Promise.resolve(null);
	}
}

/**
 * Keeps audio ready while a bout is open. A clock runs out in a timer, where a phone refuses to
 * start audio, so each tap before then (Allez is one) starts it.
 */
export function armAudio(sound: () => SoundSettings): () => void {
	if (typeof document === 'undefined') return () => {};
	const events = ['click', 'touchend', 'keydown'] as const;
	const wake = () => {
		if (sound().on) void wakeAudio();
	};
	for (const event of events) document.addEventListener(event, wake, true);
	return () => {
		for (const event of events) document.removeEventListener(event, wake, true);
		void audioCtx?.suspend().catch(() => {});
	};
}

export function playBuzzer(kind: SoundKind, sound: SoundSettings): void {
	if (!sound.on) return;
	const asked = Date.now();
	void wakeAudio().then((ctx) => {
		// Refused until a later tap: a signal that late would be for the wrong moment.
		if (!ctx || Date.now() - asked > 1_000) return;
		scheduleSignal(ctx, kind, sound, ctx.currentTime);
	});
}

export function haptic(pattern: number | number[]): void {
	if (typeof navigator === 'undefined') return;
	try {
		navigator.vibrate?.(pattern);
	} catch {
		// Ignore unsupported browsers.
	}
}

export function acquireWakeLock(onChange?: (active: boolean) => void): () => void {
	if (typeof navigator === 'undefined' || typeof document === 'undefined') return () => {};
	const wakeLock = (navigator as NavigatorWithWakeLock).wakeLock;
	if (!wakeLock) {
		onChange?.(false);
		return () => {};
	}
	const lock = wakeLock;
	let active = true;
	let sentinel: WakeLockSentinelLike | null = null;

	async function request() {
		if (!active || document.visibilityState !== 'visible') return;
		try {
			const acquired = await lock.request('screen');
			if (!active) {
				void acquired.release();
				return;
			}
			sentinel = acquired;
			onChange?.(true);
			acquired.addEventListener?.('release', () => {
				if (sentinel === acquired) {
					sentinel = null;
					onChange?.(false);
				}
			});
		} catch {
			onChange?.(false);
		}
	}

	const onVisible = () => {
		if (document.visibilityState === 'visible' && !sentinel) void request();
	};
	document.addEventListener('visibilitychange', onVisible);
	void request();

	return () => {
		active = false;
		document.removeEventListener('visibilitychange', onVisible);
		if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
		sentinel = null;
		onChange?.(false);
	};
}
