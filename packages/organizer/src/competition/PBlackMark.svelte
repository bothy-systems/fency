<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let { legend = false, inactive = false }: { legend?: boolean; inactive?: boolean } = $props();
</script>

{#if legend}
	<!-- Reserve the space so the last score doesn't move the bracket under the pointer. -->
	<p class="p-key" class:inactive>
		<span class="p-mark">{t('p_black_mark')}</span>
		{t('team_pblack_advantage')}
	</p>
{:else}
	<span
		class="p-mark"
		role="img"
		aria-label={t('team_pblack_advantage')}
		title={t('team_pblack_advantage')}>{t('p_black_mark')}</span
	>
{/if}

<style>
	.p-key {
		margin: 0 0 var(--space-2);
		font-size: var(--text-sm);
	}
	.p-key.inactive {
		visibility: hidden;
	}
	.p-mark {
		display: inline-block;
		border: 1px solid currentColor;
		border-radius: 0.3em;
		padding: 0 0.25em;
		font-size: 0.8em;
		font-weight: 700;
		line-height: 1.3;
		white-space: nowrap;
		vertical-align: middle;
	}
	@media print {
		.p-key {
			margin: 0 0 3pt;
			font-size: 7.5pt;
		}
		.p-key.inactive {
			display: none;
		}
	}
</style>
