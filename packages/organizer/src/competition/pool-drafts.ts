import { createContext } from 'svelte';
import type { Half } from '@fency/rules';
import type { DrawnPools, PoolStage } from '@fency/rules/competition';
import type { State } from '@fency/rules/kept';
import type { Provided } from '../organizer.ts';
import { draftChannel } from './desk-drafts.svelte.ts';

type Bout = DrawnPools['pools'][number]['bouts'][number];
type Pair = [Half | null, Half | null];
type Draft = {
	view: 'sheet' | 'bouts';
	pair: Pair;
	right: string;
	target: number;
	version: string | undefined;
};
const channel = draftChannel<Map<string, Draft>>();

/** Bout keys include event, draw and both fencers. Check direction, target and log
 * revision too: a score entered and later erased must not resurrect a draft. */
export function poolDrafts(organizer: Provided, event: string, log: () => State) {
	const desk = channel(organizer, event);
	const entries = desk.read() ?? new Map<string, Draft>();
	const version = (key: string) => log().get(key)?.[0]?.id;
	function clear(key: string) {
		if (entries.delete(key) && !entries.size) desk.clear();
	}
	function read(bout: Bout, target: number) {
		const item = desk.read()?.get(bout.key);
		if (
			item &&
			!bout.result &&
			!bout.annulled &&
			item.target === target &&
			item.right === bout.right.id &&
			item.version === version(bout.key)
		)
			return item;
	}
	function save(bout: Bout, target: number, view: Draft['view'], pair: Pair) {
		const half = pair[0] ?? pair[1];
		if (
			bout.result ||
			bout.annulled ||
			!half ||
			(pair[0] && pair[1]) ||
			!Number.isInteger(half.hits) ||
			half.hits < 0 ||
			half.hits > target
		)
			return clear(bout.key);
		entries.set(bout.key, { view, pair, right: bout.right.id, target, version: version(bout.key) });
		desk.save(entries);
	}
	function prune(stages: PoolStage[]) {
		if (!entries.size) return;
		const stale = new Set(entries.keys());
		for (const stage of stages)
			for (const pool of stage.drawn?.pools ?? [])
				for (const bout of pool.bouts)
					if (stale.has(bout.key) && read(bout, stage.spec.hits)) stale.delete(bout.key);
		for (const key of stale) clear(key);
	}
	function viewFor(drawn: DrawnPools, target: number) {
		if (!entries.size) return;
		for (const pool of drawn.pools)
			for (const bout of pool.bouts) {
				const pending = read(bout, target);
				if (pending) return pending.view;
			}
	}
	return { save, read, clear, prune, viewFor };
}

export const [usePoolDrafts, providePoolDrafts] = createContext<ReturnType<typeof poolDrafts>>();
