<script lang="ts">
	// Setting up a competition: /tournaments/new.
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, label: say, title, t, dates } = useI18n();
	import { formPayload, organizerScope, type CreateCompetitionAnswer } from './data/api.ts';
	import { Resource } from './data/resource.svelte.ts';
	import { isTeamFormat, TEAM_FORMATS } from '@fency/rules/events';
	import { lastVisit } from './tournament-start.ts';
	import { readRememberedCompetition } from './machines.ts';
	import Details from './Details.svelte';
	import { useOrganizer } from './organizer.ts';

	const organizer = useOrganizer();
	const venuesResource = new Resource(
		() => organizer.api.venues.list(),
		organizer.cache,
		['venues'],
		() => organizerScope(organizer)
	);
	const venues = $derived(venuesResource.data?.venues ?? []);
	/** What was sent, and what was wrong with it. */
	let form = $state<Partial<CreateCompetitionAnswer>>();
	import type { CompetitionsListData, CompetitionDetailData } from './data/api.ts';
	let sources = $state<CompetitionsListData>();
	const desktop = organizer.desktop.available;
	const recentId = desktop ? (lastVisit()?.id ?? readRememberedCompetition()) : '';
	const recent = $derived(sources?.competitions.find((one) => one.id === recentId));
	let completed = $state(false);
	let choosing = $state(false);
	let template = $state<CompetitionDetailData>();
	let copied = $state<string[]>([]);
	const available = $derived(template?.events.filter((e) => !copied.includes(e.id)) ?? []);
	let selected = $state<string[]>([]);
	let busy = $state(false);
	let created = $state('');
	let failed = $state(false);
	async function load(id?: string) {
		busy = true;
		failed = false;
		try {
			if (id === undefined) {
				sources = await organizer.api.competitions.list();
				choosing = true;
			} else {
				template = id ? await organizer.api.competitions.get(id) : undefined;
				choosing = true;
				selected = template?.events.map((e) => e.id) ?? [];
				form = undefined;
			}
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}
	async function setUp(event: SubmitEvent) {
		const { body } = formPayload(event);
		body.set('timezoneOffset', String(new Date().getTimezoneOffset()));
		if (busy) return;
		busy = true;
		failed = false;
		try {
			if (!created) {
				const { ok, answer } = await organizer.api.competitions.create(body);
				if (!ok || !answer.id) {
					form = answer;
					return;
				}
				created = answer.id;
			}
			for (const row of available) {
				if (!selected.includes(row.id)) continue;
				const fields = new FormData();
				for (const key of [
					'weapon',
					'gender',
					'mode',
					'category',
					'participants',
					'format'
				] as const)
					if (row[key]) fields.set(key, row[key]);
				// oxlint-disable-next-line no-await-in-loop -- local event adds read and update the same competition.
				const result = await organizer.api.competitions.action(created, 'add', fields);
				if (!result.ok) {
					failed = true;
					return;
				}
				copied.push(row.id);
				selected = selected.filter((id) => id !== row.id);
			}
			await organizer.goto(pagePath('/tournaments/' + created));
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}
	// Drawn by the server too, it's only sent from the browser: until the page runs, a press would
	// send it nowhere.
	let running = $state(false);
	$effect(() => {
		running = true;
		if (desktop)
			void organizer.api.competitions
				.list()
				.then((data) => {
					sources = data;
				})
				.catch(() => {
					/* Keep manual setup available offline. */
				});
		return venuesResource.connect();
	});
</script>

<svelte:head><title>{t('set_up_a_697be3')}</title></svelte:head>

<main class="wrap column page-body" class:desktop>
	<div class="setup-title">
		<h1>{completed ? t('start_past') : t('set_up_a_acd45b')}</h1>
		{#if running}
			{#if !created}
				<div class="options">
					{#if !choosing}
						{#if recent}
							<button
								type="button"
								class="link-button"
								disabled={busy}
								onclick={() => load(recent.id)}
								>{t('ux_repeat')} · {recent.name} · {dates(recent)}</button
							>
						{/if}
						{#if !sources || sources.competitions.length > (recent ? 1 : 0)}<button
								type="button"
								class="link-button"
								disabled={busy}
								onclick={() => (sources ? (choosing = true) : load())}>{t('ux_duplicate')}</button
							>
						{/if}
					{:else if sources}<label
							>{t('ux_duplicate')}<select
								disabled={busy}
								value={template?.competition.id ?? ''}
								onchange={async (e) => {
									const select = e.currentTarget;
									await load(select.value);
									select.value = template?.competition.id ?? '';
								}}
								><option value="">{t('set_up_a_acd45b')}</option>
								{#each sources.competitions as c (c.id)}<option value={c.id}
										>{c.name} · {c.starts}</option
									>{/each}</select
							></label
						>{/if}
					{#if desktop}
						<button
							type="button"
							class="link-button"
							aria-pressed={completed}
							disabled={busy}
							onclick={() => {
								completed = !completed;
								form = undefined;
							}}>{completed ? t('set_up_a_acd45b') : t('start_past')}</button
						>
					{/if}
				</div>
			{:else}<a href={pagePath('/tournaments/' + created)}>{t('sidebar_overview')}</a>{/if}
		{/if}
	</div>
	{#if running}{#if failed}<p role="alert" class="error">{t('try_again_5b5ded')}</p>{/if}
		<form class="work-section" onsubmit={setUp}>
			{#if desktop && completed}<input type="hidden" name="over" value="on" />{/if}
			{#if template}<p class="hint">{t('start_clean')}</p>{/if}
			{#if form?.problem}<p class="error" role="alert">{say(form.problem)}</p>{/if}
			<fieldset disabled={busy || !!created}>
				<Details
					repeatNames={template ? sources?.competitions.map((c) => c.name) : undefined}
					details={template?.competition}
					compact={desktop}
					past={completed}
					{venues}
				/>
				{#if !desktop}<label class="check over">
						<input
							type="checkbox"
							name="over"
							bind:checked={completed}
							onchange={() => (form = undefined)}
						/>
						{t('its_been_fenced_31ad57')}
					</label>{/if}
			</fieldset>
			{#if available.length}<fieldset disabled={busy} aria-labelledby="repeat-events">
					<div class="repeat-row">
						<strong id="repeat-events"
							>{t('events_8d14f6')} · {t('ux_selected')}
							{selected.length} / {available.length}</strong
						>
						{#if available.length > 1}<button
								type="button"
								class="link-button"
								onclick={() =>
									(selected =
										selected.length === available.length ? [] : available.map((e) => e.id))}
								>{selected.length === available.length
									? t('pistes_clear_all')
									: t('org_reg_all_events')}</button
							>{/if}
					</div>
					{#each available as e (e.id)}<label class="event-choice"
							><input type="checkbox" value={e.id} bind:group={selected} /><strong
								>{title(e)}</strong
							>
							<span class="hint"
								>{e.format && isTeamFormat(e.format) && e.format !== 'relay'
									? TEAM_FORMATS[e.format]
									: t(
											e.format === 'relay'
												? 'event_format_team_relay'
												: e.format === 'sparring'
													? 'event_format_sparring'
													: 'event_format_standard'
										)}</span
							></label
						>{/each}
				</fieldset>{/if}
			<div class="filter-actions">
				<button class="button" disabled={busy}
					>{created
						? failed
							? t('try_again_5b5ded')
							: t('saving_23e392')
						: t('set_it_up_a044b6')}</button
				>
			</div>
		</form>{/if}
</main>

<style>
	.setup-title {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		justify-content: space-between;
		margin-bottom: var(--space-3);
	}
	.setup-title h1 {
		margin: 0;
	}
	.setup-title .options {
		min-width: 0;
		max-width: 100%;
		margin: 0;
	}
	.setup-title .options button {
		overflow-wrap: anywhere;
		white-space: normal;
	}

	main.desktop > :is(form, .setup-title) {
		max-width: 48rem;
	}

	.options {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		flex-wrap: wrap;
		font-size: var(--text-sm);
	}
	.options label {
		flex: 1;
		min-width: 0;
	}
	.options select {
		width: 100%;
		max-width: 100%;
	}
	.repeat-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--space-2);
		padding-bottom: var(--space-2);
	}
	.repeat-row button {
		font-size: var(--text-sm);
	}
	.event-choice {
		display: grid;
		grid-template-columns: auto 1fr 1fr;
		gap: var(--space-2);
		align-items: center;
		border-top: 1px solid var(--rule);
		padding-block: var(--space-1);
		min-height: 2.5rem;
	}
	.event-choice input {
		margin: 0;
	}
	@media (max-width: 32rem) {
		.options label {
			flex-basis: 100%;
		}
		.setup-title .options {
			width: 100%;
			gap: var(--space-2);
		}
		.event-choice {
			grid-template-columns: auto 1fr;
		}
		.event-choice span {
			grid-column: 2;
		}
	}
	fieldset {
		border: 0;
		padding: 0;
		min-width: 0;
		margin: 0 0 1rem;
	}
	.over {
		margin-bottom: var(--space-3);
		font-size: var(--text-sm);
	}
</style>
