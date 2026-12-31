<script lang="ts">
	import { ConfirmChange } from '@fency/design/ui';
	import type { Fencer } from '@fency/rules/competition';
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	let {
		pending,
		disabled = false,
		set
	}: {
		pending: { fencer: Fencer; effective: string; write: [string, unknown] }[];
		disabled?: boolean;
		set: (sets: [string, unknown][]) => unknown;
	} = $props();

	let confirmation: ReturnType<typeof ConfirmChange>;

	async function confirmAll() {
		if (!pending.length || disabled) return;
		const items = pending;
		const ok = await confirmation.ask(
			t('classification_confirm_all_plural', { count: items.length }),
			[
				t('classification_confirm_all_help'),
				{
					heading: t('rating_field'),
					rows: items.map(({ fencer, effective }) => ({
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
		void set(items.map((item) => item.write));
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
