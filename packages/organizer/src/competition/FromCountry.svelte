<script lang="ts">
	// Adding a fencer without typing them in: by name or licence ID from every published result
	// fency.events keeps (the competition's country first, or any country), and for Great Britain
	// by British Fencing membership number too.
	import { untrack } from 'svelte';
	import { InputAction, NationSelect } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	import { names, put, type Fencer } from '@fency/rules/competition';
	import { federationSnapshot, fencerKey, membershipMatch } from '@fency/rules/events';
	import { orderedNations } from '@fency/rules/nations';
	import { askBf, isBfCompetition, today } from './bf.ts';
	const { t, nameOf, locale } = useI18n();
	let {
		directory = $bindable(),
		lookup,
		onstart,
		event,
		country,
		bf,
		entered,
		set,
		id,
		ask
	}: {
		directory?: HTMLInputElement;
		lookup: string;
		onstart: () => void;
		event: string;

		country: string;
		bf: boolean;
		entered: Fencer[];
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
		ask: (path: string) => Promise<Response>;
	} = $props();

	// The competition's country until another is picked: "any" is a choice too.
	let picked = $state<string>();
	const nation = $derived(picked ?? country);
	type Found = {
		key: string;
		keys?: string[];
		name: string;
		given?: string;
		family?: string;
		club: string;
		nation: string;
		licence: string;
		competition: string;
		ratingReport?: import('@fency/rules/classification').RatingReport;
		region?: string;
		homeNation?: string;
		rank?: number | null;
		expires?: string | null;
		bf?: boolean;
	};
	let typed = $state(untrack(() => lookup));
	let found = $state<Found[]>([]);
	let searching = $state(false);
	let searched = $state(false);
	let failed = $state(false);
	let bfFailed = $state(false);
	let added = $state('');

	/** A British Fencing membership number typed bare or with GBR ("107821", "GBR 107821"). */
	const bfNumber = (words: string) => /^(?:GBR\s*)?(\d{3,9})$/i.exec(words)?.[1] ?? null;
	const explicitBfNumber = (words: string) => /^GBR\s+(\d{3,9})$/i.exec(words)?.[1] ?? null;

	// Asked as it's typed (debounced) or immediately on submit: the newest answer only.
	let asked = 0;
	async function search(words: string, from: string, nth: number) {
		if (nth !== asked) return;
		searching = true;
		failed = false;
		bfFailed = false;
		added = '';
		const number = bf
			? (explicitBfNumber(words) ??
				(from === 'GBR' || (!from && isBfCompetition(country)) ? bfNumber(words) : null))
			: null;
		const query = new URLSearchParams({ q: words, nation: from, country });
		const [stored, member] = await Promise.all([
			ask(`/fencers?${query}`)
				.then(async (response) =>
					response.ok
						? { ok: true as const, fencers: ((await response.json()).fencers ?? []) as Found[] }
						: { ok: false as const, fencers: [] as Found[] }
				)
				.catch(() => ({ ok: false as const, fencers: [] as Found[] })),
			number
				? askBf(ask, number)
						.then((foundMember) => ({ ok: true as const, member: foundMember }))
						.catch(() => ({ ok: false as const, member: null }))
				: Promise.resolve(null)
		]);
		if (nth !== asked) return;
		searching = false;
		searched = true;
		if (!stored.ok && !member?.member) {
			found = [];
			failed = true;
			bfFailed = member !== null && !member.ok;
			return;
		}
		bfFailed = member !== null && !member.ok;
		const list: Found[] = stored.fencers.map((one) => ({
			...one,
			licence: one.licence ?? '',
			competition: one.competition ?? ''
		}));
		if (member?.member) {
			const one = member.member;
			const at = list.findIndex(
				(row) => fencerKey(row) === `GBR${one.licence}` || row.key === `GBR${one.licence}`
			);
			const existing = at >= 0 ? list.splice(at, 1)[0] : undefined;
			list.unshift({
				key: existing?.key ?? `GBR${one.licence}`,
				keys: existing?.keys,
				ratingReport: existing?.ratingReport,
				name: `${one.given} ${one.family.toUpperCase()}`,
				given: one.given,
				family: one.family,
				club: one.club || existing?.club || '',
				nation: one.nation || existing?.nation || 'GBR',
				licence:
					(one.nation || existing?.nation || 'GBR') === 'GBR' ? one.licence : 'GBR' + one.licence,
				competition: existing?.competition ?? '',
				region: existing?.region,
				homeNation: existing?.homeNation,
				rank: one.rank,
				expires: one.expires,
				bf: true
			});
		}
		found = list;
	}

	$effect(() => {
		const words = typed.trim();
		const from = nation;

		// Never leave a previous query's Add buttons live during the debounce.
		const nth = ++asked;
		found = [];
		searched = false;
		failed = false;
		bfFailed = false;
		searching = words.length >= 3;
		if (words.length < 3) return;
		added = '';
		const timer = setTimeout(() => void search(words, from, nth), 200);
		return () => clearTimeout(timer);
	});

	function submit(submitted: SubmitEvent) {
		submitted.preventDefault();
		const words = typed.trim();
		if (words.length < 3) return;
		void search(words, nation, ++asked);
	}

	const already = (one: Found) =>
		entered.some(
			(fencer) =>
				membershipMatch(fencer, one) === 'same' ||
				one.keys?.includes(fencerKey(fencer)) ||
				(membershipMatch(fencer, one) === 'unknown' &&
					`${fencer.given} ${fencer.family}`.toLowerCase() === one.name.toLowerCase())
		);

	const bfSummary = (one: Found) => {
		if (!one.bf) return '';
		const membership = !one.expires
			? '.'
			: one.expires < today()
				? t('their_membership_ran_27021b', { value1: one.expires })
				: t('membership_to_value1_b70f55', { value1: one.expires });
		return (
			t('british_fencing_30d562') +
			(one.rank ? t('ranked_value1_250ae6', { value1: one.rank }) : t('with_no_ranking_97aec1')) +
			membership
		);
	};

	function add(one: Found) {
		onstart();
		const { given, family } =
			one.given !== undefined && one.family !== undefined
				? { given: one.given, family: one.family }
				: names(one.name);
		void set([
			put('fencer', event, id(), {
				given,
				family,
				club: one.club,
				nation: one.nation,
				licence: one.licence,
				...federationSnapshot(one, [one.key, ...(one.keys ?? [])]),
				rank: one.rank ?? null,
				...(one.region ? { division: one.region } : {}),
				...(one.homeNation ? { homeNation: one.homeNation } : {}),
				...(one.ratingReport ? { ratingReport: one.ratingReport } : {})
			})
		]);
		if (one.bf) {
			const membership = !one.expires
				? '.'
				: one.expires < today()
					? t('their_membership_ran_27021b', { value1: one.expires })
					: t('membership_to_value1_b70f55', { value1: one.expires });
			added =
				t('added_value1_value2_102125', { value1: given, value2: family }) +
				(one.club ? `, ${one.club}` : '') +
				(one.rank ? t('ranked_value1_250ae6', { value1: one.rank }) : t('with_no_ranking_97aec1')) +
				membership;
		} else {
			// As the list has them: family name first, in capitals.
			added = t('find_fencer_added', { value1: `${family.toUpperCase()} ${given}` });
		}
		typed = '';
	}
