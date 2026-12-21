// Delivery after a superseding write avoids locale-sensitive ordering of live conflicts.
import { Log } from '../../rules/src/log.ts';
let phase = 0;
let once = true;
export function newerFirst() {
	if (phase !== 0) return;
	phase = 1;
}
export function older(duplicate: boolean) {
	if (phase !== 1) return;
	const dest = new Log('B');
	const old = { id: 'A/000001', key: 'score', value: 1, replaces: [], at: '2026-01-01' };
	const newer = {
		id: 'A/000002',
		key: 'score',
		value: 2,
		replaces: ['A/000001'],
		at: '2026-01-02'
	};
	dest.merge([newer]);
	const added = dest.merge(duplicate ? [old, old] : [old]);
	once = added.length === 1 && dest.entries.length === 2 && dest.read().get('score')?.length === 1;
	phase = 2;
}
export const onlyOneNewEntry = () => once;
