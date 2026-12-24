import { expect, it } from 'vitest';
import { printedReferee, type People } from './referee-roster.ts';

const ana: People[number] = {
	id: 'r1',
	label: 'Ana RUIZ',
	club: 'Sala',
	nation: 'ESP',
	division: 'Madrid',
	here: true
};

it('prints a referee’s nationality beside their name (FIE t.50.7, December 2026)', () => {
	expect(printedReferee('Ana RUIZ', 'r1', [ana])).toBe('Ana RUIZ (ESP\u00A0· Madrid\u00A0· Sala)');
	expect(printedReferee('Ana RUIZ', 'r1', [{ ...ana, division: undefined, club: '' }])).toBe(
		'Ana RUIZ (ESP)'
	);
	expect(printedReferee('Someone', undefined, [ana])).toBe('Someone');
});
