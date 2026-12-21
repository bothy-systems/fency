import { directory, pending, reconcile, type Exchange } from './referee-sync.ts';
import { createContext, untrack } from 'svelte';
import { randomId } from '@fency/rules/id';
import type { Provided } from './organizer.ts';
import { profile, type Saved, type Links } from './referee-directory.ts';

type Addition = {
	competition: string;
	uid: string;
	id: string;
	confirmed?: string;
	failed?: boolean;
};
type State = { links: Record<string, Links>; queue: Addition[] };
const stateOf = (key: string): State =>
	JSON.parse(localStorage.getItem(key + ':rosters') ?? 'null') ?? { links: {}, queue: [] };
const same = (a: Addition, b: Addition) => a.competition === b.competition && a.uid === b.uid;

export const [useBook, provideBook] = createContext<ReturnType<typeof refereeBook>>();

/** One directory per app session. A delayed request may add a roster entry, never assign a bout. */
export function refereeBook(organizer: Provided) {
	const { t } = organizer.i18n;
	const scope = $derived(
		organizer.lan?.()?.mode === 'client'
			? ''
			: 'fency-referees:' + (organizer.account()?.id ?? 'local')
	);
	const owner = $derived(scope && organizer.account()?.id);
	let status = $state<'ready' | 'offline' | 'paused' | 'limit'>('ready');
	let legacy = $state(false);
	let dirty = $state(false);
	let retry: (() => void) | undefined;
	let saved = $state.raw<Saved[]>([]);
	let state = $state.raw<State>({ links: {}, queue: [] });
	let problem = $state('');
	let active = $state.raw<Addition[]>([]);
	const error = () => (problem = t('this_laptop_couldnt_3f25c8'));

	function load(key: string) {
		if (!key) {
			saved = [];
			state = { links: {}, queue: [] };
			return;
		}
		try {
			const data = directory(key);
			saved = data.people;
			legacy = !!owner && !!data.legacy;
			dirty = !!owner && !legacy && pending(data);
			state = stateOf(key);
		} catch {
			saved = [];
			state = { links: {}, queue: [] };
			error();
		}
	}
	function write(key: string, change: (data: State) => void) {
		const data = stateOf(key);
		change(data);
		localStorage.setItem(key + ':rosters', JSON.stringify(data));
		if (scope === key) state = data;
	}
	function edit(
		competition: string,
		changes: { person: Saved; official: string }[],
		forget?: string
	) {
		if (!scope || organizer.accountGate?.blocked()) return false;
		try {
			const snapshot = directory(scope);
			const rows = snapshot.people;
			const entries = new Map(rows.map((row) => [row.uid, row]));
			if (forget) entries.delete(forget);
			for (const { person } of changes) entries.set(person.uid, person);
			const next = [...entries.values()];
			snapshot.people = next;
			if (forget && !snapshot.legacy) snapshot.forgotten.push(forget);
			localStorage.setItem(scope, JSON.stringify(owner ? snapshot : next));
			saved = next;
			dirty = !!owner && !snapshot.legacy && pending(snapshot);
			write(scope, (data) => {
				if (forget) {
					data.queue = data.queue.filter((item) => item.uid !== forget);
					for (const links of Object.values(data.links)) delete links[forget];
				}
				const links = (data.links[competition] ??= {});
				for (const { person, official } of changes) links[person.uid] = official;
			});
			problem = '';
			retry?.();
			return true;
		} catch {
			error();
			return false;
		}
	}

	async function send(key: string, item: Addition) {
		if (item.confirmed) return item.confirmed;
		if (!key || key !== scope || active.some((row) => same(row, item))) return;
		const person = saved.find((row) => row.uid === item.uid);
		if (!person || (organizer.account() && !navigator.onLine)) return;
		active = [...active, item];
		try {
			const body = new FormData();
			for (const [field, value] of Object.entries(profile(person.name, person)))
				body.set(field, value);
			body.set('id', item.id);
			const previous = state.links[item.competition]?.[item.uid];
			if (previous) body.set('previousOfficial', previous);
			if (organizer.account()) body.set('directoryOwner', organizer.account()?.id ?? '');
			const { ok, answer } = await organizer.api.competitions.action(
				item.competition,
				'add_roster_referee',
				body
			);
			const id = answer.id;
			if (!ok || !id) {
				if (key === scope)
					problem = answer.conflict
						? t('ref_check_licence')
						: (answer.problem ?? t('this_laptop_couldnt_3f25c8'));
				write(key, (data) => {
					for (const row of data.queue) if (same(row, item)) row.failed = true;
				});
				return;
			}
			write(key, (data) => {
				(data.links[item.competition] ??= {})[item.uid] = id;
				const operation = data.queue.find((row) => row.id === item.id);
				if (operation) operation.confirmed = id;
			});
			if (key === scope) return id;
		} catch {
			if (key === scope) error();
		} finally {
			active = active.filter((row) => row !== item);
		}
	}
	async function add(competition: string, person: Saved) {
		if (organizer.accountGate?.blocked()) return;
		const key = scope;
		if (!key) return;
		try {
			problem = '';
			// Retry the same operation across remounts. Removing and re-adding starts a new one.
			const item: Addition = {
				competition,
				uid: person.uid,
				id: randomId()
			};
			write(key, (data) => {
				const existing = data.queue.find((row) => same(row, item));
				if (existing) {
					item.id = existing.id;
					item.confirmed = existing.confirmed;
					existing.failed = false;
				} else data.queue.push(item);
			});
			return await send(key, item);
		} catch {
			error();
			return;
		}
	}
	$effect(() => {
		const key = scope;
		const account = owner;
		problem = '';
		status = 'ready';
		dirty = false;
		legacy = false;
		untrack(() => load(key));
		if (!key) return;
		let disposed = false;
		let running = false;
		const stale = () => disposed || key !== scope;

		async function exchange(id: string) {
			for (let attempt = 0; attempt < 5; attempt++) {
				const data = directory(key);
				if (data.legacy) return true;
				const sent: Exchange = { owner: id, revision: data.revision };
				if (pending(data)) {
					if (
						data.people.length > 2000 ||
						data.people.some((row) => Object.values(row).some((value) => value.length > 256))
					) {
						status = 'limit';
						return false;
					}
					sent.people = data.people;
				}
				// oxlint-disable-next-line no-await-in-loop -- Each retry needs the latest server revision.
				const { ok, answer } = await organizer.api.syncDirectory(sent);
				if (stale() || !ok || answer.owner !== id || answer.revision < sent.revision) return false;
				const current = directory(key);
				const next = reconcile(current, sent, answer);
				if (next !== current) {
					localStorage.setItem(key, JSON.stringify(next));
					saved = next.people;
					dirty = pending(next);
					const ids = new Set(saved.map((row) => row.uid));
					const removed = current.people.filter((row) => !ids.has(row.uid));
					if (removed.length)
						write(key, (rosters) => {
							rosters.queue = rosters.queue.filter((item) => ids.has(item.uid));
							for (const links of Object.values(rosters.links))
								for (const row of removed) delete links[row.uid];
						});
				}
				if (!pending(next)) return true;
			}
			return false;
		}
		async function refresh() {
			if (running || stale() || organizer.accountGate?.blocked()) return;
			if (account && !navigator.onLine) {
				status = 'offline';
				return;
			}
			running = true;
			try {
				if (account && !(await exchange(account))) {
					if (!stale() && status !== 'limit') status = navigator.onLine ? 'paused' : 'offline';
					return;
				}
				if (stale()) return;
				status = 'ready';
			} catch {
				if (!stale()) status = navigator.onLine ? 'paused' : 'offline';
				return;
			} finally {
				running = false;
			}
			load(key);
			for (const row of state.queue) {
				if (stale() || !navigator.onLine) break;
				if (row.failed || row.confirmed || !state.queue.some((current) => current.id === row.id))
					continue;
				// oxlint-disable-next-line no-await-in-loop -- Recheck account and cancellation between additions.
				await send(key, row);
			}
		}
		const sync = (event: StorageEvent) => {
			if (!event.key || event.key === key || event.key === key + ':rosters') load(key);
		};
		const visible = () => {
			if (!document.hidden) void refresh();
		};
		const offline = () => {
			if (account) status = 'offline';
		};
		const stopResume = organizer.accountGate?.onResume(() => void refresh());
		retry = refresh;
		window.addEventListener('storage', sync);
		window.addEventListener('online', refresh);
		window.addEventListener('offline', offline);
		if (account) window.addEventListener('focus', refresh);
		const timer = account ? window.setInterval(visible, 60000) : undefined;
		untrack(() => void refresh());
		return () => {
			disposed = true;
			stopResume?.();
			retry = undefined;
			window.removeEventListener('storage', sync);
			window.removeEventListener('online', refresh);
			window.removeEventListener('offline', offline);
			window.removeEventListener('focus', refresh);
			window.clearInterval(timer);
		};
	});
	return {
		get pending() {
			return dirty;
		},
		get signedIn() {
			return !!owner && !legacy;
		},
		get legacy() {
			return legacy;
		},
		enable() {
			if (!owner || !legacy) return;
			try {
				const data = directory(scope);
				localStorage.setItem(scope, JSON.stringify({ ...data, legacy: false }));
				legacy = false;
				dirty = pending(data);
				retry?.();
			} catch {
				error();
			}
		},
		get status() {
			return status;
		},
		retry: () => retry?.(),
		get saved() {
			return saved;
		},
		get problem() {
			return problem;
		},
		get queue() {
			return state.queue;
		},
		// Only release the creation token once the returned ID is visible in the actual roster.
		observe(competition: string, roster: readonly { id: string }[]) {
			const seen = state.queue.filter(
				(row) =>
					row.competition === competition &&
					row.confirmed &&
					roster.some((person) => person.id === row.confirmed)
			);
			if (!seen.length) return;
			try {
				write(scope, (data) => {
					data.queue = data.queue.filter((row) => !seen.some((item) => item.id === row.id));
				});
			} catch {
				error();
			}
		},
		links: (competition: string) => state.links[competition] ?? {},
		busy: (competition: string, uid: string) =>
			active.some((row) => row.competition === competition && row.uid === uid),
		resume(item: Addition) {
			try {
				write(scope, (data) => {
					const row = data.queue.find((entry) => entry.id === item.id);
					if (row) row.failed = false;
				});
				problem = '';
				retry?.();
			} catch {
				error();
			}
		},
		cancel(item: Addition) {
			try {
				write(scope, (data) => {
					data.queue = data.queue.filter((row) => row.id !== item.id);
				});
				problem = '';
			} catch {
				error();
			}
		},
		edit,
		add
	};
}
