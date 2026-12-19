import { redirect } from '@sveltejs/kit';

const LEGACY_EVENT_PATH = /^([^/]+)\/events\/([^/]+)(\/.*)?$/;

export const load = ({ params, url }) => {
	const rest = params.rest ?? '';
	const match = LEGACY_EVENT_PATH.exec(rest);
	const target = match
		? `/tournaments/${match[1]}/competitions/${match[2]}${match[3] ?? ''}`
		: `/tournaments/${rest}`;
	redirect(307, `${target}${url.search}`);
};
