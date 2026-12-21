<script lang="ts">
	import BrokerPermissions from './BrokerPermissions.svelte';
	import { onMount } from 'svelte';
	import { ActionMenu, CopyButton, Modal } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import type {
		BrokerUser,
		BrokerTopics,
		BrokerChange,
		BrokerSettings,
		MachinesBridge,
		Opp2ClientInfo
	} from './machines.ts';
	let {
		bridge,
		pistes,
		clients
	}: { bridge: MachinesBridge; pistes: string[]; clients: Opp2ClientInfo[] } = $props();
	const { t } = useI18n();
	const rowActions = ['edit', 'rotate', 'remove'] as const;
	function roleName(value: BrokerUser['role']) {
		switch (value) {
			case 'display':
			case 'admin':
				return 'Fency · ' + t(`broker_${value}`);
			case 'machine':
				return t('broker_machine') + ' · apparatus';
			case 'scoresheet':
				return t('broker_scoresheet') + ' · scoresheet';
			default:
				return t(`broker_${value}`) + ' · ' + value;
		}
	}
	const labels = {
		create: 'broker_add',
		edit: 'broker_edit',
		rotate: 'broker_rotate',
		remove: 'broker_revoke',
		anonymous: 'broker_allow',
		secret: 'broker_users'
	} as const;
	let action = $state<keyof typeof labels>();
	let settings = $state<BrokerSettings>();
	let name = $state('');
	let role = $state<BrokerUser['role']>('scoresheet');
	let topics = $state<BrokerTopics>();
	const preset = $derived(settings?.presets.find((item) => item.role === role));
	let selected = $state<string[]>([]);
	let all = $state(false);
	let query = $state('');
	let busy = $state(false);
	let error = $state('');
	const connected = $derived(new Set(clients.map((c) => c.username)));
	const choices = $derived([...new Set([...pistes, ...selected])].filter(Boolean));
	const term = $derived(query.trim());
	const options = $derived(
		choices.filter((p) => selected.includes(p) || p.toLowerCase().includes(term.toLowerCase()))
	);
	const custom = $derived(term && !choices.includes(term) && !/[\s/+#,]/.test(term));
	function toggle(piste: string) {
		selected = selected.includes(piste)
			? selected.filter((p) => p !== piste)
			: [...selected, piste];
		query = '';
	}
	function open(next: BrokerChange['type'], user?: BrokerUser) {
		error = '';
		name = user?.username ?? '';
		role = user?.role ?? 'scoresheet';
		topics = user?.topics;
		selected = user ? [...user.pistes] : [];
		all = user?.pistes.length === 0;
		query = '';
		action = next;
	}
	function close() {
		if (busy) return;
		if (settings) settings.password = null;
		error = '';
		action = undefined;
	}
	async function update(change?: BrokerChange) {
		if (busy) return;
		busy = true;
		error = '';
		try {
			settings = await bridge.brokerUsers(change);
			action = settings.password ? 'secret' : undefined;
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (action === 'create' || action === 'edit') {
			if (!all && !selected.length) return;
			void update({
				type: action,
				user: { username: name.trim(), role, topics, pistes: all ? [] : [...selected] }
			});
		} else if (action === 'rotate' || action === 'remove') {
			void update({ type: action, username: name });
		} else if (action === 'anonymous') void update({ type: action });
	}
	onMount(() => {
		void update();
	});
</script>

<details class="users">
	<summary
		>{t('broker_users')}{#if settings}
			{' (' + settings.users.length + ')'}
			<span class="access" class:open-access={settings.anonymous}
				>{settings.anonymous
					? t('broker_anonymous')
					: settings.users.length
						? t('broker_required')
						: t('broker_closed')}</span
			>{/if}</summary
	>
	{#if error && !action}<p role="alert" class="error">{error}</p>{/if}
	{#if settings}
		<div class="account-controls">
			<p>
				{settings.anonymous
					? t('broker_open')
					: settings.users.length
						? t('broker_private')
						: t('broker_locked')}
			</p>
			{#if !settings.anonymous && !settings.users.length}<button
					class="button quiet compact"
					type="button"
					onclick={() => open('anonymous')}>{t('broker_allow')}</button
				>{/if}
			<button class="button compact" type="button" onclick={() => open('create')}
				>{t('broker_add')}</button
			>
		</div>
		{#if settings.users.length}
			<div class="account-scroll">
				<table aria-label={t('broker_users')}>
					<thead
						><tr
							><th>{t('broker_name')}</th><th>{t('broker_role')}</th><th>{t('pistes_label')}</th><th
								>{t('opp3_col_status')}</th
							><th>{t('org_reg_actions_column')}</th></tr
						></thead
					>
					<tbody>
						{#each settings.users as user (user.username)}
							<tr>
								<th scope="row">{user.username}</th>
								<td
									>{roleName(user.role)}{#if user.topics}<div class="hint">
											{t('broker_custom')}
										</div>{/if}</td
								>
								<td>{user.pistes.join(', ') || t('broker_all')}</td>
								<td class:online={connected.has(user.username)}
									>{connected.has(user.username)
										? t('opp3_state_connected')
										: t('opp3_state_disconnected')}</td
								>
								<td>
									<ActionMenu
										compact
										align="end"
										label={t('org_reg_actions_column')}
										ariaLabel={t('org_reg_actions_column') + ' · ' + user.username}
									>
										{#each rowActions as choice (choice)}
											<button type="button" onclick={() => open(choice, user)}
												>{t(labels[choice])}</button
											>
										{/each}
									</ActionMenu>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	{/if}
</details>

{#if action}
	{#key action}
		<Modal
			title={t(labels[action])}
			subtitle={action === 'create' || action === 'anonymous' ? '' : name}
			closeLabel={t('derive_close')}
			onclose={close}
			maxWidth={action === 'create' || action === 'edit' ? '46rem' : '32rem'}
			hideOnPrint
		>
			{#if action === 'secret' && settings?.password}
				<p role="status">{t('broker_secret', { value1: name })}</p>
				<div class="secret">
					<code>{settings.password}</code>
					<CopyButton
						value={settings.password}
						label={t('opp2_copy')}
						copiedLabel={t('opp2_copied')}
					/>
				</div>
				<div class="actions">
					<button type="button" class="button" onclick={close}>{t('broker_done')}</button>
				</div>
			{:else}
				<form onsubmit={submit}>
					{#if action === 'create' || action === 'edit'}
						<div class="identity">
							{#if action === 'create'}<label class="field"
									>{t('broker_name')}<input
										required
										maxlength="64"
										autocomplete="off"
										bind:value={name}
									/></label
								>{/if}
							<label class="field"
								>{t('broker_role')}<select bind:value={role} onchange={() => (topics = undefined)}
									>{#each settings?.presets ?? [] as item (item.role)}<option value={item.role}
											>{roleName(item.role)}</option
										>{/each}</select
								></label
							>
						</div>
						{#if !topics && (role === 'machine' || role === 'scoresheet' || role === 'admin' || role === 'display')}<p
								class="hint"
							>
								{t(`broker_${role}_hint`)}
							</p>{/if}
						<fieldset>
							<legend>{t('pistes_label')}</legend>
							<label class="option"
								><input type="checkbox" bind:checked={all} />{t('broker_all')}</label
							>
							{#if !all}
								<input
									type="search"
									aria-label={t('broker_pistes')}
									placeholder={t('broker_pistes')}
									bind:value={query}
									onkeydown={(event) => {
										if (event.key === 'Enter') {
											event.preventDefault();
											if (term && (custom || choices.includes(term))) toggle(term);
										}
									}}
								/>
								<div class="choices">
									{#if custom}<button
											type="button"
											class="button quiet compact"
											onclick={() => toggle(term)}>{t('pistes_add_button')} · {term}</button
										>{/if}
									{#each options as piste (piste)}<label class="option"
											><input
												type="checkbox"
												checked={selected.includes(piste)}
												onchange={() => toggle(piste)}
											/>{piste}</label
										>{/each}
								</div>
							{/if}
						</fieldset>
						{#if settings && preset}
							{#key role}
								<BrokerPermissions
									{preset}
									namespaces={settings.namespaces}
									pistes={all ? ['+'] : selected}
									bind:topics
								/>
							{/key}
						{/if}
					{/if}
					{#if action === 'create' && settings?.anonymous}<p class="warning">{t('broker_open')}</p>
					{:else if action === 'anonymous'}<p class="warning">{t('broker_allow')}</p>
					{:else if action !== 'create' && connected.has(name)}<p class="warning">
							{t('broker_disconnect')}
						</p>{/if}
					{#if error}<p role="alert" class="error">{error}</p>{/if}
					<div class="actions">
						<button type="button" class="button quiet" disabled={busy} onclick={close}
							>{t('broker_cancel')}</button
						>
						<button
							type="submit"
							class="button"
							disabled={busy ||
								((action === 'create' || action === 'edit') &&
									!all &&
									(!selected.length || !!term))}
							>{action === 'edit'
								? t('broker_save')
								: action === 'create'
									? t('broker_add')
									: t('broker_confirm')}</button
						>
					</div>
				</form>
			{/if}
		</Modal>
	{/key}
{/if}

<style>
	.identity {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
		gap: var(--space-2);
	}
	.identity .field {
		min-width: 0;
		margin-bottom: 0;
	}
	.identity select {
		width: 100%;
		min-width: 0;
	}
	.identity + .hint,
	.identity + fieldset {
		margin-top: var(--space-2);
	}
	form .actions {
		position: sticky;
		bottom: calc(-1 * var(--space-3));
		z-index: 2;
		padding-block: var(--space-1);
		background: var(--paper);
		border-top: 1px solid var(--rule);
	}

	.users {
		font-size: var(--text-sm);
	}
	.users > summary {
		cursor: pointer;
		font-weight: 600;
		padding-block: 0.35rem;
	}
	.access {
		display: inline-block;
		margin-inline-start: 0.65rem;
		color: var(--ink-soft);
		font-weight: 600;
		padding-inline: 0.5rem;
		border-inline-start: 1px solid var(--rule);
	}
	.open-access,
	.warning {
		color: var(--warn-ink);
	}
	.account-controls,
	.actions,
	.secret,
	.choices,
	.option {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.account-controls {
		padding-block: var(--space-2);
	}
	.account-controls p {
		flex: 1 1 18rem;
		max-width: none;
		margin: 0;
		color: var(--ink-soft);
	}
	.account-scroll {
		overflow-x: auto;
	}
	table {
		width: 100%;
		min-width: 34rem;
		border-collapse: collapse;
		text-align: start;
	}
	td,
	th {
		text-align: start;
		padding: 0.4rem 0.6rem;
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
		max-width: 16rem;
	}
	td:last-child,
	th:last-child {
		text-align: end;
		width: 1%;
		white-space: nowrap;
		overflow-wrap: normal;
	}
	.online {
		color: var(--good);
		font-weight: 600;
	}
	form,
	.actions {
		margin-top: var(--space-3);
	}
	.actions {
		justify-content: flex-end;
	}
	.hint {
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	fieldset {
		border: 1px solid var(--rule);
		padding: var(--space-2);
		min-width: 0;
	}
	legend {
		font-weight: 600;
	}
	.option {
		gap: 0.4rem;
		min-height: 2rem;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	input[type='search'] {
		width: 100%;
		margin-block: 0.4rem;
	}
	.choices {
		max-height: 10rem;
		overflow-y: auto;
	}
	.choices .option {
		padding-inline: 0.5rem;
		border: 1px solid var(--rule);
	}
	.secret {
		padding: var(--space-2);
		background: var(--paper);
		justify-content: space-between;
		overflow-wrap: anywhere;
	}
</style>
