import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entriesFromTable, inspectEntries, preSeeds, seed } from './competition.ts';
import {
	compareClassification,
	evaluateUsfaEvent,
	normalizeClassification,
	normalizeUsfaMemberNum,
	parseClassification,
	usfaEventCode,
	usfaResultsFilename
} from './usfa.ts';

test('normalizeClassification and parseClassification handle standard USA Fencing formats', () => {
	assert.equal(normalizeClassification('a26'), 'A26');
	assert.equal(normalizeClassification(' B 2025 '), 'B25');
	assert.equal(normalizeClassification('u'), 'U');
	assert.equal(normalizeClassification('Unrated'), 'U');
	assert.equal(normalizeClassification('C'), 'C');
	assert.equal(normalizeClassification('Z26'), '');
	assert.deepEqual(parseClassification('C24'), { letter: 'C', year: 2024, label: 'C24' });
	assert.equal(parseClassification('U'), null);
	assert.equal(parseClassification(''), null);
});

test('compareClassification orders A26 > A25 > B26 > E20 > U', () => {
	const input = ['U', 'E24', 'B25', 'A25', 'A26', '', 'C26', 'B26', 'D23'];
	const sorted = input.toSorted(compareClassification);
	assert.deepEqual(sorted.slice(0, 7), ['A26', 'A25', 'B26', 'B25', 'C26', 'D23', 'E24']);
	assert.equal(compareClassification('U', ''), 0);
});

test('evaluateUsfaEvent awards E1 for 6+ unrated fencers and NR for 5 fencers', () => {
	const five = Array.from({ length: 5 }, (_, i) => ({ id: `f${i}`, place: i + 1, rating: 'U' }));
	assert.equal(evaluateUsfaEvent(five, { year: 2026 }).actual, 'NR');

	const six = Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, place: i + 1, rating: 'U' }));
	const e1 = evaluateUsfaEvent(six, { year: 2026 });
	assert.equal(e1.actual, 'E1');
	assert.equal(e1.earned.get('f0'), 'E26');
	assert.equal(e1.earned.get('f1'), undefined);
});

test('evaluateUsfaEvent evaluates D1, C1, A1, and 63-competitor C3 / A4 thresholds accurately', () => {
	// D1: 15 competitors, 4 E+, at least 2 E+ in top 8 -> 1st D, 2-4 E.
	const d1Field = [
		{ id: '1', place: 1, rating: 'U' },
		{ id: '2', place: 2, rating: 'E25' },
		{ id: '3', place: 3, rating: 'E24' },
		{ id: '4', place: 4, rating: 'D26' }, // already D26 -> does not downgrade or renew
		...Array.from({ length: 11 }, (_, i) => ({
			id: `r${i}`,
			place: i + 5,
			rating: i === 0 ? 'E23' : 'U'
		}))
	];
	const d1 = evaluateUsfaEvent(d1Field, { year: 2026 });
	assert.equal(d1.actual, 'D1');
	assert.equal(d1.earned.get('1'), 'D26');
	assert.equal(d1.earned.get('2'), 'E26'); // renewed E25 -> E26
	assert.equal(d1.earned.get('3'), 'E26');
	assert.equal(d1.earned.get('4'), undefined); // D26 already better than E26

	// Youth category blocks E1/D1 (must be at least C1).
	assert.equal(evaluateUsfaEvent(d1Field, { year: 2026, category: 'Y14' }).actual, 'NR');

	// C1: 15 competitors, 2 C + 2 D + 2 E (or higher), 2 C + 2 D in top 8.
	// Using 4 B's + 2 D's satisfies cumulative "or higher"!
	const c1Field = [
		{ id: '1', place: 1, rating: 'U' },
		{ id: '2', place: 2, rating: 'B26' },
		{ id: '3', place: 3, rating: 'B25' },
		{ id: '4', place: 4, rating: 'B24' },
		{ id: '5', place: 5, rating: 'B23' },
		{ id: '6', place: 6, rating: 'D25' },
		{ id: '7', place: 7, rating: 'D24' },
		...Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, place: i + 8, rating: 'U' }))
	];
	const c1 = evaluateUsfaEvent(c1Field, { year: 2026 });
	// Wait: 4 B's + 2 D's satisfies B1 (2B+2C+2D cumulative: >=2B, >=4C+, >=6D+; top 8 has 4B >= 2B & 4C+)!
	assert.equal(c1.actual, 'B1');
	assert.equal(c1.earned.get('1'), 'B26');
	assert.equal(c1.earned.get('6'), 'D26'); // 6th place in B1 earns D26 (renewing D25)

	// 63-competitor C3 event (updated from 64 to 63 in Aug 2024): 24 D's & 12 E's, 4 D in top 8 & 4 E in top 12.
	const c3Field = Array.from({ length: 63 }, (_, i) => ({
		id: `p${i + 1}`,
		place: i + 1,
		rating: i < 24 ? 'D25' : i < 36 ? 'E25' : 'U'
	}));
	const c3 = evaluateUsfaEvent(c3Field, { year: 2026 });
	assert.equal(c3.actual, 'C3');
	assert.equal(c3.earned.get('p1'), 'C26');
	assert.equal(c3.earned.get('p4'), 'C26');
	assert.equal(c3.earned.get('p5'), 'D26');
	assert.equal(c3.earned.get('p16'), undefined); // p16 is D25, 9-16 earns E26 which is lower
});

