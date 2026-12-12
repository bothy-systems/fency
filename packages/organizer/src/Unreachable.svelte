<script lang="ts">
	// A page that has never been opened on this laptop, while fency.events can't be reached; or,
	// before anyone signs in, one that isn't on this device (./local.ts).
	// Always gives the operator clear recovery actions (retry, competitions list, LAN join) so
	// they never hit a dead end mid-tournament.
	import { useI18n } from './i18n/index.ts';
	import { useOrganizer } from './organizer.ts';
	const { t, path } = useI18n();
	const organizer = useOrganizer();
	const app = organizer.desktop.available;

	let { onretry }: { onretry?: () => void } = $props();

	function retry() {
		if (onretry) onretry();
		else location.reload();
	}
</script>

<main class="wrap page-body">
	<h1 class="sr-only">{t('fency_f11a5b')}{t('events_2478cc')}</h1>
	{#if organizer.account()}
		<p class="error" role="alert">{t('organizer_unreachable')}</p>
		<p class="tools">
			<button type="button" class="button" onclick={retry}>{t('try_again_5b5ded')}</button>
			<a class="button quiet" href={path('/competitions')}>{t('your_competitions_f7d095')}</a>
			{#if app}
				<a class="button quiet" href={path('/join')}>{t('local_server_join_title')}</a>
			{/if}
		</p>
	{:else}
		<p class="error" role="alert">{t('local_not_here')}</p>
		<p class="tools">
			{#if organizer.signIn}
				<button type="button" class="button" onclick={organizer.signIn}>{t('local_sign_in')}</button
				>
			{:else}
				<a class="button" href={path(`/sign-in?next=${encodeURIComponent(location.pathname)}`)}
					>{t('local_sign_in')}</a
				>
			{/if}
			<a class="button quiet" href={path('/competitions')}>{t('your_competitions_f7d095')}</a>
			{#if app}
				<a class="button quiet" href={path('/join')}>{t('local_server_join_title')}</a>
			{/if}
		</p>
	{/if}
</main>

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}
</style>
