import type { AuthAnswer } from './api.ts';
import { openOutside } from '../organizer.ts';

function base64url(bytes: Uint8Array) {
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}

/** Always contact the cloud directly. The organizer transport may target a venue’s local server. */
export function desktopGoogle(base: string, signal: AbortSignal) {
	const endpoint = base + '/api/sign-in/google';
	return {
		async enabled() {
			const response = await fetch(endpoint, { signal, cache: 'no-store' });
			return response.ok && (await response.json()).enabled === true;
		},
		async begin() {
			const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
			const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
			signal.throwIfAborted();
			await openOutside(base + '/sign-in/desktop?challenge=' + base64url(new Uint8Array(hash)));
			return verifier;
		},
		async exchange(code: string, verifier: string) {
			const response = await fetch(endpoint, {
				method: 'POST',
				signal,
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ code, verifier })
			});
			const answer: AuthAnswer = response.ok ? await response.json() : {};
			return { ok: response.ok, answer };
		}
	};
}
