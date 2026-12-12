// A multi-event competition run here live, made up, for organisers and spectators to explore
// (#881): five events across all three weapons showing finished championship results with
// 3rd-place fence-off and ratings, a live FIE repêchage bracket with referees and video officials,
// a live cut-line barrage fence-off, a live 45-touch FIE team relay with 9-leg scorecards, and an
// open sparring session. fency.events publishes it (src/lib/server/showcase.ts).
import {
	keys,
	pools,
	put,
	score,
	seedTableau,
	stages,
	tableScore,
	tableau,
	tableauRounds
} from './competition.ts';
import { Log } from './log.ts';
import { sparringWrite } from './sparring.ts';
import { at as pick, sure } from './sure.ts';
import { teamKeys } from './team.ts';

export const SHOWCASE_PISTES = ['1', '2', '3', '4', '5', '6', 'Final'] as const;

export type ShowcaseReferee = {
	slug: string;
	name: string;
	club: string;
	nation: string;
	category: string;
	weapons: string;
};

export const SHOWCASE_REFEREES: readonly ShowcaseReferee[] = [
	{
		slug: 'claire-beaumont',
		name: 'Claire BEAUMONT',
		club: 'Paris UC',
		nation: 'FRA',
		category: 'FIE A',
		weapons: 'F,E'
	},
	{
		slug: 'pieter-vermeulen',
		name: 'Pieter VERMEULEN',
		club: 'CE Bruxelles',
		nation: 'BEL',
		category: 'FIE A',
		weapons: 'E,S'
	},
	{
		slug: 'helena-richter',
		name: 'Helena RICHTER',
		club: 'FC Tauberbischofsheim',
		nation: 'GER',
		category: 'FIE A',
		weapons: 'F,E,S'
	},
	{
		slug: 'marco-conti',
		name: 'Marco CONTI',
		club: 'Scherma Milano',
		nation: 'ITA',
		category: 'FIE B',
		weapons: 'F,S'
	},
	{
		slug: 'hannah-whitaker',
		name: 'Hannah WHITAKER',
		club: 'Kingsmead Swords',
		nation: 'GBR',
		category: 'FIE B',
		weapons: 'F,E'
	},
	{
		slug: 'david-morales',
		name: 'David MORALES',
		club: 'Sala de Armas Madrid',
		nation: 'ESP',
		category: 'National',
		weapons: 'E,S'
	},
	{
		slug: 'kenji-takahashi',
		name: 'Kenji TAKAHASHI',
		club: 'Tokyo Fencing Club',
		nation: 'JPN',
		category: 'FIE B',
		weapons: 'F,E'
	},
	{
		slug: 'rachel-brooks',
		name: 'Rachel BROOKS',
		club: 'Boston Fencing Room',
		nation: 'USA',
		category: 'National',
		weapons: 'F,S'
	}
];

const REF = SHOWCASE_REFEREES.map((ref) => ref.name);

type Entrant = readonly [
	given: string,
	family: string,
	club: string,
	nation: string,
	rating?: string
];

