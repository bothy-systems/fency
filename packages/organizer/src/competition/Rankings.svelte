<script lang="ts">
	// The rankings that seed an event, in order, up to five: fency.events' ratings, the FIE's, or
	// any country's national ranking. Each fills its place for the fencers entered, found by name,
	// as they're entered and whenever it's chosen: no one has to remember to.
	import { untrack } from 'svelte';
	import { sourceName } from './Seeding.svelte';
	import { useI18n } from '../i18n/index.ts';
	import {
		PLACES,
		put,
		type Fencer,
		type SeedingConfig,
		type SeedingOrder
	} from '@fency/rules/competition';
	import { fillRanking, type Standing } from '@fency/rules/second';
	import {
		isRankingSource,
		rankingCountries,
		rankingSources,
		type RankingSource
	} from '@fency/rules/rankings';
	const { t, nameOf } = useI18n();
	let {
		event,
		rankings,
		seeding,
		entered,
		drawn,
		ready,
		set,
		ask
	}: {
		event: string;
		rankings: RankingSource[];
		seeding?: SeedingConfig;
		entered: Fencer[];
		drawn: boolean;
		ready: boolean;
		set: (sets: [string, unknown][]) => unknown;
		ask: (path: string) => Promise<Response>;
	} = $props();

	/** A source as the organiser knows it. */
	const named = (source: string) => sourceName({ t, nameOf }, source);
	// The sources a select offers: fency's and the FIE's, then the countries by their names.
	const offered = $derived<RankingSource[]>([
		'elo',
		'fie',
		...Object.values(rankingCountries).toSorted((a, b) => nameOf(a).localeCompare(nameOf(b)))
	]);
	const keep = (next: RankingSource[]) => set([put('rankings', event, next)]);
	const choose = (at: number, source: string) => {
		if (!isRankingSource(source)) return;
		const existing = rankings.indexOf(source);
		const current = rankings[at];
		if (existing !== -1 && existing !== at && current) {
			const next = rankings.slice();
			next[at] = source;
			next[existing] = current;
			return keep(next);
		}
		return keep(rankings.map((one, nth) => (nth === at ? source : one)));
	};
	const move = (at: number, delta: -1 | 1) => {
		const to = at + delta;
		const from = rankings[at];
		const target = rankings[to];
		if (!from || !target) return;
		const next = rankings.slice();
		next[at] = target;
		next[to] = from;
		return keep(next);
	};
	/** The next ranking: the first source not chosen yet. */
	const another = () =>
		keep([...rankings, rankingSources.find((source) => !rankings.includes(source)) ?? 'elo']);

	const saveSeeding = (order: SeedingOrder, protect: number) => {
		const next: SeedingConfig = {
			...(order !== 'rank-first' && { order }),
			...(protect > 0 && { protect })
		};
		void set([put('seeding', event, Object.keys(next).length ? next : null)]);
	};
	const seedingOrder = $derived<SeedingOrder>(seeding?.order ?? 'rank-first');
	const protectCount = $derived(seeding?.protect ?? 0);

	// Each source's list for this event, read once: null where it has none, false where it
	// couldn't be read.
	type List = { name: string; standings: Standing[] };
	let lists = $state<Record<string, List | null | false | undefined>>({});
	async function read(source: RankingSource) {
		lists[source] = undefined;
		try {
			const response = await ask(`/ranking/${source}`);
			if (!response.ok) throw new Error(`answered ${response.status}`);
			lists[source] = ((await response.json()) as { ranking: List | null }).ranking;
		} catch {
			lists[source] = false;
		}
	}
	$effect(() => {
		for (const source of rankings) if (!untrack(() => source in lists)) void read(source);
	});

	// Safe default: auto-fill only blank ranks so hand-edited seeds are never silently overwritten.
	// Explicit overwrite happens only when the organiser ticks `overwrite` and clicks Refresh.
	let overwrite = $state(false);
	const filled: Record<number, { source: string; ids: Set<string> }> = {};
	let replaced = $state<Record<number, number>>({});

	function applyRankings(forceOverwrite: boolean) {
		if (!ready || drawn) return;
		const now = new Map(entered.map((fencer) => [fencer.id, fencer]));
		rankings.forEach((source, at) => {
			const list = lists[source];
			const place = PLACES[at];
			if (!list || !place) return;
			const whom = [...now.values()].filter((fencer) => forceOverwrite || fencer[place] == null);
			filled[at] = { source, ids: new Set(entered.map((fencer) => fencer.id)) };
			if (!whom.length) return;
			const done = fillRanking(whom, list.standings, place, forceOverwrite);
			if (done.replaced) untrack(() => (replaced[at] = done.replaced));
			for (const [id, details] of done.changed) {
				const fencer = now.get(id);
				if (fencer) now.set(id, { ...fencer, ...details, changed: true } as typeof fencer);
			}
		});
		const sets = [...now.values()].flatMap((fencer) => {
			if (!('changed' in fencer)) return [];
			const { id, name, present, changed, ...details } = fencer as typeof fencer & {
				changed: true;
			};
			return [put('fencer', event, id, details)];
		});
		if (sets.length) void set(sets);
	}

	$effect(() => {
		if (!ready || drawn) return;
		const now = new Map(entered.map((fencer) => [fencer.id, fencer]));
		rankings.forEach((source, at) => {
			const list = lists[source];
			const place = PLACES[at];
			if (!list || !place) return;
			const before = filled[at];
			const fresh = before && before.source !== source;
			const whom = [...now.values()].filter(
				(fencer) => fencer[place] == null && (!before || fresh || !before.ids.has(fencer.id))
			);
			filled[at] = { source, ids: new Set(entered.map((fencer) => fencer.id)) };
			if (!whom.length) return;
			const done = fillRanking(whom, list.standings, place, false);
			for (const [id, details] of done.changed) {
				const fencer = now.get(id);
				if (fencer) now.set(id, { ...fencer, ...details, changed: true } as typeof fencer);
			}
		});
		const sets = [...now.values()].flatMap((fencer) => {
			if (!('changed' in fencer)) return [];
			const { id, name, present, changed, ...details } = fencer as typeof fencer & {
				changed: true;
			};
			return [put('fencer', event, id, details)];
		});
		if (sets.length) void set(sets);
	});

	/** What a ranking found among those entered, to say beside it without repeating its source. */
	function statusOf(
		source: RankingSource,
		at: number
	): {
		text: string;
		tone: 'ok' | 'muted' | 'bad';
	} {
		const list = lists[source];
		const place = PLACES[at];
		if (list === undefined) return { text: t('ranking_reading'), tone: 'muted' };
		if (list === false) return { text: t('the_ranking_couldnt_4a71d0'), tone: 'bad' };
		if (list === null) return { text: t('ranking_none_here'), tone: 'muted' };
		if (!place || !entered.length) return { text: list.name || t('ranking_ready'), tone: 'ok' };
		const { found: count, unsure, missing } = fillRanking(entered, list.standings, place);
		const shown = missing.slice(0, 8).join(', ') + (missing.length > 8 ? ' …' : '');
		const summary = t('ranking_found_count', { value1: count, value2: entered.length });
		const text = [
			list.name ? `${list.name} · ${summary}` : summary,
			missing.length ? t('ranking_not_on_it', { value1: shown }) : '',
			unsure.length ? t('type_in_the_9b4e02', { value1: unsure.join(', ') }) : '',
			replaced[at] ? t('ranking_replaced', { value1: replaced[at] }) : ''
		].join('');
		return { text, tone: count > 0 ? 'ok' : 'muted' };
	}
