import { defaultClientConditions, defaultServerConditions, defineConfig } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';

/**
 * The app's pages, built to files the app carries (src-tauri/tauri.conf.json): no server, every
 * address answered by the one page, which draws whichever it is.
 */
export default defineConfig({
	resolve: { conditions: ['source', ...defaultClientConditions] },
	ssr: { resolve: { conditions: ['source', ...defaultServerConditions] } },
	plugins: [
		sveltekit({
			adapter: adapter({ fallback: 'index.html' })
		})
	],
	clearScreen: false
});