// 1. Senior Men's Foil (24 international fencers, finished championship with cut, 3rd place & ratings).
const FOIL_FENCERS: readonly Entrant[] = [
	['Rowan', 'ASHBY', 'Northgate Salle', 'GBR', 'A26'],
	['Idris', 'BELL', 'Riverside Fencing', 'GBR', 'A26'],
	['Theo', 'CALDER', 'Kingsmead Swords', 'GBR', 'A25'],
	['Baptiste', 'LAURENT', 'Paris UC', 'FRA', 'A25'],
	['Lukas', 'WEBER', 'FC Tauberbischofsheim', 'GER', 'B26'],
	['Matteo', 'RICCI', 'Scherma Milano', 'ITA', 'B26'],
	['Ellis', 'DRAKE', 'Northgate Salle', 'GBR', 'B25'],
	['Jonah', 'EVERETT', 'Harbour FC', 'GBR', 'B25'],
	['Willem', 'DE VRIES', 'CE Bruxelles', 'BEL', 'C26'],
	['Haruto', 'SATO', 'Tokyo Fencing Club', 'JPN', 'C26'],
	['Kit', 'FALLON', 'Riverside Fencing', 'GBR', 'C25'],
	['Milo', 'GRANT', 'Kingsmead Swords', 'GBR', 'C25'],
	['Mateo', 'NAVARRO', 'Sala de Armas Madrid', 'ESP', 'C24'],
	['Ravi', 'HOLT', 'Harbour FC', 'GBR', 'D26'],
	['Seb', 'IRVING', 'Northgate Salle', 'GBR', 'D25'],
	['Owen', 'JAMES', 'Riverside Fencing', 'GBR', 'D25'],
	['Kacper', 'NOWAK', 'AZS Warszawa', 'POL', 'D24'],
	['Luca', 'KERR', 'Kingsmead Swords', 'GBR', 'E26'],
	['Finn', 'LOWE', 'Harbour FC', 'GBR', 'E25'],
	['Bram', 'JANSEN', 'Schermclub Utrecht', 'NED', 'E25'],
	['Arlo', 'MORLEY', 'Northgate Salle', 'GBR', 'U'],
	['Ezra', 'NASH', 'Riverside Fencing', 'GBR', 'U'],
	['Noah', 'OAKES', 'Kingsmead Swords', 'GBR', 'U'],
	['Caleb', 'PRICE', 'Harbour FC', 'GBR', 'U']
];

// 2. Senior Women's Épée (20 international fencers, live FIE repêchage from T16).
const EPEE_FENCERS: readonly Entrant[] = [
	['Amélie', 'MOREAU', 'Paris UC', 'FRA'],
	['Clara', 'HOFFMANN', 'FC Tauberbischofsheim', 'GER'],
	['Freya', 'BENNETT', 'Northgate Salle', 'GBR'],
	['Giulia', 'FERRARI', 'Scherma Milano', 'ITA'],
	['Noor', 'PEETERS', 'CE Bruxelles', 'BEL'],
	['Elena', 'CASTILLO', 'Sala de Armas Madrid', 'ESP'],
	['Yuki', 'TANAKA', 'Tokyo Fencing Club', 'JPN'],
	['Imogen', 'SHAW', 'Kingsmead Swords', 'GBR'],
	['Maya', 'PATEL', 'Riverside Fencing', 'GBR'],
	['Sophie', 'MERCIER', 'Lyon Escrime', 'FRA'],
	['Zofia', 'KOWALSKA', 'AZS Warszawa', 'POL'],
	['Hannah', 'VOGEL', 'Basel Fechtclub', 'SUI'],
	['Tessa', 'BAKKER', 'Schermclub Utrecht', 'NED'],
	['Chloe', 'HENDERSON', 'Harbour FC', 'GBR'],
	['Ava', 'MITCHELL', 'Boston Fencing Room', 'USA'],
	['Sienna', 'REID', 'Northgate Salle', 'GBR'],
	['Ines', 'DELGADO', 'Sala de Armas Madrid', 'ESP'],
	['Charlotte', 'DUVAL', 'CE Bruxelles', 'BEL'],
	['Mei', 'LIN', 'Toronto Salle', 'CAN'],
	['Ruby', 'FLETCHER', 'Kingsmead Swords', 'GBR']
];

// 3. Senior Mixed Sabre (12 fencers, 2 pools of 6 with exact 3-way tie at 8th-place cut line).
const SABRE_FENCERS: readonly Entrant[] = [
	['Callum', 'REES', 'Harbour FC', 'GBR'],
	['Romain', 'CHEVALIER', 'Paris UC', 'FRA'],
	['Nadia', 'KHALIL', 'Northgate Salle', 'GBR'],
	['Sander', 'MAES', 'CE Bruxelles', 'BEL'],
	['Chiara', 'ROMANO', 'Scherma Milano', 'ITA'],
	['Toby', 'HARPER', 'Kingsmead Swords', 'GBR'],
	['Jules', 'ROUSSEAU', 'Lyon Escrime', 'FRA'],
	['Katrin', 'SCHULZ', 'FC Tauberbischofsheim', 'GER'],
	['Alvaro', 'RUIZ', 'Sala de Armas Madrid', 'ESP'],
	['Kieran', 'WALSH', 'Riverside Fencing', 'GBR'],
	['Daan', 'SMIT', 'Schermclub Utrecht', 'NED'],
	['Poppy', 'TURNER', 'Harbour FC', 'GBR']
];

