import { afterEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { createStubOrganizer, inRoot } from '../testing/harness.svelte.ts';
import { draftChannel, manageDeskDrafts } from './desk-drafts.svelte.ts';

const deskDraft = draftChannel<string>();
const imports = draftChannel<string>();
afterEach(() => vi.unstubAllGlobals());

it('keeps drafts during navigation, warns until all are resolved and isolates desks', () => {
	const target = new EventTarget();
	vi.stubGlobal('window', target);
	const { organizer } = createStubOrganizer();
	const warns = () => !target.dispatchEvent(new Event('beforeunload', { cancelable: true }));
	const manual = deskDraft(organizer, 'foil');
	const paste = imports(organizer, 'foil');
	expect(warns()).toBe(false);
	manual.save('unfinished');
	expect(warns()).toBe(true);
	expect(deskDraft(organizer, 'foil').read()).toBe('unfinished');
	expect(deskDraft(organizer, 'epee').read()).toBeUndefined();
	expect(deskDraft(createStubOrganizer().organizer, 'foil').read()).toBeUndefined();
	expect(paste.read()).toBeUndefined();
	paste.save('list');
	manual.clear();
	expect(warns()).toBe(true);
	paste.clear();
	expect(warns()).toBe(false);
});

it('retiring a desk stops late callbacks and drops private details on an account change', () => {
	const target = new EventTarget();
	vi.stubGlobal('window', target);
	const { organizer, signals } = createStubOrganizer();
	const root = inRoot(() => manageDeskDrafts(organizer));
	flushSync();
	const old = deskDraft(organizer, 'foil');
	old.save('unfinished');
	signals.account.value = { id: 'other', name: 'B', email: 'b@example.test' };
	flushSync();
	signals.account.value = null;
	flushSync();
	old.save('late');
	expect(deskDraft(organizer, 'foil').read()).toBeUndefined();
	expect(target.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
	root.cleanup();
});
