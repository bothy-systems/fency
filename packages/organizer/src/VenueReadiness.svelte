<script lang="ts">
	// Compact tournament-morning Venue Readiness checklist shown in App Settings.
	// Surfacing Ethernet vs Wi-Fi, Cyrano UDP :50100, OpenPiste MQTT, Local Server,
	// USB backup mirror health, and Tournament Lock in one glance before bouts start.
	import { Badge } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { useDeskStatus } from './controllers/status-bar.svelte.ts';
	const desk = useDeskStatus();
	const machines = $derived(desk.machines);
	const localServer = $derived(desk.localServer);
	const contacts = $derived(desk.activity);
	const addresses = $derived(
		machines?.status?.addresses?.length
			? machines.status.addresses
			: machines?.opp2Status?.addresses?.length
				? machines.opp2Status.addresses
				: (localServer?.addresses ?? [])
	);
	const networkKnown = $derived(
		!!localServer || Boolean(machines?.status) || Boolean(machines?.opp2Status)
	);
	const wired = $derived(addresses.find((a) => a.kind === 'cable'));
	const wifi = $derived(addresses.find((a) => a.kind === 'wifi'));
	const peerCount = $derived(desk.activePeers);

	type CheckRow = {
		id: string;
		label: string;
		detail: string;
		tone: 'good' | 'warn' | 'bad' | 'neutral';
	};

	const rows = $derived.by<CheckRow[]>(() => {
		const list: CheckRow[] = [];

		// 1. Network (only show offline once at least one status source has loaded)
		if (wired) {
			list.push({
				id: 'net',
				label: t('readiness_network'),
				detail: t('readiness_network_wired', { value1: wired.ip }),
				tone: 'good'
			});
		} else if (wifi) {
			list.push({
				id: 'net',
				label: t('readiness_network'),
				detail: t('readiness_network_wifi', { value1: wifi.ip }),
				tone: 'neutral'
			});
		} else if (networkKnown) {
			list.push({
				id: 'net',
				label: t('readiness_network'),
				detail: t('readiness_network_offline'),
				tone: 'neutral'
			});
		}

		// 2. Cyrano UDP
		const cyrano = machines?.status;
		if (cyrano) {
			list.push({
				id: 'cyrano',
				label: t('readiness_cyrano', { value1: cyrano.port }),
				detail: cyrano.listening
					? t('readiness_cyrano_ok')
					: (cyrano.problem ?? t('cyrano_stopped')),
				tone: cyrano.listening ? 'good' : cyrano.problem ? 'bad' : 'neutral'
			});
		}

		// 3. OpenPiste MQTT
		const opp2 = machines?.opp2Status;
		if (opp2) {
			if (opp2.mode === 'broker' && opp2.state === 'listening') {
				list.push({
					id: 'opp2',
					label: t('readiness_opp2'),
					detail: t('readiness_opp2_broker', { value1: opp2.port, value2: opp2.clientCount }),
					tone: 'good'
				});
			} else if (opp2.mode === 'client' && opp2.state === 'connected') {
				list.push({
					id: 'opp2',
					label: t('readiness_opp2'),
					detail: t('readiness_opp2_client', { value1: opp2.host, value2: opp2.port }),
					tone: 'good'
				});
			} else if (opp2.mode === 'client' && opp2.state === 'connecting') {
				list.push({
					id: 'opp2',
					label: t('readiness_opp2'),
					detail: t('opp2_connecting', { value1: opp2.host, value2: opp2.port }),
					tone: 'neutral'
				});
			} else if (opp2.problem) {
				list.push({
					id: 'opp2',
					label: t('readiness_opp2'),
					detail: opp2.problem,
					tone: 'bad'
				});
			} else {
				list.push({
					id: 'opp2',
					label: t('readiness_opp2'),
					detail: t('readiness_opp2_stopped'),
					tone: 'neutral'
				});
			}
		}

		// 4. Local server (fency.local)
		list.push({
			id: 'lan',
			label: t('readiness_lan'),
			detail: localServer?.running
				? t('readiness_lan_running', { value1: peerCount })
				: t('readiness_lan_off'),
			tone: localServer?.running ? 'good' : 'neutral'
		});

		return list;
	});
</script>

<div class="readiness">
	<h3>{t('readiness_heading')}</h3>
	<ul class="list">
		{#each rows as row (row.id)}
			<li>
				<span class="label">{row.label}</span>
				<Badge tone={row.tone} size="xs">
					{row.detail}
				</Badge>
			</li>
		{/each}
	</ul>
	{#if contacts.length}<details open={contacts.some((c) => !!c.warning || c.devices.length > 1)}>
			<summary>{t('scoring_machines')} · {contacts.length}</summary>
			<ul class="list">
				{#each contacts as contact (contact.piste)}
					<li>
						<strong>{contact.piste}</strong><span
							>{#if contact.devices.length}{contact.devices
									.map((c) => c.device || c.clientId)
									.join(', ')} ·
							{/if}{t('venue_seen')}
							{new Date(contact.latest).toLocaleTimeString()}</span
						>
						{#if contact.warning || contact.devices.length > 1}<Badge tone="warn"
								>{contact.warning || t('ux_attention')}</Badge
							>{/if}
					</li>
				{/each}
			</ul>
		</details>{/if}
</div>

<style>
	.readiness {
		display: grid;
		gap: var(--space-2);
	}
	h3 {
		margin: 0;
		font-size: var(--text);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.4rem;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: 0.35rem 0.5rem;
		border-radius: var(--radius-sm);
		background: var(--surface);
		border: 1px solid var(--rule);
		font-size: var(--text-sm);
	}
	.label {
		font-weight: 600;
	}
</style>
