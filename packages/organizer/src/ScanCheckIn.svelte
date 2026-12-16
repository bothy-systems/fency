<script lang="ts">
	import { tick, onDestroy } from 'svelte';
	import { Icon, InputAction, Modal } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import { canScan, scanMatches, scanRoster, type Arrival } from './scan-check-in.ts';

	const { t, title } = useI18n();
	let {
		log,
		events,
		aliases,
		set,
		unsaved = false
	}: {
		log: Parameters<typeof scanRoster>[0];
		events: Parameters<typeof scanRoster>[1];
		aliases?: Record<string, string[]>;
		set: (sets: [string, unknown][]) => unknown;
		unsaved?: boolean;
	} = $props();
	const inputId = $props.id();
	let open = $state(false);
	let related = $state(false);
	let field = $state<HTMLInputElement>();
	let result = $state('');
	let detail = $state('');
	let success = $state(false);
	let failure = $state(false);
	let search = $state('');
	let last = $state.raw<{ key: string; id: string; before: unknown }[]>([]);
	const available = $derived(open || canScan(log, events));
	const roster = $derived(open ? scanRoster(log, events, aliases) : []);
	const choices = $derived(search ? scanMatches(roster, search).groups : []);
	const canUndo = $derived(
		last.length > 0 &&
			last.every(
				(item) =>
					log.get(item.key)?.length === 1 &&
					log.get(item.key)?.[0]?.id === item.id &&
					roster.some((row) => row.key === item.key && !row.locked)
			)
	);
	const summary = (rows: Arrival[]) =>
		rows.map((row) => [title(row.event), row.team].filter(Boolean).join(' · ')).join(' / ');
	let audio: AudioContext | undefined;
	function beep() {
		try {
			audio ??= new AudioContext();
			const tone = audio.createOscillator();
			const volume = audio.createGain();
			tone.frequency.value = 880;
			volume.gain.value = 0.06;
			volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.14);
			tone.connect(volume).connect(audio.destination);
			tone.start();
			tone.stop(audio.currentTime + 0.15);
		} catch {
			/* The visual confirmation also works without audio. */
		}
	}
	onDestroy(() => {
		void audio?.close();
	});
	async function show() {
		open = true;
		failure = false;
		await tick();
		field?.focus();
	}
	function close() {
		open = false;
		search = result = detail = '';
		last = [];
	}
	function save(changes: [string, unknown][]) {
		failure = false;
		void Promise.resolve(set(changes)).catch(() => {
			failure = true;
		});
	}
	function select(rows: Arrival[]) {
		const first = rows[0];
		if (!first) return;
		const added = rows.filter((row) => !row.present && !row.locked);
		search = '';
		success = added.length > 0;
		detail = summary(success ? added : rows);
		if (success) {
			const prior = added.map((row) => ({
				key: row.key,
				before: log.get(row.key)?.[0]?.value ?? null
			}));
			save(added.map((row) => [row.key, true]));
			// Both desk stores apply the batch to memory before waiting for the network.
			related = true;
			last = prior.map((item) => ({ ...item, id: log.get(item.key)?.[0]?.id ?? '' }));
			result = t('value1_is_here_5c4f35', { value1: first.name });
			beep();
		} else {
			related = rows.some((row) => last.some((item) => item.key === row.key));
			const at = log.get(first.key)?.[0]?.at;
			const time =
				at && first.present && Number.isFinite(Date.parse(at))
					? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
					: '';
			result = [first.name, first.present ? t('scan_already') : t('scan_locked'), time]
				.filter(Boolean)
				.join(' · ');
		}
		field?.focus();
	}
	function scan() {
		if (!field) return;
		const code = field.value.trim();
		field.value = '';
		if (!code) return;
		const { groups, auto } = scanMatches(roster, code);
		if (auto && groups[0]) select(groups[0]);
		else {
			search = code;
			success = false;
			result = detail = '';
			field?.focus();
		}
	}
	function undo() {
		if (!canUndo) return;
		save(last.map((item) => [item.key, item.before]));
		last = [];
		result = t('scan_undone');
		success = false;
		detail = search = '';
		field?.focus();
	}
</script>

{#if available}
	<button
		type="button"
		data-scan-cards
		class="link-button scanner no-print"
		aria-haspopup="dialog"
		onclick={show}><Icon name="scanBarcode" size={18} />{t('scan_checkin')}</button
	>
{/if}
{#if open}
	<Modal
		title={t('shell_checkin')}
		maxWidth="36rem"
		closeLabel={t('derive_close')}
		onclose={close}
		hideOnPrint
	>
		<form
			onsubmit={(e) => {
				e.preventDefault();
				scan();
			}}
		>
			<label for={inputId}>{t('scan_prompt')}</label>
			<InputAction>
				<input
					id={inputId}
					bind:this={field}
					placeholder={t('a_name_or_e3ac64')}
					autocapitalize="off"
					autocomplete="off"
					spellcheck="false"
					onkeydown={(e) => {
						if (e.key === 'Tab' && !e.shiftKey && field?.value.trim()) {
							e.preventDefault();
							scan();
						}
					}}
				/>
				<button class="button" type="submit">{t('scan_submit')}</button>
			</InputAction>
		</form>
		<div class="feedback" aria-live="polite">
			{#if failure || unsaved}<p class="error">{t('scan_failed')}</p>{/if}
			{#if search}
				<p class="message">{choices.length ? t('scan_choose') : t('scan_miss')}</p>
				{#each choices as group (group[0]?.key)}
					{@const person = group[0]}
					{#if person}
						<button type="button" class="choice" onclick={() => select(group)}>
							<strong>{person.name}</strong>
							<span class="hint">{[person.club, person.primary].filter(Boolean).join(' · ')}</span>
							<small>{summary(group)}</small>
						</button>
					{/if}
				{/each}
			{:else if result && !(failure || unsaved)}
				<div class="receipt">
					<div>
						<strong class:success
							>{#if success}<Icon name="check" size={18} />{/if}{result}</strong
						>
						{#if detail}<small>{detail}</small>{/if}
					</div>
					{#if related && canUndo}
						<button
							type="button"
							class="link-button undo"
							onclick={undo}
							aria-label={t('undo_value1_77c6d6', {
								value1: t('undo_check_in', { count: last.length })
							})}><Icon name="undo" size={16} />{t('undo_a8283a')}</button
						>
					{/if}
				</div>
			{:else if !failure && !unsaved && events.length > 1}
				<p class="hint">{t('scan_scope')}</p>
			{/if}
		</div>
	</Modal>
{/if}

<style>
	.scanner,
	.undo,
	.success {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
	}
	.scanner,
	.undo {
		font-size: var(--text-sm);
		min-height: 2rem;
	}
	label {
		display: block;
		margin-bottom: var(--space-2);
	}
	.feedback {
		margin-top: var(--space-3);
		min-height: 3.25rem;
		overflow-wrap: anywhere;
	}
	.feedback p {
		margin: 0;
	}
	.receipt {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--space-3);
	}
	.undo {
		flex-shrink: 0;
	}
	.success {
		color: var(--accent);
	}
	small {
		display: block;
		color: var(--ink-soft);
		margin-top: var(--space-1);
	}
	.choice {
		display: block;
		width: 100%;
		appearance: none;
		background: transparent;
		box-shadow: none;
		border: 0;
		text-align: start;
		border-top: 1px solid var(--rule);
		padding: var(--space-2);
	}
	.choice:hover:not(:focus-visible) {
		background: var(--surface);
	}
	.choice strong {
		margin-inline-end: var(--space-2);
	}
	.message {
		padding-bottom: var(--space-2);
	}
</style>