// 4. Senior Men's Épée Team (4 international squads, 3 starters + 1 reserve each).
type ShowcaseTeam = {
	id: string;
	name: string;
	club: string;
	nation: string;
	rank: number;
	members: readonly (readonly [id: string, given: string, family: string])[];
};

const TEAM_SQUADS: readonly ShowcaseTeam[] = [
	{
		id: 'tm-northgate',
		name: 'Northgate Salle',
		club: 'Northgate Salle',
		nation: 'GBR',
		rank: 1,
		members: [
			['m-ng-1', 'Oliver', 'HUGHES'],
			['m-ng-2', 'Sam', 'PARKER'],
			['m-ng-3', 'George', 'WARD'],
			['m-ng-4', 'Leo', 'BARNES']
		]
	},
	{
		id: 'tm-bruxelles',
		name: 'CE Bruxelles',
		club: 'CE Bruxelles',
		nation: 'BEL',
		rank: 2,
		members: [
			['m-bx-1', 'Lucas', 'CLAESSENS'],
			['m-bx-2', 'Victor', 'WOUTERS'],
			['m-bx-3', 'Arthur', 'MERTENS'],
			['m-bx-4', 'Simon', 'DE SMET']
		]
	},
	{
		id: 'tm-paris',
		name: 'Paris UC',
		club: 'Paris UC',
		nation: 'FRA',
		rank: 3,
		members: [
			['m-pu-1', 'Hugo', 'LEFEVRE'],
			['m-pu-2', 'Nathan', 'MOREAU'],
			['m-pu-3', 'Antoine', 'GARNIER'],
			['m-pu-4', 'Paul', 'ROUX']
		]
	},
	{
		id: 'tm-tauber',
		name: 'FC Tauberbischofsheim',
		club: 'FC Tauberbischofsheim',
		nation: 'GER',
		rank: 4,
		members: [
			['m-tb-1', 'Jonas', 'BECKER'],
			['m-tb-2', 'Felix', 'WAGNER'],
			['m-tb-3', 'Moritz', 'FISCHER'],
			['m-tb-4', 'Max', 'KLEIN']
		]
	}
];

// 5. Open Sparring · Mixed Foil (8 club fencers with ad-hoc 5-touch & 15-touch bouts).
const SPARRING_FENCERS: readonly Entrant[] = [
	['Evie', 'CLARKE', 'Kingsmead Swords', 'GBR'],
	['Aiden', 'MOORE', 'Riverside Fencing', 'GBR'],
	['Camille', 'LEROY', 'Paris UC', 'FRA'],
	['Benoit', 'DUPONT', 'CE Bruxelles', 'BEL'],
	['Zara', 'KHAN', 'Northgate Salle', 'GBR'],
	['Liam', 'BYRNE', 'Harbour FC', 'GBR'],
	['Sofia', 'LOPEZ', 'Sala de Armas Madrid', 'ESP'],
	['Ren', 'KOBAYASHI', 'Tokyo Fencing Club', 'JPN']
];

const enterFencers = (desk: Log, event: string, list: readonly Entrant[], prefix: string) =>
	list.map(([given, family, club, nation, rating], at) => {
		const id = `${prefix}${at + 1}`;
		desk.write(keys.fencer(event, id), {
			given,
			family,
			club,
			nation,
			rank: at + 1,
			...(rating ? { rating } : {})
		});
		desk.write(keys.present(event, id), true);
		return id;
	});

/**
 * Senior Men's Foil: 24 international fencers, 4 pools of 6, cut to 16, T16 → QF → SF → 3rd place
 * and Final, complete with referees, video referees, schedule times, and USFA classifications.
 */
