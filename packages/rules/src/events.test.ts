import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	categoriesForCountry,
	dates,
	competitionAddresses,
	preferredLicence,
	fencerKey,
	isTournamentScope,
	isCompetitionMode,
	isMultiWeaponFormat,
	isSeatedCategory,
	isSparringFormat,
	isTeamCompetition,
	isTeamFormat,
	isTenTouchCategory,
	kindOf,
	licenceOf,
	mostly,
	nationOfKey,
	normalizeCompetitionFormat,
	slug,
	title
} from './events.ts';

const event = { weapon: 'foil', gender: 'men', category: 'Senior' } as const;
const words: Record<string, string> = { Foil: 'Fleuret', 'Men’s': 'Hommes', Senior: 'Sénior' };
const say = (word: string) => words[word] ?? word;

test('display vocabulary leaves the canonical event title and slug unchanged', () => {
	assert.equal(title(event), 'Senior Men’s Foil');
	assert.equal(title(event, say), 'Sénior Hommes Fleuret');
	assert.equal(slug(title(event)), 'senior-mens-foil');
	assert.equal(mostly([{ ...event, starts: '2026-10-03' }], say), 'Hommes Fleuret, 2026');
});

test('slug transliterates Cyrillic, Greek, and fullwidth ASCII cleanly', () => {
	assert.equal(slug('Новорічний Турнір'), 'novorichnyi-turnir');
	assert.equal(slug('Євген Хромов'), 'yevhen-khromov');
	assert.equal(slug('Легкоатлетичний Манеж'), 'legkoatletichniy-manezh');
	assert.equal(slug('Київ 2026'), 'kyiv-2026');
	assert.equal(slug("Олександра Дев'яткіна"), 'oleksandra-deviatkina');
	assert.equal(slug('Купа България Сабя/Шпага'), 'kupa-balgariya-sabya-shpaga');
	assert.equal(slug('Купа "СТАРА ЗАГОРА"'), 'kupa-stara-zagora');
	assert.equal(slug('Трофеј града Крушевца'), 'trofej-grada-krushevtsa');
	assert.equal(slug('Объект 2026'), 'obekt-2026');
	assert.equal(slug('ΚΥΠΕΛΛΟ + ΑΓΩΝΕΣ ΑΝΑΠΤΥΞΗΣ'), 'kypello-agones-anaptyxis');
	assert.equal(slug('Κύπελλο Ελλάδας'), 'kypello-elladas');
	assert.equal(slug('ＪＯＣ ２０２６'), 'joc-2026');
});

test('date ranges accept the display locale and a translated connector', () => {
	const weekend = { starts: '2026-10-03', ends: '2026-10-04' };
	assert.equal(dates(weekend), '3 to 4 October 2026');
	assert.equal(
		dates(weekend, 'fr', (from, to) => `${from} au ${to}`),
		'3 au 4 octobre 2026'
	);
	assert.equal(
		dates({ starts: '2027-05-08', ends: '2027-05-09' }, 'de', (from, to) => `${from} bis ${to}`),
		'8. bis 9. Mai 2027'
	);
	const us = dates({ starts: '2026-12-05', ends: '2026-12-06' }, 'en-US');
	assert.match(us, /^December 5.+6, 2026$/);
	assert.doesNotMatch(us, /^5 to December/);
	const hu = dates({ starts: '2026-12-05', ends: '2026-12-06' }, 'hu');
	assert.match(hu, /^2026\. december 5.+6\.$/);
	const ja = dates({ starts: '2026-12-05', ends: '2026-12-06' }, 'ja');
	assert.match(ja, /2026.*12.*0?5.*0?6/);
});

test('repeated categories retain separate addresses and removed slots keep their old link', () => {
	const slots = competitionAddresses([
		{ ...event, id: 'first', removed: true },
		{ ...event, id: 'second', removed: false },
		{ ...event, id: 'third', category: 'Cadet', removed: false }
	]);
	assert.deepEqual(
		slots.map((e) => e.address),
		['senior-mens-foil', 'second', 'cadet-mens-foil']
	);
	assert.equal(slots.filter((e) => !e.removed)[0]?.address, 'second');
});

