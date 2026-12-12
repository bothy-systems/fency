/**
 * Shared fencing bout countdown clock for referee phone scorers (`Bout.svelte` and `TeamBout.svelte`).
 * Tracks remaining milliseconds from `since` (epoch ms while running, or 0 while halted),
 * auto-halts at zero, and optionally persists to `localStorage` under a mount-stable key.
 */

export type ClockState = { left: number; since: number };

export function formatClock(ms: number): string {
	const totalSec = Math.ceil(ms / 1000);
	const m = Math.floor(totalSec / 60);
	const s = totalSec % 60;
	return `${m}:${String(s).padStart(2, '0')}`;
}

export function createCountdownClock(options: { periodMs: number; storageKey?: string }) {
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
				return { left: parsed.left, since: parsed.since };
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
		}, 200);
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

	function allez() {
		cleared = false;
		ticked = Date.now();
		state = { left: remainingMs, since: ticked };
	}

	function reset(ms = options.periodMs) {
		cleared = false;
		state = { left: ms, since: 0 };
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
		if (state.since && !remainingMs) halt();
	});

	return {
		get running() {
			return state.since > 0;
		},
		get remainingMs() {
			return remainingMs;
		},
		get formatted() {
			return formatClock(remainingMs);
		},
		halt,
		allez,
		toggle() {
			if (state.since) halt();
			else allez();
		},
		reset,
		clearStorage
	};
}