export function showcaseLog(event: string, device: string) {
	const desk = new Log(device);
	const ids = enterFencers(desk, event, FOIL_FENCERS, 'f');
	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 16 },
		{ kind: 'de', hits: 15, third: true, videoFrom: 8, callRoomFrom: 16 }
	]);
	desk.write(keys.pools(event), { id: 'd1', sizes: [6, 6, 6, 6], order: ids });
	const drawn = pools(desk.read(), event);
	drawn?.pools.forEach((pool, number) => {
		desk.write(keys.where(event, `pool/d1/${number + 1}`), {
			piste: String(number + 1),
			referee: REF[number % REF.length],
			time: number < 2 ? '09:00' : '09:15'
		});
		for (const bout of pool.bouts) {
			const [a, b] = [ids.indexOf(bout.right.id), ids.indexOf(bout.left.id)];
			// Keep the top seed unbeaten while adding realistic mid-table upsets.
			const upset = a > 0 && b > 0 && (a + b) % 7 === 0;
			const rightWins = a < b !== upset;
			desk.write(
				...score(
					event,
					'd1',
					bout.right.id,
					bout.left.id,
					rightWins ? [5, (a + b) % 5] : [(a + b) % 5, 5],
					rightWins ? 'right' : 'left'
				)
			);
		}
	});
	const ranking = pools(desk.read(), event)?.ranking ?? [];
	const seeds = seedTableau(ranking, 16, () => 0.5);
	desk.write(keys.tableau(event), { id: 't1', pools: 'd1', seeds, third: true });

	const roundTimes = ['11:15', '12:00', '12:35', '13:10', '12:55'];
	for (let pass = 0; pass < 5; pass += 1) {
		const table = tableau(desk.read(), event);
		if (!table) break;
		const rounds = tableauRounds(table);
		for (const [rIndex, round] of rounds.entries()) {
			for (const [at, bout] of round.bouts.entries()) {
				if (!bout.top || !bout.bottom || bout.winner) continue;
				const [top, bottom] = [bout.top.fencer.id, bout.bottom.fencer.id];
				const topWins = ids.indexOf(top) < ids.indexOf(bottom);
				const isFinal = round.section === 'main' && round.size === 2;
				const isBronze = round.section === 'placement';
				const isMedalOrQf = round.size <= 8 || isBronze;
				const loser = isFinal ? 14 : 15 - 2 - ((at + rIndex) % 5);
				const refIdx = (at + rIndex) % REF.length;
				const videoIdx = (refIdx + 3) % REF.length;
				desk.write(keys.where(event, `de/t1/${bout.key}`), {
					piste: isFinal ? 'Final' : String((at % 4) + 1),
					referee: REF[refIdx],
					time: roundTimes[rIndex] ?? '13:00',
					...(isMedalOrQf ? { assistants: [{ role: 'V', referee: REF[videoIdx] }] } : {})
				});
				desk.write(
					...tableScore(
						event,
						't1',
						bout.key,
						[top, bottom],
						topWins ? [15, loser] : [loser, 15],
						topWins ? 'top' : 'bottom'
					)
				);
			}
		}
	}
	return desk.entries;
}

/**
 * Senior Women's Épée: 20 international fencers, 4 pools of 5, cut to 16, FIE Repêchage (T16 → 8)
 * actively in progress with 4 live bouts + 4 queued "Up next" bouts across Pistes 1–4.
 */
