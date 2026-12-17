import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	ancestorsOf,
	constituentCodes,
	constituentOf,
	descendantsOf,
	federationOf,
	filterJurisdictionOptions,
	findJurisdictions,
	flagCodeForJurisdiction,
	hasConstituents,
	homeNationFromRegion,
	homeNationOptions,
	isDescendant,
	jurisdiction,
	legacyPlaceFields,
	normaliseHomeNation,
	resolveJurisdiction,
	zoneNations,
	zoneOf
} from './geography.ts';
import { flag, flagCode, nameOf } from './nations.ts';
import { GEONAMES_ADMIN1 } from './geography-data.ts';

test('jurisdiction tree models FIE -> Zone -> Federation -> Constituent -> Region cleanly', () => {
	const london = jurisdiction('gbr:eng:london');
	assert.ok(london);
	assert.equal(london.kind, 'region');
	assert.equal(london.name, 'London');
	assert.equal(constituentOf('gbr:eng:london')?.id, 'gbr:eng');
	assert.equal(federationOf('gbr:eng:london')?.ioc, 'GBR');
	assert.equal(zoneOf('gbr:eng:london')?.id, 'efc');
	assert.deepEqual(
		ancestorsOf('gbr:eng:london').map((n) => n.id),
		['gbr:eng:london', 'gbr:eng', 'gbr', 'efc', 'fie']
	);

	// USA has 2-level hierarchy: USA -> Region 4 -> Northern California
	const norcal = jurisdiction('usa:r4:northern-california');
	assert.ok(norcal);
	assert.equal(norcal.parentId, 'usa:r4');
	assert.equal(isDescendant('usa:r4:northern-california', 'usa:r4'), true);
	assert.equal(isDescendant('usa:r4:northern-california', 'usa'), true);
	assert.equal(isDescendant('usa:r4:northern-california', 'cpe'), true);
	assert.equal(isDescendant('usa:r4:northern-california', 'efc'), false);
});

test('Northern Ireland supports primary GBR parent and secondary all-island IRL link', () => {
	assert.equal(isDescendant('gbr:nir', 'gbr'), true);
	assert.equal(isDescendant('gbr:nir', 'irl'), false);
	assert.equal(isDescendant('gbr:nir', 'irl', { includeSecondary: true }), true);
	assert.ok(descendantsOf('irl', { includeSecondary: true }).some((n) => n.id === 'gbr:nir'));
});

test('resolveJurisdiction normalises slugs, GeoNames admin1 codes, aliases and Home Nations', () => {
	assert.equal(
		resolveJurisdiction({ country: 'GBR', region: 'south-east' })?.id,
		'gbr:eng:south-east'
	);
	assert.equal(resolveJurisdiction({ country: 'GB', area: 'Scotland' })?.id, 'gbr:sco');
	assert.equal(resolveJurisdiction({ country: 'GBR', geonamesAdmin1: 'WLS' })?.id, 'gbr:wal');
	assert.equal(resolveJurisdiction({ country: 'GBR', geonamesAdmin1: 'SCT' })?.id, 'gbr:sco');
	assert.equal(
		resolveJurisdiction({ country: 'FRA', geonamesAdmin1: '11' })?.id,
		'fra:ile-de-france'
	);
	assert.equal(resolveJurisdiction({ country: 'GER', geonamesAdmin1: '02' })?.id, 'ger:bayern');
	assert.equal(resolveJurisdiction({ country: 'ITA', geonamesAdmin1: '09' })?.id, 'ita:lombardia');
	assert.equal(
		resolveJurisdiction({ country: 'NED', geonamesAdmin1: '07' })?.id,
		'ned:noord-holland'
	);
	assert.equal(
		resolveJurisdiction({ country: 'USA', region: 'NorCal' })?.id,
		'usa:r4:northern-california'
	);
	assert.equal(resolveJurisdiction({ country: 'BEL', geonamesAdmin1: 'VLG' })?.id, 'bel:vsb');
	assert.equal(
		resolveJurisdiction({ country: 'BEL', geonamesAdmin1: 'WAL' })?.id,
		'bel:ffceb:wallonie'
	);
	assert.equal(resolveJurisdiction({ nation: 'SCO' })?.id, 'gbr:sco');
});

