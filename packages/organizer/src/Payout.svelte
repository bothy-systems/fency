<script lang="ts">
	// One payout account for its owner: /payouts/[id]. Starts or resumes Stripe Connect v2
	// onboarding, refreshes card readiness, renames, or deletes (when unused).
	import { tick } from 'svelte';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, label: say, t } = useI18n();
	import { formPayload, organizerScope } from './data/api.ts';
	import { Resource } from './data/resource.svelte.ts';
	import { openOutside, useOrganizer } from './organizer.ts';
	import Unreachable from './Unreachable.svelte';

	let { id, connected = false }: { id: string; connected?: boolean } = $props();
	const organizer = useOrganizer();
	const app = organizer.desktop.available;

	let forceConnectedFor = '';
	let form = $state<{ problem?: string }>();
	let done = $state<string>();
	let busy = $state(false);

	let consumedConnectedKey = '';
	let loadSeq = 0;
	const resource = new Resource(
		async () => {
			const currentId = id;
			const seq = ++loadSeq;
			const connectedKey = `${currentId}|${organizerScope(organizer)}`;
			const withConnected =
				forceConnectedFor === currentId || (connected && consumedConnectedKey !== connectedKey);
			const loaded = await organizer.api.payouts.get(currentId, withConnected);
			if (withConnected && seq === loadSeq) {
				if (forceConnectedFor === currentId) forceConnectedFor = '';
				if (connected) consumedConnectedKey = connectedKey;
			}
			return loaded;
		},
		organizer.cache,
		() => [`payout:${id}`],
		() => `${id}|${connected ? '1' : '0'}|${organizerScope(organizer)}`
	);
	const data = $derived(resource.data);

	$effect(() => resource.connect());

	const DONE = {
		changed: t('changed_de36f4'),
		refreshed: t('payout_refreshed')
	};

	const act = (action: string) => async (event: SubmitEvent) => {
		const currentId = id;
		const { form: sent, body } = formPayload(event);
		busy = true;
		try {
			const { ok, answer } = await organizer.api.payouts.action(currentId, action, body);
			if (answer?.gone) return organizer.goto(pagePath('/payouts'));
			if (ok && answer?.url) {
				if (app) {
					void openOutside(answer.url);
					await resource.refresh();
					if (action === 'onboard') done = 'refreshed';
					return;
				}
				const target = new URL(answer.url, window.location.origin);
				if (target.origin !== window.location.origin) {
					window.location.href = target.href;
					return;
				}
				forceConnectedFor = currentId;
				await resource.refresh();
				return;
			}
			if (ok) await resource.settled();
			form = ok ? undefined : answer;
			done = answer?.done;
			await tick();
			if (action !== 'rename') sent.reset();
		} finally {
			busy = false;
		}
	};
</script>

<svelte:head
	><title>{t('value1_fencyevents_8ca481', { value1: data?.payout.name ?? '' })}</title></svelte:head
>

{#if resource.failed && !data}<Unreachable onretry={() => void resource.refresh()} />{/if}

{#if data}
	{@const payout = data.payout}
	<main class="wrap column page-body">
		<p class="crumb"><a href={pagePath('/payouts')}>{t('your_payouts')}</a></p>
		<h1>{payout.name}</h1>
		<p class="intro">{payout.country} · {payout.currency.toUpperCase()}</p>

		{#if done && done in DONE && !form}
			<p class="note" role="status">{DONE[done as keyof typeof DONE]}</p>
		{/if}
		{#if form?.problem}<p class="error" role="alert">{say(form.problem)}</p>{/if}

		<section class="work-section" aria-labelledby="stripe-status-title">
			<h2 id="stripe-status-title">{t('payout_stripe_heading')}</h2>
			<p class="status" class:ready={payout.stripeReady}>
				{payout.stripeReady ? t('payout_status_ready') : t('payout_status_pending')}
			</p>
			<p class="hint">{t('payout_fee_summary')}</p>
			{#if !data.stripeOn && !data.stripeStub}
				<p class="hint">{t('payout_stripe_unavailable')}</p>
			{:else}
				<div class="actions">
					{#if !payout.stripeReady}
						<form onsubmit={act('onboard')}>
							<button class="button" disabled={busy}>
								{payout.stripeAccount ? t('payout_continue_stripe') : t('payout_connect_stripe')}
							</button>
						</form>
					{:else if payout.stripeAccount}
						<form onsubmit={act('dashboard')}>
							<button class="button" disabled={busy}>{t('payout_open_dashboard')}</button>
						</form>
					{/if}
					{#if payout.stripeAccount}
						<form onsubmit={act('refresh')}>
							<button class="button quiet" disabled={busy}>{t('payout_refresh_button')}</button>
						</form>
					{/if}
				</div>
			{/if}
		</section>

		<details class="work-fold work-section settings">
			<summary>{t('payout_rename_heading')}</summary>
			<form onsubmit={act('rename')}>
				<div class="field">
					<label for="payout-rename">{t('payout_name_label')}</label>
					<input
						id="payout-rename"
						name="name"
						required
						maxlength="120"
						defaultValue={payout.name}
					/>
				</div>
				<button class="button quiet" disabled={busy}>{t('save_these_f15a6c')}</button>
			</form>
		</details>

		<details class="work-fold work-section settings">
			<summary>{t('payout_delete_heading')}</summary>
			<form onsubmit={act('delete')}>
				<p>{t('payout_delete_help')}</p>
				<label class="check sure">
					<input type="checkbox" name="sure" value="yes" required />
					{t('im_sure_delete_724819', { value1: payout.name })}
				</label>
				<button class="button quiet" disabled={busy}>{t('delete_it_for_5bea5c')}</button>
			</form>
		</details>
	</main>
{/if}

<style>
	.intro {
		color: var(--ink-soft);
	}
	.status {
		font-weight: 600;
		color: var(--ink-soft);
	}
	.status.ready {
		color: var(--good);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}
	.settings {
		margin-top: var(--space-3);
	}
	.settings form {
		margin-top: var(--space-2);
	}
	.sure {
		margin-bottom: var(--space-2);
	}
</style>
