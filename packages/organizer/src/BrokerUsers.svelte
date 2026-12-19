<script lang="ts">
	import { onMount } from 'svelte';
	import { CopyButton } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import type { BrokerChange, BrokerSettings, BrokerUser, MachinesBridge } from './machines.ts';
	let { bridge, running }: { bridge: MachinesBridge; running: boolean } = $props();
	const { t } = useI18n();
	const roles = ['machine', 'scoresheet', 'display', 'admin'] as const;
	let settings = $state<BrokerSettings>();
	let name = $state('');
	let role = $state<BrokerUser['role']>('scoresheet');
	let pistes = $state('');
	let all = $state(false);
	let busy = $state(false);
	let error = $state('');
	let issued = $state('');
	let editing = $state(false);
	let pending = $state<Exclude<BrokerChange, { user: BrokerUser }>>();
	function edit(user?: BrokerUser) {
		editing = !!user;
		name = user?.username ?? '';
		pistes = user?.pistes.join(', ') ?? '';
		all = user?.pistes.length === 0;
		role = user?.role ?? 'scoresheet';
		error = '';
	}
	async function update(change?: BrokerChange) {
		if (busy) return;
		busy = true;
		error = '';
		try {
			settings = await bridge.brokerUsers(change);
			issued =
				change?.type === 'create'
					? change.user.username
					: change?.type === 'rotate'
						? change.username
						: '';
			pending = undefined;
			if (change?.type === 'create' || change?.type === 'edit') edit();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	onMount(() => {
		void update();
	});
	function save(event: SubmitEvent) {
		event.preventDefault();
		void update({
			type: editing ? 'edit' : 'create',
			user: {
				username: name.trim(),
				role,
				pistes: all ? [] : [...new Set(pistes.split(',').map((p) => p.trim()))]
			}
		});
	}
</script>

<details>
	<summary>{t('broker_users')}</summary>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if settings}
		<p>
			{settings.anonymous
				? t('broker_open')
				: settings.users.length
					? t('broker_private')
					: t('broker_locked')}
		</p>
		{#if running}<p>{t('broker_stop')}</p>{/if}
		{#each settings.users as user (user.username)}
			<div class="row">
				<strong>{user.username}</strong>
				<span>{t(`broker_${user.role}`)} · {user.pistes.join(', ') || t('broker_all')}</span>
				{#if !running && !settings.password && !pending && !editing}
					<button
						type="button"
						class="button quiet compact"
						disabled={busy}
						onclick={() => edit(user)}>{t('broker_edit')}</button
					>
					<button
						type="button"
						class="button quiet compact"
						disabled={busy}
						onclick={() => (pending = { type: 'rotate', username: user.username })}
						>{t('broker_rotate')}</button
					>
					<button
						type="button"
						class="button quiet compact"
						disabled={busy}
						onclick={() => (pending = { type: 'remove', username: user.username })}
						>{t('broker_revoke')}</button
					>
				{/if}
			</div>
		{/each}
		{#if settings.password}
			<p role="status">{t('broker_secret', { value1: issued })}</p>
			<div class="row">
				<code>{settings.password}</code>
				<CopyButton
					value={settings.password}
					compact
					label={t('opp2_copy')}
					copiedLabel={t('opp2_copied')}
				/>
				<button
					type="button"
					class="button quiet compact"
					onclick={() => {
						if (settings) settings.password = null;
					}}>{t('broker_done')}</button
				>
			</div>
		{:else if !running}
			{#if pending}
				<div class="row">
					<strong
						>{pending.type === 'anonymous'
							? t('broker_allow')
							: (pending.type === 'rotate' ? t('broker_rotate') : t('broker_revoke')) +
								' · ' +
								pending.username}</strong
					>
					<button
						type="button"
						class="button compact"
						disabled={busy}
						onclick={() => void update(pending)}>{t('broker_confirm')}</button
					>
					<button
						type="button"
						class="button quiet compact"
						disabled={busy}
						onclick={() => (pending = undefined)}>{t('broker_cancel')}</button
					>
				</div>
			{:else}
				<form onsubmit={save}>
					<div class="row">
						<label class="field"
							>{t('broker_name')}<input
								required
								readonly={editing}
								maxlength="64"
								autocomplete="off"
								bind:value={name}
							/></label
						>
						<label class="field"
							>{t('broker_role')}<select bind:value={role}
								>{#each roles as item (item)}<option value={item}>{t(`broker_${item}`)}</option
									>{/each}</select
							></label
						>
					</div>
					<small>{t(`broker_${role}_hint`)}</small>
					<div class="row">
						{#if !all}<label class="field"
								>{t('broker_pistes')}<input required bind:value={pistes} /></label
							>{/if}
						<label><input type="checkbox" bind:checked={all} /> {t('broker_all')}</label>
						<button class="button compact" type="submit" disabled={busy}
							>{editing ? t('broker_save') : t('broker_add')}</button
						>
						{#if editing}<button
								type="button"
								class="button quiet compact"
								disabled={busy}
								onclick={() => edit()}>{t('broker_cancel')}</button
							>{/if}
					</div>
				</form>
				{#if !settings.anonymous && !settings.users.length}
					<button
						type="button"
						class="button quiet compact"
						disabled={busy}
						onclick={() => (pending = { type: 'anonymous' })}>{t('broker_allow')}</button
					>
				{/if}
			{/if}
		{/if}
	{/if}
</details>

<style>
	details {
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
	}
	.row {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		flex-wrap: wrap;
		margin-block: var(--space-2);
	}
	.field {
		flex: 1 1 12rem;
		min-width: 0;
		margin: 0;
	}
	small {
		color: var(--ink-soft);
	}
</style>
