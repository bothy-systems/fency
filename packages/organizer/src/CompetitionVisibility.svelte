<script lang="ts">
	import { useI18n } from './i18n/index.ts';
	import ShareCompetition from './ShareCompetition.svelte';
	import { useOrganizer, type Competition } from './organizer.ts';

	const { path: pagePath, t } = useI18n();
	const organizer = useOrganizer();

	let {
		competition,
		dateLine,
		onPublish
	}: {
		competition: Competition;
		dateLine: string;
		onPublish: (event: SubmitEvent) => void;
	} = $props();
</script>

<section class="panel" id="visibility" aria-labelledby="visibility-title">
	<h2 id="visibility-title">{t('live_results_8630f0')}</h2>
	<p class="visibility">
		<strong>{competition.published ? t('published_2ef42e') : t('not_published_c65200')}</strong>
	</p>
	<form onsubmit={onPublish}>
		<input type="hidden" name="discovery" value="yes" />
		<p>
			<label
				><input type="checkbox" name="test" value="yes" checked={competition.test} />
				{t('competition_test')}</label
			>
		</p>
		<p class="hint">{t('competition_test_help')}</p>
		{#if competition.published}
			<p class="live-link">
				<a
					href={`${organizer.base}${pagePath('/live/' + competition.slug)}`}
					target={organizer.base && '_blank'}
					><strong>{t('fencyeventslivevalue1_91f2d2', { value1: competition.slug })}</strong></a
				>
			</p>
			<div class="share-wrap">
				<ShareCompetition
					slug={competition.slug}
					name={competition.name}
					{dateLine}
					kind="live"
					heading={t('share_live_heading')}
					compact
				/>
			</div>
			<div class="filter-actions">
				<button class="button quiet" name="published" value="yes"
					>{t('competition_save_visibility')}</button
				>
				<button class="button quiet" name="published" value="no"
					>{t('stop_publishing_076347')}</button
				>
			</div>
		{:else}
			<p>{t('organiser_private_help')}</p>
			<button class="button" name="published" value="yes">{t('publish_live_results_502ee6')}</button
			>
		{/if}
	</form>
</section>

<style>
	h2 {
		margin: 0 0 var(--space-2);
	}
	p {
		margin-block: var(--space-2);
	}
	.live-link a {
		overflow-wrap: anywhere;
	}
	.visibility {
		font-size: var(--text-sm);
	}
	.share-wrap {
		margin-block: var(--space-2) var(--space-3);
	}
</style>
