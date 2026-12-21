// The same declared weapon restriction must survive a referee-list import.
import { parseWeapons, qualifiedForWeapon } from '../../rules/src/referee-draw.ts';
let code = '';
let ok = true;
export function qualify(
	value: 'F' | 'E' | 'S' | 'foil' | 'epee' | 'sabre' | 'F, E' | 'F/S' | 'E;S'
) {
	if (!code) code = value;
}
export function assign(weapon: 'foil' | 'epee' | 'sabre') {
	if (!code || code === 'done') return;
	const expected = code === weapon || code.includes(weapon.charAt(0).toUpperCase());
	ok =
		qualifiedForWeapon({ id: 'r', label: 'R', club: '', weapons: parseWeapons(code) }, weapon) ===
		expected;
	code = 'done';
}
export const onlyQualified = () => ok;
