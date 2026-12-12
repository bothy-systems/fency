// Shared Svelte 5 reactive test harness and stub Provided organizer factory for unit tests.
import { defineI18n } from '@fency/i18n/i18n';
import { flushSync } from 'svelte';
import {
	createOrganizerApi,
	type ActionResult,
	type InvalidateTags,
	type OrganizerApi,
	type OrganizerApiTransport
} from '../data/api.ts';
import { createDesktopGateway, type DesktopGateway } from '../data/desktop.ts';
import { QueryCache } from '../data/resource.svelte.ts';
import { organizerEnglish, organizerLoaders } from '../i18n/index.ts';
import type { UplinkState } from '../lan.ts';
import type { Account, LanConnection, Provided } from '../organizer.ts';

const testI18n = defineI18n(organizerEnglish, organizerLoaders).createI18n(() => 'en');

export type Signal<T> = {
	value: T;
};

/** Reactive Svelte 5 $state box usable from plain .test.ts files. */
export function createSignal<T>(initial: T): Signal<T> {
	let current = $state<T>(initial);
	return {
		get value() {
			return current;
		},
		set value(next: T) {
			current = next;
		}
	};
}

/** Mounts a Svelte 5 $effect inside an isolated $effect.root and flushes synchronously. */
export function mountEffect(effect: () => void | (() => void)): () => void {
	const stop = $effect.root(() => {
		$effect(effect);
	});
	flushSync();
	return stop;
}

/** Runs an initializer inside an isolated $effect.root (needed for controllers using $derived). */
export function inRoot<T>(build: () => T): { value: T; cleanup: () => void } {
	let value!: T;
	const cleanup = $effect.root(() => {
		value = build();
	});
	return { value, cleanup };
}

export type StubOrganizerOptions = {
	account?: Account | null;
	token?: string | null;
	paidEntries?: boolean;
	lan?: LanConnection | null;
	uplink?: UplinkState | null;
	path?: string;
	desktop?: DesktopGateway;
	transport?: Partial<OrganizerApiTransport>;
	api?: OrganizerApi;
	goto?: (href: string) => Promise<void>;
	refreshLocalServer?: () => Promise<void>;
	leaveLan?: () => void;
};

export function createStubOrganizer(options: StubOrganizerOptions = {}) {
	const cache = new QueryCache();
	const account = createSignal<Account | null>(options.account ?? null);
	const token = createSignal<string | null>(options.token ?? null);
	const paidEntries = createSignal<boolean>(options.paidEntries ?? false);
	const lan = createSignal<LanConnection | null>(options.lan ?? null);
	const uplink = createSignal<UplinkState | null>(options.uplink ?? null);
	const currentPath = createSignal<string>(options.path ?? '/competitions');

	const desktop = options.desktop ?? createDesktopGateway(false);
	const transport: OrganizerApiTransport = {
		read:
			options.transport?.read ??
			(async () => {
				throw new Error('Unexpected API read in test');
			}),
		post:
			options.transport?.post ??
			(async <T>(
				_path: string,
				_body: FormData,
				_tags?: InvalidateTags<T>
			): Promise<ActionResult<T>> => {
				throw new Error('Unexpected API post in test');
			}),
		...(options.transport?.request ? { request: options.transport.request } : {})
	};
	const api = options.api ?? createOrganizerApi(transport);

	const organizer: Provided = {
		base: '',
		account: () => account.value,
		token: () => token.value,
		paidEntries: () => paidEntries.value,
		lan: () => lan.value,
		uplink: () => uplink.value,
		path: () => currentPath.value,
		goto: options.goto ?? (async () => undefined),
		refreshLocalServer: options.refreshLocalServer,
		leaveLan: options.leaveLan,
		cache,
		desktop,
		api,
		i18n: testI18n
	};

	return {
		organizer,
		cache,
		desktop,
		api,
		signals: { account, token, paidEntries, lan, uplink, path: currentPath }
	};
}
