import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	ALL_IOC_CODES,
	findNations,
	isoOf,
	flag,
	flagCode,
	guessNation,
	nameOf,
	orderedCountriesByIso,
	orderedNations
} from './nations.ts';

test('a nation by its three letters has a flag and a name, where the IOC’s and ISO’s differ too', () => {
	assert.equal(flag('GER'), '🇩🇪');
	assert.equal(flagCode('GER'), 'de');
	assert.equal(flagCode('GBR'), 'gb');
	assert.equal(flagCode(' SUI '), 'ch');
	assert.equal(flagCode('ENG'), 'gb-eng');
	assert.equal(flagCode('SCO'), 'gb-sct');
	assert.equal(flagCode('WAL'), 'gb-wls');
	assert.equal(flagCode('IOM'), 'im');
	assert.equal(flagCode('gb'), 'gb');
	assert.equal(flagCode('AIN'), '');
	assert.equal(flagCode('NIR'), 'gb-nir');
	assert.equal(flagCode(''), '');
	assert.equal(nameOf('GER'), 'Germany');
	assert.equal(nameOf('sui'), 'Switzerland');
	assert.equal(nameOf('AIN'), 'AIN');
});

test('results can find historical delegations and home nations without changing federation choices', () => {
	const current = orderedNations();
	for (const [code, name] of [
		['SRH', 'Southern Rhodesia'],
		['URS', 'Soviet Union'],
		['EUA', 'United Team of Germany'],
		['ZZX', 'Mixed team']
	] as const) {
		assert.equal(nameOf(code), name);
		assert.deepEqual(findNations(name)[0], { code, name });
		assert.equal(findNations(code)[0]?.name, name);
		assert.equal(isoOf(code), '');
		assert.equal(flagCode(code), '');
		assert.equal(ALL_IOC_CODES.includes(code), false);
		assert.equal(
			current.some((option) => option.code === code),
			false
		);
	}
	assert.equal(findNations('England')[0]?.code, 'ENG');
	assert.equal(findNations('Scotland')[0]?.code, 'SCO');
	assert.equal(findNations('Germany')[0]?.code, 'GER');
	assert.equal(findNations('Singapore')[0]?.code, 'SGP');
	assert.equal(findNations('SIN')[0]?.code, 'SIN');
});

test('a nation is found by its letters or the start of a word of its name', () => {
	assert.deepEqual(findNations('italy'), [{ code: 'ITA', name: 'Italy' }]);
	assert.equal(findNations('GBR')[0]?.name, 'United Kingdom');
	assert.ok(findNations('kingdom').some((one) => one.code === 'GBR'));
	assert.deepEqual(findNations('i'), []);
});

test('nation names follow the display locale while their IOC codes stay unchanged', () => {
	assert.equal(nameOf('GER', 'fr'), 'Allemagne');
	assert.equal(nameOf('GER', 'ja'), 'ドイツ');
	assert.equal(nameOf('AIN', 'fr'), 'AIN');
	assert.equal(nameOf('GER'), 'Germany');
});

test('nation searches accept translated names and retain English aliases', () => {
	assert.equal(findNations('Allemagne', 'fr')[0]?.code, 'GER');
	assert.equal(findNations('Giappone', 'it')[0]?.code, 'JPN');
	assert.equal(findNations('Germany', 'fr')[0]?.name, 'Allemagne');
});

test('guessNation prefers timezone over en-US browser language and never maximizes plain en to USA', () => {
	assert.equal(guessNation({ timeZone: 'Europe/London', languages: ['en-US'] }), 'GBR');
	assert.equal(guessNation({ timeZone: 'Australia/Sydney', languages: ['en-US'] }), 'AUS');
	assert.equal(guessNation({ timeZone: 'UTC', languages: ['en-GB'] }), 'GBR');
	assert.equal(guessNation({ timeZone: 'UTC', languages: ['en'] }), '');
	assert.equal(guessNation({ timeZone: 'America/New_York', languages: ['en'] }), 'USA');
});

test('orderedNations puts preferred, local, and neighbouring fencing nations first with aliases', () => {
	const uk = orderedNations({ locale: 'en-GB', timeZone: 'Europe/London', languages: ['en-GB'] });
	assert.equal(uk[0]?.code, 'GBR');
	assert.equal(uk[0]?.suggested, true);
	assert.ok(uk[0]?.keywords.includes('UK'));
	assert.ok(uk[0]?.keywords.includes('England'));
	assert.ok(uk.slice(1, 5).some((one) => one.code === 'FRA'));
	assert.ok(uk.slice(1, 5).some((one) => one.code === 'IRL'));

	const us = orderedNations({
		locale: 'en-US',
		preferred: ['CAN'],
		timeZone: 'America/New_York',
		languages: ['en-US']
	});
	assert.equal(us[0]?.code, 'CAN');
	assert.equal(us[1]?.code, 'USA');
	// No duplicate IOC codes or display names.
	assert.equal(new Set(us.map((one) => one.code)).size, us.length);

	const fr = orderedNations({ locale: 'fr', local: 'FRA' });
	assert.equal(fr[0]?.code, 'FRA');
	const ger = fr.find((one) => one.code === 'GER');
	assert.equal(ger?.name, 'Allemagne');
	assert.ok(ger?.keywords.includes('Germany'));
	assert.ok(ger?.keywords.includes('Deutschland'));
});

test('orderedCountriesByIso puts local and neighbouring payout countries first', () => {
	const list = orderedCountriesByIso(['AU', 'CA', 'DE', 'FR', 'GB', 'JP', 'US'], {
		locale: 'en-GB',
		timeZone: 'Europe/London',
		languages: ['en-GB']
	});
	assert.equal(list[0]?.iso, 'GB');
	assert.equal(list[0]?.suggested, true);
	assert.ok(list.slice(0, 4).some((one) => one.iso === 'FR'));
	assert.equal(list.length, 7);
});
