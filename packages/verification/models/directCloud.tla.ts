import { toCloudTopic, fromCloudTopic } from '../../openpiste/src/level3.ts';
let state = 0,
	topic = '',
	cloud = '';
let valid = true;
export function forward(piste: '1' | '2', tournamentId: '1' | '3') {
	if (state !== 0) return;
	topic = 'openpiste/' + piste + '/apparatus/score';
	cloud = toCloudTopic(topic, { country: 'GBR', startDate: '2026-06-01', tournamentId }) ?? '';
	state = 1;
}
export function reverse() {
	if (state !== 1) return;
	valid = fromCloudTopic(cloud)?.localLevel2Topic === topic;
	state = 2;
}
export const routingPreserved = () => valid;
