<script lang="ts">
	// The organiser's Stripe Connect payout accounts: /payouts.
	import { EmptyState } from '@fency/design/ui';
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
		<div class="head">
			<h1>{t('your_payouts')}</h1>
			{#if data.payouts.length}<a class="button" href={pagePath('/payouts/new')}
					>{t('payout_add')}</a
				>{/if}
		</div>
		<p class="intro">{t('payout_fee_summary')}</p>
		{#if data.payouts.length}
			<ul aria-label={t('your_payouts')}>
				{#each data.payouts as payout (payout.id)}
					<li class="panel">
						<h2><a href={pagePath(`/payouts/${payout.id}`)}>{payout.name}</a></h2>
						<p class="hint">{payout.country} · {payout.currency.toUpperCase()}</p>
						<p class="status" class:ready={payout.stripeReady}>
							{payout.stripeReady ? t('payout_status_ready') : t('payout_status_pending')}
						</p>
					</li>
				{/each}
			</ul>
		{:else}
			<EmptyState message={t('payout_empty')}>
				{#snippet action()}
					<a class="button" href={pagePath('/payouts/new')}>{t('payout_add')}</a>
				{/snippet}
			</EmptyState>
		{/if}
	</main>
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.intro {
		color: var(--ink-soft);
	}
	ul {
		display: grid;
		gap: var(--space-3);
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
		margin: var(--space-3) 0;
		padding: 0;
		list-style: none;
	}
	li {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	li p {
		margin: var(--space-1) 0;
	}
	.status {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--ink-soft);
	}
	.status.ready {
		color: var(--good);
	}
</style>
