// Negative controls change one observable effect of a real trace. The same predicate
// must accept the original and reject the corrupted observation.
const faults = {
	ending: [
		'duplicate END',
		(x) => x[8],
		(x) => {
			x[6] = 1;
		}
	],
	transfer: [
		'obsolete assignment',
		(x) => x[0],
		(x) => {
			x[1] = 1;
		}
	],
	conflict: [
		'opposite priority',
		(x) => x[1] === 1,
		(x) => {
			x[3] = 3 - x[3];
		}
	],
	deCorrection: [
		'stale final',
		() => true,
		(x) => {
			x[1] = true;
		}
	],
	delivery: [
		'lost conflict',
		(x) => x[0].length > 1,
		(x) => {
			x[0].pop();
		}
	],
	bridge: [
		'wrong piste',
		() => true,
		(x) => {
			x[1] = 'openpiste/other/apparatus/score';
		}
	],
	seeding: [
		'misplaced seed',
		(x) => x.length === 4,
		(x) => {
			[x[1], x[2]] = [x[2], x[1]];
		}
	]
};
export function model(id, rows, check, invariant) {
	const failures = rows.filter((row) => !check(row.out));
	const control = faults[id];
	let rejected;
	if (control) {
		const [name, select, mutate] = control;
		const altered = structuredClone(rows.find((row) => select(row.out)).out);
		mutate(altered);
		if (!check(altered)) rejected = name;
	}
	process.stdout.write(
		JSON.stringify({
			id,
			invariant,
			count: rows.length,
			failures: failures.length,
			bad: failures[0],
			rejected
		}) + '\n'
	);
}
