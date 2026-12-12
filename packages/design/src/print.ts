// Shared browser helpers for scoped printing and Screen Wake Lock on venue displays.

/** Formats the current local time as HH:MM for printed sheet headers. */
export function printTimestamp(now = new Date()) {
	return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

type TauriCore = {
	invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
};

function tauriCore(): TauriCore | null {
	const bridge: unknown = Object.getOwnPropertyDescriptor(window, '__TAURI__')?.value;
	if (!bridge || typeof bridge !== 'object') return null;
	const core: unknown = Object.getOwnPropertyDescriptor(bridge, 'core')?.value;
	if (!core || typeof core !== 'object') return null;
	const invoke: unknown = Object.getOwnPropertyDescriptor(core, 'invoke')?.value;
	if (typeof invoke !== 'function') return null;
	return {
		invoke: (command, args) => Promise.resolve(Reflect.apply(invoke, core, [command, args]))
	};
}

let pendingPrintCleanup: (() => void) | null = null;

function runPrint(cleanup: () => void) {
	const core = tauriCore();
	if (!core) {
		try {
			window.print();
		} finally {
			cleanup();
		}
		return;
	}

	// On macOS Tauri (wry), WebviewWindow::print() opens an asynchronous NSPrintOperation sheet
	// and returns before the user clicks Print or Cancel. Keep the @media print attributes alive
	// until afterprint fires or control returns to the window so the printed sheet stays scoped.
	let done = false;
	let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
	let armTimer: ReturnType<typeof setTimeout> | undefined;
	const finish = () => {
		if (done) return;
		done = true;
		if (fallbackTimer) clearTimeout(fallbackTimer);
		if (armTimer) clearTimeout(armTimer);
		window.removeEventListener('afterprint', finish);
		window.removeEventListener('focus', finish);
		window.removeEventListener('pointerdown', finish, true);
		window.removeEventListener('keydown', finish, true);
		if (pendingPrintCleanup === finish) pendingPrintCleanup = null;
		cleanup();
	};
	pendingPrintCleanup = finish;
	window.addEventListener('afterprint', finish, { once: true });
	fallbackTimer = setTimeout(finish, 120_000);

	void core
		.invoke('desktop_print')
		.then(() => {
			if (done) return;
			// Arm interaction cleanup after the triggering click settles and the native sheet takes focus.
			armTimer = setTimeout(() => {
				if (done) return;
				window.addEventListener('focus', finish, { once: true });
				window.addEventListener('pointerdown', finish, { once: true, capture: true });
				window.addEventListener('keydown', finish, { once: true, capture: true });
			}, 400);
		})
		.catch(() => {
			try {
				window.print();
			} finally {
				finish();
			}
		});
}

/**
 * Prints a single DOM subtree cleanly in isolation by marking it `[data-print-active]` and its
 * ancestor chain `[data-print-ancestor]`, while `fency.css` hides everything outside that path.
 * Restores all attributes after printing (synchronously in browsers, or when the native print
 * dialog closes in the Tauri desktop app).
 */
export function printScoped(
	target: HTMLElement | null,
	options?: { landscape?: boolean; onDone?: () => void }
) {
	if (typeof window === 'undefined' || typeof document === 'undefined') return;
	pendingPrintCleanup?.();
	if (!target) {
		runPrint(() => options?.onDone?.());
		return;
	}
	const ancestors: HTMLElement[] = [];
	let cursor = target.parentElement;
	while (cursor && cursor !== document.body && cursor !== document.documentElement) {
		ancestors.push(cursor);
		cursor = cursor.parentElement;
	}

	let cleaned = false;
	const cleanup = () => {
		if (cleaned) return;
		cleaned = true;
		delete document.body.dataset.printScope;
		target.removeAttribute('data-print-active');
		for (const el of ancestors) el.removeAttribute('data-print-ancestor');
		options?.onDone?.();
	};

	document.body.dataset.printScope = options?.landscape ? 'landscape' : '1';
	target.setAttribute('data-print-active', '1');
	for (const el of ancestors) el.setAttribute('data-print-ancestor', '1');
	runPrint(cleanup);
}

/**
 * Prints a single `[data-part="..."]` child inside a container (used by EventPage for pools,
 * rankings, tableaux, bout slips, results, and entries). Marks it `[data-print-part="1"]` and
 * toggles `body[data-print-landscape]` when requested, cleaning up after printing completes.
 */
export function printPart(
	container: HTMLElement | undefined,
	part: string,
	options?: { landscape?: boolean; onDone?: () => void }
) {
	if (typeof window === 'undefined' || typeof document === 'undefined') return;
	pendingPrintCleanup?.();
	const target = container?.querySelector<HTMLElement>(`[data-part="${CSS.escape(part)}"]`) ?? null;
	const ancestors: HTMLElement[] = [];
	const openedDetails: HTMLDetailsElement[] = [];
	if (target) {
		target.setAttribute('data-print-part', '1');
		let cursor = target.parentElement;
		while (cursor && cursor !== container && cursor !== document.body) {
			ancestors.push(cursor);
			cursor.setAttribute('data-print-part-ancestor', '1');
			if (cursor instanceof HTMLDetailsElement && !cursor.open) {
				cursor.open = true;
				openedDetails.push(cursor);
			}
			cursor = cursor.parentElement;
		}
	}
	if (options?.landscape) document.body.dataset.printLandscape = '1';
	runPrint(() => {
		target?.removeAttribute('data-print-part');
		for (const el of ancestors) el.removeAttribute('data-print-part-ancestor');
		for (const el of openedDetails) el.open = false;
		delete document.body.dataset.printLandscape;
		options?.onDone?.();
	});
}

type WakeLockSentinelLike = {
	released?: boolean;
	release: () => Promise<void>;
};

type NavigatorWithWakeLock = Navigator & {
	wakeLock?: {
		request: (type: 'screen') => Promise<WakeLockSentinelLike>;
	};
};

/**
 * Keeps venue TVs, projectors and laptops awake while a big-screen view is visible. Re-acquires
 * the lock automatically when the tab returns to the foreground. Returns a teardown function.
 */
export function acquireWakeLock(): () => void {
	if (typeof navigator === 'undefined' || typeof document === 'undefined') return () => {};
	const api = (navigator as NavigatorWithWakeLock).wakeLock;
	if (!api) return () => {};

	let active = true;
	let sentinel: WakeLockSentinelLike | null = null;

	const request = async () => {
		if (!active || document.visibilityState !== 'visible') return;
		if (sentinel && !sentinel.released) return;
		try {
			sentinel = await api.request('screen');
		} catch {
			// Browser denied or battery-saver blocked wake lock; degrade silently.
		}
	};

	const onVisibility = () => {
		if (document.visibilityState === 'visible') void request();
	};

	void request();
	document.addEventListener('visibilitychange', onVisibility);
	return () => {
		active = false;
		document.removeEventListener('visibilitychange', onVisibility);
		void sentinel?.release().catch(() => {});
		sentinel = null;
	};
}
