/**
 * Shared fencing bout countdown clock for referee phone scorers (`Bout.svelte` and `TeamBout.svelte`).
 * Tracks remaining milliseconds from `since` (epoch ms while running, or 0 while halted),
 * formats tenths under 10 seconds (hundredths when stopped), supports direct adjustment, auto-halts at zero with an
 * optional `onZero` hook, and persists to `localStorage` under a mount-stable key.
 */

export type ClockState = { left: number; since: number };

export const MAX_CLOCK_MS = 599_000;

const clampClockMs = (ms: number) =>
	Math.max(0, Math.min(MAX_CLOCK_MS, Math.round(Number.isFinite(ms) ? ms : 0)));

/** FIE Material Rules (December 2026) m.42.10: tenths while running, hundredths once stopped. */
export function formatClock(ms: number, stopped = false): string {
	const clamped = Math.max(0, ms);
	if (stopped && clamped > 0 && clamped < 10_000) {
		const hundredths = Math.ceil(clamped / 10);
		if (hundredths >= 1000) return '0:10';
		return `0:${(hundredths / 100).toFixed(2).padStart(5, '0')}`;
	}
	if (clamped > 0 && clamped < 10_000) {
		const tenths = Math.ceil(clamped / 100);
		if (tenths >= 100) return '0:10';
		const s = Math.floor(tenths / 10);
		const t = tenths % 10;
		return `0:0${s}.${t}`;
	}
	const totalSec = Math.ceil(clamped / 1000);
	const m = Math.floor(totalSec / 60);
	const s = totalSec % 60;
	return `${m}:${String(s).padStart(2, '0')}`;
}

export function createCountdownClock(options: {
	periodMs: number;
	storageKey?: string;
	onZero?: () => void;
}) {
	const storageKey = options.storageKey;

	const readInitial = (): ClockState => {
		if (!storageKey) return { left: options.periodMs, since: 0 };
		try {
			const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '');
			if (
				typeof parsed === 'object' &&
				parsed !== null &&
				'left' in parsed &&
				'since' in parsed &&
				typeof parsed.left === 'number' &&
				typeof parsed.since === 'number'
			) {
				return { left: clampClockMs(parsed.left), since: parsed.since };
			}
		} catch {
			// Fall back to a fresh period clock.
		}
		return { left: options.periodMs, since: 0 };
	};

	let state = $state<ClockState>(readInitial());
	let ticked = $state(Date.now());
	let cleared = false;

	$effect(() => {
		const snapshot = state;
		if (!storageKey || cleared) return;
		try {
			localStorage.setItem(storageKey, JSON.stringify(snapshot));
		} catch {
			// Ignore storage errors (private browsing / quota).
		}
	});

	$effect(() => {
		if (!state.since) return;
		const timer = setInterval(() => {
			ticked = Date.now();
		}, 100);
		return () => clearInterval(timer);
	});

	const remainingMs = $derived(
		Math.max(0, state.left - (state.since ? Math.max(0, ticked - state.since) : 0))
	);

	function halt() {
		if (!state.since) return;
		ticked = Date.now();
		state = { left: remainingMs, since: 0 };
	}

	/**
	 * Halts as a referee's "Halt" does. If the time ran out since the last tick, this is the end of
	 * the period: `halt()` alone would stop the clock at 0:00 with `onZero` never called.
	 */
	function stop() {
		if (!state.since) return;
		halt();
		if (!remainingMs) options.onZero?.();
	}

	function allez() {
		if (remainingMs <= 0) return;
		cleared = false;
		ticked = Date.now();
		state = { left: remainingMs, since: ticked };
	}

	function reset(ms = options.periodMs) {
		cleared = false;
		state = { left: clampClockMs(ms), since: 0 };
	}

	function set(ms: number) {
		cleared = false;
		state = { left: clampClockMs(ms), since: 0 };
	}

	function adjust(deltaMs: number) {
		cleared = false;
		if (state.since) ticked = Date.now();
		const base = state.since
			? Math.max(0, state.left - Math.max(0, ticked - state.since))
			: state.left;
		state = { left: clampClockMs(base + deltaMs), since: 0 };
	}

	function clearStorage() {
		cleared = true;
		if (!storageKey) return;
		try {
			localStorage.removeItem(storageKey);
		} catch {
			// Ignore storage errors.
		}
	}

	$effect(() => {
		if (state.since && !remainingMs) {
			stop();
		}
	});

	return {
		get running() {
			return state.since > 0;
		},
		get remainingMs() {
			return remainingMs;
		},
		get formatted() {
			return formatClock(remainingMs, !state.since);
		},
		halt,
		stop,
		allez,
		toggle() {
			if (state.since) stop();
			else allez();
		},
		reset,
		set,
		adjust,
		clearStorage
	};
}
