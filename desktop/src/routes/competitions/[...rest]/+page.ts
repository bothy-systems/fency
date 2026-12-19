import { redirect } from '@sveltejs/kit';

const LEGACY_EVENT_PATH = /^([^/]+)\/events\/([^/]+)(\/.*)?$/;

export const load = ({ url }) => {
	const rest = url.pathname.replace(/^\/competitions\/?/, '').replace(/^\/+/, '');
	const suffix = `${url.search}${url.hash}`;
	if (!rest) redirect(307, `/tournaments${suffix}`);
	const match = LEGACY_EVENT_PATH.exec(rest);
	const target = match
		? `/tournaments/${match[1]}/competitions/${match[2]}${match[3] ?? ''}`
		: `/tournaments/${rest}`;
	redirect(307, `${target}${suffix}`);
};
