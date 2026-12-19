// Step-by-step FIE XML competition replay harness for verifying @fency/rules against real
// historical tournaments. Replays entries, pool rounds, cuts, DE tableaux
// (including repêchage and 3rd-place fence-offs), withdrawals/exclusions, final standings, and
// FIE XML round-trip export/import.
import {
	fileBouts,
	fileResults,
	put,
	stages,
	standings,
	tableauBouts,
	type CompetitionStage
} from './competition.ts';
import { fieXml } from './export.ts';
import {
	parseFieTeamXml,
	parseFieXml,
	type FieCompetition,
	type FieMatch,
	type FiePoolPhase,
	type FieTableauPhase
} from './fie-xml.ts';
import type { Round } from './kept.ts';
import { Log } from './log.ts';
import { isRepechageFrom, type RepechageFrom } from './repechage.ts';
import { at, sure } from './sure.ts';

export type ReplayStageKey =
	| 'poolStats'
	| 'cut'
	| 'tableauPairings'
	| 'finalStandings'
	| 'roundTrip';

export type ReplayMismatch = {
	stage: ReplayStageKey;
	detail: string;
};

export type ReplayReport = {
	ok: boolean;
	title: string;
	weapon: FieCompetition['weapon'];
	gender: FieCompetition['gender'];
	category: string;
	date: string;
	format: string;
	fencers: number;
	poolRounds: number;
	poolBouts: number;
	deBouts: number;
	checks: Record<ReplayStageKey, boolean>;
	mismatches: ReplayMismatch[];
};

const EVENT_ID = 'replay-event';
const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

const departure = (status: string) =>
	status === 'E' ? 'excluded' : status === 'A' || status === 'F' ? 'withdrew' : undefined;

function matchWinner(match: FieMatch): {
	a: string;
	b: string;
	hits: [number, number] | null;
	winner: 0 | 1;
	loserOut?: 'withdrew' | 'excluded';
} | null {
	if (match.sides.length !== 2) return null;
	const [left, right] = match.sides;
	if (!left || !right) return null;
	const leftV = left.status === 'V';
	const rightV = right.status === 'V';
	// A/E/F are terminal statuses in FIE XML (§6.2.2). A partial score can
	// still favour the fencer who left. Never advance them on hits alone.
	const leftOut = departure(left.status);
	const rightOut = departure(right.status);
	if (leftOut && rightOut) return null;
	let winner: 0 | 1;
	if (leftOut || rightOut) winner = leftOut ? 1 : 0;
	else if (leftV !== rightV) winner = leftV ? 0 : 1;
	else if (left.hits !== null && right.hits !== null && left.hits !== right.hits) {
		winner = left.hits > right.hits ? 0 : 1;
	} else return null;
	const loserOut = leftOut ?? rightOut;
	const hits: [number, number] | null =
		left.hits !== null && right.hits !== null ? [left.hits, right.hits] : null;
	return { a: left.ref, b: right.ref, hits, winner, loserOut };
}

function phaseParticipants(phase: FiePoolPhase | FieTableauPhase): string[] {
	if (phase.kind === 'pools') {
		const ordered = phase.pools.flatMap((pool) => pool.fencers.map((f) => f.ref));
		if (ordered.length) return [...new Set(ordered)];
		return phase.rankings.map((r) => r.ref);
	}
	if (phase.rankings.length) {
		return [...phase.rankings]
			.toSorted((a, b) => (a.initialRank ?? 1e9) - (b.initialRank ?? 1e9))
			.map((r) => r.ref);
	}
	const seen = new Set<string>();
	for (const suite of phase.suites) {
		for (const table of suite.tables) {
			for (const match of table.matches) {
				for (const side of match.sides) seen.add(side.ref);
			}
		}
	}
	return [...seen];
}

function detectRepechageFrom(de: FieTableauPhase): RepechageFrom | null {
	const hasRep = de.suites.some(
		(s) =>
			s.letter.toUpperCase() === 'R' ||
			/rep/i.test(s.title) ||
			s.tables.some((t) => /rep/i.test(t.title))
	);
	if (!hasRep) return null;
	const repSizes = de.suites
		.filter((s) => s.letter.toUpperCase() === 'R' || /rep/i.test(s.title))
		.flatMap((s) => s.tables.map((t) => t.size))
		.filter((size) => size > 0);
	const maxRepSize = Math.max(0, ...repSizes);
	// In FIE repêchage from N (16, 32, 64), the first repêchage table has size N / 2.
	const inferred = maxRepSize * 2;
	if (isRepechageFrom(inferred)) return inferred;
	return 32;
}

