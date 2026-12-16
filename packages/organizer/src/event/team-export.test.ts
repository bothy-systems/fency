import { expect, it } from 'vitest';
import { Log } from '@fency/rules/log';
import { keys, put, score, stages, standings } from '@fency/rules/competition';
import { buildTeamXml, buildTeamFrd } from './team-export.ts';

const event = 'e';
const details = {
	competition: { name: 'Open', venue: 'Club', starts: '2026-01-01' },
	event: { id: event, weapon: 'foil', gender: 'men', category: 'Senior' }
} as const;
function fixture(ids: string[]) {
	const log = new Log('desk');
	for (const id of ids) {
		log.write(...put('team', event, id, { name: id, club: '', nation: 'GBR', rank: null }));
		log.write(keys.present(event, id), true);
	}
	return log;
}

function files(log: Log) {
	const state = log.read();
	const list = stages(state, event);
	const pools = list.filter((stage) => stage.kind === 'pools');
	const de = list.filter((stage) => stage.kind === 'de');
	const results = standings(state, event);
	return {
		xml: buildTeamXml(state, details, pools, de, results, new Map(), list),
		frd: buildTeamFrd(state, details, pools, de, results, new Map(), list)
	};
}

it('FIE XML 6.2.2 distinguishes nonstarters, withdrawals and exclusions without inventing pool ranks', () => {
	const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
	const log = fixture(ids);
	log.write(keys.rounds(event), [{ kind: 'pools', hits: 45 }]);
	log.write(keys.pools(event), { id: 'p', sizes: [6], order: ids });
	log.write(...score(event, 'p', 'a', 'd', [45, 30], 'right'));
	log.write(keys.out(event, 'p', 'd'), 'withdrew');
	log.write(keys.out(event, 'p', 'e'), 'excluded');
	log.write(keys.out(event, 'p', 'f'), 'withdrew');
	const { xml, frd } = files(log);
	expect(xml).toContain('NbQualifiesParIndice="0"');
	expect(xml).not.toContain('Statut="Q"');
	for (const [id, status] of [
		[4, 'A'],
		[5, 'E'],
		[6, 'F']
	] as const) {
		expect(xml).toMatch(new RegExp('<Equipe ID="' + id + '"[^>]*Statut="' + status + '"'));
		expect(xml).toMatch(
			new RegExp('<Equipe REF="' + id + '" RangInitial="' + id + '" Statut="' + status + '"')
		);
		const entry = xml.match(new RegExp('<Equipe REF="' + id + '" NoDansLaPoule[^>]*>'))?.[0];
		expect(entry).toBeDefined();
		expect(entry).not.toContain('RangPoule');
	}
	expect(frd.match(/Status="W"/g)).toHaveLength(3);
});

it('exports actual pool qualifiers including bypasses in pools-DE-pools order', () => {
	const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
	const log = fixture(ids);
	log.write(keys.rounds(event), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'cut', keep: 5, percent: false },
		{ kind: 'de', hits: 15, to: 2, bypass: 1, third: false },
		{ kind: 'pools', hits: 5 }
	]);
	log.write(keys.pools(event), { id: 'p', sizes: [6], order: ids });
	for (const a of ids)
		for (const b of ids) if (a < b) log.write(...score(event, 'p', a, b, [5, 0], 'right'));
	log.write(keys.tableau(event), {
		id: 't',
		pools: 'p',
		seeds: ['b', 'c', 'd', 'e'],
		bypass: ['a']
	});
	log.write(keys.pools(event, 2), { id: 'p2', sizes: [3], order: ['a', 'b', 'c'], after: 't' });
	const { xml, frd } = files(log);
	expect(xml.match(/PhaseID="[^"]+"/g)).toEqual(['PhaseID="P1"', 'PhaseID="T1"', 'PhaseID="P2"']);
	expect(xml).toContain('NbQualifiesParIndice="5"');
	expect(xml).toContain('REF="1" RangInitial="1" RangFinal="1" Statut="Q"');
	expect(xml).toContain('REF="6" RangInitial="6" RangFinal="6" Statut="N"');
	expect(xml).toContain('NbQualifiesParIndice="0"');
	const preliminary = xml.split('PhaseID="T1"')[1]?.split('</PhaseDeTableaux>')[0];
	expect(preliminary).toMatch(/<Equipe REF="2"[^>]*Statut="Q"/);
	expect(preliminary).toMatch(/<Equipe REF="4"[^>]*Statut="N"/);
	expect(xml.split('PhaseID="P2"')[1]).not.toMatch(/Statut="[QN]"/);
	expect(frd).toContain('Status="N"');
});
