<script lang="ts">
	import { ConfirmChange } from '@fency/design/ui';
	import { selectApprovedRatingWrites, type PendingReportedRating } from './entry-draft.ts';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		pending,
		disabled = false,
		set
	}: {
		pending: PendingReportedRating[];
		disabled?: boolean;
		set: (sets: [string, unknown][]) => unknown;
	} = $props();

	let confirmation: ReturnType<typeof ConfirmChange>;

	async function confirmAll() {
		if (!pending.length || disabled) return;
		const approved = new Map(pending.map((item) => [item.fencer.id, item.effective]));
		const ok = await confirmation.ask(
			t('classification_confirm_all_plural', { count: pending.length }),
			[
				t('classification_confirm_all_help'),
				{
					heading: t('rating_field'),
					rows: pending.map(({ fencer, effective }) => ({
						label: fencer.name,
						before: fencer.ratingReport
							? `${fencer.ratingReport.reported} (${fencer.ratingReport.observed})`
							: '',
						after: effective
					}))
				}
			]
		);
		if (!ok || disabled) return;
		const writes = selectApprovedRatingWrites(pending, approved);
		if (writes.length) void set(writes);
	}
</script>

<ConfirmChange
	bind:this={confirmation}
	confirm={t('classification_confirm_all_action')}
	cancel={t('card_cancel')}
/>
{#if pending.length}
	<button type="button" class="link-button" {disabled} onclick={confirmAll}>
		{t('classification_confirm_all_plural', { count: pending.length })}
	</button>
{/if}