export function showcaseRepechageLog(event: string, device: string) {
	const desk = new Log(device);
	const ids = enterFencers(desk, event, EPEE_FENCERS, 'e');
	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 16 },
		{ kind: 'de', hits: 15, third: true, repechage: 16, videoFrom: 8, callRoomFrom: 16 }
	]);
	desk.write(keys.pools(event), { id: 'd1', sizes: [5, 5, 5, 5], order: ids });
	const drawn = pools(desk.read(), event);
	drawn?.pools.forEach((pool, number) => {
		desk.write(keys.where(event, `pool/d1/${number + 1}`), {
			piste: String(number + 1),
			referee: REF[(number + 2) % REF.length],
			time: '10:30'
		});
		for (const bout of pool.bouts) {
			const [a, b] = [ids.indexOf(bout.right.id), ids.indexOf(bout.left.id)];
			const upset = a > 1 && b > 1 && (a + b) % 6 === 0;
			const rightWins = a < b !== upset;
			const loserHits = (a + b + number) % 4;
			desk.write(
				...score(
					event,
					'd1',
					bout.right.id,
					bout.left.id,
					rightWins ? [5, loserHits] : [loserHits, 5],
					rightWins ? 'right' : 'left'
				)
			);
		}
	});
	const ranking = pools(desk.read(), event)?.ranking ?? [];
	const seeds = seedTableau(ranking, 16, () => 0.5);
	desk.write(keys.tableau(event), { id: 't1', pools: 'd1', seeds, third: true, repechage: 16 });

	// Finish Table of 16 completely, then leave Main T8 (2 finished, 2 live on Pistes 1–2 at
	// 13:35) and Repêchage R1 (2 live on Pistes 3–4 at 13:35, 2 queued "Up next" at 14:05).
	const initial = tableau(desk.read(), event);
	const t16 = initial?.tables.find((round) => round.size === 16);
	if (t16) {
		for (const [at, bout] of t16.bouts.entries()) {
			if (!bout.top || !bout.bottom) continue;
			const [top, bottom] = [bout.top.fencer.id, bout.bottom.fencer.id];
			const topWins = at === 3 ? false : ids.indexOf(top) < ids.indexOf(bottom);
			const loser = 15 - 2 - (at % 5);
			desk.write(keys.where(event, `de/t1/${bout.key}`), {
				piste: String((at % 4) + 1),
				referee: REF[at % REF.length],
				time: at < 4 ? '12:30' : '12:55'
			});
			desk.write(
				...tableScore(
					event,
					't1',
					bout.key,
					[top, bottom],
					topWins ? [15, loser] : [loser, 15],
					topWins ? 'top' : 'bottom'
				)
			);
		}
	}

	const afterT16 = tableau(desk.read(), event);
	// Score first two Main T8 bouts; leave the other two live on Pistes 1 & 2, and put Repêchage R1
	// live on Pistes 3 & 4 + queued on Pistes 1 & 2, with 8 distinct officials at 13:35.
	const main8 = afterT16?.tables.find((round) => round.size === 8);
	if (main8) {
		for (const [at, bout] of main8.bouts.entries()) {
			if (!bout.top || !bout.bottom) continue;
			const [top, bottom] = [bout.top.fencer.id, bout.bottom.fencer.id];
			if (at < 2) {
				desk.write(keys.where(event, `de/t1/${bout.key}`), {
					piste: String(at + 1),
					referee: REF[at],
					time: '13:10',
					assistants: [{ role: 'V', referee: REF[at + 4] }]
				});
				desk.write(...tableScore(event, 't1', bout.key, [top, bottom], [15, 11 + at], 'top'));
			} else {
				const slot = at - 2;
				desk.write(keys.where(event, `de/t1/${bout.key}`), {
					piste: String(slot + 1),
					referee: REF[slot],
					time: '13:35',
					assistants: [{ role: 'V', referee: REF[slot + 4] }]
				});
			}
		}
	}
	const rep1 = afterT16?.repechage[0];
	if (rep1) {
		for (const [at, bout] of rep1.bouts.entries()) {
			if (!bout.top || !bout.bottom) continue;
			if (at < 2) {
				desk.write(keys.where(event, `de/t1/${bout.key}`), {
					piste: String(at + 3),
					referee: REF[at + 2],
					time: '13:35',
					assistants: [{ role: 'V', referee: REF[at + 6] }]
				});
			} else {
				const slot = at - 2;
				desk.write(keys.where(event, `de/t1/${bout.key}`), {
					piste: String(slot + 1),
					referee: REF[slot + 4],
					time: '14:05',
					assistants: [{ role: 'V', referee: REF[slot] }]
				});
			}
		}
	}
	return desk.entries;
}

/**
 * Senior Mixed Sabre: 12 fencers in 2 pools of 6 with `cut: { keep: 8, barrage: true }`.
 * Pools are finished with an exact 3-way tie at 8th place (1/5, Ind -8, HS 15) fighting for the
 * final qualifying spot, with 1 of 3 barrage bouts scored and 2 live.
 */