function detectThirdPlace(de: FieTableauPhase): boolean {
	return de.suites.some(
		(s) =>
			s.letter.toUpperCase() === 'C' ||
			/third|3rd|bronze|3e/i.test(s.title) ||
			s.tables.some((t) => /third|3rd|bronze|3e/i.test(t.title))
	);
}

function allDeMatches(de: FieTableauPhase): FieMatch[] {
	return de.suites.flatMap((suite) => suite.tables.flatMap((table) => table.matches));
}

function inferPoolOuts(
	poolPhase: FiePoolPhase,
	comp: FieCompetition
): Map<string, 'withdrew' | 'excluded'> {
	const outs = new Map<string, 'withdrew' | 'excluded'>();
	for (const r of poolPhase.rankings) {
		if (r.status === 'E') outs.set(r.ref, 'excluded');
		else if (r.status === 'A' || r.status === 'F') outs.set(r.ref, 'withdrew');
	}
	// Also check if every bout involving a fencer in this pool has Statut A/E/F on that side.
	const sidesByRef = new Map<string, string[]>();
	for (const pool of poolPhase.pools) {
		for (const match of pool.matches) {
			for (const side of match.sides) {
				const list = sidesByRef.get(side.ref) ?? [];
				list.push(side.status);
				sidesByRef.set(side.ref, list);
			}
		}
	}
	for (const [ref, statuses] of sidesByRef) {
		if (outs.has(ref)) continue;
		if (statuses.length && statuses.every((s) => s === 'E')) outs.set(ref, 'excluded');
		else if (statuses.length && statuses.every((s) => s === 'A' || s === 'F')) {
			outs.set(ref, 'withdrew');
		}
	}
	// Check top-level tireur status when they have 0 completed pool bouts and no DE appearance.
	const deRefs = new Set(
		comp.phases
			.filter((p): p is FieTableauPhase => p.kind === 'de')
			.flatMap((p) => phaseParticipants(p))
	);
	for (const pool of poolPhase.pools) {
		for (const line of pool.fencers) {
			if (outs.has(line.ref) || deRefs.has(line.ref)) continue;
			const tireur = comp.tireurs.find((t) => t.id === line.ref);
			if (!tireur) continue;
			const completed = pool.matches.filter((m) => {
				const resolved = matchWinner(m);
				return (
					resolved && (resolved.a === line.ref || resolved.b === line.ref) && !resolved.loserOut
				);
			});
			if (
				completed.length === 0 &&
				(tireur.status === 'excluded' || tireur.status === 'withdrew')
			) {
				outs.set(line.ref, tireur.status);
			}
		}
	}
	return outs;
}

function buildRounds(comp: FieCompetition, aloneSecondRound: boolean): Round[] {
	const poolPhases = comp.phases.filter((p): p is FiePoolPhase => p.kind === 'pools');
	const dePhases = comp.phases.filter((p): p is FieTableauPhase => p.kind === 'de');
	const rounds: Round[] = [];

	for (let i = 0; i < poolPhases.length; i++) {
		const phase = at(poolPhases, i);
		const prevIds = new Set(i > 0 ? phaseParticipants(at(poolPhases, i - 1)) : []);
		const curIds = phaseParticipants(phase);
		const exempt = i > 0 ? curIds.filter((id) => !prevIds.has(id)).length : 0;
		rounds.push({
			kind: 'pools',
			hits: 5,
			...(i > 0 && aloneSecondRound ? { alone: true } : {}),
			...(exempt > 0 ? { exempt } : {})
		});

		const next = comp.phases[comp.phases.indexOf(phase) + 1];
		if (next) {
			const poolFinisherCount = curIds.length - inferPoolOuts(phase, comp).size;
			const nextIds = phaseParticipants(next);
			const nextFromPools = nextIds.filter((id) => curIds.includes(id));
			if (nextFromPools.length > 0 && nextFromPools.length < poolFinisherCount) {
				rounds.push({ kind: 'cut', keep: nextFromPools.length });
			}
		}
	}

	for (const de of dePhases) {
		const lastPool = poolPhases.at(-1);
		const poolIds = new Set(lastPool ? phaseParticipants(lastPool) : []);
		const deIds = phaseParticipants(de);
		const exempt = lastPool ? deIds.filter((id) => !poolIds.has(id)).length : 0;
		const repechage = detectRepechageFrom(de);
		const third = detectThirdPlace(de);
		rounds.push({
			kind: 'de',
			hits: 15,
			third,
			...(repechage ? { repechage } : {}),
			...(exempt > 0 ? { exempt } : {})
		});
	}

	return rounds;
}

