// FIE referee list, XML 1.0 §2.3 AttValue. Quotes may vary per attribute.
import { parseReferees } from '../../rules/src/referee-draw.ts';
let done = false;
let ok = true;
export function inspect(family: boolean, given: boolean, licence: boolean) {
	if (done) return;
	const f = family ? "'" : '"',
		g = given ? "'" : '"',
		l = licence ? "'" : '"';
	const rows = parseReferees(
		'<Arbitres><Arbitre Nom=' +
			f +
			'Test' +
			f +
			' Prenom=' +
			g +
			'Jo' +
			g +
			' Licence=' +
			l +
			'123' +
			l +
			'/></Arbitres>'
	);
	const r = rows[0];
	ok = rows.length === 1 && r?.family === 'Test' && r.given === 'Jo' && r.licence === '123';
	done = true;
}
export const importPreservesIdentity = () => ok;
