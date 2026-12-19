import { expect, it } from 'vitest';
import { eventOptions, type Setup } from './competition-setup.ts';
const setup: Setup = {
	category: 'Senior',
	participants: 'individual',
	format: 'standard',
	mode: 'standing'
};
it('previews nine distinct combinations and excludes existing events using the competition key', () => {
	const options = eventOptions(setup, []);
	expect(new Set(options.map((o) => o.code)).size).toBe(9);
	const events = [{ ...options[0]!.event, id: '1', format: undefined, participants: undefined }];
	expect(
		eventOptions({ ...setup, category: ' Senior ', mode: 'seated' }, events)
			.filter((o) => o.existing)
			.map((o) => o.code)
	).toEqual(['foil/men']);
	for (const changes of [
		{ format: 'sparring' },
		{ category: 'Under 14' },
		{ participants: 'team', format: 'relay' }
	] as const) {
		expect(eventOptions({ ...setup, ...changes }, events).some((o) => o.existing)).toBe(false);
	}
});
it('offers no batch while a category is empty', () => {
	expect(eventOptions({ ...setup, category: '  ' }, [])).toEqual([]);
});
