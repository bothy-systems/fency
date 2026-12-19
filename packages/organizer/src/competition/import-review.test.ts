import { expect, it } from 'vitest';
import { inspectEntries } from '@fency/rules/competition';
import { reviewImport, type Corrections } from './import-review.ts';

function check(text: string, changes: Corrections = {}) {
	const source = inspectEntries(text);
	if (source.format === 'empty') throw new Error('expected an entry list');
	return reviewImport(
		source,
		'columns' in source ? source.columns : [],
		'headed' in source && source.headed,
		changes
	);
}
const csv =
	'Last Name,First Name,Club,BF Ref,National Rank\nBell,Ava,City,201,2\nBell,Ava,City,201,2\nLane,Sam,Salle Paul,202,3\nLane,Sam,West,202,8\n,,West,205,7\nWu,Leo,City,206,?';
it('groups conflicting identities and skips exact repeats while retaining row positions', () => {
	const result = check(csv);
	expect(result.blockers).toBe(3);
	expect(result.review.map((row) => row.index)).toEqual([2, 3, 4, 5, 6]);
	expect(result.rows[1]).toMatchObject({ duplicate: 1, exact: true });
	expect(result.rows[3]).toMatchObject({ duplicate: 3, exact: false });
	expect(result.rows[4]?.entry).toBeUndefined();
	expect(result.rows[5]?.invalid).toEqual([4]);
});
it('can keep the later occurrence, repair a name and clear a rank without touching other records', () => {
	const result = check(csv, {
		3: { skip: true },
		5: { cells: ['Snow', 'Ada', 'West', '205', '7'] },
		6: { cells: ['Wu', 'Leo', 'City', '206', ''] }
	});
	expect(result.blocked).toBe(false);
	expect(result.entries.map((row) => row.licence)).toEqual([
		'GBR201',
		'GBR202',
		'GBR205',
		'GBR206'
	]);
	expect(result.entries[1]?.club).toBe('West');
	expect(result.entries[3]?.rank).toBeNull();
});
it('distinguishes namesakes with separate licences and spots duplicated field mappings', () => {
	expect(check('Name,Licence\nAda West,1\nAda West,2').entries).toHaveLength(2);
	expect(check('Name,Club,Club\nAda West,A,B').ambiguous).toEqual(['club']);
	expect(check('Name,Rank\nAda West,004').entries[0]?.rank).toBe(4);
});
it('checks repeated XML licences without altering the source', () => {
	const text =
		'<Tireurs><Tireur Nom="BELL" Prenom="Ava" Licence="111" Club="East"/><Tireur Nom="BELL" Prenom="Ava" Licence="111" Club="West"/></Tireurs>';
	expect(check(text).blocked).toBe(true);
	expect(check(text, { 0: { skip: true } }).entries[0]?.club).toBe('West');
});

it('locates problems in the original sheet even across empty lines and spacers', () => {
	const result = check('Name,Rank\nAda Bell,1\n\n,\nLeo Wu,?\nAda Bell,2');
	expect(result.review.map((row) => row.line)).toEqual([2, 6, 5]);
});

it('respects the issuer identified by the mapped column in CSV and the explicit XML licence', () => {
	expect(check('Name,Nation,FIE ID\nAda West,GBR,01234').entries[0]?.licence).toBe('FIE01234');
	expect(check('Name,Nation,USFA ID\nAda West,CAN,100000001').entries[0]?.licence).toBe(
		'USA100000001'
	);
	expect(check('Name,Nation,BF Ref\nAda West,GBR,00123').entries[0]?.licence).toBe('00123');
	expect(
		check(
			'<Tireurs><Tireur Nom="FIRST" Licence="123" Nation="CAN"/><Tireur Nom="SECOND" Licence="123" Nation="GBR"/></Tireurs>'
		).entries
	).toHaveLength(2);
});
