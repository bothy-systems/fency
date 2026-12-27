// Pure helpers and keyboard shortcut handler extracted from EventPage.svelte.
import { FENCY_PRINT_EVENT } from '../vault.ts';
import { fieSizes, splits } from '@fency/rules';
import { get, put, type Card, type Fencer } from '@fency/rules/competition';
import type { Entry } from '@fency/rules/log';
import type { State } from '@fency/rules/kept';
import { at } from '@fency/rules/sure';
import { onward } from './score-navigation.ts';

export function splitPoolSizes(
	count: number,
	round: number,
	chosen: Record<number, string>,
	/** o.118.4: with fewer entrants than this, one pool. */
	onePoolBelow = 0
) {
	const options = splits(count);
	const suggested =
		(count < onePoolBelow ? options.find((option) => option.length === 1) : undefined) ??
		fieSizes(count) ??
		options.find((option) => at(option, 0) <= 7) ??
		options[0];
	const sizes = options.find((option) => String(option) === chosen[round]) ?? suggested;
	return { options, sizes, recommended: String(suggested) };
}

export function localDay(now = new Date()) {
	return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export function cardWrite(
	event: string,
	cardId: string,
	fencer: string,
	colour: Card['colour'],
	location: string,
	by: string,
	details: Pick<Card, 'offence' | 'boutId' | 'member' | 'issued' | 'offPiste' | 'person'> = {}
): [string, unknown] {
	return put('card', event, `${new Date().toISOString()}-${cardId}`, {
		fencer,
		colour,
		at: location,
		...details,
		by
	});
}

export function thrownValue(log: State, entries: readonly Entry[] | undefined, key: string) {
	const [now] = log.get(key) ?? [];
	if (!now || now.value !== null) return null;
	return entries?.find((was) => now.replaces.includes(was.id))?.value ?? null;
}

export function missingFromFirstPool(log: State, event: string, entered: readonly Fencer[]) {
	const first = get(log, 'pools', event, 1);
	const here = new Set(entered.map((fencer) => fencer.id));
	return first ? first.order.filter((fencer) => !here.has(fencer)) : [];
}

export function buildPrintMeta(
	dates: (range: { starts: string; ends: string }) => string,
	printedLabel: string,
	competition: { starts: string; ends?: string | null; venue?: string | null }
): string {
	return [
		dates({
			starts: competition.starts,
			ends: competition.ends || competition.starts
		}),
		competition.venue,
		printedLabel
	]
		.filter(Boolean)
		.join(' · ');
}

function isEditableTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	const tag = target.tagName;
	return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Handles tournament-day keyboard shortcuts on EventPage:
 * - Enter-key rapid score entry (`onward`)
 * - Cmd/Ctrl+Z: undo last event action (when not editing a text field)
 * - Cmd/Ctrl+F: focus the first visible search input on the current tab
 * - Cmd/Ctrl+1..6: switch directly between event tabs
 * - Escape: dismiss open derive panel (Modals handle their own Escape)
 */
export function handleEventKeydown(
	ev: KeyboardEvent,
	actions: {
		canUndo: boolean;
		canRedo: boolean;
		redo: () => void;
		undo: () => void;
		parts: readonly [string, string][];
		openTab: (name: string) => void;
		dismissOverlay: () => boolean;
	}
) {
	if (ev.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
	if (ev.key === 'Escape' && actions.dismissOverlay()) {
		ev.preventDefault();
		return;
	}
	const mod = ev.metaKey || ev.ctrlKey;
	if (ev.isComposing) return;
	if (!mod || ev.altKey) return void onward(ev);
	const lower = ev.key.toLowerCase();
	if (lower === 'z' || (lower === 'y' && ev.ctrlKey && !ev.shiftKey)) {
		const target = ev.target;
		const check = target instanceof HTMLInputElement && ['checkbox', 'radio'].includes(target.type);
		if (!check && isEditableTarget(target)) return;
		const redo = ev.shiftKey || lower === 'y';
		if (!(redo ? actions.canRedo : actions.canUndo)) return;
		ev.preventDefault();
		if (!ev.repeat) (redo ? actions.redo : actions.undo)();
		return;
	}
	if (!ev.shiftKey) {
		if (lower === 'f') {
			const search = [
				...document.querySelectorAll<HTMLInputElement>('main input[type="search"]')
			].find((el) => el.offsetParent !== null && !el.disabled);
			if (search) {
				ev.preventDefault();
				search.focus();
				search.select();
				return;
			}
		}
		const num = Number(ev.key);
		if (num >= 1 && num <= 6 && !isEditableTarget(ev.target)) {
			const targetTab = actions.parts[num - 1]?.[0];
			if (targetTab) {
				ev.preventDefault();
				actions.openTab(targetTab);
				return;
			}
		}
	}
	void onward(ev);
}

/** Listens for Smart Cmd/Ctrl+P (`fency-print`) and prints the active EventPage tab cleanly if its `[data-part]` exists. */
export function listenScopedEventPrint(
	getShowing: () => string,
	getRoot: () => HTMLElement | undefined,
	paper: (part: string) => unknown
): () => void {
	const onPrint = (ev: Event) => {
		if (ev.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
		const showing = getShowing();
		let part: string | null = null;
		if (showing === 'entries' || showing === 'results') part = showing;
		else if (showing === 'pools' || showing.startsWith('pools-')) part = showing;
		else if (showing === 'elimination' || showing.startsWith('elimination-')) {
			part = showing.replace(/^elimination/, 'tableau');
		}
		if (!part) return;
		const root = getRoot();
		if (!root?.querySelector(`[data-part="${CSS.escape(part)}"]`)) return;
		ev.preventDefault();
		void paper(part);
	};
	window.addEventListener(FENCY_PRINT_EVENT, onPrint);
	return () => window.removeEventListener(FENCY_PRINT_EVENT, onPrint);
}