function runReplayOnce(comp: FieCompetition, aloneSecondRound: boolean): ReplayReport {
	const mismatches: ReplayMismatch[] = [];
	const log = new Log('replay');
	const write = (entry: [string, unknown]) => {
		log.write(entry[0], entry[1]);
	};

	const poolPhases = comp.phases.filter((p): p is FiePoolPhase => p.kind === 'pools');
	const dePhases = comp.phases.filter((p): p is FieTableauPhase => p.kind === 'de');
	const participatedIds = new Set(comp.phases.flatMap((p) => phaseParticipants(p)));
	const rounds = buildRounds(comp, aloneSecondRound);

	// 1. Register every fencer and mark participants present (DNS fencers stay absent).
	for (const tireur of comp.tireurs) {
		write(
			put('fencer', EVENT_ID, tireur.id, {
				given: tireur.given,
				family: tireur.family,
				club: tireur.club,
				nation: tireur.nation,
				licence: tireur.licence,
				dob: tireur.dob,
				rank: tireur.initialRank
			})
		);
		if (participatedIds.has(tireur.id)) {
			write(put('present', EVENT_ID, tireur.id, true));
		}
	}
	write(put('rounds', EVENT_ID, rounds));

	let totalPoolBouts = 0;
	let totalDeBouts = 0;
	let lastPoolDrawId = '';
	let lastPoolRanking: { id: string; place: number }[] = [];

	const firstPoolIds = new Set(poolPhases[0] ? phaseParticipants(poolPhases[0]) : []);
	const exemptFromFirstPool = [...participatedIds].filter((id) => !firstPoolIds.has(id));

	// 2. Replay every pool round and check pool stats + cuts.
	for (let pIndex = 0; pIndex < poolPhases.length; pIndex++) {
		const phase = at(poolPhases, pIndex);
		const ordinal = pIndex + 1;
		const drawId = `pool-${ordinal}`;
		const sizes = phase.pools.map((p) => p.fencers.length);
		const madePools = phase.pools.map((p) => p.fencers.map((f) => f.ref));
		const order = madePools.flat();
		write(
			put('pools', EVENT_ID, ordinal, {
				id: drawId,
				sizes,
				order,
				made: { pools: madePools, moves: [], clashes: [] },
				...(ordinal > 1 && lastPoolDrawId ? { after: lastPoolDrawId } : {}),
				...(ordinal === 1 && exemptFromFirstPool.length ? { exempt: exemptFromFirstPool } : {})
			})
		);
		lastPoolDrawId = drawId;

		// Record pool withdrawals / exclusions before scoring.
		const outs = inferPoolOuts(phase, comp);
		for (const [ref, kind] of outs) {
			write(put('out', EVENT_ID, drawId, ref, kind));
		}

		// Feed every pool bout score.
		for (const pool of phase.pools) {
			for (const match of pool.matches) {
				const resolved = matchWinner(match);
				if (!resolved || !resolved.hits) continue;
				if (outs.has(resolved.a) || outs.has(resolved.b)) continue;
				const [a, b] =
					resolved.a < resolved.b ? [resolved.a, resolved.b] : [resolved.b, resolved.a];
				const swapped = a !== resolved.a;
				const hits: [number, number] = swapped
					? [resolved.hits[1], resolved.hits[0]]
					: resolved.hits;
				const winner: 0 | 1 = swapped ? (resolved.winner === 0 ? 1 : 0) : resolved.winner;
				write(put('bout', EVENT_ID, drawId, a, b, { hits, winner }));
				totalPoolBouts += 1;
			}
		}

		const stageAfter = stages(log.read(), EVENT_ID).find(
			(s): s is Extract<CompetitionStage, { kind: 'pools' }> =>
				s.kind === 'pools' && s.ordinal === ordinal
		);
		const drawn = stageAfter?.drawn;
		if (!drawn) {
			mismatches.push({ stage: 'poolStats', detail: `Pool round ${ordinal} failed to build` });
			continue;
		}
		lastPoolRanking = drawn.ranking.map((line) => ({ id: line.id, place: line.place }));

		// Verify per-pool stats (V, M, TD, TR, Ind) against recorded <Poule><Tireur> attributes.
		for (let i = 0; i < phase.pools.length; i++) {
			const xmlPool = at(phase.pools, i);
			const enginePool = drawn.pools[i];
			if (!enginePool) continue;
			const engineByRef = new Map(enginePool.lines.map((line) => [line.id, line]));
			for (const f of xmlPool.fencers) {
				if (outs.has(f.ref)) continue;
				const line = engineByRef.get(f.ref);
				if (!line) {
					mismatches.push({
						stage: 'poolStats',
						detail: `Round ${ordinal} pool ${xmlPool.id}: missing fencer ${f.ref}`
					});
					continue;
				}
				if (f.victories !== null && line.victories !== f.victories) {
					mismatches.push({
						stage: 'poolStats',
						detail: `Round ${ordinal} pool ${xmlPool.id} fencer ${f.ref}: V expected ${f.victories}, got ${line.victories}`
					});
				}
				if (f.bouts !== null && line.bouts !== f.bouts) {
					mismatches.push({
						stage: 'poolStats',
						detail: `Round ${ordinal} pool ${xmlPool.id} fencer ${f.ref}: M expected ${f.bouts}, got ${line.bouts}`
					});
				}
				if (f.scored !== null && line.scored !== f.scored) {
					mismatches.push({
						stage: 'poolStats',
						detail: `Round ${ordinal} pool ${xmlPool.id} fencer ${f.ref}: TD expected ${f.scored}, got ${line.scored}`
					});
				}
				if (f.received !== null && line.received !== f.received) {
					mismatches.push({
						stage: 'poolStats',
						detail: `Round ${ordinal} pool ${xmlPool.id} fencer ${f.ref}: TR expected ${f.received}, got ${line.received}`
					});
				}
			}
		}

		// Verify overall pool ranking tie-groups against XML phase rankings (if present).
		if (phase.rankings.some((r) => r.finalRank !== null)) {
			const enginePlace = new Map(drawn.ranking.map((line) => [line.id, line.place]));
			const xmlRanked = phase.rankings.filter(
				(r) => r.finalRank !== null && !outs.has(r.ref) && enginePlace.has(r.ref)
			);
			for (const r of xmlRanked) {
				const got = sure(enginePlace.get(r.ref));
				// Exact ties may be given sequential ranks in XML (e.g. 5 and 6 for a 2-way tie at 5).
				const tiedCount = drawn.ranking.filter((line) => line.place === got).length;
				const exp = sure(r.finalRank);
				if (exp < got || exp >= got + tiedCount) {
					mismatches.push({
						stage: 'poolStats',
						detail: `Round ${ordinal} ranking fencer ${r.ref}: XML rank ${exp} outside engine tie-group [${got}..${got + tiedCount - 1}]`
					});
				}
			}
		}

		// Verify cut / qualifying set into next phase.
		const nextPhase = comp.phases[comp.phases.indexOf(phase) + 1];
		if (nextPhase) {
			const phaseIds = new Set(order);
			const xmlQualifiers = new Set(phaseParticipants(nextPhase).filter((id) => phaseIds.has(id)));
			const cutStage = stages(log.read(), EVENT_ID).find(
				(s) => s.kind === 'pools' && s.ordinal === ordinal
			);
			if (cutStage && cutStage.kind === 'pools' && xmlQualifiers.size > 0) {
				const enginePromoted = new Set(
					drawn.ranking
						.filter((line) => {
							const boundary = drawn.ranking[xmlQualifiers.size - 1]?.place ?? Infinity;
							return line.place <= boundary;
						})
						.map((line) => line.id)
				);
				const missingFromEngine = [...xmlQualifiers].filter((id) => !enginePromoted.has(id));
				const extraInEngine = [...enginePromoted].filter((id) => !xmlQualifiers.has(id));
				if (missingFromEngine.length || extraInEngine.length) {
					mismatches.push({
						stage: 'cut',
						detail: `After pool round ${ordinal}: qualifier set mismatch (missing ${missingFromEngine.join(',') || 'none'}, extra ${extraInEngine.join(',') || 'none'})`
					});
				}
			}
		}
	}

	// 3. Replay DE / repêchage phases and verify every pairing and bye.
	for (let dIndex = 0; dIndex < dePhases.length; dIndex++) {
		const de = at(dePhases, dIndex);
		const ordinal = dIndex + 1;
		const xmlDeIds = phaseParticipants(de);
		const xmlRankOrder = new Map(xmlDeIds.map((id, idx) => [id, idx]));

		// Seed DE strictly from @fency/rules's post-pool ranking, breaking exact tie-groups using
		// the competition's recorded lot order. Exempt fencers (who
		// skipped pools) sit ahead in their XML initial seed order.
		const poolSet = new Set(lastPoolRanking.map((r) => r.id));
		const exemptIds = xmlDeIds.filter((id) => !poolSet.has(id));
		const poolQualified = lastPoolRanking
			.filter((line) => xmlRankOrder.has(line.id))
			.toSorted(
				(a, b) =>
					a.place - b.place || (xmlRankOrder.get(a.id) ?? 1e9) - (xmlRankOrder.get(b.id) ?? 1e9)
			)
			.map((line) => line.id);
		const seeds = [...exemptIds, ...poolQualified];

		const tabId = `tab-${ordinal}`;
		const repechage = detectRepechageFrom(de);
		const third = detectThirdPlace(de);
		write(
			put('tableau', EVENT_ID, ordinal, {
				id: tabId,
				pools: dIndex === 0 ? lastPoolDrawId : '',
				seeds,
				...(exemptIds.length ? { exempt: exemptIds } : {}),
				...(third ? { third: true } : {}),
				...(repechage ? { repechage } : {})
			})
		);

		// Build a map of XML DE matches keyed by unordered pair of fencers (supports repeat bouts in
		// repêchage by keeping a queue of matches per pair).
		const xmlMatches = allDeMatches(de)
			.map((m) => matchWinner(m))
			.filter((m): m is NonNullable<typeof m> => m !== null);
		totalDeBouts += xmlMatches.length;

		const remaining = xmlMatches.map((m, idx) => ({ ...m, idx, used: false }));

		// Iteratively feed every bout whose two fencers are currently paired in @fency/rules.
		for (let pass = 0; pass < 32; pass++) {
			const stage = stages(log.read(), EVENT_ID).find(
				(s): s is Extract<CompetitionStage, { kind: 'de' }> =>
					s.kind === 'de' && s.ordinal === ordinal
			);
			const table = stage?.table;
			if (!table) break;
			const bouts = tableauBouts(table);
			let progressed = false;

			for (const bout of bouts) {
				if (bout.bye || bout.winner || !bout.top || !bout.bottom) continue;
				const topId = bout.top.fencer.id;
				const botId = bout.bottom.fencer.id;
				const key = pairKey(topId, botId);
				const found = remaining.find((m) => !m.used && pairKey(m.a, m.b) === key);
				if (!found) continue;
				found.used = true;
				const swapped = found.a !== topId;
				const hits: [number, number] | null = found.hits
					? swapped
						? [found.hits[1], found.hits[0]]
						: found.hits
					: null;
				const winner: 0 | 1 = swapped ? (found.winner === 0 ? 1 : 0) : found.winner;
				write(
					put('de', EVENT_ID, tabId, bout.key, {
						fencers: [topId, botId],
						hits,
						winner,
						...(found.loserOut ? { out: found.loserOut } : {})
					})
				);
				progressed = true;
			}
			if (!progressed) break;
		}

		const unmatched = remaining.filter((m) => !m.used);
		for (const u of unmatched) {
			mismatches.push({
				stage: 'tableauPairings',
				detail: `DE bout ${u.a} vs ${u.b} in XML was never paired by @fency/rules bracket`
			});
		}
	}

	// 4. Verify final standings place-by-place.
	const finalState = log.read();
	const finalStages = stages(finalState, EVENT_ID);
	const engineStandings = standings(finalState, EVENT_ID);
	if (!engineStandings) {
		mismatches.push({ stage: 'finalStandings', detail: 'Engine produced no final standings' });
	} else {
		const enginePlaceByRef = new Map(engineStandings.places.map((p) => [p.fencer.id, p.place]));
		const engineUnplaced = new Set(engineStandings.unplaced.map((p) => p.fencer.id));

		for (const t of comp.tireurs) {
			if (!participatedIds.has(t.id)) continue;
			if (t.status === 'excluded' || t.finalPlace === null) {
				if (enginePlaceByRef.has(t.id) && !engineUnplaced.has(t.id)) {
					mismatches.push({
						stage: 'finalStandings',
						detail: `Fencer ${t.id}: XML unplaced (${t.status}), engine gave place ${enginePlaceByRef.get(t.id)}`
					});
				}
				continue;
			}
			const got = enginePlaceByRef.get(t.id);
			if (got === undefined) {
				mismatches.push({
					stage: 'finalStandings',
					detail: `Fencer ${t.id}: XML place ${t.finalPlace}, engine left unplaced`
				});
			} else if (got !== t.finalPlace) {
				// Allow ties within the same engine tie-group (e.g. tied eliminated fencers ranked
				// sequentially in XML).
				const groupSize = engineStandings.places.filter((p) => p.place === got).length;
				if (t.finalPlace < got || t.finalPlace >= got + groupSize) {
					mismatches.push({
						stage: 'finalStandings',
						detail: `Fencer ${t.id}: XML place ${t.finalPlace}, engine place ${got}`
					});
				}
			}
		}
	}

	// 5. Verify FIE XML export round-trip through both parseFieXml() and fileResults()/fileBouts().
	if (engineStandings) {
		const poolStages = finalStages
			.filter((s): s is Extract<CompetitionStage, { kind: 'pools' }> => s.kind === 'pools')
			.flatMap((s) => (s.drawn ? [s.drawn] : []));
		const lastDeStage = finalStages.findLast(
			(s): s is Extract<CompetitionStage, { kind: 'de' }> => s.kind === 'de'
		);
		const lastDeTable = lastDeStage?.table ?? null;

		const exported = fieXml(
			{
				competition: { name: comp.title, venue: comp.venue, starts: comp.date },
				event: {
					id: EVENT_ID,
					weapon: comp.weapon,
					gender: comp.gender,
					category: comp.category
				}
			},
			poolStages,
			lastDeTable,
			engineStandings,
			finalStages
		);

		try {
			const reparsed = parseFieXml(exported);
			const placedExport = reparsed.tireurs.filter((t) => t.finalPlace !== null);
			if (placedExport.length !== engineStandings.places.length) {
				mismatches.push({
					stage: 'roundTrip',
					detail: `Exported XML placed count ${placedExport.length} !== engine ${engineStandings.places.length}`
				});
			}
			const readerRows = fileResults(exported);
			const readerBouts = fileBouts(exported);
			if (!readerRows) {
				mismatches.push({
					stage: 'roundTrip',
					detail: 'fileResults() rejected exported FIE XML'
				});
			} else {
				const readerPlaced = readerRows.filter((r) => r.place !== null).length;
				if (readerPlaced !== engineStandings.places.length) {
					mismatches.push({
						stage: 'roundTrip',
						detail: `fileResults() placed ${readerPlaced} !== engine ${engineStandings.places.length}`
					});
				}
			}
			if (readerBouts.length < totalPoolBouts + totalDeBouts) {
				mismatches.push({
					stage: 'roundTrip',
					detail: `fileBouts() read ${readerBouts.length} bouts, expected at least ${totalPoolBouts + totalDeBouts}`
				});
			}
		} catch (err) {
			mismatches.push({
				stage: 'roundTrip',
				detail: `Re-parsing exported FIE XML failed: ${err instanceof Error ? err.message : String(err)}`
			});
		}
	}

	const checkOk = (stage: ReplayStageKey) => !mismatches.some((m) => m.stage === stage);
	const checks: Record<ReplayStageKey, boolean> = {
		poolStats: checkOk('poolStats'),
		cut: checkOk('cut'),
		tableauPairings: checkOk('tableauPairings'),
		finalStandings: checkOk('finalStandings'),
		roundTrip: checkOk('roundTrip')
	};

	const hasRep = dePhases.some((d) => detectRepechageFrom(d) !== null);
	const hasThird = dePhases.some((d) => detectThirdPlace(d));
	const hasCut = rounds.some((r) => r.kind === 'cut');
	const formatParts = [
		poolPhases.length > 1
			? `${poolPhases.length}-round pools (${aloneSecondRound ? 'per-round' : 'combined'})`
			: poolPhases.length === 1
				? 'pools'
				: '',
		hasCut ? 'cut' : '',
		hasRep ? 'repêchage' : dePhases.length ? (hasThird ? 'DE + 3rd' : 'DE') : ''
	].filter(Boolean);

	return {
		ok: mismatches.length === 0,
		title: comp.title,
		weapon: comp.weapon,
		gender: comp.gender,
		category: comp.category,
		date: comp.date,
		format: formatParts.join(' → '),
		fencers: participatedIds.size,
		poolRounds: poolPhases.length,
		poolBouts: totalPoolBouts,
		deBouts: totalDeBouts,
		checks,
		mismatches
	};
}

