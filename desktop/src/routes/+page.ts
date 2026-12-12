import { redirect } from '@sveltejs/kit';

/** The app opens on the organiser's competitions. */
export const load = () => redirect(307, '/competitions');
