import { expect, it } from 'vitest';
import { entryMatches, rosterMatches } from './roster.ts';
import {
	confirmReportedRatingWrites,
	effectiveReportedRating,
	selectApprovedRatingWrites
} from './entry-draft.ts';

const fencer = {
	id: '1',
	given: 'Zoë',
	family: 'O’Neil-Smith',
	name: 'Zoë O’Neil-Smith',
	club: 'Salle 42',
	division: 'Eastern',
	nation: 'GBR',
	licence: '108 567',
	rank: null,
	present: false
};

it('finds names in either order and can narrow the result by club or region', () => {
	for (const query of ['oneil, zoe', "Zoë O'Neil", 'smith eastern', 'zoe salle', ''])
		expect(rosterMatches(query)(fencer)).toBe(true);
	expect(rosterMatches('smith northern')(fencer)).toBe(false);
	expect(rosterMatches('---')(fencer)).toBe(false);
});
it('matches spaced licence digits together without combining them with a club number', () => {
	for (const query of ['108567', '108 567', '10 8567'])
		expect(rosterMatches(query)(fencer)).toBe(true);
	expect(rosterMatches('42 108')(fencer)).toBe(false);
	expect(rosterMatches('42')(fencer)).toBe(false);
	expect(rosterMatches('salle 42')(fencer)).toBe(true);
});

it('reviews unlicensed namesakes across spelling and club changes, but respects distinct licences', () => {
	const roster = [fencer];
	expect(
		entryMatches(roster, { ...fencer, given: 'Zoe', family: 'ONEIL SMITH', licence: '', club: '' })
	).toEqual(roster);
	expect(entryMatches(roster, { ...fencer, licence: '999' })).toEqual([]);
	expect(entryMatches(roster, { ...fencer, family: 'New' })).toEqual(roster);
	expect(entryMatches(roster, { ...fencer, family: 'Oneil', licence: '' })).toEqual([]);
});

it('uses linked credentials only while the selected licence is still present', () => {
	const picked = {
		...fencer,
		licence: 'FIE12345',
		keys: ['GBR108567', 'FIE12345'],
		homeNation: '',
		rating: ''
	};
	expect(entryMatches([fencer], picked, picked)).toEqual([fencer]);
	expect(entryMatches([fencer], { ...picked, licence: 'FIE98765' }, picked)).toEqual([]);
	expect(entryMatches([fencer], { ...fencer, nation: 'CAN' })).toEqual([]);
});

it('confirms reported ratings observed on or before the event date without overwriting existing ratings', () => {
	const eventId = '11111111-1111-4111-8111-111111111111';
	const sameDay = {
		weapon: 'epee' as const,
		event: eventId,
		observed: '2026-12-30',
		asOf: '2026-12-30',
		reported: 'B26',
		effective: 'B26'
	};
	const lapsed = {
		weapon: 'epee' as const,
		event: eventId,
		observed: '2022-03-10',
		asOf: '2026-12-30',
		reported: 'C21',
		effective: 'D25'
	};
	const future = {
		weapon: 'epee' as const,
		event: eventId,
		observed: '2027-01-05',
		asOf: '2027-01-05',
		reported: 'A26',
		effective: 'A26'
	};
	expect(effectiveReportedRating(sameDay, '2026-12-30')).toBe('B26');
	expect(effectiveReportedRating(lapsed, '2026-12-30')).toBe('D25');
	expect(effectiveReportedRating(future, '2026-12-30')).toBe('');

	const roster = [
		{ ...fencer, id: 'f1', ratingReport: sameDay },
		{ ...fencer, id: 'f2', ratingReport: lapsed },
		{ ...fencer, id: 'f3', rating: 'A26', ratingReport: sameDay },
		{ ...fencer, id: 'f4', ratingReport: future }
	];
	const confirmed = confirmReportedRatingWrites('ev1', roster, '2026-12-30');
	expect(confirmed.map((one) => [one.fencer.id, one.effective])).toEqual([
		['f1', 'B26'],
		['f2', 'D25']
	]);
	expect(confirmed[0]?.write[0]).toBe('event/ev1/fencer/f1');
	expect(confirmed[0]?.write[1]).toMatchObject({ rating: 'B26', ratingReport: sameDay });
	expect(confirmed[0]?.write[1]).not.toHaveProperty('present');
	expect(confirmed[0]?.write[1]).not.toHaveProperty('name');
});

const ratingReport = (reported: string) => ({
	weapon: 'epee' as const,
	event: '11111111-1111-4111-8111-111111111111',
	observed: '2026-12-30',
	asOf: '2026-12-30',
	reported,
	effective: reported
});

it('selectApprovedRatingWrites preserves concurrent edits and skips confirmed, removed, or changed entries', () => {
	const initial = [
		{ ...fencer, id: 'f1', club: 'Old Club', rank: 10, ratingReport: ratingReport('B26') },
		{ ...fencer, id: 'f2', ratingReport: ratingReport('C26') },
		{ ...fencer, id: 'f3', ratingReport: ratingReport('D26') },
		{ ...fencer, id: 'f4', ratingReport: ratingReport('E26') }
	];
	const before = confirmReportedRatingWrites('ev1', initial, '2026-12-30');
	const approved = new Map(before.map((item) => [item.fencer.id, item.effective]));

	// Concurrent mutations while the modal is open: f1 edited, f2 confirmed, f3 removed, f4 changed, f5 added.
	const live = [
		{ ...fencer, id: 'f1', club: 'Edited Club', rank: 3, ratingReport: ratingReport('B26') },
		{ ...fencer, id: 'f2', rating: 'A26', ratingReport: ratingReport('C26') },
		{ ...fencer, id: 'f4', ratingReport: ratingReport('A26') },
		{ ...fencer, id: 'f5', ratingReport: ratingReport('B26') }
	];
	const livePending = confirmReportedRatingWrites('ev1', live, '2026-12-30');
	const writes = selectApprovedRatingWrites(livePending, approved);

	expect(writes).toHaveLength(1);
	expect(writes[0]?.[0]).toBe('event/ev1/fencer/f1');
	expect(writes[0]?.[1]).toMatchObject({
		club: 'Edited Club',
		rank: 3,
		rating: 'B26'
	});
});
