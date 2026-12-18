// Shared URL query parameter parsing and serialization for /opp3 routes across Desktop & Events.
import type { Opp3UrlParams, Opp3ViewTab } from './opp3/opp3-board.svelte.ts';

export type { Opp3UrlParams, Opp3ViewTab };

export type ParsedOpp3Route = {
	broker: string;
	prefix: string;
	competition: string;
	view: Opp3ViewTab;
	piste: string;
	kiosk: boolean;
	overlay: boolean;
	mirror: boolean;
};

export function readOpp3Query(url: {
	searchParams: Pick<URLSearchParams, 'get' | 'has'>;
}): ParsedOpp3Route {
	const rawView = url.searchParams.get('view') ?? 'live';
	const view: Opp3ViewTab =
		rawView === 'pools' || rawView === 'tableau' || rawView === 'ranking' || rawView === 'roster'
			? rawView
			: 'live';
	return {
		broker: url.searchParams.get('broker') ?? '',
		prefix: url.searchParams.get('prefix') ?? url.searchParams.get('tournament') ?? '',
		competition: url.searchParams.get('competition') ?? '',
		view,
		piste: url.searchParams.get('piste') ?? '',
		kiosk: url.searchParams.has('kiosk'),
		overlay: url.searchParams.has('overlay'),
		mirror: url.searchParams.has('mirror')
	};
}

export function applyOpp3Query(currentHref: string, next: Opp3UrlParams): URL {
	const url = new URL(currentHref);
	url.searchParams.delete('tournament');
	if (next.broker) url.searchParams.set('broker', next.broker);
	else url.searchParams.delete('broker');
	if (next.prefix) url.searchParams.set('prefix', next.prefix);
	else url.searchParams.delete('prefix');
	if (next.competition) url.searchParams.set('competition', next.competition);
	else url.searchParams.delete('competition');
	if (next.view && next.view !== 'live') url.searchParams.set('view', next.view);
	else url.searchParams.delete('view');
	if (next.piste) url.searchParams.set('piste', next.piste);
	else url.searchParams.delete('piste');
	if (next.mirror) url.searchParams.set('mirror', '');
	else url.searchParams.delete('mirror');
	return url;
}