export function showcaseBarrageLog(event: string, device: string) {
	const desk = new Log(device);
	const ids = enterFencers(desk, event, SABRE_FENCERS, 's');
	desk.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 8, barrage: true },
		{ kind: 'de', hits: 15, third: false }
	]);
	// Explicit pool split so Pool 1 holds [s1..s6] and Pool 2 holds [s7..s12] deterministically.
	desk.write(keys.pools(event), {
		id: 'd1',
		sizes: [6, 6],
		order: ids,
		made: { pools: [ids.slice(0, 6), ids.slice(6, 12)], moves: [], clashes: [] }
	});
	const drawn = pools(desk.read(), event);
	const pool1 = drawn?.pools[0];
	const pool2 = drawn?.pools[1];

	if (pool1) {
		desk.write(keys.where(event, 'pool/d1/1'), {
			piste: '5',
			referee: REF[3],
			time: '10:00'
		});
		// Pool 1: ranks 0,1,2 win 5,4,3 bouts; ranks 3,4,5 form an exact 3-way tie (1/5, Ind -8, HS 15).
		const p1Ids = ids.slice(0, 6);
		for (const bout of pool1.bouts) {
			const [a, b] = [p1Ids.indexOf(bout.right.id), p1Ids.indexOf(bout.left.id)];
			let rightHits = 5;
			let leftHits = 2;
			let winner: 'right' | 'left' = 'right';
			if (a >= 3 && b >= 3) {
				// Cycle: 3 > 4, 4 > 5, 5 > 3, all 5–3.
				const rightBeatsLeft = (a === 3 && b === 4) || (a === 4 && b === 5) || (a === 5 && b === 3);
				winner = rightBeatsLeft ? 'right' : 'left';
				rightHits = rightBeatsLeft ? 5 : 3;
				leftHits = rightBeatsLeft ? 3 : 5;
			} else {
				const rightWins = a < b;
				const topIdx = Math.min(a, b);
				const loserHits = topIdx === 2 ? 3 : 2;
				winner = rightWins ? 'right' : 'left';
				rightHits = rightWins ? 5 : loserHits;
				leftHits = rightWins ? loserHits : 5;
			}
			desk.write(...score(event, 'd1', bout.right.id, bout.left.id, [rightHits, leftHits], winner));
		}
	}

	if (pool2) {
		desk.write(keys.where(event, 'pool/d1/2'), {
			piste: '6',
			referee: REF[5],
			time: '10:00'
		});
		// Pool 2: 6..9 finish 5/5, 4/5, 3/5, 2/5; 10 finishes 1/5 (Ind -12); 11 finishes 0/5.
		const p2Ids = ids.slice(6, 12);
		for (const bout of pool2.bouts) {
			const [a, b] = [p2Ids.indexOf(bout.right.id), p2Ids.indexOf(bout.left.id)];
			const rightWins = a < b;
			const hi = Math.min(a, b);
			const lo = Math.max(a, b);
			const loserHits = hi === 4 && lo === 5 ? 4 : hi === 0 ? 1 : 2;
			desk.write(
				...score(
					event,
					'd1',
					bout.right.id,
					bout.left.id,
					rightWins ? [5, loserHits] : [loserHits, 5],
					rightWins ? 'right' : 'left'
				)
			);
		}
	}

	// Score the first bout of the 3-way barrage so both scored and live barrage bouts show up.
	const afterPools = stages(desk.read(), event)[0];
	const firstBarrage = afterPools?.kind === 'pools' ? afterPools.barrage?.bouts[0] : null;
	if (afterPools?.kind === 'pools' && afterPools.barrage && firstBarrage) {
		desk.write(
			...score(
				event,
				afterPools.barrage.draw,
				firstBarrage.right.id,
				firstBarrage.left.id,
				[5, 4],
				'right'
			)
		);
	}
	return desk.entries;
}

type RelaySpec = {
	matchId: string;
	starters0: [string, string, string];
	reserve0: string | null;
	starters1: [string, string, string];
	reserve1: string | null;
	sub0?: { replacedIndex: 0 | 1 | 2; fromLeg: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 };
	legs: readonly (readonly [number, number])[];
};

const LEGS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const writeRelay = (desk: Log, event: string, spec: RelaySpec) => {
	desk.write(
		...put('matchMeta', event, spec.matchId, {
			slots123: 0,
			pBlackAdvantage: 0,
			...(spec.sub0
				? {
						sub0: {
							side: 0,
							replacedIndex: spec.sub0.replacedIndex,
							fromLeg: spec.sub0.fromLeg,
							reason: 'tactical'
						}
					}
				: {})
		})
	);
	desk.write(
		...put('lineup', event, spec.matchId, 0, {
			starters: spec.starters0,
			reserve: spec.reserve0,
			locked: true
		})
	);
	desk.write(
		...put('lineup', event, spec.matchId, 1, {
			starters: spec.starters1,
			reserve: spec.reserve1,
			locked: true
		})
	);
	spec.legs.forEach(([a, b], index) => {
		const leg = pick(LEGS, index);
		const target = leg * 5;
		desk.write(
			...put('leg', event, spec.matchId, leg, {
				cumulative: [a, b],
				endedBy: a >= target || b >= target ? 'target' : 'time'
			})
		);
	});
};