</script>

<div class="import">
	<form onsubmit={submit}>
		<InputAction
			><NationSelect
				ariaLabel={t('country_701d02')}
				value={nation}
				nations={orderedNations({ locale, preferred: [country, picked] })}
				emptyLabel={t('country_any')}
				suggestedLabel={t('country_group_nearby')}
				allLabel={t('country_group_all')}
				onchange={(changed) => (picked = changed.currentTarget.value)}
			/>
			<input
				type="search"
				bind:this={directory}
				aria-label={t('find_fencer_label')}
				placeholder={t('find_fencer_label')}
				bind:value={typed}
			/></InputAction
		>
	</form>
	{#if searching}
		<p class="status" aria-live="polite">{t('find_fencer_searching')}</p>
	{:else if failed}
		<p class="status error-text" aria-live="polite">
			{bfFailed ? t('british_fencings_records_0bfef6') : t('find_fencer_error')}
		</p>
	{:else if found.length}
		<ul class="found">
			{#each found as one (one.key)}
				<li>
					<span class="who">
						<span class="headline">
							<strong>{one.name}</strong>
							{#if one.ratingReport}<span class="rating-pill"
									>{t('classification_report', { value1: one.ratingReport.reported })} · {one
										.ratingReport.observed}</span
								>{/if}
							{#if one.licence}<span class="licence">{one.licence}</span>{/if}
						</span>
						<small
							>{[one.club, one.region, one.nation, one.competition]
								.filter(Boolean)
								.join(' · ')}</small
						>
						{#if one.bf}<small>{bfSummary(one)}</small>{/if}
					</span>
					<button
						type="button"
						class="button quiet"
						aria-label={t('find_fencer_add', { value1: one.name })}
						disabled={already(one)}
						onclick={() => add(one)}>{t('add_this_fencer_858b00')}</button
					>
				</li>
			{/each}
		</ul>
		{#if bfFailed}
			<p class="status" aria-live="polite">{t('british_fencings_records_0bfef6')}</p>
		{/if}
	{:else if searched}
		<p class="status">
			{#if nation}
				<span aria-live="polite">{t('find_fencer_none_in', { value1: nameOf(nation) })}</span>
				<button type="button" class="link-button" onclick={() => (picked = '')}
					>{t('find_fencer_try_any')}</button
				>
			{:else}
				<span aria-live="polite">{t('find_fencer_none')}</span>
			{/if}
		</p>
	{/if}
	{#if added}<p class="added" aria-live="polite">{added}</p>{/if}
</div>

<style>
	.import {
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-2);
	}
	form {
		margin: 0;
	}
	form :global(select) {
		max-width: 12rem;
	}
	@media (max-width: 35rem) {
		form :global(.input-action) {
			flex-direction: column;
		}
		form :global(select) {
			max-width: none;
		}
	}
	.found {
		list-style: none;
		margin: 0;
		padding: 0;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--card);
	}
	.found li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1) var(--space-2);
		padding: var(--space-1) var(--space-2);
	}
	.found li > button {
		flex-shrink: 0;
		white-space: nowrap;
	}
	.found li + li {
		border-top: 1px solid var(--rule);
	}
	.who {
		flex: 1 1 12rem;
		min-width: 0;
	}
	.headline {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.4rem;
	}
	.rating-pill {
		font-size: var(--text-sm);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		color: var(--accent);
		padding: 0 0.35rem;
		border: 1px solid var(--accent-border);
		border-radius: var(--radius-xs);
		background: var(--accent-soft);
		white-space: nowrap;
	}
	.licence {
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		color: var(--ink-soft);
		padding: 0 0.35rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-xs);
		background: var(--surface);
		white-space: nowrap;
	}
	.found small {
		display: block;
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	.status,
	.added {
		margin: 0;
		max-width: none;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.status .link-button {
		margin-inline-start: 0.35rem;
	}
	.error-text {
		color: var(--bad);
	}
</style>