</script>

<div class="import work-section work-rule">
	<h3>{t('rankings_title')}</h3>
	<p class="how">{t('rankings_how')}</p>
	{#if rankings.length}
		<ol>
			{#each rankings as source, at (at)}
				{@const status = statusOf(source, at)}
				<li>
					<span class="order" aria-hidden="true">{at + 1}.</span>
					<select
						aria-label={t('ranking_nth', { value1: at + 1 })}
						disabled={drawn}
						value={source}
						onchange={(changed) => choose(at, changed.currentTarget.value)}
					>
						{#each offered as one (one)}
							<option value={one}>{named(one)}</option>
						{/each}
					</select>
					<p
						class="status"
						class:ok={status.tone === 'ok'}
						class:bad={status.tone === 'bad'}
						aria-live="polite"
					>
						{status.text}
					</p>
					<span class="actions">
						{#if rankings.length > 1}
							<button
								type="button"
								class="link-button reorder"
								aria-label={t('ranking_move_up', { value1: at + 1 })}
								disabled={drawn || at === 0}
								onclick={() => move(at, -1)}>↑</button
							>
							<button
								type="button"
								class="link-button reorder"
								aria-label={t('ranking_move_down', { value1: at + 1 })}
								disabled={drawn || at === rankings.length - 1}
								onclick={() => move(at, 1)}>↓</button
							>
						{/if}
						<button
							type="button"
							class="link-button remove"
							aria-label={t('ranking_remove_nth', { value1: at + 1 })}
							disabled={drawn}
							onclick={() => keep(rankings.filter((_, nth) => nth !== at))}
							>{t('remove_c3812f')}</button
						>
					</span>
				</li>
			{/each}
		</ol>
	{/if}
	<div class="seeding-bar">
		{#if rankings.length < PLACES.length}
			<button type="button" class="link-button add" disabled={drawn} onclick={another}
				>+ {t('ranking_add')}</button
			>
		{/if}
		{#if rankings.length && !drawn}
			<div class="refresh-controls">
				<label class="overwrite-check">
					<input type="checkbox" bind:checked={overwrite} />
					<span>{t('ranking_overwrite_label')}</span>
				</label>
				<button
					type="button"
					class="button quiet compact"
					disabled={!entered.length}
					onclick={() => applyRankings(overwrite)}
				>
					{t('ranking_refresh_button')}
				</button>
			</div>
		{/if}
	</div>
	<div class="seeding-strategy">
		<label>
			<span>{t('seeding_order_label')}</span>
			<select
				disabled={drawn}
				value={seedingOrder}
				onchange={(e) => saveSeeding(e.currentTarget.value as SeedingOrder, protectCount)}
			>
				<option value="rank-first">{t('seeding_order_rank_first')}</option>
				<option value="rating-first">{t('seeding_order_rating_first')}</option>
				<option value="rating-only">{t('seeding_order_rating_only')}</option>
				<option value="rank-age">{t('seeding_order_rank_age')}</option>
				<option value="rank-youngest">{t('seeding_order_rank_youngest')}</option>
				<option value="rating-age">{t('seeding_order_rating_age')}</option>
			</select>
		</label>
		<label>
			<span>{t('seeding_protect_label')}</span>
			<select
				disabled={drawn}
				value={String(protectCount)}
				onchange={(e) => saveSeeding(seedingOrder, Number(e.currentTarget.value))}
			>
				<option value="0">{t('seeding_protect_none')}</option>
				<option value="4">4</option>
				<option value="8">8</option>
				<option value="16">16</option>
				<option value="32">32</option>
			</select>
		</label>
	</div>
</div>

<style>
	.import {
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-2);
	}
	h3 {
		font-size: var(--text);
		margin: 0;
	}
	.how {
		margin: 0;
		max-width: none;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		width: 100%;
		border-top: 1px solid var(--rule);
	}
	li {
		display: grid;
		grid-template-columns: 1.5rem minmax(12rem, 16rem) minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-1) var(--space-2);
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
	}
	.order {
		font-size: var(--text-sm);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--ink-soft);
	}
	select {
		width: 100%;
		min-width: 0;
	}
	.status {
		margin: 0;
		max-width: none;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.status.ok {
		color: var(--good);
	}
	.status.ok::before {
		content: '';
		display: inline-block;
		width: 0.45rem;
		height: 0.45rem;
		margin-inline-end: 0.45rem;
		vertical-align: 0.06em;
		border-radius: 50%;
		background: var(--good);
	}
	.status.bad {
		color: var(--bad);
		font-weight: 600;
	}
	.actions {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		justify-self: end;
	}
	.reorder,
	.remove {
		min-width: 1.5rem;
		min-height: 1.5rem;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.reorder {
		display: inline-grid;
		place-items: center;
		padding-inline: 0.25rem;
		text-decoration: none;
	}
	.reorder:hover:not(:disabled),
	.remove:hover:not(:disabled) {
		color: var(--ink);
	}
	.seeding-bar,
	.seeding-strategy {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}
	.seeding-bar {
		justify-content: space-between;
	}
	.add {
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.refresh-controls {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin-inline-start: auto;
	}
	.seeding-strategy {
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	.seeding-strategy label {
		display: grid;
		gap: 0.3rem;
		font-size: var(--text-sm);
	}
	.seeding-strategy label span {
		font-weight: 600;
		color: var(--ink-soft);
	}
	.overwrite-check {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		font-size: var(--text-sm);
		line-height: 1.2;
		cursor: pointer;
	}
	.overwrite-check input {
		margin: 0;
	}
	@media (max-width: 42rem) {
		li {
			grid-template-columns: 1.5rem minmax(0, 1fr) auto;
		}
		.actions {
			grid-row: 1;
			grid-column: 3;
		}
		.status {
			grid-row: 2;
			grid-column: 2 / -1;
		}
	}
</style>
