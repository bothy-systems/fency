<script lang="ts">
	import { tick, onDestroy } from 'svelte';
	import { Modal } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import { scanMatches, scanRoster, type Arrival } from './scan-check-in.ts';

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
	let lastName = $state('');
	let field = $state<HTMLInputElement>();
	let result = $state('');
	let detail = $state('');
	let success = $state(false);
	let failure = $state(false);
	let search = $state('');
	let last = $state.raw<{ key: string; id: string; before: unknown }[]>([]);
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
		await tick();
		field?.focus();
	}
	function close() {
		open = false;
		search = result = detail = '';
		last = [];
	}
	function save(changes: [string, unknown][]) {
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
			lastName = first.name;
			last = prior.map((item) => ({ ...item, id: log.get(item.key)?.[0]?.id ?? '' }));
			result = t('value1_is_here_5c4f35', { value1: first.name });
			beep();
		} else {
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

<button type="button" class="button quiet no-print" onclick={show}>{t('scan_checkin')}</button>
{#if open}
	<Modal
		title={t('scan_checkin')}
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
			<div class="input-action">
				<input
					id={inputId}
					bind:this={field}
					placeholder={t('a_name_or_e3ac64')}
					autocomplete="off"
					spellcheck="false"
					onkeydown={(e) => {
						if (e.key === 'Tab' && !e.shiftKey && field?.value.trim()) {
							e.preventDefault();
							scan();
						}
					}}
				/>
				<button class="button" type="submit">{t('desk_find')}</button>
			</div>
		</form>
		<div aria-live="polite" class="feedback">
			{#if failure || unsaved}<p class="error">{t('scan_failed')}</p>{/if}
			{#if search}
				<p>{choices.length ? t('scan_choose') : t('find_fencer_none')}</p>
				{#each choices as group (group[0]?.key)}
					{@const person = group[0]}
					{#if person}
						<button type="button" class="choice" onclick={() => select(group)}>
							<strong>{person.name}</strong>
							{[person.club, person.primary].filter(Boolean).join(' · ')}
							<small>{summary(group)}</small>
						</button>
					{/if}
				{/each}
			{:else if result}
				<strong class:success>{result}</strong>
				<small>{detail}</small>
			{/if}
		</div>
		<div class="undo">
			{#if canUndo}
				<button class="link-button" type="button" onclick={undo}
					>{t('undo_value1_77c6d6', { value1: t('undo_check_in', { count: last.length }) })} · {lastName}</button
				>
			{/if}
		</div>
	</Modal>
{/if}

<style>
	label {
		display: block;
		font-weight: bold;
		margin-bottom: var(--space-2);
	}
	.undo {
		min-height: 1.75rem;
	}
	.feedback {
		margin-block: var(--space-4);
		min-height: 4rem;
		overflow-wrap: anywhere;
	}
	.success {
		color: var(--accent);
	}
	small {
		display: block;
		margin-top: var(--space-1);
	}
	.choice {
		display: block;
		width: 100%;
		text-align: left;
		border-top: 1px solid currentColor;
		padding: var(--space-3) 0;
	}
</style>
