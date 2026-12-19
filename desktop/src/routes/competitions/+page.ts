import { redirect } from '@sveltejs/kit';

export const load = ({ url }) => redirect(307, `/tournaments${url.search}${url.hash}`);
