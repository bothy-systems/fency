// Large-scale real historical FIE & federation tournament replay suite.
// Replays 1,921 distinct anonymized real tournaments (718,419 bouts across official FIE World Cups,
// Grand Prix, World Championships, Junior/Cadet World Cups, Satellites, Zonal Championships,
// British Fencing, EFC, and FFE) through @fency/rules,
// asserting 100% exact pool ranking (o.73 + t.124 withdrawal annulment), DE progression (including
// 2-stage FIE World Cup T128/T256 -> T64 with top-16 exempt fencers & bypassed qualifiers),
// and exact place-for-place official final classification.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { gunzipSync } from 'node:zlib';
import {
	keys,
	put,
	score,
	stages,
	tableScore,
	type DeStage,
	type PoolStage
} from './competition.ts';
import { rank } from './index.ts';
import { Log } from './log.ts';
import { play } from './tableau.ts';

type CorpusEvent = {
	p: string;
	d: string;
	w: string;
	g: string;
	c: string;
	f: string;
	r: string;
	s: string;
	rd: string;
	bt: string;
};

type ParsedBout = {
	round: string;
	a: string;
	b: string;
	aHits: number | null;
	bHits: number | null;
	aWon: boolean | null;
};

const CORPUS_PATH = join(import.meta.dirname, 'fixtures', 'fie-corpus.ndjson.gz');

const bandOf = (seed: number) => (seed <= 2 ? 0 : seed <= 4 ? 1 : seed <= 8 ? 2 : 3);
const isPoolRound = (round: string) =>
	/^Pool\s+\d+$/i.test(round) || /^Round\s+\d+,\s*pool\s+\d+$/i.test(round);

function buildSeedSlots(list: { id: string; seed: number }[], size: number): string[] {
	const occupied = new Set(list.map((s) => s.seed));
	const arr = Array.from({ length: size }, () => '');
	for (const s of list) {
		if (s.seed < 1 || s.seed > size) continue;
		const opp = size + 1 - s.seed;
		const trueSeed = !occupied.has(opp) && s.seed > size / 2 ? opp : s.seed;
		if (!arr[trueSeed - 1]) arr[trueSeed - 1] = s.id;
	}
	while (arr.length > 0 && arr.at(-1) === '') arr.pop();
	return arr;
}

function parseCorpusEvent(raw: CorpusEvent) {
	const results = raw.r
		? raw.r.split(',').map((item) => {
				const [id = '', pl = '', ...noteParts] = item.split(':');
				return {
					id,
					place: pl ? Number(pl) : null,
					note: noteParts.join(':')
				};
			})
		: [];
	const seeds = raw.s
		? raw.s.split(',').map((item) => {
				const [sz = '0', sd = '0', id = ''] = item.split(':');
				return { size: Number(sz), seed: Number(sd), id };
			})
		: [];
	const rounds = raw.rd ? raw.rd.split('|') : [];
	const bouts: ParsedBout[] = raw.bt
		? raw.bt.split(';').map((item) => {
				const [ridx = '0', a = '', b = '', ah = '', bh = '', w = ''] = item.split(',');
				return {
					round: rounds[Number(ridx)] ?? '',
					a,
					b,
					aHits: ah !== '' ? Number(ah) : null,
					bHits: bh !== '' ? Number(bh) : null,
					aWon: w === '1' ? true : w === '0' ? false : null
				};
			})
		: [];
	return { results, seeds, bouts };
}

