// Start from a drawn competition using the public scoring log format. No results are seeded.
import { keys, pools } from '@fency/rules/competition';
import { Log } from '@fency/rules/log';

const log = new Log('local.fixture');
const tournament = {
	id: '11111111-1111-4111-8111-111111111111',
	name: 'OpenPiste Cup',
	venue: 'Club',
	starts: '2026-01-16',
	ends: '2026-01-16',
	country: 'BEL',
	slug: '',
	published: false,
	test: true,
	events: []
};
for (const [id, weapon, piste, names] of [
	['22222222-2222-4222-8222-222222222222', 'foil', '007', ['West', 'East', 'North']],
	['33333333-3333-4333-8333-333333333333', 'sabre', 'Green', ['Lake', 'Hill', 'River']]
]) {
	tournament.events.push({ id, weapon, gender: 'men', category: 'Senior' });
	const order = names.map((family, i) => {
		const fencer = weapon + i;
		log.write(keys.fencer(id, fencer), {
			given: 'Alex',
			family,
			nation: 'BEL',
			rank: i + 1,
			club: ''
		});
		log.write(keys.present(id, fencer), true);
		return fencer;
	});
	log.write(keys.rounds(id), [
		{ kind: 'pools', hits: 5 },
		{ kind: 'de', hits: 15, third: false }
	]);
	log.write(keys.pools(id, 1), { id: weapon, sizes: [3], order });
	const pool = pools(log.read(), id, 1).pools[0];
	log.write(keys.where(id, pool.place), { piste, referee: 'Taylor' });
}
process.stdout.write(JSON.stringify({ tournament, entries: log.entries }));
