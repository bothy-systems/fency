import { expect, it, vi } from 'vitest';
import { ImportFile } from './import-file.svelte.ts';

it('keeps only the latest selection, even when the first read finishes last', async () => {
	const draft = new ImportFile();
	const slow = new File(['Ada West'], 'old.csv');
	const pending = Promise.withResolvers<ArrayBuffer>();
	vi.spyOn(slow, 'arrayBuffer').mockReturnValue(pending.promise);
	const first = draft.read(slow);
	await draft.read(new File(['Bo Lee'], 'new.csv'));
	pending.resolve(new TextEncoder().encode('Ada West').buffer);
	await first;
	expect(draft).toMatchObject({ name: 'new.csv', text: 'Bo Lee', failed: false });
});

it('does not restore a cancelled upload when it finishes', async () => {
	const draft = new ImportFile();
	const reading = draft.read(new File(['Ada West'], 'old.csv'));
	draft.clear();
	await reading;
	expect(draft).toMatchObject({ name: '', text: '', failed: false });
});

it('retires the old preview on a decoding error and accepts a valid replacement', async () => {
	const draft = new ImportFile();
	await draft.read(new File(['Ada West'], 'old.csv'));
	await draft.read(new File(['<?xml encoding="x-unknown"?>'], 'bad.xml'));
	expect(draft).toMatchObject({ name: 'bad.xml', text: '', failed: true });
	await draft.read(new File(['Bo Lee'], 'new.csv'));
	expect(draft).toMatchObject({ name: 'new.csv', text: 'Bo Lee', failed: false });
});