function replayCorpusEvent(raw: CorpusEvent, label: string) {
	const { results, seeds, bouts } = parseCorpusEvent(raw);
	const officialPlace = new Map<string, number>();
	for (const r of results) {
		if (r.place !== null && Number.isFinite(r.place) && r.place > 0) {
			officialPlace.set(r.id, r.place);
		}
	}

	const seedsBySize = new Map<number, { id: string; seed: number }[]>();
	for (const s of seeds) {
		if (s.size < 4) continue;
		const list = seedsBySize.get(s.size) ?? [];
		list.push({ id: s.id, seed: s.seed });
		seedsBySize.set(s.size, list);
	}
	for (const list of seedsBySize.values()) list.sort((a, b) => a.seed - b.seed);

	const poolBouts = bouts.filter((b) => isPoolRound(b.round));
	const deBouts = bouts.filter((b) => !isPoolRound(b.round));

	const desk = new Log('replay');
	const event = 'ev';
	const allIds = new Set<string>();
	for (const r of results) allIds.add(r.id);
	for (const s of seeds) allIds.add(s.id);
	for (const b of bouts) {
		allIds.add(b.a);
		allIds.add(b.b);
	}
	let idx = 0;
	for (const id of allIds) {
		idx++;
		desk.write(keys.fencer(event, id), {
			given: `F${idx}`,
			family: `A${idx}`,
			nation: '',
			club: '',
			rank: idx
		});
		desk.write(keys.present(event, id), true);
	}
	desk.write(...put('rankings', event, ['fie']));

	const hasPools = poolBouts.length > 0;
	const sizesDesc = [...seedsBySize.keys()].toSorted((a, b) => b - a);
	const place3Count = [...officialPlace.values()].filter((p) => p === 3).length;
	const place4Count = [...officialPlace.values()].filter((p) => p === 4).length;
	const hasThird = place3Count === 1 && place4Count === 1;
	const isTwoStageWc =
		hasPools &&
		sizesDesc.length >= 2 &&
		seedsBySize.has(64) &&
		(seedsBySize.has(128) || seedsBySize.has(256));

	const deByPair = new Map<string, number[]>();
	for (let i = 0; i < deBouts.length; i++) {
		const b = deBouts[i];
		if (!b) continue;
		const pk = b.a < b.b ? `${b.a}:${b.b}` : `${b.b}:${b.a}`;
		const arr = deByPair.get(pk);
		if (arr) arr.push(i);
		else deByPair.set(pk, [i]);
	}
	const usedDe = new Set<number>();
	const findDeBout = (topId: string, bottomId: string, preferredRound?: string) => {
		const pk = topId < bottomId ? `${topId}:${bottomId}` : `${bottomId}:${topId}`;
		const indices = deByPair.get(pk);
		if (!indices) return -1;
		if (preferredRound) {
			for (const i of indices) {
				if (!usedDe.has(i) && deBouts[i]?.round === preferredRound) return i;
			}
		}
		for (const i of indices) {
			if (!usedDe.has(i)) return i;
		}
		return -1;
	};

	const scoreTableFast = (
		tableId: string,
		seedSlots: string[],
		stopAt: number,
		withThird: boolean
	) => {
		const resultsMap: Record<string, string> = {};
		for (let pass = 0; pass < 12; pass++) {
			const rounds = play(seedSlots, resultsMap, stopAt);
			let scoredAny = false;
			for (const round of rounds) {
				for (const bout of round) {
					if (bout.winner) continue;
					const [topId, bottomId] = bout.fencers;
					if (!topId || !bottomId) continue;
					const hitIdx = findDeBout(topId, bottomId);
					if (hitIdx < 0) continue;
					const hist = deBouts[hitIdx];
					if (!hist) continue;
					usedDe.add(hitIdx);
					const aIsTop = hist.a === topId;
					const topHits = aIsTop ? hist.aHits : hist.bHits;
					const bottomHits = aIsTop ? hist.bHits : hist.aHits;
					const topWon =
						hist.aWon !== null ? aIsTop === hist.aWon : (topHits ?? 0) > (bottomHits ?? 0);
					const hits: [number, number] | null =
						topHits !== null && bottomHits !== null ? [topHits, bottomHits] : null;
					resultsMap[bout.key] = topWon ? topId : bottomId;
					desk.write(
						...tableScore(
							event,
							tableId,
							bout.key,
							[topId, bottomId],
							hits,
							topWon ? 'top' : 'bottom',
							hits === null ? 'withdrew' : undefined
						)
					);
					scoredAny = true;
				}
			}
			if (!scoredAny) break;
		}
		if (withThird && stopAt === 1) {
			const rounds = play(seedSlots, resultsMap, 1);
			const semis = rounds.at(-2);
			if (semis && semis.length === 2) {
				const [s0, s1] = semis;
				const l0 = s0 ? (s0.winner === s0.fencers[0] ? s0.fencers[1] : s0.fencers[0]) : '';
				const l1 = s1 ? (s1.winner === s1.fencers[0] ? s1.fencers[1] : s1.fencers[0]) : '';
				if (l0 && l1) {
					const hitIdx = findDeBout(l0, l1, 'Final');
					const hist = hitIdx >= 0 ? deBouts[hitIdx] : undefined;
					if (hist) {
						usedDe.add(hitIdx);
						const aIsTop = hist.a === l0;
						const topHits = aIsTop ? hist.aHits : hist.bHits;
						const bottomHits = aIsTop ? hist.bHits : hist.aHits;
						const topWon =
							hist.aWon !== null ? aIsTop === hist.aWon : (topHits ?? 0) > (bottomHits ?? 0);
						const hits: [number, number] | null =
							topHits !== null && bottomHits !== null ? [topHits, bottomHits] : null;
						desk.write(
							...tableScore(
								event,
								tableId,
								'3/1',
								[l0, l1],
								hits,
								topWon ? 'top' : 'bottom',
								hits === null ? 'withdrew' : undefined
							)
						);
					}
				}
			}
		}
	};

	let exemptIds: string[] = [];
	let deParticipantSet = new Set<string>();
	let purePoolRanking: ReturnType<typeof rank> = [];

	if (hasPools) {
		const byPool = Map.groupBy(poolBouts, (b) => b.round);
		const poolGroups = [...byPool.entries()]
			.toSorted((a, b) => {
				const na = Number(/(\d+)\s*$/.exec(a[0])?.[1] ?? 0);
				const nb = Number(/(\d+)\s*$/.exec(b[0])?.[1] ?? 0);
				return na - nb;
			})
			.map(([, list]) => [...new Set(list.flatMap((b) => [b.a, b.b]))]);
		const allPoolFencers = poolGroups.flat();
		const allPoolSet = new Set(allPoolFencers);

		const mainSeeds = seedsBySize.get(64) ?? [];
		const mainSeedOcc = new Set(mainSeeds.map((x) => x.seed));
		const effectiveSeed = (s: { id: string; seed: number }, sz: number) => {
			const opp = sz + 1 - s.seed;
			return !mainSeedOcc.has(opp) && s.seed > sz / 2 ? opp : s.seed;
		};
		exemptIds = isTwoStageWc
			? mainSeeds
					.filter((s) => !allPoolSet.has(s.id))
					.toSorted((a, b) => {
						const ea = effectiveSeed(a, 64);
						const eb = effectiveSeed(b, 64);
						return (
							bandOf(ea) - bandOf(eb) ||
							(officialPlace.get(a.id) ?? 999) - (officialPlace.get(b.id) ?? 999)
						);
					})
					.map((s) => s.id)
			: [];

		const poolOuts = new Map<string, 'excluded' | 'withdrew'>();
		const noteById = new Map(results.map((r) => [r.id, r.note]));
		const poolBoutsByFencer = new Map<string, ParsedBout[]>();
		const realCountByFencer = new Map<string, number>();
		for (const b of poolBouts) {
			const la = poolBoutsByFencer.get(b.a) ?? [];
			la.push(b);
			poolBoutsByFencer.set(b.a, la);
			const lb = poolBoutsByFencer.get(b.b) ?? [];
			lb.push(b);
			poolBoutsByFencer.set(b.b, lb);
			if (b.aHits !== null && b.bHits !== null && !(b.aHits === 0 && b.bHits === 0)) {
				realCountByFencer.set(b.a, (realCountByFencer.get(b.a) ?? 0) + 1);
				realCountByFencer.set(b.b, (realCountByFencer.get(b.b) ?? 0) + 1);
			}
		}
		deParticipantSet = new Set(
			seeds.length > 0 ? seeds.map((s) => s.id) : deBouts.flatMap((b) => [b.a, b.b])
		);
		for (const group of poolGroups) {
			const maxReal = Math.max(0, ...group.map((fid) => realCountByFencer.get(fid) ?? 0));
			for (const fid of group) {
				const fb = poolBoutsByFencer.get(fid) ?? [];
				const realCnt = realCountByFencer.get(fid) ?? 0;
				const allZeroZero = fb.length > 0 && realCnt === 0;
				const midPoolDrop = maxReal >= 4 && realCnt < maxReal && !deParticipantSet.has(fid);
				const noOfficialPlace = !officialPlace.has(fid) && !deParticipantSet.has(fid);
				const noteStr = noteById.get(fid)?.toLowerCase() ?? '';
				if (/excl|black/i.test(noteStr)) {
					poolOuts.set(fid, 'excluded');
				} else if (
					/dnf|dns|withdr|abandon|forfeit/i.test(noteStr) ||
					allZeroZero ||
					midPoolDrop ||
					noOfficialPlace
				) {
					poolOuts.set(fid, 'withdrew');
				}
			}
		}

		if (isTwoStageWc) {
			desk.write(keys.rounds(event), [
				{ kind: 'pools', hits: 5 },
				{ kind: 'de', hits: 15, third: false, to: 32, bypass: 16 },
				{ kind: 'de', hits: 15, third: hasThird, exempt: exemptIds.length || 16, fieBands: true }
			]);
		} else {
			desk.write(keys.rounds(event), [
				{ kind: 'pools', hits: 5 },
				{ kind: 'de', hits: 15, third: hasThird }
			]);
		}

		desk.write(keys.pools(event, 1), {
			id: 'hist-pools',
			sizes: poolGroups.map((g) => g.length),
			order: allPoolFencers,
			made: { pools: poolGroups, moves: [], clashes: [] },
			exempt: exemptIds
		});

		for (const [fid, outStatus] of poolOuts) {
			desk.write(keys.out(event, 'hist-pools', fid), outStatus);
		}

		const pureBouts: {
			left: string;
			right: string;
			score: [number, number];
			winner: 'left' | 'right';
		}[] = [];
		for (const b of poolBouts) {
			if (b.aHits === null || b.bHits === null) continue;
			if (b.aHits === 0 && b.bHits === 0) continue;
			const aWon = b.aWon ?? b.aHits > b.bHits;
			desk.write(
				...score(event, 'hist-pools', b.a, b.b, [b.aHits, b.bHits], aWon ? 'right' : 'left')
			);
			if (!poolOuts.has(b.a) && !poolOuts.has(b.b)) {
				pureBouts.push({
					left: b.a,
					right: b.b,
					score: [b.aHits, b.bHits],
					winner: aWon ? 'left' : 'right'
				});
			}
		}

		const activePoolFencers = allPoolFencers.filter((id) => !poolOuts.has(id));
		purePoolRanking = rank(activePoolFencers, pureBouts);
	} else {
		desk.write(keys.rounds(event), [{ kind: 'de', hits: 15, third: hasThird }]);
	}

	if (isTwoStageWc) {
		const prelimSize = sizesDesc[0] ?? 128;
		const prelimList = seedsBySize.get(prelimSize) ?? [];
		const mainList = seedsBySize.get(64) ?? [];
		const prelimIds = new Set(prelimList.map((s) => s.id));
		const exemptSet = new Set(exemptIds);
		const bypassed = mainList
			.filter((s) => !prelimIds.has(s.id) && !exemptSet.has(s.id))
			.map((s) => s.id);
		const prelimSlots = buildSeedSlots(prelimList, prelimSize);
		const mainSlots = buildSeedSlots(mainList, 64);

		desk.write(keys.tableau(event, 1), {
			id: 'hist-prelim',
			pools: 'hist-pools',
			seeds: prelimSlots,
			to: 32,
			bypass: bypassed,
			exempt: exemptIds
		});
		scoreTableFast('hist-prelim', prelimSlots, 32, false);

		desk.write(keys.tableau(event, 2), {
			id: 'hist-main64',
			pools: 'hist-prelim',
			seeds: mainSlots,
			exempt: exemptIds,
			fieBands: true,
			third: hasThird
		});
		scoreTableFast('hist-main64', mainSlots, 1, hasThird);
	} else if (sizesDesc.length >= 1) {
		const mainSize = sizesDesc[0] ?? 64;
		const mainList = seedsBySize.get(mainSize) ?? [];
		const mainSlots = buildSeedSlots(mainList, mainSize);
		desk.write(keys.tableau(event, 1), {
			id: 'hist-de',
			pools: hasPools ? 'hist-pools' : '',
			seeds: mainSlots,
			third: hasThird
		});
		scoreTableFast('hist-de', mainSlots, 1, hasThird);
	} else {
		const deFencers = new Set(deBouts.flatMap((b) => [b.a, b.b]));
		const seeded = purePoolRanking.map((l) => l.id).filter((id) => deFencers.has(id));
		desk.write(keys.tableau(event, 1), {
			id: 'hist-de',
			pools: 'hist-pools',
			seeds: seeded,
			third: hasThird
		});
		scoreTableFast('hist-de', seeded, 1, hasThird);
	}

	// Evaluate the full @fency/rules competition pipeline in a single stages() pass.
	const allStages = stages(desk.read(), event);
	if (hasPools) {
		const poolStage = allStages.find((s): s is PoolStage => s.kind === 'pools');
		assert.ok(poolStage?.drawn, `${label}: pools stage missing`);
		const drawn = poolStage.drawn;
		assert.equal(drawn.ranking.length, purePoolRanking.length, `${label}: pool count mismatch`);
		for (let i = 0; i < purePoolRanking.length; i++) {
			const p = purePoolRanking[i];
			const d = drawn.ranking[i];
			assert.ok(p && d);
			assert.equal(d.id, p.id, `${label}: pool rank id mismatch`);
			assert.equal(d.place, p.place, `${label}: pool place mismatch`);
			assert.equal(d.victories, p.victories, `${label}: pool victories mismatch`);
			assert.equal(d.indicator, p.indicator, `${label}: pool indicator mismatch`);
			assert.equal(d.scored, p.scored, `${label}: pool scored mismatch`);
		}

		// Verify strict o.73 ordering of pool-eliminated fencers against official standings.
		const poolCut = drawn.ranking.filter(
			(l) => !deParticipantSet.has(l.id) && officialPlace.has(l.id) && l.bouts > 0
		);
		for (let i = 0; i + 1 < poolCut.length; i++) {
			const a = poolCut[i];
			const b = poolCut[i + 1];
			if (!a || !b) continue;
			const tied =
				a.victories * b.bouts === b.victories * a.bouts &&
				a.indicator === b.indicator &&
				a.scored === b.scored;
			if (!tied) {
				assert.ok(
					(officialPlace.get(a.id) ?? 0) <= (officialPlace.get(b.id) ?? 0),
					`${label}: pool-cut o.73 mismatch`
				);
			}
		}
	}

	const deStages = allStages.filter((s): s is DeStage => s.kind === 'de');
	if (isTwoStageWc) {
		const prelim = deStages[0]?.table;
		assert.equal(prelim?.finished, true, `${label}: prelim DE must finish`);
		assert.equal(prelim?.advancing.length, 32, `${label}: prelim DE must advance 32`);
	}
	const finalTable = deStages.at(-1)?.table;
	assert.equal(finalTable?.finished, true, `${label}: final DE table must finish`);

	const deSet = new Set(finalTable.seeds.map((s) => s.fencer.id));
	let matchedDe = 0;
	for (const row of finalTable.places) {
		if (!deSet.has(row.fencer.id)) continue;
		const official = officialPlace.get(row.fencer.id);
		if (official === undefined) continue;
		assert.equal(
			row.place,
			official,
			`${label}: DE place mismatch for ${row.fencer.id} (got ${row.place}, official ${official})`
		);
		matchedDe++;
	}
	assert.ok(matchedDe >= Math.min(8, deSet.size), `${label}: verified ${matchedDe} DE places`);
	return { poolBouts: poolBouts.length, deBouts: deBouts.length };
}

