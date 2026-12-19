import type { Provided } from '../organizer.ts';
import { organizerScope } from '../data/api.ts';

// Personal details belong to one open desk. Never write unfinished entries to storage,
// include them in the competition log or carry them into a different account.
const desks = new WeakMap<Provided, ReturnType<typeof createDesk>>();

function createDesk(scope: string) {
	const drafts = new Set<() => void>();
	const warn = (event: BeforeUnloadEvent) => {
		if (drafts.size) event.preventDefault();
	};
	function clear(key: () => void) {
		drafts.delete(key);
		if (!drafts.size) window.removeEventListener('beforeunload', warn);
	}
	return {
		scope,
		clear,

		save(key: () => void) {
			if (!drafts.size) window.addEventListener('beforeunload', warn);
			drafts.add(key);
		},
		dispose() {
			for (const remove of drafts) remove();
			drafts.clear();
			window.removeEventListener('beforeunload', warn);
		}
	};
}
function current(organizer: Provided) {
	const scope = organizerScope(organizer);
	let desk = desks.get(organizer);
	if (desk?.scope !== scope) {
		desk?.dispose();
		desk = createDesk(scope);
		desks.set(organizer, desk);
	}
	return desk;
}
export function manageDeskDrafts(organizer: Provided) {
	$effect(() => () => desks.get(organizer)?.dispose());
	$effect(() => {
		current(organizer);
	});
}

export function draftChannel<T>() {
	const storage = new WeakMap<
		ReturnType<typeof createDesk>,
		Map<string, { value: T; remove: () => void }>
	>();
	return (organizer: Provided, event: string) => {
		const desk = current(organizer);
		const entries = storage.get(desk) ?? new Map<string, { value: T; remove: () => void }>();
		storage.set(desk, entries);
		const active = () => desks.get(organizer) === desk && desk.scope === organizerScope(organizer);
		return {
			read: () => (active() ? entries.get(event)?.value : undefined),
			save(value: T) {
				if (!active()) return;
				const item = entries.get(event);
				if (item) {
					item.value = value;
					return;
				}
				const remove = () => {
					entries.delete(event);
				};
				entries.set(event, { value, remove });
				desk.save(remove);
			},
			clear() {
				const item = entries.get(event);
				if (item) {
					item.remove();
					desk.clear(item.remove);
				}
			}
		};
	};
}
