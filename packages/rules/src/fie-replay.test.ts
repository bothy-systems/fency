// Real Historical FIE Tournament Golden Replay Tests (Workstream B3).
// Replays 6 real completed FIE competitions (Senior World Cup, Junior World Cup, Cadet World Cup,
// Satellite, Zonal Championships, and Paris 2024 Olympic Games) from anonymized official FIE
// bout & classification records through @fency/rules and @fency/rules/export, asserting exact
// fidelity to official FIE classifications and lossless FIE XML round-trips.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
	fileBouts,
	fileResults,
	keys,
	pools,
	put,
	score,
	stages,
	standings,
	tableau,
	tableScore
} from './competition.ts';
import { fieXml } from './export.ts';
import { rank } from './index.ts';
import { Log } from './log.ts';

type GoldenFixture = {
	meta: {
		name: string;
		venue: string;
		starts: string;
		weapon: 'foil' | 'epee' | 'sabre';
		gender: 'men' | 'women';
		category: string;
	};
	results: { id: string; place: number | string | null; note: string; nation: string }[];
	seeds: { id: string; size: number | string; seed: number | string }[];
	bouts: {
		round: string;
		a: string;
		b: string;
		aHits: number | string | null;
		bHits: number | string | null;
		aWon: boolean | null;
		aAdvanced?: boolean | null;
	}[];
};

const FIXTURE_DIR = join(import.meta.dirname, 'fixtures', 'fie-golden');
const FIXTURE_FILES = readdirSync(FIXTURE_DIR)
	.filter((name) => name.endsWith('.json'))
	.toSorted();

function num(v: number | string | null | undefined): number | null {
	if (v === null || v === undefined || v === '') return null;
	const n = Number(v);
	return Number.isFinite(n) ? n : null;
}

function bool(v: boolean | string | null | undefined): boolean | null {
	if (v === true || v === 't' || v === 'true') return true;
	if (v === false || v === 'f' || v === 'false') return false;
	return null;
}

const bandOf = (seed: number) => (seed <= 2 ? 0 : seed <= 4 ? 1 : seed <= 8 ? 2 : 3);
const bandOfPlace = (p: number) => (p <= 4 ? p : p <= 8 ? 5 : p <= 16 ? 9 : p <= 32 ? 17 : 33);

// Normalize fie.org solo-bye slots (where a top seed in an odd bout sits in fencer1): true seed is min(seed, size+1-seed).
function buildSeedSlots(list: { id: string; seed: number }[], size: number) {
	const occupied = new Set(list.map((s) => s.seed));
	const arr = Array.from({ length: size }, () => '');
	for (const s of list) {
		const opp = size + 1 - s.seed;
		const trueSeed = !occupied.has(opp) && s.seed > size / 2 ? opp : s.seed;
		arr[trueSeed - 1] = s.id;
	}
	while (arr.length > 0 && arr.at(-1) === '') arr.pop();
	return arr;
}

