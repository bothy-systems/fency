import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
	/** A competition's id in an address, so anything else is a 404 before the database is asked. */
	uuid: (param) => (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(param) ? param : undefined)
});
