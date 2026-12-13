<script lang="ts">
	// One saved venue: its identity, pistes, permanent TV screen presets, and linked competitions.
	// Mounted at /venues/[id] on both the web app and desktop app.
	import TestDisplay from './TestDisplay.svelte';
	import type { VenueScreen } from '@fency/rules/pistes';
	let testing = $state<VenueScreen>();
	import { tick } from 'svelte';
	import { CopyButton, JurisdictionSelect, NationSelect } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, dates, t, locale } = useI18n();
	import { filterJurisdictionOptions } from '@fency/rules/geography';
	import { orderedNations } from '@fency/rules/nations';
	import { screenQuery, writePistes } from '@fency/rules/pistes';
	import { formPayload, organizerScope } from './data/api.ts';
	import { Resource } from './data/resource.svelte.ts';
	import PistesEditor from './PistesEditor.svelte';
	import Unreachable from './Unreachable.svelte';
	import { useOrganizer } from './organizer.ts';

	let { id }: { id: string } = $props();
	const organizer = useOrganizer();
	const app = organizer.desktop.available;

	const resource = new Resource(
		() => organizer.api.venues.get(id),
		organizer.cache,
		() => [`venue:${id}`],
		() => `${id}|${organizerScope(organizer)}`
	);
	const data = $derived(resource.data);

	let form = $state<{ problem?: string }>();
	let done = $state<string>();
	let addingScreen = $state(false);
	let pickedCountry = $state<string | null>(null);
	let pickedJurisdiction = $state<string | null>(null);

	$effect(() => resource.connect());

	$effect(() => {
		void id;
		addingScreen = false;
	});

	$effect(() => {
		if (!resource.data) return;
		pickedCountry = null;
		pickedJurisdiction = null;
	});

	const act = (action: string) => async (event: SubmitEvent) => {
		const { form: sent, body } = formPayload(event);
		const venueId = id;
		const result = await organizer.api.venues.action(id, action, body).catch(() => undefined);
		if (id !== venueId) return;
		if (!result) {
			done = undefined;
			form = { problem: t('this_laptop_couldnt_3f25c8') };
			return;
		}
		const { ok, answer } = result;
		if (answer?.gone) return organizer.goto(pagePath('/venues'));
		if (ok) await resource.settled();
		form = ok ? undefined : answer;
		done = answer?.done;
		await tick();
		if (ok && action === 'add_screen') {
			sent.reset();
			addingScreen = false;
		}
	};

	const DONE: Record<string, string> = $derived({
		changed: t('changed_de36f4'),
		pistes: t('pistes_saved'),
		linked: t('venue_linked_done'),
		screen_added: t('venue_screen_added'),
		screen_removed: t('venue_screen_removed')
	});

	const linkedCompetitions = $derived(
		data?.competitions.filter((one) => one.place === data?.venue.id) ?? []
	);
	const countryValue = $derived(
		pickedCountry !== null ? pickedCountry : (data?.venue.country ?? '')
	);
	const jurisdictionValue = $derived(
		pickedJurisdiction !== null ? pickedJurisdiction : (data?.venue.jurisdiction ?? '')
	);
	const jurisdictionOptions = $derived(countryValue ? filterJurisdictionOptions(countryValue) : []);

	const origin = $derived(
		organizer.base || (globalThis.location ? globalThis.location.origin : '')
	);
	const permanentBase = $derived(
		data?.venue.slug && organizer.account()
			? `${origin}${pagePath(`/live/venue/${data.venue.slug}/pistes`)}`
			: ''
	);
</script>

<svelte:head>
	<title>{data?.venue.name ?? t('your_venues')} · {t('your_venues_title')}</title>
</svelte:head>