/**
 * Senior Men's Épée · Team: 4 international squads (3 starters + 1 reserve each) in a FIE
 * 45-touch relay DE. Both semifinals are finished with full 9-leg scorecards (including a tactical
 * reserve substitution), and the Final is live at Leg 6 (30–28) on the Final Piste.
 */
export function showcaseTeamRelayLog(event: string, device: string) {
	const desk = new Log(device);
	for (const squad of TEAM_SQUADS) {
		desk.write(teamKeys.team(event, squad.id), {
			name: squad.name,
			club: squad.club,
			nation: squad.nation,
			rank: squad.rank
		});
		desk.write(keys.present(event, squad.id), true);
		for (const [mid, given, family] of squad.members) {
			desk.write(teamKeys.member(event, squad.id, mid), {
				given,
				family,
				club: squad.club,
				nation: squad.nation
			});
			desk.write(teamKeys.memberPresent(event, squad.id, mid), true);
		}
	}
	desk.write(keys.rounds(event), [{ kind: 'de', hits: 45, third: true, videoFrom: 4 }]);
	const seeds = TEAM_SQUADS.map((squad) => squad.id);
	desk.write(keys.tableau(event), { id: 't1', pools: '', seeds, third: true });

	const byId = new Map(TEAM_SQUADS.map((squad) => [squad.id, squad]));
	const starters = (id: string): [string, string, string] => {
		const m = sure(byId.get(id)).members;
		return [pick(m, 0)[0], pick(m, 1)[0], pick(m, 2)[0]];
	};
	const reserve = (id: string) => sure(byId.get(id)).members[3]?.[0] ?? null;

	const initial = tableau(desk.read(), event);
	const semis = initial?.tables[0]?.bouts ?? [];
	const sfLegs: readonly (readonly (readonly [number, number])[])[] = [
		[
			[5, 3],
			[10, 7],
			[14, 13],
			[20, 17],
			[25, 22],
			[30, 27],
			[35, 31],
			[40, 35],
			[45, 39]
		],
		[
			[4, 5],
			[10, 9],
			[15, 14],
			[19, 20],
			[25, 24],
			[30, 29],
			[35, 34],
			[40, 38],
			[45, 42]
		]
	];
	semis.forEach((bout, index) => {
		if (!bout.top || !bout.bottom) return;
		const [top, bottom] = [bout.top.fencer.id, bout.bottom.fencer.id];
		const matchId = `t1/${bout.key}`;
		const legs = pick(sfLegs, index);
		const finalScore = pick(legs, legs.length - 1);
		desk.write(keys.where(event, `de/t1/${bout.key}`), {
			piste: index === 0 ? 'Final' : '5',
			referee: REF[index],
			time: '13:00',
			assistants: [{ role: 'V', referee: REF[index + 2] }]
		});
		writeRelay(desk, event, {
			matchId,
			starters0: starters(top),
			reserve0: reserve(top),
			starters1: starters(bottom),
			reserve1: reserve(bottom),
			// Tactical reserve substitution in Leg 7 of Semifinal 1.
			...(index === 0 ? { sub0: { replacedIndex: 2, fromLeg: 7 } } : {}),
			legs
		});
		desk.write(
			...tableScore(event, 't1', bout.key, [top, bottom], [finalScore[0], finalScore[1]], 'top')
		);
	});

	// Final live at Leg 6 (30–28) on Final Piste, Bronze queued on Piste 5 at 14:15.
	const afterSemis = tableau(desk.read(), event);
	const finalBout = afterSemis?.tables[1]?.bouts[0];
	if (finalBout?.top && finalBout.bottom) {
		const [top, bottom] = [finalBout.top.fencer.id, finalBout.bottom.fencer.id];
		desk.write(keys.where(event, `de/t1/${finalBout.key}`), {
			piste: 'Final',
			referee: REF[2],
			time: '14:15',
			assistants: [{ role: 'V', referee: REF[6] }]
		});
		writeRelay(desk, event, {
			matchId: `t1/${finalBout.key}`,
			starters0: starters(top),
			reserve0: reserve(top),
			starters1: starters(bottom),
			reserve1: reserve(bottom),
			legs: [
				[5, 4],
				[9, 10],
				[15, 13],
				[20, 19],
				[25, 24],
				[30, 28]
			]
		});
	}
	const bronzeBout = afterSemis?.placements[0]?.bouts[0];
	if (bronzeBout?.top && bronzeBout.bottom) {
		desk.write(keys.where(event, `de/t1/${bronzeBout.key}`), {
			piste: '5',
			referee: REF[3],
			time: '14:15',
			assistants: [{ role: 'V', referee: REF[7] }]
		});
	}
	return desk.entries;
}