test('legacyPlaceFields keeps competitions country/nation/region columns synced', () => {
	assert.deepEqual(legacyPlaceFields('gbr:eng:south-east'), {
		country: 'GBR',
		nation: 'England',
		region: 'south-east'
	});
	assert.deepEqual(legacyPlaceFields('gbr:sco'), {
		country: 'GBR',
		nation: 'Scotland',
		region: null
	});
	assert.deepEqual(legacyPlaceFields('fra:ile-de-france'), {
		country: 'FRA',
		nation: null,
		region: 'ile-de-france'
	});
});

test('zoneNations, constituentCodes, homeNationOptions and normaliseHomeNation work cleanly', () => {
	const efc = zoneNations('efc');
	assert.ok(efc.includes('GBR'));
	assert.ok(efc.includes('FRA'));
	assert.ok(efc.includes('ISR'));
	assert.ok(!efc.includes('USA'));

	const gbrCodes = constituentCodes('GBR');
	assert.ok(gbrCodes.includes('GBR'));
	assert.ok(gbrCodes.includes('ENG'));
	assert.ok(gbrCodes.includes('SCO'));
	assert.ok(gbrCodes.includes('WAL'));
	assert.ok(gbrCodes.includes('NIR'));

	assert.equal(hasConstituents('GBR'), true);
	assert.equal(hasConstituents('FRA'), false);
	assert.ok(homeNationOptions('GBR').some((h) => h.code === 'SCO' && h.flag === '🏴󠁧󠁢󠁳󠁣󠁴󠁿'));
	assert.equal(normaliseHomeNation('Scotland'), 'SCO');
	assert.equal(normaliseHomeNation('SCT'), 'SCO');
	assert.equal(normaliseHomeNation('WLS'), 'WAL');
	assert.equal(normaliseHomeNation('gbr:eng'), 'ENG');
	assert.equal(homeNationFromRegion('GBR', 'Eastern'), 'ENG');
	assert.equal(homeNationFromRegion('GBR', 'London'), 'ENG');
	assert.equal(homeNationFromRegion('GBR', 'Scotland'), 'SCO');
	assert.equal(homeNationFromRegion('GBR', 'Wales'), 'WAL');
	assert.equal(homeNationFromRegion('GBR', 'Northern Ireland'), 'NIR');
	assert.equal(homeNationFromRegion('USA', 'New England'), '');
	assert.equal(homeNationFromRegion('GBR', ''), '');

	// nations.ts renders Home Nation & Crown Dependency flags/names while preserving AIN
	assert.equal(flag('SCO'), '🏴󠁧󠁢󠁳󠁣󠁴󠁿');
	assert.equal(flag('ENG'), '🏴󠁧󠁢󠁥󠁮󠁧󠁿');
	assert.equal(flag('WAL'), '🏴󠁧󠁢󠁷󠁬󠁳󠁿');
	assert.equal(nameOf('SCO'), 'Scotland');
	assert.equal(nameOf('NIR'), 'Northern Ireland');
	assert.equal(nameOf('AIN'), 'AIN');
	assert.equal(flag('AIN'), '');

	// Home Nation jurisdictions resolve to their own flags rather than GBR
	assert.equal(flagCodeForJurisdiction('gbr:eng', 'GBR'), 'ENG');
	assert.equal(flagCode(flagCodeForJurisdiction('gbr:eng', 'GBR') ?? ''), 'gb-eng');
	assert.equal(flagCodeForJurisdiction('gbr:eng:london', 'GBR'), 'ENG');
	assert.equal(flagCodeForJurisdiction('gbr:sco', 'GBR'), 'SCO');
	assert.equal(flagCode(flagCodeForJurisdiction('gbr:sco', 'GBR') ?? ''), 'gb-sct');
	assert.equal(flagCodeForJurisdiction('gbr:wal', 'GBR'), 'WAL');
	assert.equal(flagCode(flagCodeForJurisdiction('gbr:wal', 'GBR') ?? ''), 'gb-wls');
	assert.equal(flagCodeForJurisdiction('gbr:nir', 'GBR'), 'NIR');
	assert.equal(flagCode(flagCodeForJurisdiction('gbr:nir', 'GBR') ?? ''), 'gb-nir');
	assert.equal(flagCodeForJurisdiction('gbr', 'GBR'), 'GBR');
	assert.equal(flagCodeForJurisdiction(null, 'GBR'), 'GBR');
});

