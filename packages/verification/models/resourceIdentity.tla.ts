// Legacy name-only reservations may alias an official. Two different IDs never do.
import { sameResource } from '../../rules/src/resources.ts';
type ID = 'a' | 'b' | '' | 'missing';
let first = 'unset';
let ok = true;
export function reserve(id: ID) {
	if (first === 'unset') first = id;
}
export function allocate(id: ID, renamed: boolean) {
	if (first === 'unset' || first === 'done') return;
	const a = {
		kind: 'official' as const,
		label: ' A  B ',
		id: first === 'missing' ? undefined : first
	};
	const b = {
		kind: 'official' as const,
		label: renamed ? 'C' : 'a b',
		id: id === 'missing' ? undefined : id
	};
	const expected =
		first === 'missing' || id === 'missing' ? !renamed : first === id && (id !== '' || !renamed);
	ok = sameResource(a, b) === expected && sameResource(b, a) === expected;
	first = 'done';
}
export const identityIsSymmetric = () => ok;