/**
 * Open Sparring · Mixed Foil: 8 fencers with 12 ad-hoc 5-touch & 15-touch sparring bouts
 * (including rematches), pistes, referees, and live session standings.
 */
export function showcaseSparringLog(event: string, device: string) {
	const desk = new Log(device);
	const ids = enterFencers(desk, event, SPARRING_FENCERS, 'sp');
	const bouts: readonly [
		a: number,
		b: number,
		hits: [number, number],
		winner: 0 | 1,
		target: number,
		round: string,
		piste: string,
		refIdx: number,
		at: string
	][] = [
		[0, 1, [5, 3], 0, 5, '5-touch warm-up', '6', 6, '2026-12-07T11:05:00Z'],
		[2, 3, [5, 4], 0, 5, '5-touch warm-up', '6', 7, '2026-12-07T11:10:00Z'],
		[4, 5, [3, 5], 1, 5, '5-touch warm-up', '6', 6, '2026-12-07T11:16:00Z'],
		[6, 7, [5, 2], 0, 5, '5-touch warm-up', '6', 7, '2026-12-07T11:22:00Z'],
		[0, 2, [5, 4], 0, 5, '5-touch warm-up', '6', 6, '2026-12-07T11:30:00Z'],
		[1, 3, [5, 3], 0, 5, '5-touch warm-up', '6', 7, '2026-12-07T11:36:00Z'],
		[0, 6, [15, 12], 0, 15, '15-touch challenge', '6', 6, '2026-12-07T12:00:00Z'],
		[2, 5, [15, 11], 0, 15, '15-touch challenge', '6', 7, '2026-12-07T12:12:00Z'],
		[1, 4, [13, 15], 1, 15, '15-touch challenge', '6', 6, '2026-12-07T12:25:00Z'],
		[3, 7, [15, 14], 0, 15, '15-touch challenge', '6', 7, '2026-12-07T12:38:00Z'],
		// Rematch: Evie CLARKE vs Camille LEROY at 15 touches.
		[0, 2, [14, 15], 1, 15, '15-touch challenge', '6', 6, '2026-12-07T12:52:00Z'],
		[4, 6, [15, 10], 0, 15, '15-touch challenge', '6', 7, '2026-12-07T13:06:00Z']
	];
	bouts.forEach(([a, b, hits, winner, target, round, piste, refIdx, timestamp], index) => {
		desk.write(
			...sparringWrite(event, `sb${index + 1}`, {
				a: pick(ids, a),
				b: pick(ids, b),
				hits,
				winner,
				target,
				round,
				piste,
				referee: REF[refIdx],
				at: timestamp
			})
		);
	});
	return desk.entries;
}

/** Combined log entries for the full 5-event Fency Demo Open competition. */
export function showcaseCompetitionLogs(
	events: { foil: string; epee: string; sabre: string; teamEpee: string; sparring: string },
	device: string
) {
	return [
		...showcaseLog(events.foil, `${device}.foil`),
		...showcaseRepechageLog(events.epee, `${device}.epee`),
		...showcaseBarrageLog(events.sabre, `${device}.sabre`),
		...showcaseTeamRelayLog(events.teamEpee, `${device}.team`),
		...showcaseSparringLog(events.sparring, `${device}.sparring`)
	];
}