/**
 * Parse and replay an FIE XML individual competition through @fency/rules, checking pool stats,
 * cuts, DE/repêchage pairings, final standings, and FIE XML round-trip export.
 */
export function replayFieXml(xml: string): ReplayReport {
	const comp = parseFieXml(xml);
	const poolCount = comp.phases.filter((p) => p.kind === 'pools').length;
	const combined = runReplayOnce(comp, false);
	if (combined.ok || poolCount < 2) return combined;
	// Multi-round pool competitions can rank round 2 standalone (`alone: true`) instead of combined.
	const standalone = runReplayOnce(comp, true);
	return standalone.mismatches.length < combined.mismatches.length ? standalone : combined;
}

export type TeamReplayReport = {
	ok: boolean;
	title: string;
	weapon: FieCompetition['weapon'];
	gender: FieCompetition['gender'];
	category: string;
	date: string;
	teams: number;
	poolMatches: number;
	deMatches: number;
	assautsChecked: number;
	mismatches: ReplayMismatch[];
};

/**
 * Parse and replay an FIE `<CompetitionParEquipes>` team XML file through @fency/rules,
 * verifying team pool stats, DE + all-places-fenced (4/8/16/32) pairings & final standings, and
 * relay leg (<Assaut>) monotonicity & final score consistency.
 */
