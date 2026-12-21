/**
 * Browser piste-side feedback helpers for the referee phone scorer:
 * Screen Wake Lock (keeps phone awake mid-bout), Web Audio buzzer, haptics, and sound preference.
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

let audioCtx: AudioContext | undefined;

export function readSoundEnabled(): boolean {
	try {
		return localStorage.getItem(SOUND_KEY) !== 'off';
	} catch {
		return true;
	}
}

export function writeSoundEnabled(enabled: boolean): void {
	try {
		localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off');
	} catch {
		// Ignore storage errors (private browsing / quota).
	}
}

export function playBuzzer(kind: 'end' | 'warn', enabled: boolean): void {
	if (!enabled || typeof window === 'undefined' || typeof AudioContext === 'undefined') return;
	try {
		audioCtx ??= new AudioContext();
		if (audioCtx.state === 'suspended') void audioCtx.resume();
		const now = audioCtx.currentTime;
		const pulses =
			kind === 'end'
				? [
						{ at: 0, freq: 780, dur: 0.28 },
						{ at: 0.34, freq: 660, dur: 0.38 }
					]
				: [{ at: 0, freq: 880, dur: 0.14 }];
		for (const pulse of pulses) {
			const osc = audioCtx.createOscillator();
			const gain = audioCtx.createGain();
			osc.type = 'sine';
			osc.frequency.setValueAtTime(pulse.freq, now + pulse.at);
			gain.gain.setValueAtTime(0.14, now + pulse.at);
			gain.gain.exponentialRampToValueAtTime(0.001, now + pulse.at + pulse.dur);
			osc.connect(gain);
			gain.connect(audioCtx.destination);
			osc.start(now + pulse.at);
			osc.stop(now + pulse.at + pulse.dur + 0.02);
		}
	} catch {
		// Ignore autoplay or Web Audio restrictions.
	}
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
