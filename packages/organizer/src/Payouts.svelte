<script lang="ts">
	// The organiser's Stripe Connect payout accounts: /payouts.
	import { Badge, EmptyState, PageHead, RecordList } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, t } = useI18n();
	import { organizerScope } from './data/api.ts';
	import { Resource } from './data/resource.svelte.ts';
	import { useOrganizer } from './organizer.ts';
	import Unreachable from './Unreachable.svelte';

	const organizer = useOrganizer();
	const resource = new Resource(
		() => organizer.api.payouts.list(),
		organizer.cache,
		['payouts'],
		() => organizerScope(organizer)
	);
	const data = $derived(resource.data);
	$effect(() => resource.connect());
</script>

<svelte:head><title>{t('your_payouts_title')}</title></svelte:head>
{#if resource.failed && !data}<Unreachable onretry={() => void resource.refresh()} />{/if}
{#if data}
	<main class="wrap page-body">
		<PageHead title={t('your_payouts')} intro={t('payout_fee_summary')}>
			{#snippet actions()}
				{#if data.payouts.length}<a class="button" href={pagePath('/payouts/new')}
						>{t('payout_add')}</a
					>{/if}
			{/snippet}
		</PageHead>
		{#if data.payouts.length}
			<RecordList
				label={t('your_payouts')}
				items={data.payouts}
				href={(payout) => pagePath(`/payouts/${payout.id}`)}
				name={(payout) => payout.name}
			>
				{#snippet meta(payout)}{payout.country} · {payout.currency.toUpperCase()}{/snippet}
				{#snippet status(payout)}
					<Badge tone={payout.stripeReady ? 'good' : 'warn'}
						>{payout.stripeReady ? t('payout_status_ready') : t('payout_status_pending')}</Badge
					>
				{/snippet}
			</RecordList>
		{:else}
			<EmptyState message={t('payout_empty')}>
				{#snippet action()}
					<a class="button" href={pagePath('/payouts/new')}>{t('payout_add')}</a>
				{/snippet}
			</EmptyState>
		{/if}
	</main>
{/if}