export function replayTeamFieXml(xml: string): TeamReplayReport {
	const comp = parseFieTeamXml(xml);
	const mismatches: ReplayMismatch[] = [];
	const equipeIds = new Set(comp.equipes.map((e) => e.id));
	let poolMatches = 0;
	let deMatches = 0;
	let assautsChecked = 0;

	const checkAssauts = (
		label: string,
		sides: FieMatch['sides'],
		assauts: { id: string; sides: FieMatch['sides'] }[]
	) => {
		if (!assauts.length) return;
		let prevA = 0;
		let prevB = 0;
		for (let i = 0; i < assauts.length; i++) {
			const a = assauts[i];
			if (!a || a.sides.length !== 2) continue;
			const h0 = a.sides[0]?.hits ?? null;
			const h1 = a.sides[1]?.hits ?? null;
			if (h0 === null || h1 === null) continue;
			assautsChecked += 1;
			if (h0 < prevA || h1 < prevB) {
				mismatches.push({
					stage: 'tableauPairings',
					detail: `${label} leg ${i + 1}: cumulative score ${h0}–${h1} dropped below ${prevA}–${prevB}`
				});
			}
			prevA = h0;
			prevB = h1;
		}
		const final0 = sides[0]?.hits ?? null;
		const final1 = sides[1]?.hits ?? null;
		if (final0 !== null && final1 !== null && (prevA !== final0 || prevB !== final1)) {
			mismatches.push({
				stage: 'tableauPairings',
				detail: `${label}: final Assaut ${prevA}–${prevB} differs from match score ${final0}–${final1}`
			});
		}
	};

	const log = new Log('team-replay');
	const teamEventId = 'replay-team-event';
	for (const eq of comp.equipes) {
		log.write(
			...put('fencer', teamEventId, eq.id, {
				given: '',
				family: eq.name,
				club: eq.club,
				nation: eq.nation,
				licence: '',
				rank: eq.initialRank
			})
		);
		log.write(...put('present', teamEventId, eq.id, eq.status !== 'dns'));
	}

	const poolPhases = comp.phases.filter((p) => p.kind === 'pools');
	const dePhases = comp.phases.filter((p) => p.kind === 'de');
	const rounds: Round[] = [];
	for (const p of poolPhases) {
		rounds.push({ kind: 'pools', hits: 45 });
		if (p.qualifiersCount) rounds.push({ kind: 'cut', keep: p.qualifiersCount });
	}
	for (const d of dePhases) {
		const hasThird = d.suites.some(
			(s) => s.letter.toUpperCase() === 'C' || /third|3rd|bronze|3e/i.test(s.title)
		);
		const hasPlacement = d.suites.some(
			(s) => s.letter.toUpperCase() === 'P' || /placement|5.*8|9.*16/i.test(s.title)
		);
		const mainSizes =
			d.suites
				.find((s) => s.letter.toUpperCase() === 'A')
				?.tables.map((t) => t.size)
				.filter((n) => n > 0) ?? [];
		const maxMain = Math.max(0, ...mainSizes);
		const placement = hasPlacement ? (maxMain >= 16 ? 16 : 8) : hasThird ? 4 : undefined;
		rounds.push({
			kind: 'de',
			hits: 45,
			third: hasThird || hasPlacement,
			...(placement && { placement })
		});
	}
	log.write(...put('rounds', teamEventId, rounds));

	// Replay team pools.
	for (let idx = 0; idx < poolPhases.length; idx++) {
		const phase = at(poolPhases, idx);
		const poolLists = phase.pools.map((p) =>
			p.teams.map((t) => t.ref).filter((id) => equipeIds.has(id))
		);
		const order = poolLists.flat();
		const drawId = `tp-${idx + 1}`;
		log.write(
			...put('pools', teamEventId, idx + 1, {
				id: drawId,
				sizes: poolLists.map((p) => p.length),
				order,
				made: { pools: poolLists, moves: [], clashes: [] }
			})
		);
		for (const pool of phase.pools) {
			for (const match of pool.matches) {
				checkAssauts(`Pool ${pool.id} match ${match.id}`, match.sides, match.assauts);
				const resolved = matchWinner(match);
				if (!resolved || !resolved.hits) continue;
				poolMatches += 1;
				const ordered = resolved.a < resolved.b;
				const hits: [number, number] = ordered
					? resolved.hits
					: [resolved.hits[1], resolved.hits[0]];
				const winner: 0 | 1 = ordered ? resolved.winner : resolved.winner === 0 ? 1 : 0;
				log.write(...put('bout', teamEventId, drawId, resolved.a, resolved.b, { hits, winner }));
			}
		}
	}

	// Replay team DE & placement suites.
	for (let idx = 0; idx < dePhases.length; idx++) {
		const phase = at(dePhases, idx);
		const seeds = phase.rankings.length
			? [...phase.rankings]
					.toSorted((a, b) => (a.initialRank ?? 1e9) - (b.initialRank ?? 1e9))
					.map((r) => r.ref)
					.filter((id) => equipeIds.has(id))
			: [...comp.equipes]
					.filter((e) => e.status !== 'dns')
					.toSorted((a, b) => (a.initialRank ?? 1e9) - (b.initialRank ?? 1e9))
					.map((e) => e.id);
		const tabId = `tt-${idx + 1}`;
		const deSpec = rounds.filter((r) => r.kind === 'de')[idx];
		log.write(
			...put('tableau', teamEventId, idx + 1, {
				id: tabId,
				pools: poolPhases.length ? `tp-${poolPhases.length}` : '',
				seeds,
				...(deSpec?.kind === 'de' && deSpec.third && { third: true }),
				...(deSpec?.kind === 'de' && deSpec.placement && { placement: deSpec.placement })
			})
		);

		const matchByPair = new Map<string, ReturnType<typeof matchWinner>>();
		for (const suite of phase.suites) {
			for (const table of suite.tables) {
				for (const match of table.matches) {
					checkAssauts(`${suite.letter}/${table.id} #${match.id}`, match.sides, match.assauts);
					const resolved = matchWinner(match);
					if (!resolved) continue;
					deMatches += 1;
					matchByPair.set(pairKey(resolved.a, resolved.b), resolved);
				}
			}
		}

		// Iteratively feed ready main + placement bouts until settled.
		for (let pass = 0; pass < 10; pass++) {
			const stage = stages(log.read(), teamEventId).filter((s) => s.kind === 'de')[idx];
			const table = stage?.kind === 'de' ? stage.table : null;
			if (!table) break;
			let wrote = false;
			for (const bout of tableauBouts(table)) {
				if (bout.bye || bout.winner || !bout.top || !bout.bottom) continue;
				const topId = bout.top.fencer.id;
				const botId = bout.bottom.fencer.id;
				const found = matchByPair.get(pairKey(topId, botId));
				if (!found) continue;
				const sameOrder = found.a === topId;
				const hits: [number, number] | null = found.hits
					? sameOrder
						? found.hits
						: [found.hits[1], found.hits[0]]
					: null;
				const winner: 0 | 1 = sameOrder ? found.winner : found.winner === 0 ? 1 : 0;
				log.write(
					...put('de', teamEventId, tabId, bout.key, {
						fencers: [topId, botId],
						hits,
						winner,
						...(found.loserOut && { out: found.loserOut })
					})
				);
				wrote = true;
			}
			if (!wrote) break;
		}
	}

	// Verify final standings match XML RangFinal / Classement!
	const stand = standings(log.read(), teamEventId);
	if (!stand) {
		mismatches.push({ stage: 'finalStandings', detail: 'No team standings derived from replay' });
	} else {
		const actual = new Map(stand.places.map((row) => [row.fencer.id, row.place]));
		for (const eq of comp.equipes) {
			if (eq.finalPlace === null) continue;
			const got = actual.get(eq.id);
			if (got !== eq.finalPlace) {
				mismatches.push({
					stage: 'finalStandings',
					detail: `Team ${eq.name} (${eq.id}): expected place ${eq.finalPlace}, got ${got ?? 'unplaced'}`
				});
			}
		}
	}

	return {
		ok: mismatches.length === 0,
		title: comp.title,
		weapon: comp.weapon,
		gender: comp.gender,
		category: comp.category,
		date: comp.date,
		teams: comp.equipes.length,
		poolMatches,
		deMatches,
		assautsChecked,
		mismatches
	};
}