test('filterJurisdictionOptions groups GBR Home Nations + England regions and USA Regions + Divisions', () => {
	const gbr = filterJurisdictionOptions('GBR');
	assert.ok(gbr.some((o) => o.id === 'gbr:eng' && o.group === 'Home Nations'));
	assert.ok(gbr.some((o) => o.id === 'gbr:sco' && o.group === 'Home Nations'));
	assert.ok(gbr.some((o) => o.id === 'gbr:eng:london' && o.group === 'England'));

	const usa = filterJurisdictionOptions('USA');
	assert.ok(usa.some((o) => o.id === 'usa:r4' && o.group === 'Regions'));
	assert.ok(usa.some((o) => o.id === 'usa:r4:northern-california' && o.group === 'Region 4'));
});

test('GEONAMES_ADMIN1.USA covers all 50 US states plus DC with valid USA jurisdiction IDs', () => {
	const statesAndDc = [
		'AL',
		'AK',
		'AZ',
		'AR',
		'CA',
		'CO',
		'CT',
		'DE',
		'DC',
		'FL',
		'GA',
		'HI',
		'ID',
		'IL',
		'IN',
		'IA',
		'KS',
		'KY',
		'LA',
		'ME',
		'MD',
		'MA',
		'MI',
		'MN',
		'MS',
		'MO',
		'MT',
		'NE',
		'NV',
		'NH',
		'NJ',
		'NM',
		'NY',
		'NC',
		'ND',
		'OH',
		'OK',
		'OR',
		'PA',
		'RI',
		'SC',
		'SD',
		'TN',
		'TX',
		'UT',
		'VT',
		'VA',
		'WA',
		'WV',
		'WI',
		'WY'
	];
	const usaMap = GEONAMES_ADMIN1.USA;
	assert.ok(usaMap);
	assert.equal(Object.keys(usaMap).length, 51);
	for (const code of statesAndDc) {
		const id: string | undefined = usaMap[code];
		assert.ok(id, `missing US state ${code}`);
		const node = jurisdiction(id);
		assert.ok(node, `invalid jurisdiction ${id} for ${code}`);
		assert.equal(isDescendant(id, 'usa'), true, `${id} should descend from usa`);
	}
	assert.equal(resolveJurisdiction({ country: 'USA', geonamesAdmin1: 'CA' })?.id, 'usa:r4');
	assert.equal(resolveJurisdiction({ country: 'USA', geonamesAdmin1: 'NY' })?.id, 'usa:r3');
	assert.equal(resolveJurisdiction({ country: 'USA', geonamesAdmin1: 'TX' })?.id, 'usa:r5');
	assert.equal(resolveJurisdiction({ country: 'USA', geonamesAdmin1: 'FL' })?.id, 'usa:r6');
	assert.equal(resolveJurisdiction({ country: 'USA', geonamesAdmin1: 'OH' })?.id, 'usa:r2');
	assert.equal(resolveJurisdiction({ country: 'USA', geonamesAdmin1: 'WI' })?.id, 'usa:r2:midwest');
	assert.equal(
		resolveJurisdiction({ country: 'USA', geonamesAdmin1: 'UT' })?.id,
		'usa:r4:mountain-west'
	);
	assert.equal(resolveJurisdiction({ country: 'USA', geonamesAdmin1: 'DC' })?.id, 'usa:r3:capitol');
});

