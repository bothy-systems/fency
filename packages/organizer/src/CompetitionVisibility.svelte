<script lang="ts">
	import { isTeamEvent, isSparringFormat, isSeatedCategory } from '@fency/rules/events';
	import { Badge, Disclosure, Notice } from '@fency/design/ui';
	import type { CompetitionEventSummary } from './data/api.ts';
	import { useI18n } from './i18n/index.ts';
	import { useOrganizer, type Competition } from './organizer.ts';
	import { discovery, namePreview } from './publishing.ts';
	import ShareCompetition from './ShareCompetition.svelte';
	import type { CompetitionSessionStore } from './stores/competition-session.svelte.ts';

	const { path: pagePath, t, title } = useI18n();
	const organizer = useOrganizer();
	let {
		competition,
		events,
		session,
		dateLine,
		onPublish
	}: {
		competition: Competition;
		events: CompetitionEventSummary[];
		session: CompetitionSessionStore;
		dateLine: string;
		onPublish: (event: SubmitEvent) => Promise<unknown>;
	} = $props();
	let test = $derived(competition.test);
	let busy = $state(false);
	let failed = $state(false);
	const changed = $derived(test !== competition.test);
	const audience = $derived(discovery(competition, test));
	const names = $derived(session.ready ? namePreview(events, session.log) : null);
	const stale = $derived(
		!session.ready ||
			session.unsaved ||
			session.unsent > 0 ||
			session.waiting > 0 ||
			!session.connected ||
			session.authExpired
	);
	const link = $derived(organizer.base + pagePath('/live/' + competition.slug));
	function focusReview(node: HTMLElement) {
		if (location.hash !== '#visibility') return;
		const frame = requestAnimationFrame(() => {
			node.focus({ preventScroll: true });
			node.scrollIntoView({ block: 'start' });
		});
		return { destroy: () => cancelAnimationFrame(frame) };
	}
	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		failed = false;
		try {
			await onPublish(event);
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}
</script>

<section
	class="work-section"
	id="visibility"
	aria-labelledby="visibility-title"
	tabindex="-1"
	use:focusReview
>
	<header>
		<h2 id="visibility-title">{t('live_results_8630f0')}</h2>
		<Badge tone={!competition.published ? 'neutral' : competition.test ? 'warn' : 'good'}
			>{competition.published
				? t('published_2ef42e')
				: t('not_published_c65200')}{#if competition.published && competition.test}
				· {t('comp_status_test')}{/if}</Badge
		>
	</header>
	{#if competition.published}
		<a class="live-link" href={link} target={organizer.base && '_blank'}
			>{t('fencyeventslivevalue1_91f2d2', { value1: competition.slug })}</a
		>
	{:else}
		<p class="hint">{t('organiser_private_help')}</p>
	{/if}
	<form onsubmit={submit} aria-busy={busy}>
		<input type="hidden" name="discovery" value="yes" />
		<label
			><input type="checkbox" name="test" value="yes" bind:checked={test} disabled={busy} />{t(
				'competition_test'
			)}</label
		>
		<div class="audience" aria-live="polite" aria-atomic="true">
			{#if !competition.published || changed}<strong>{t('ux_preview')} · </strong>{/if}
			{t('aud_scope')}
			{#if audience === 'test'}{t('competition_test_help')}
			{:else if audience === 'club'}{t('aud_club')}
			{:else if audience === 'link'}{t('competition_scope_hint')}
			{:else}{t('aud_public')}{/if}
		</div>
		{#if events.length}
			<Disclosure
				label={t('org_reg_all_events') + ' · ' + events.length}
				detail={names && events.some((e) => !e.uploaded)
					? t('aud_shown') + ' ' + names.shown + ' · ' + t('aud_hidden') + ' ' + names.hidden
					: undefined}
			>
				<table>
					<thead
						><tr
							><th scope="col">{t('events_8d14f6')}</th><th scope="col">{t('aud_shown')}</th><th
								scope="col">{t('aud_hidden')}</th
							></tr
						></thead
					>
					<tbody>
						{#each events as event, i (event.id)}
							{@const counts = names?.rows[i]?.counts}
							<tr
								><th scope="row"
									>{title(event)}
									{#if isTeamEvent(event) && !/\bteam\b/i.test(event.category)}
										· {t('event_format_team_badge')}{/if}
									{#if isSparringFormat(event.format)}
										· {t('event_format_sparring')}{/if}
									{#if event.mode === 'seated' && !isSeatedCategory(event.category)}
										· {t('event_mode_seated')}{/if}</th
								>
								{#if event.uploaded}<td colspan="2">{t('results_uploaded_df621e')}</td>
								{:else}<td>{counts?.shown ?? '…'}</td><td>{counts?.hidden ?? '…'}</td>{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</Disclosure>
		{:else}<p class="hint">{t('events_8d14f6')} · 0</p>{/if}
		{#if stale}<Notice tone="warn" role="note">{t('aud_sync')}</Notice>{/if}
		{#if failed}<Notice tone="bad">{t('try_again_5b5ded')}</Notice>{/if}
		{#if !competition.published || changed}
			<div class="actions">
				<button class="button" name="published" value="yes" disabled={busy}
					>{competition.published
						? t('competition_save_visibility')
						: t('publish_live_results_502ee6')}</button
				>
				{#if competition.published}<button
						class="button quiet"
						type="button"
						disabled={busy}
						onclick={() => (test = competition.test)}>{t('warn_edit_cancel')}</button
					>{/if}
			</div>
		{/if}
	</form>
	{#if competition.published && !changed}
		<Disclosure label={t('share_live_heading')}>
			<ShareCompetition
				slug={competition.slug}
				name={competition.name}
				{dateLine}
				kind="live"
				compact
			/>
		</Disclosure>
		<form class="stop" onsubmit={submit}>
			<p class="hint">{t('aud_stop')}</p>
			<button class="button quiet" name="published" value="no" disabled={busy}
				>{t('stop_publishing_076347')}</button
			>
		</form>
	{/if}
</section>

<style>
	#visibility {
		scroll-margin-top: 12rem;
		min-width: 0;
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	header,
	.actions,
	label {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
	}
	header {
		justify-content: space-between;
	}
	h2,
	p {
		margin: 0;
	}
	.live-link,
	.hint {
		display: block;
		margin-top: var(--space-1);
	}
	label {
		margin-top: var(--space-2);
		font-weight: 600;
		cursor: pointer;
		min-height: var(--target);
	}
	label input {
		margin: 0;
	}
	.audience {
		margin-bottom: var(--space-2);
		line-height: 1.5;
	}
	.actions,
	.stop button {
		margin-top: var(--space-1);
	}
	.stop {
		border-top: 1px solid var(--rule);
		padding-top: var(--space-1);
	}
	table {
		width: 100%;
		margin: 0;
		table-layout: auto;
		font-size: inherit;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}
	th,
	td {
		border-bottom: 1px solid var(--rule);
		text-align: end;
		padding: var(--space-1);
		vertical-align: baseline;
	}
	th:last-child,
	td:last-child {
		padding-inline-end: 0;
	}
	th:first-child {
		text-align: start;
		padding-inline-start: 0;
		width: 41%;
	}
	tbody th {
		font-weight: 500;
	}
	thead {
		color: var(--ink-soft);
		overflow-wrap: normal;
		hyphens: auto;
	}
</style>