test('licenceOf extracts storable licences that round-trip through fencerKey', () => {
	assert.equal(licenceOf('GBR107821', 'GBR'), '107821');
	assert.equal(fencerKey({ licence: licenceOf('GBR107821', 'GBR'), nation: 'GBR' }), 'GBR107821');
	assert.equal(licenceOf('USA100305362', 'USA'), '100305362');
	assert.equal(licenceOf('FIE18238', 'GBR'), 'FIE18238');
	assert.equal(fencerKey({ licence: licenceOf('FIE18238', 'GBR'), nation: 'GBR' }), 'FIE18238');
	assert.equal(licenceOf('GBR107821', 'IRL'), 'GBR107821');
	assert.equal(
		licenceOf('OPHS0045F7F5DDB1995ECDE199C70B1D022BF20D353C6C3B7D0A5B2E63A896C23DD7', 'GER'),
		''
	);
	assert.equal(licenceOf('', 'GBR'), '');

	assert.equal(nationOfKey('GBR107821'), 'GBR');
	assert.equal(nationOfKey('usa100305362'), 'USA');
	assert.equal(nationOfKey('FIE18238'), '');
	assert.equal(nationOfKey('EPEEME508'), '');
	assert.equal(nationOfKey('OPH12345'), '');
	assert.equal(fencerKey({ licence: undefined, nation: 'BUL' }), '');
	assert.equal(fencerKey({ licence: '107821', nation: undefined }), '107821');
	assert.equal(nationOfKey(''), '');
});

test('event mode enum defaults to standing, accepts seated, and detects seated categories', () => {
	assert.equal(isCompetitionMode('standing'), true);
	assert.equal(isCompetitionMode('seated'), true);
	assert.equal(isCompetitionMode('wheelchair'), false);
	assert.equal(isSeatedCategory('Seated'), true);
	assert.equal(isSeatedCategory('Cat A'), true);
	assert.equal(isSeatedCategory('Wheelchair Cat B'), true);
	assert.equal(isSeatedCategory('Senior'), false);
	assert.deepEqual(kindOf('foil', 'men', 'Senior'), {
		weapon: 'foil',
		gender: 'men',
		category: 'Senior',
		mode: 'standing',
		participants: 'individual',
		format: 'standard'
	});
	assert.deepEqual(kindOf('epee', 'women', 'Cat A', 'seated'), {
		weapon: 'epee',
		gender: 'women',
		category: 'Cat A',
		mode: 'seated',
		participants: 'individual',
		format: 'standard'
	});
	assert.deepEqual(kindOf('sabre', 'mixed', 'Senior', 'standing', 'relay', 'team'), {
		weapon: 'sabre',
		gender: 'mixed',
		category: 'Senior',
		mode: 'standing',
		participants: 'team',
		format: 'relay'
	});
	// Legacy format strings still normalize cleanly for older offline clients.
	assert.deepEqual(kindOf('sabre', 'mixed', 'Senior', 'standing', 'team_relay'), {
		weapon: 'sabre',
		gender: 'mixed',
		category: 'Senior',
		mode: 'standing',
		participants: 'team',
		format: 'relay'
	});
	assert.deepEqual(kindOf('foil', 'mixed', 'Club Night', 'standing', 'sparring', 'individual'), {
		weapon: 'foil',
		gender: 'mixed',
		category: 'Club Night',
		mode: 'standing',
		participants: 'individual',
		format: 'sparring'
	});
});