test('findJurisdictions matches Home Nations, regions, super-regions, and aliases', () => {
	assert.equal(findJurisdictions('Scotland')[0]?.id, 'gbr:sco');
	assert.equal(findJurisdictions('SCO')[0]?.id, 'gbr:sco');
	assert.equal(findJurisdictions('London')[0]?.id, 'gbr:eng:london');
	assert.equal(findJurisdictions('Region 4')[0]?.id, 'usa:r4');
	assert.equal(findJurisdictions('NorCal')[0]?.id, 'usa:r4:northern-california');
	assert.equal(findJurisdictions('Vlaanderen')[0]?.id, 'bel:vsb');
	assert.equal(findJurisdictions('Ile-de-France')[0]?.id, 'fra:ile-de-france');
});

test('Wales and Scotland sub-regions nest cleanly under gbr:wal and gbr:sco', () => {
	for (const id of ['gbr:wal:north', 'gbr:wal:mid', 'gbr:wal:west', 'gbr:wal:south']) {
		assert.ok(jurisdiction(id), `expected ${id}`);
		assert.equal(isDescendant(id, 'gbr:wal'), true);
		assert.equal(isDescendant(id, 'gbr'), true);
	}
	for (const id of ['gbr:sco:north', 'gbr:sco:central', 'gbr:sco:edinburgh', 'gbr:sco:west']) {
		assert.ok(jurisdiction(id), `expected ${id}`);
		assert.equal(isDescendant(id, 'gbr:sco'), true);
		assert.equal(isDescendant(id, 'gbr'), true);
	}
	assert.equal(
		resolveJurisdiction({ country: 'GBR', area: 'Wales', region: 'north' })?.id,
		'gbr:wal:north'
	);
	assert.equal(
		resolveJurisdiction({ country: 'GBR', area: 'Scotland', region: 'north' })?.id,
		'gbr:sco:north'
	);
	assert.deepEqual(legacyPlaceFields('gbr:wal:mid'), {
		country: 'GBR',
		nation: 'Wales',
		region: 'mid'
	});
	assert.deepEqual(legacyPlaceFields('gbr:sco:edinburgh'), {
		country: 'GBR',
		nation: 'Scotland',
		region: 'edinburgh'
	});
});

test('GeoNames resolves each mapped code within its federation, including administrative fallbacks', () => {
	for (const [country, areas] of Object.entries(GEONAMES_ADMIN1)) {
		for (const [geonamesAdmin1, id] of Object.entries(areas)) {
			assert.equal(resolveJurisdiction({ country, geonamesAdmin1 })?.id, id);
			assert.ok(isDescendant(id, country));
		}
	}
	assert.equal(resolveJurisdiction({ country: 'HUN', geonamesAdmin1: '05' })?.name, 'Budapest');
	assert.equal(resolveJurisdiction({ country: 'HUN', geonamesAdmin1: '16' })?.name, 'Pest');
	assert.equal(resolveJurisdiction({ country: 'HUN', geonamesAdmin1: '03' })?.name, 'Békés');
	assert.equal(resolveJurisdiction({ country: 'POR', geonamesAdmin1: '14' })?.name, 'Lisboa');
	assert.equal(resolveJurisdiction({ country: 'JPN', geonamesAdmin1: '40' })?.name, 'Tokyo');
	assert.equal(resolveJurisdiction({ country: 'TUR', geonamesAdmin1: '34' })?.name, 'Istanbul');
	assert.equal(resolveJurisdiction({ country: 'HUN', geonamesAdmin1: 'XX' })?.id, 'hun');
});
