import { expect, it } from 'vitest';
import { createStubOrganizer } from '../testing/harness.svelte.ts';
import { refereeViewData } from './jobs.ts';

it('offers scoring jobs only to the assigned account, even when two people share a name', () => {
	const { organizer } = createStubOrganizer();
	const label = 'Sam Lee';
	const appointment = { piste: '1', referee: label };
	for (const id of ['a', 'b']) {
		const { theirs } = refereeViewData(
			new Map(),
			[],
			{ id, label },
			(text) => text,
			organizer.i18n.t
		);
		expect(theirs(appointment)).toBe(false);
		expect(theirs({ ...appointment, official: '' })).toBe(false);
		expect(theirs({ ...appointment, official: 'a' })).toBe(id === 'a');
	}
});