{#if resource.failed && !data}<Unreachable onretry={() => void resource.refresh()} />{/if}
{#if data && testing}
	<TestDisplay names={data.venue.pistes} screen={testing} onback={() => (testing = undefined)} />
{/if}
{#if data}
	{@const venue = data.venue}
	<main class="wrap page-body venue-page">
		<header class="page-head">
			<div>
				<h1>{venue.name}</h1>
				<p class="intro">
					{#if venue.pistes.length}
						{t('venue_pistes_count_plural', { count: venue.pistes.length })} · {writePistes(
							venue.pistes
						)}
					{:else}
						{t('venue_no_pistes')}
					{/if}
				</p>
			</div>
			{#if app}
				<a class="button quiet compact" href={pagePath(`/venues/${venue.id}/machines`)}>
					{t('scoring_machines')}
				</a>
			{/if}
		</header>
		{#if done && DONE[done]}
			<p class="note" role="status">{DONE[done]}</p>
		{/if}
		{#if form?.problem}
			<p class="error" role="alert">{form.problem}</p>
		{/if}

		<section class="work-section section" id="details" aria-labelledby="details-title">
			<h2 id="details-title">{t('venue_details_heading')}</h2>
			<form class="details-form" onsubmit={act('details')}>
				<div class="meta-grid">
					<div class="field name-field">
						<label for="venue-name">{t('venue_name_label')}</label>
						<input id="venue-name" name="name" required maxlength="200" value={venue.name} />
					</div>
					<div class="field">
						<label for="venue-country">{t('country_701d02')}</label>
						<NationSelect
							id="venue-country"
							name="country"
							value={countryValue}
							nations={orderedNations({ locale, preferred: [venue.country, pickedCountry] })}
							emptyLabel="–"
							suggestedLabel={t('country_group_nearby')}
							allLabel={t('country_group_all')}
							onchange={(picked) => {
								pickedCountry = picked.currentTarget.value;
								pickedJurisdiction = '';
							}}
						/>
					</div>
					{#if jurisdictionOptions.length}
						<div class="field">
							<label for="venue-jurisdiction"
								>{countryValue === 'GBR'
									? t('region_or_home_nation')
									: countryValue === 'USA'
										? t('division_field')
										: t('region_field')}</label
							>
							<JurisdictionSelect
								id="venue-jurisdiction"
								name="jurisdiction"
								value={jurisdictionValue}
								options={jurisdictionOptions}
								emptyLabel="–"
								onchange={(picked) => (pickedJurisdiction = picked.currentTarget.value)}
							/>
						</div>
					{/if}
				</div>

				<div class="pistes-block">
					<PistesEditor initial={venue.pistes} idPrefix="venue-pistes" />
				</div>

				<div class="form-footer">
					<button class="button">{t('save_these_f15a6c')}</button>
				</div>
			</form>
		</section>

		<section class="work-section section" id="screens" aria-labelledby="screens-title">
			<div class="section-head">
				<div>
					<h2 id="screens-title">{t('venue_screens_heading')}</h2>
					<p class="hint">{t('venue_screens_intro')}</p>
				</div>
				{#if !addingScreen}
					<button type="button" class="button quiet compact" onclick={() => (addingScreen = true)}>
						+ {t('venue_screen_add')}
					</button>
				{/if}
			</div>

			{#if permanentBase || venue.screens.length}
				<ul class="screen-list">
					{#if permanentBase}
						<li class="screen-row">
							<div>
								<strong>{t('venue_screens_all_url')}</strong>
								<p class="hint">{t('venue_screen_all_pistes')}</p>
							</div>
							<div class="actions">
								<a
									class="button quiet compact"
									href={permanentBase}
									target="_blank"
									rel="noopener"
									title={permanentBase}
								>
									{t('venue_screen_open')}
								</a>
								<CopyButton
									value={permanentBase}
									compact={true}
									label={t('venue_screen_copy')}
									copiedLabel={t('venue_screen_copied')}
								/>
							</div>
						</li>
					{/if}
					{#each venue.screens as screen (screen.id)}
						{@const screenUrl = permanentBase ? `${permanentBase}${screenQuery(screen, true)}` : ''}
						<li class="screen-row">
							<div>
								<strong>{screen.name}</strong>
								<p class="hint">
									{screen.pistes.length
										? writePistes(screen.pistes)
										: t('venue_screen_all_pistes')}{#if screen.mirror}
										· {t('strip_view_mirror')}{/if}
								</p>
							</div>
							<div class="actions">
								<button
									type="button"
									class="button quiet compact"
									onclick={() => (testing = screen)}>{t('tv_test')}</button
								>
								{#if screenUrl}
									<a
										class="button quiet compact"
										href={screenUrl}
										target="_blank"
										rel="noopener"
										title={screenUrl}
									>
										{t('venue_screen_open')}
									</a>
									<CopyButton
										value={screenUrl}
										compact={true}
										label={t('venue_screen_copy')}
										copiedLabel={t('venue_screen_copied')}
									/>
								{/if}
								<form onsubmit={act('remove_screen')}>
									<input type="hidden" name="id" value={screen.id} />
									<button class="link-button">{t('remove_c3812f')}</button>
								</form>
							</div>
						</li>
					{/each}
				</ul>
			{/if}

			{#if addingScreen}
				<form class="add-screen" onsubmit={act('add_screen')}>
					<div class="screen-fields">
						<div class="field">
							<label for="screen-name">{t('venue_screen_name_label')}</label>
							<input
								id="screen-name"
								name="name"
								required
								maxlength="80"
								placeholder={t('venue_screen_name_placeholder')}
							/>
						</div>
						<div class="field">
							<label for="screen-pistes">{t('venue_screen_pistes_label')}</label>
							<input
								id="screen-pistes"
								name="pistes"
								maxlength="200"
								placeholder={t('venue_screen_pistes_placeholder')}
							/>
						</div>
					</div>
					<label class="mirror-check">
						<input type="checkbox" name="mirror" value="yes" />
						{t('venue_screen_mirror')}
					</label>
					<div class="actions">
						<button class="button compact">{t('venue_screen_add')}</button>
						<button type="button" class="link-button" onclick={() => (addingScreen = false)}>
							{t('leave_them_as_32512b')}
						</button>
					</div>
				</form>
			{/if}
		</section>

		{#if linkedCompetitions.length}
			<section class="work-section section" id="competitions" aria-labelledby="competitions-title">
				<h2 id="competitions-title">{t('venue_competitions_heading')}</h2>
				<ul class="comp-list">
					{#each linkedCompetitions as competition (competition.id)}
						<li>
							<div>
								<a href={pagePath(`/competitions/${competition.id}`)}>
									<strong>{competition.name}</strong>
								</a>
								<small>{dates(competition)}</small>
							</div>
							<div class="actions">
								<a class="link-button" href={pagePath(`/competitions/${competition.id}#venue`)}>
									{t('comp_tab_venue')}
								</a>
							</div>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<details class="work-fold work-section section danger">
			<summary>{t('venue_delete_summary')}</summary>
			<form onsubmit={act('delete')}>
				<p>{t('venue_delete_help')}</p>
				<label class="check sure">
					<input type="checkbox" name="sure" value="yes" required />
					{t('venue_delete_confirm', { value1: venue.name })}
				</label>
				<button class="button quiet">{t('delete_it_for_5bea5c')}</button>
			</form>
		</details>
	</main>
{/if}

<style>
	.venue-page {
		max-width: 52rem;
	}
	.page-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.page-head h1 {
		margin-bottom: 0.25rem;
	}
	.intro {
		margin: 0;
		color: var(--ink-soft);
	}
	.section {
		margin-block: var(--space-3);
	}
	h2 {
		margin: 0 0 var(--space-2);
	}
	.section-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.section-head h2 {
		margin-bottom: 0.2rem;
	}
	.section-head .hint {
		margin: 0;
	}
	.details-form {
		display: grid;
		gap: var(--space-3);
	}
	.meta-grid {
		display: grid;
		gap: var(--space-2);
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
	}
	.meta-grid .field {
		margin: 0;
		min-width: 0;
	}
	.name-field {
		grid-column: 1 / -1;
	}
	.pistes-block {
		padding-top: var(--space-3);
		border-top: 1px solid var(--rule);
	}
	.form-footer {
		display: flex;
		justify-content: flex-start;
	}
	.screen-list,
	.comp-list {
		list-style: none;
		padding: 0;
		margin: var(--space-2) 0 0;
		display: grid;
		gap: 0.5rem;
	}
	.screen-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: 0.6rem var(--space-2);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--surface);
	}
	.screen-row > div:first-child {
		flex: 1 1 14rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.screen-row p {
		margin: 0.15rem 0 0;
	}
	.comp-list li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
		padding-block: 0.5rem;
		border-bottom: 1px solid var(--rule);
	}
	.comp-list li:last-child {
		border-bottom: 0;
		padding-bottom: 0;
	}
	.comp-list small {
		display: block;
		color: var(--ink-soft);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.add-screen {
		display: grid;
		gap: var(--space-2);
		margin-top: var(--space-3);
		padding-top: var(--space-3);
		border-top: 1px solid var(--rule);
	}
	.screen-fields {
		display: grid;
		gap: var(--space-2);
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
	}
	.screen-fields .field {
		margin: 0;
	}
	.mirror-check {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-size: var(--text-sm);
	}
	.sure {
		margin-block: var(--space-2);
	}
</style>
