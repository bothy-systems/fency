import { afterEach, expect, it, vi } from 'vitest';
import { keys, pools } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';
import { createStubOrganizer } from '../testing/harness.svelte.ts';
import { poolDrafts } from './pool-drafts.ts';

afterEach(() => vi.unstubAllGlobals());

it('only restores a half score for the same desk, event, draw, direction, target and revision', () => {
	const target = new EventTarget();
	vi.stubGlobal('window', target);
	const { organizer } = createStubOrganizer();
	const log = new Log('desk');
	const order = ['Ada', 'Bea', 'Cy'];
	for (const given of order) {
		log.write(keys.fencer('foil', given), { given, family: 'X', nation: '', club: '', rank: null });
		log.write(keys.present('foil', given), true);
	}
	log.write(keys.pools('foil'), { id: 'draw', sizes: [3], order });
	const bout = pools(log.read(), 'foil')?.pools[0]?.bouts[0];
	if (!bout) throw new Error('Missing pool bout');
	const open = (event = 'foil') => poolDrafts(organizer, event, () => log.read());
	const draft = open();
	draft.save(bout, 5, 'bouts', [null, { hits: 0 }]);
	expect(open().read(bout, 5)?.pair).toEqual([null, { hits: 0 }]);
	expect(open('epee').read(bout, 5)).toBeUndefined();
	expect(open().read(bout, 10)).toBeUndefined();
	expect(open().read({ ...bout, right: bout.left, left: bout.right }, 5)).toBeUndefined();
	expect(open().read({ ...bout, annulled: true }, 5)).toBeUndefined();
	expect(open().read({ ...bout, key: 'different-draw' }, 5)).toBeUndefined();
	log.write(bout.key, { hits: [5, 3], winner: 'right' });
	log.write(bout.key, null);
	expect(open().read(bout, 5)).toBeUndefined();
	open().prune([]);
	expect(target.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
});
