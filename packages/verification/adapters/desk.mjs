import { Log } from '@fency/rules/log';
import { keys, pools } from '@fency/rules/competition';
import { onPiste } from '@fency/piste/bout';
export const events = [{ id: 'open', weapon: 'epee' }];
export const deskFor = (ids, kind) => {
	const desk = new Log('desk');
	for (const [rank, id] of ids.entries()) {
		desk.write(keys.fencer('open', id), {
			given: id,
			family: 'Test',
			nation: 'GBR',
			rank: rank + 1
		});
		desk.write(keys.present('open', id), true);
	}
	const de = { kind: 'de', hits: 15, third: false };
	desk.write(keys.rounds('open'), kind === 'de' ? [de] : [{ kind: 'pools', hits: 5 }, de]);
	if (kind === 'de') {
		desk.write(keys.tableau('open', 1), { id: 't', pools: '', seeds: ids, third: false });
		for (const match of ['4/1', '4/2', '2/1'])
			desk.write(keys.where('open', 'de/t/' + match), { piste: '1', referee: 'Ref' });
	} else {
		desk.write(keys.pools('open', 1), { id: 'p', sizes: [ids.length], order: ids });
		desk.write(keys.where('open', pools(desk.read(), 'open').pools[0].place), {
			piste: '1',
			referee: 'Ref'
		});
	}
	return desk;
};
export const bouts = (desk) => onPiste(desk.read(), events, '1');