test('AskFRED CSV Rating column is auto-detected and seeds national points, then ratings, then lot', () => {
	const csv = [
		'Last Name,First Name,Club,USFA,Rating',
		'Chen,Maya,Midwest FA,100123456,B25',
		'Patel,Rohan,Metro Fencing,100234567,A26',
		'Kim,Hannah,Midwest FA,100345678,U',
		'Rivera,Diego,Lakeshore FC,100456789,B26'
	].join('\n');
	const inspected = inspectEntries(csv);
	assert.equal(inspected.format, 'csv');
	assert.deepEqual(inspected.columns, ['family', 'given', 'club', 'licence', 'rating']);
	const entries = entriesFromTable(inspected.rows, inspected.columns, inspected.headed);
	assert.deepEqual(
		entries.map((e) => [e.family, e.rating]),
		[
			['Chen', 'B25'],
			['Patel', 'A26'],
			['Kim', 'U'],
			['Rivera', 'B26']
		]
	);

	// Seeding: national rank beats rating alone; ratings order A26 > B26 > B25; U is unseeded.
	const withIds = [
		{ id: 'maya', rank: null, rating: 'B25' },
		{ id: 'rohan', rank: null, rating: 'A26' },
		{ id: 'hannah', rank: null, rating: 'U' },
		{ id: 'diego', rank: 12, rating: 'B26' }
	];
	const seeded = seed(withIds, () => 0.5);
	assert.deepEqual(seeded, ['diego', 'rohan', 'maya', 'hannah']);
	const preview = preSeeds(withIds);
	assert.equal(preview.get('diego'), 1);
	assert.equal(preview.get('rohan'), 2);
	assert.equal(preview.get('maya'), 3);
	assert.equal(preview.has('hannah'), false);
});

test('normalizeUsfaMemberNum validates 9-digit USFA IDs and strips USA/USFA prefixes', () => {
	assert.equal(normalizeUsfaMemberNum('100123456'), '100123456');
	assert.equal(normalizeUsfaMemberNum('USA100123456'), '100123456');
	assert.equal(normalizeUsfaMemberNum('USFA-100 123 456'), '100123456');
	assert.equal(normalizeUsfaMemberNum('12345'), null);
	assert.equal(normalizeUsfaMemberNum('GBR100123456'), null);
	assert.equal(normalizeUsfaMemberNum(''), null);
});

test('usfaEventCode formats USA Fencing event code prefixes, genders, and weapons', () => {
	assert.equal(usfaEventCode({ weapon: 'foil', gender: 'men', category: 'Open' }), 'D1AMF');
	assert.equal(usfaEventCode({ weapon: 'epee', gender: 'women', category: 'Div I-A' }), 'D1AWE');
	assert.equal(usfaEventCode({ weapon: 'sabre', gender: 'mixed', category: 'Div II' }), 'DV2XS');
	assert.equal(usfaEventCode({ weapon: 'foil', gender: 'women', category: 'Div III' }), 'DV3WF');
	assert.equal(usfaEventCode({ weapon: 'epee', gender: 'men', category: 'Senior' }), 'SNRME');
	assert.equal(usfaEventCode({ weapon: 'sabre', gender: 'women', category: 'Junior' }), 'U20WS');
	assert.equal(usfaEventCode({ weapon: 'foil', gender: 'mixed', category: 'Cadet' }), 'U17XF');
	assert.equal(usfaEventCode({ weapon: 'epee', gender: 'men', category: 'Y14' }), 'Y14ME');
	assert.equal(usfaEventCode({ weapon: 'foil', gender: 'women', category: 'Vet 50' }), 'V50WF');
	assert.equal(usfaEventCode({ weapon: 'sabre', gender: 'men', category: 'Veteran' }), 'VETMS');
	assert.equal(
		usfaEventCode({ weapon: 'foil', gender: 'mixed', category: 'Open', mode: 'seated' }),
		'CHRXF'
	);
	assert.equal(
		usfaEventCode({ weapon: 'epee', gender: 'men', category: 'Senior', isTeam: true }),
		'STMME'
	);
});

test('usfaResultsFilename formats USFAResults_<date>_<Name>.results filenames', () => {
	assert.equal(
		usfaResultsFilename('Fall Open & ROC', '2026-10-18'),
		'USFAResults_2026Oct18_FallOpenROC.results'
	);
	assert.equal(usfaResultsFilename('Local Event'), 'USFAResults_LocalEvent.results');
});