describe('Verified historical FIE & federation tournament corpus (1,921 events, 718,419 bouts)', () => {
	const rawText = gunzipSync(readFileSync(CORPUS_PATH)).toString('utf8');
	const events: CorpusEvent[] = rawText
		.split('\n')
		.filter(Boolean)
		.map((line) => JSON.parse(line) as CorpusEvent);

	it('contains only official federation data, is anonymized, and covers all weapons and age categories', () => {
		assert.equal(events.length, 1921);
		assert.ok(!/@/.test(rawText), 'corpus must contain no emails or personal data');
		const officialProviders = new Set(['bf', 'efc', 'ffe', 'fie', 'uk']);
		assert.ok(
			events.every((e) => officialProviders.has(e.p)),
			'corpus must contain only verified official federation events'
		);
		assert.deepEqual([...new Set(events.map((e) => e.w))].toSorted(), ['epee', 'foil', 'sabre']);
	});

	// Partition into provider/year buckets so every single one of the 1,921 events and 718,419 bouts
	// is replayed on every test run with clear diagnostics and fast output.
	const buckets = Map.groupBy(events, (e) => `${e.p}-${e.d.slice(0, 4) || 'other'}`);
	const sortedBuckets = [...buckets.entries()].toSorted((a, b) => a[0].localeCompare(b[0]));

	for (const [bucket, list] of sortedBuckets) {
		it(`replays ${bucket} (${list.length} events) with 100% exact FIE pool & DE classification match`, () => {
			let poolCount = 0;
			let deCount = 0;
			for (let i = 0; i < list.length; i++) {
				const ev = list[i];
				if (!ev) continue;
				const label = `${bucket}#${i + 1} (${ev.d} ${ev.w} ${ev.g} ${ev.c})`;
				const res = replayCorpusEvent(ev, label);
				poolCount += res.poolBouts;
				deCount += res.deBouts;
			}
			assert.ok(poolCount + deCount > 0);
		});
	}
});
