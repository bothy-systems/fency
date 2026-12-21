import { Log } from '../../rules/src/log.ts';
let done = false;
let valid = true;
export function deliver(sameBatch: boolean, twice: boolean) {
	if (done) return;
	const source = new Log('A'),
		dest = new Log('B');
	const entry = source.write('bout', 5, '2026-01-01');
	dest.merge(twice && sameBatch ? [entry, entry] : [entry]);
	if (twice && !sameBatch) dest.merge([entry]);
	valid = dest.read().get('bout')?.length === 1;
	done = true;
}
export const oncePerId = () => valid;
