import { createContext, untrack } from 'svelte';
import { randomId } from '@fency/rules/id';
import type { Provided } from './organizer.ts';
import { profile, readDirectory, type Saved, type Links } from './referee-directory.ts';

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
			saved = readDirectory(key);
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
		if (!scope) return false;
		try {
			const rows = readDirectory(scope);
			const entries = new Map(rows.map((row) => [row.uid, row]));
			if (forget) entries.delete(forget);
			for (const { person } of changes) entries.set(person.uid, person);
			const next = [...entries.values()];
			localStorage.setItem(scope, JSON.stringify(next));
			saved = next;
			write(scope, (data) => {
				if (forget) {
					data.queue = data.queue.filter((item) => item.uid !== forget);
					for (const links of Object.values(data.links)) delete links[forget];
				}
				const links = (data.links[competition] ??= {});
				for (const { person, official } of changes) links[person.uid] = official;
			});
			problem = '';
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
		problem = '';
		if (!key) {
			load(key);
			return;
		}
		const refresh = () => load(key);
		const flush = async () => {
			if (scope !== key) return;
			refresh();
			for (const row of state.queue) {
				if (key !== scope || !navigator.onLine) break;
				if (row.failed || row.confirmed || !state.queue.some((current) => current.id === row.id))
					continue;
				// oxlint-disable-next-line no-await-in-loop -- Recheck account and cancellation between additions.
				await send(key, row);
			}
		};
		const sync = (event: StorageEvent) => {
			if (!event.key || event.key === key || event.key === key + ':rosters') refresh();
		};
		window.addEventListener('storage', sync);
		window.addEventListener('online', flush);
		untrack(() => void flush());
		return () => {
			window.removeEventListener('storage', sync);
			window.removeEventListener('online', flush);
		};
	});
	return {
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