test('participants, match-engine format, and competition scope stay orthogonal', () => {
	assert.equal(isTournamentScope('tournament'), true);
	assert.equal(isTournamentScope('club'), true);
	assert.equal(isTournamentScope('league'), false);

	assert.equal(isTeamFormat('standard'), false);
	assert.equal(isTeamFormat('sparring'), false);
	assert.equal(isTeamFormat('relay'), true);
	assert.equal(isTeamFormat('best_of_9'), true);
	assert.equal(isTeamFormat('bucs_3w'), true);
	assert.equal(isTeamFormat('winton_6w'), true);
	assert.equal(isSparringFormat('sparring'), true);
	assert.equal(isSparringFormat('standard'), false);
	assert.equal(isMultiWeaponFormat('bucs_3w'), true);
	assert.equal(isMultiWeaponFormat('winton_6w'), true);
	assert.equal(isMultiWeaponFormat('relay'), false);

	assert.equal(isTeamCompetition({ participants: 'individual', format: 'sparring' }), false);
	assert.equal(isTeamCompetition({ participants: 'team', format: 'relay' }), true);
	assert.equal(isTeamCompetition({ format: 'team_relay' }), true);
	assert.equal(isTeamCompetition({ format: 'sparring' }), false);
	assert.equal(isTeamCompetition({ category: 'Senior Team' }), true);

	assert.deepEqual(normalizeCompetitionFormat(undefined, 'individual'), {
		participants: 'individual',
		format: 'standard'
	});
	assert.deepEqual(normalizeCompetitionFormat(undefined, 'team_bucs_3w'), {
		participants: 'team',
		format: 'bucs_3w'
	});
	assert.deepEqual(normalizeCompetitionFormat('team', 'standard'), {
		participants: 'team',
		format: 'relay'
	});
	assert.deepEqual(normalizeCompetitionFormat('individual', 'relay'), {
		participants: 'individual',
		format: 'standard'
	});
	assert.deepEqual(normalizeCompetitionFormat('individual', 'sparring'), {
		participants: 'individual',
		format: 'sparring'
	});
});

test('categoriesForCountry tailors suggestions by country and identifies 10-touch youth/vet categories', () => {
	const us = categoriesForCountry('USA');
	assert.equal(us[0], 'Open');
	assert.ok(us.includes('Div 2'));
	assert.ok(us.includes('Y10'));
	assert.ok(us.includes('Vet Combined'));

	const gb = categoriesForCountry('GBR');
	assert.equal(gb[0], 'Senior');
	assert.ok(gb.includes('Under 14'));

	const fr = categoriesForCountry('FRA');
	assert.equal(fr[0], 'Senior');
	assert.ok(fr.includes('Under 23'));

	assert.equal(isTenTouchCategory('Y10'), true);
	assert.equal(isTenTouchCategory('Y12'), true);
	assert.equal(isTenTouchCategory('Under 10'), true);
	assert.equal(isTenTouchCategory('Under 12'), true);
	assert.equal(isTenTouchCategory('Vet 50'), true);
	assert.equal(isTenTouchCategory('Vet Combined'), true);
	assert.equal(isTenTouchCategory('Veteran'), true);
	assert.equal(isTenTouchCategory('Y14'), false);
	assert.equal(isTenTouchCategory('Cadet'), false);
	assert.equal(isTenTouchCategory('Senior'), false);
	assert.equal(isTenTouchCategory('Open'), false);
});

test('an explicit issuer wins over host country and foreign memberships retain their prefix', () => {
	const keys = ['GBR42466', 'FIE10213', 'USA100000001'];
	assert.equal(preferredLicence(keys, 'GBR', 'GBR', 'FIE10213'), 'FIE10213');
	assert.equal(preferredLicence(keys, 'GBR', 'USA'), 'USA100000001');
	assert.equal(preferredLicence(keys, 'GBR', 'GBR'), '42466');
	assert.equal(preferredLicence(keys, 'USA', 'GBR', 'USFA100000001'), '100000001');
	assert.equal(fencerKey({ licence: 'USFA 100000001', nation: 'CAN' }), 'USA100000001');
	assert.equal(preferredLicence([...keys, 'USA100000002'], 'GBR', 'USA'), '');
});
