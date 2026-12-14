import { expect, it } from 'vitest';
import { plateCategory, takenCategories } from './plate.ts';
it('suggests a free plate name within the event category limit', () => {
	const taken = new Set(['Senior', 'Senior Plate', 'Senior Plate 2']);
	expect(plateCategory('Senior', taken)).toBe('Senior Plate 3');
	expect(plateCategory('Senior Plate', taken)).toBe('Senior Plate 3');
	expect(plateCategory('x'.repeat(40), taken)).toBe('x'.repeat(34) + ' Plate');
});
it('only reserves names for the same individual event, gender and weapon', () => {
	const one = { id: '1', weapon: 'sabre', gender: 'men', category: 'Senior' } as const;
	expect(
		takenCategories(
			[
				one,
				{ ...one, gender: 'women', category: 'Open' },
				{ ...one, format: 'sparring', category: 'B' },
				{ ...one, weapon: 'foil', category: 'A' }
			],
			'sabre',
			'men'
		)
	).toEqual(new Set(['Senior']));
});
