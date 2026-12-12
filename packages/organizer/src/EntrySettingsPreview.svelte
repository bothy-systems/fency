<script lang="ts">
	// Signed-out preview of Online entries on Competition.svelte: lets coaches trying out Fency
	// without an account see early/standard/late pricing tiers, waitlists, refund policies, and
	// direct Stripe payouts in 30+ countries, with a direct sign-in CTA.
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, t } = useI18n();
	import { useOrganizer } from './organizer.ts';

	let { competitionId }: { competitionId: string } = $props();
	const organizer = useOrganizer();
</script>

<section class="work-section preview" id="entries" aria-labelledby="entries-preview-heading">
	<h2 id="entries-preview-heading">{t('entries_settings_heading')}</h2>
	<p class="lede">{t('entries_preview_lede')}</p>
	<ul class="highlights">
		<li>{t('entries_preview_tiers')}</li>
		<li>{t('entries_preview_payouts')}</li>
		<li>{t('entries_preview_waitlists')}</li>
		<li>{t('entries_preview_fee')}</li>
	</ul>
	<div class="cta">
		{#if organizer.signIn}
			<button type="button" class="button" onclick={organizer.signIn}>
				{t('entries_preview_sign_in')}
			</button>
		{:else}
			<a
				class="button"
				href={pagePath(
					`/sign-in?next=${encodeURIComponent(`/competitions/${competitionId}#entries`)}`
				)}
			>
				{t('entries_preview_sign_in')}
			</a>
		{/if}
	</div>
</section>

<style>
	.preview {
		display: grid;
		gap: var(--space-2);
	}
	h2 {
		margin: 0;
	}
	.lede {
		margin: 0;
		color: var(--ink-soft);
	}
	.highlights {
		margin: var(--space-1) 0;
		padding-inline-start: 1.25rem;
		display: grid;
		gap: var(--space-1);
		color: var(--ink);
	}
	.cta {
		margin-top: var(--space-1);
	}
</style>