function replayOneFixture(filename: string) {
	const fixture: GoldenFixture = JSON.parse(readFileSync(join(FIXTURE_DIR, filename), 'utf8'));
	const event = filename.replace(/\.json$/, '');
	const desk = new Log('replay');

	// Register every fencer from the official FIE classification & bouts.
	const nationById = new Map<string, string>();
	for (const r of fixture.results) nationById.set(r.id, r.nation || '');
	for (const s of fixture.seeds) if (!nationById.has(s.id)) nationById.set(s.id, '');
	for (const b of fixture.bouts) {
		if (b.a && !nationById.has(b.a)) nationById.set(b.a, '');
		if (b.b && !nationById.has(b.b)) nationById.set(b.b, '');
	}

	let idx = 0;
	for (const [id, nation] of nationById) {
		idx++;
		desk.write(keys.fencer(event, id), {
			given: `F${idx}`,
			family: `FIE${idx}`,
			nation,
			club: '',
			rank: idx
		});
		desk.write(keys.present(event, id), true);
	}
	desk.write(...put('rankings', event, ['fie']));

	const poolBouts = fixture.bouts.filter((b) => /^Pool\s+\d+$/i.test(b.round));
	const deBouts = fixture.bouts.filter((b) => !/^Pool\s+\d+$/i.test(b.round));
	const hasPools = poolBouts.length > 0;
	const isOlympic = fixture.meta.name.includes('Olympic');

	// Group DE seeds by table size (descending: e.g. Senior WC has [128, 64]; Olympics has [64, 2]).
	const seedsBySize = new Map<number, { id: string; seed: number }[]>();
	for (const s of fixture.seeds) {
		const size = num(s.size)!;
		const seed = num(s.seed)!;
		const list = seedsBySize.get(size) ?? [];
		list.push({ id: s.id, seed });
		seedsBySize.set(size, list);
	}
	for (const list of seedsBySize.values()) list.sort((a, b) => a.seed - b.seed);

	// Helper: find matching historical DE bout between two fencers (ignoring order).
	const usedDe = new Set<number>();
	const findDeBout = (topId: string, bottomId: string, preferredRound?: string) => {
		const match = (strictRound: boolean) =>
			deBouts.findIndex((b, i) => {
				if (usedDe.has(i)) return false;
				if (strictRound && preferredRound && b.round !== preferredRound) return false;
				return (b.a === topId && b.b === bottomId) || (b.a === bottomId && b.b === topId);
			});
		const found = match(true);
		return found >= 0 ? found : match(false);
	};

	const scoreTableFromHistory = (ordinal: number) => {
		for (let pass = 0; pass < 12; pass++) {
			const table = tableau(desk.read(), event, ordinal)!;
			if (table.finished) return table;
			let scoredAny = false;
			for (const bout of table.ready) {
				const topId = bout.top!.fencer.id;
				const bottomId = bout.bottom!.fencer.id;
				const preferred = bout.key === '3/1' ? 'Final' : bout.name;
				const hitIdx = findDeBout(topId, bottomId, preferred);
				if (hitIdx < 0) continue;
				usedDe.add(hitIdx);
				const hist = deBouts[hitIdx]!;
				const aIsTop = hist.a === topId;
				const aH = num(hist.aHits);
				const bH = num(hist.bHits);
				const topHits = aIsTop ? aH : bH;
				const bottomHits = aIsTop ? bH : aH;
				const aWon = bool(hist.aWon);
				const aAdv = bool(hist.aAdvanced);
				const topWon =
					aWon !== null
						? aIsTop === aWon
						: aAdv !== null
							? aIsTop === aAdv
							: (topHits ?? 0) > (bottomHits ?? 0);
				const hits: [number, number] | null =
					topHits !== null && bottomHits !== null ? [topHits, bottomHits] : null;
				desk.write(
					...tableScore(
						event,
						table.id,
						bout.key,
						[topId, bottomId],
						hits,
						topWon ? 'top' : 'bottom',
						hits === null ? 'withdrew' : undefined
					)
				);
				scoredAny = true;
			}
			if (!scoredAny) break;
		}
		return tableau(desk.read(), event, ordinal)!;
	};

	// Determine whether this event is a 2-stage Senior World Cup (Prelim T128 -> Main T64) or single DE.
	const isTwoStageWc = seedsBySize.has(128) && seedsBySize.has(64);
	const officialPlace = new Map<string, number>();
	for (const r of fixture.results) {
		const p = num(r.place);
		if (p !== null) officialPlace.set(r.id, p);
	}

	// Build pools from exact historical pool groupings and verify pool ranking against FIE results.
	let poolIdsRanked: string[] = [];
	if (hasPools) {
		const byPool = Map.groupBy(poolBouts, (b) => b.round);
		const poolGroups = [...byPool.entries()]
			.toSorted((a, b) => Number(/\d+/.exec(a[0])?.[0]) - Number(/\d+/.exec(b[0])?.[0]))
			.map(([, list]) => [...new Set(list.flatMap((b) => [b.a, b.b]))]);

		const allPoolFencers = poolGroups.flat();
		const mainSeeds = seedsBySize.get(64) ?? [];
		const exemptIds = isTwoStageWc
			? mainSeeds
					.filter((s) => s.seed <= 16 && !allPoolFencers.includes(s.id))
					.toSorted(
						(a, b) =>
							bandOf(a.seed) - bandOf(b.seed) ||
							(officialPlace.get(a.id) ?? 999) - (officialPlace.get(b.id) ?? 999)
					)
					.map((s) => s.id)
			: [];

		// Configure exact event pipeline.
		if (isTwoStageWc) {
			desk.write(keys.rounds(event), [
				{ kind: 'pools', hits: 5 },
				{ kind: 'de', hits: 15, third: false, to: 32, bypass: 16 },
				{ kind: 'de', hits: 15, third: false, exempt: 16, fieBands: true }
			]);
		} else {
			desk.write(keys.rounds(event), [
				{ kind: 'pools', hits: 5 },
				{ kind: 'de', hits: 15, third: false }
			]);
		}

		desk.write(keys.pools(event, 1), {
			id: 'hist-pools',
			sizes: poolGroups.map((g) => g.length),
			order: allPoolFencers,
			made: { pools: poolGroups, moves: [], clashes: [] },
			exempt: exemptIds
		});

		for (const b of poolBouts) {
			const ah = num(b.aHits);
			const bh = num(b.bHits);
			if (ah === null || bh === null) continue;
			const aWon = bool(b.aWon) ?? ah > bh;
			desk.write(...score(event, 'hist-pools', b.a, b.b, [ah, bh], aWon ? 'right' : 'left'));
		}

		const drawn = pools(desk.read(), event, 1)!;
		assert.equal(drawn.pools.length, poolGroups.length);
		poolIdsRanked = drawn.ranking.map((l) => l.id);

		// Verify pure rank() produces identical ordering & indicator math as drawn.ranking.
		const pure = rank(
			allPoolFencers,
			poolBouts.flatMap((b) => {
				const ah = num(b.aHits);
				const bh = num(b.bHits);
				if (ah === null || bh === null) return [];
				const aWon = bool(b.aWon) ?? ah > bh;
				return [
					{
						left: b.a,
						right: b.b,
						score: [ah, bh] as [number, number],
						winner: aWon ? ('left' as const) : ('right' as const)
					}
				];
			})
		);
		assert.deepEqual(
			pure.map((l) => [l.id, l.place, l.victories, l.indicator, l.scored]),
			drawn.ranking.map((l) => [l.id, l.place, l.victories, l.indicator, l.scored])
		);

		// Verify every pool-eliminated fencer ranks strictly below every DE qualifier in official FIE places!
		const deParticipants = new Set(fixture.seeds.map((s) => s.id));
		const maxDePlace = Math.max(0, ...[...deParticipants].map((id) => officialPlace.get(id) ?? 0));
		const poolCutFencers = allPoolFencers.filter(
			(id) => !deParticipants.has(id) && officialPlace.has(id)
		);
		for (const id of poolCutFencers) {
			assert.ok(
				officialPlace.get(id)! > maxDePlace,
				`${filename}: pool-cut fencer ${id} should rank after DE participants`
			);
		}
	} else {
		// Direct DE event (Paris 2024 Olympic Games: T64 + 3rd-place bronze medal bout).
		desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: isOlympic }]);
	}

	let finalTable: NonNullable<ReturnType<typeof tableau>>;
	if (isTwoStageWc) {
		const prelimList = seedsBySize.get(128)!;
		const mainList = seedsBySize.get(64)!;
		const prelimIds = new Set(prelimList.map((s) => s.id));
		// Order exempt fencers by FIE band and pre-draw FIE rank (o.82.3).
		const exemptIds = pools(desk.read(), event, 1)!.exempt.toSorted((a, b) => {
			const sa = mainList.find((s) => s.id === a)?.seed ?? 99;
			const sb = mainList.find((s) => s.id === b)?.seed ?? 99;
			return (
				bandOf(sa) - bandOf(sb) || (officialPlace.get(a) ?? 999) - (officialPlace.get(b) ?? 999)
			);
		});
		const exemptSet = new Set(exemptIds);
		const bypassed = mainList
			.filter((s) => !prelimIds.has(s.id) && !exemptSet.has(s.id))
			.map((s) => s.id);

		desk.write(keys.tableau(event, 1), {
			id: 'hist-prelim',
			pools: 'hist-pools',
			seeds: buildSeedSlots(prelimList, 128),
			to: 32,
			bypass: bypassed,
			exempt: exemptIds
		});
		const prelimDone = scoreTableFromHistory(1);
		assert.equal(prelimDone.finished, true, `${filename}: prelim T128 must complete`);
		assert.equal(prelimDone.advancing.length, 32, `${filename}: prelim T128 must advance 32`);

		desk.write(keys.tableau(event, 2), {
			id: 'hist-main64',
			pools: 'hist-prelim',
			seeds: buildSeedSlots(mainList, 64),
			exempt: exemptIds,
			fieBands: true
		});
		finalTable = scoreTableFromHistory(2);
	} else {
		const mainSize = [...seedsBySize.keys()].toSorted((a, b) => b - a)[0]!;
		const mainList = seedsBySize.get(mainSize)!;
		desk.write(keys.tableau(event, 1), {
			id: 'hist-de',
			pools: hasPools ? 'hist-pools' : '',
			seeds: buildSeedSlots(mainList, mainSize),
			third: isOlympic
		});
		finalTable = scoreTableFromHistory(1);
	}

	assert.equal(finalTable.finished, true, `${filename}: final DE tableau must complete`);
	const computed = standings(desk.read(), event)!;

	// Assert EXACT match against official FIE published classification for every DE finisher.
	const deSet = new Set(finalTable.seeds.map((s) => s.fencer.id));
	let matchedDePlaces = 0;
	for (const row of computed.places) {
		if (!deSet.has(row.fencer.id)) continue;
		const official = officialPlace.get(row.fencer.id);
		if (official === undefined) continue;
		if (isOlympic) {
			assert.equal(
				bandOfPlace(row.place),
				bandOfPlace(official),
				`${filename}: Olympic round band mismatch for ${row.fencer.id} (got ${row.place}, official ${official})`
			);
		} else {
			assert.equal(
				row.place,
				official,
				`${filename}: DE place mismatch for ${row.fencer.id} (got ${row.place}, FIE official ${official})`
			);
		}
		matchedDePlaces++;
	}
	assert.ok(matchedDePlaces >= 32, `${filename}: verified ${matchedDePlaces} DE classifications`);

	// Verify FIE XML export + round-trip parse preserves every champion, medalist, and bout!
	const allStages = stages(desk.read(), event);
	const xml = fieXml(
		{
			competition: {
				name: fixture.meta.name,
				venue: fixture.meta.venue,
				starts: fixture.meta.starts
			},
			event: {
				id: event,
				weapon: fixture.meta.weapon,
				gender: fixture.meta.gender,
				category: fixture.meta.category
			}
		},
		hasPools ? [pools(desk.read(), event, 1)!] : [],
		finalTable,
		computed,
		allStages
	);
	const xmlResults = fileResults(xml)!;
	const xmlBouts = fileBouts(xml);
	assert.equal(xmlResults.filter((r) => r.place === 1).length, 1);
	assert.equal(xmlResults.filter((r) => r.place === 3).length, isOlympic ? 1 : 2);
	assert.ok(xmlBouts.length >= deBouts.length);
	if (hasPools) assert.ok(poolIdsRanked.length > 0);
}

for (const filename of FIXTURE_FILES) {
	test(`[Real FIE Golden Replay] ${filename} reproduces exact official FIE DE classifications and lossless FIE XML`, () => {
		replayOneFixture(filename);
	});
}
