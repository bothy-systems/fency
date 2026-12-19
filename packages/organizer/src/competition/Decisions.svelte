<script lang="ts">
	import { useI18n } from '../i18n/index.ts';
	import {
		medicalStatus,
		recordIncident,
		resolveIncident,
		type incidents,
		type Fencer
	} from '@fency/rules/competition';
	import { teamMembers } from '@fency/rules/team';
	import type { State } from '@fency/rules/kept';
	import type { BoutChoice } from './bouts.ts';
	import { localDay } from './competition-helpers.ts';
	type Rows = ReturnType<typeof incidents>;
	let {
		log,
		event,
		team,
		entered,
		bouts,
		rows,
		newId,
		write
	}: {
		log: State;
		event: string;
		team: boolean;
		entered: Fencer[];
		bouts: BoutChoice[];
		rows: Rows;
		newId: () => string;
		write: (sets: [string, unknown][]) => Promise<void>;
	} = $props();
	const { t } = useI18n();
	const kinds = ['medical', 'confirmed', 'changed', 'absent'] as const;
	const label = (k: (typeof kinds)[number]) =>
		t(
			k === 'medical'
				? 'incident_medical'
				: k === 'confirmed'
					? 'incident_confirmed'
					: k === 'changed'
						? 'incident_changed'
						: 'incident_absent'
		);
	let kind = $state<(typeof kinds)[number]>('medical');
	let fencer = $state('');
	let selected = $state('');
	let by = $state('');
	let different = $state(false);
	let now = $state(Date.now());
	let open = $state(false);
	let pending = $state(false);
	let failed = $state(false);
	let clockError = $state(false);
	const people = $derived(
		team
			? teamMembers(log, event).map((m) => ({
					id: JSON.stringify([m.teamId, m.id]),
					side: m.teamId,
					name: m.name + ' · ' + (entered.find((e) => e.id === m.teamId)?.name ?? '')
				}))
			: entered.map((f) => ({ id: f.id, side: f.id, name: f.name }))
	);
	const person = $derived(people.find((p) => p.id === fencer));
	const choices = $derived(bouts.filter((b) => person && b.fencers.includes(person.side)));
	const identity = (b: BoutChoice) => b.boutId || JSON.stringify([b.at, ...b.fencers]);
	const bout = $derived(
		choices.find((b) => identity(b) === selected) ??
			(!selected && choices.length === 1 && kind !== 'absent' ? choices[0] : undefined)
	);
	const ongoing = (r: Rows[number]) => r.item.kind === 'medical' && !r.item.end && !r.item.voided;
	const active = $derived(rows.filter(ongoing));
	const prior = $derived(medicalStatus(rows, fencer, localDay(new Date(now))));
	const repeat = $derived(kind === 'medical' && prior.repeat && !prior.active);
	$effect(() => {
		if (!active.length && !open) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), active.length ? 1000 : 30000);
		return () => clearInterval(timer);
	});
	const stamp = (ms: number) => new Date(ms).toLocaleString();
	const duration = (ms: number) => {
		const seconds = Math.max(0, Math.floor(ms / 1000));
		return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
	};
	async function save(change: [string, unknown] | undefined) {
		clockError = false;
		if (!change) {
			failed = true;
			return;
		}
		pending = true;
		failed = false;
		try {
			await write([change]);
		} finally {
			pending = false;
		}
	}
	function add(e: SubmitEvent) {
		e.preventDefault();
		if (pending || !person || (!bout && kind !== 'absent')) return;
		now = Date.now();
		const change = recordIncident(
			log,
			event,
			newId(),
			{
				kind,
				by,
				fencer,
				day: localDay(new Date(now)),
				at: bout?.at ?? '',
				boutId: bout ? identity(bout) : ''
			},
			now,
			different
		);
		void save(change);
		if (change) {
			if (kind === 'medical') open = false;
			fencer = '';
			selected = '';
			different = false;
			by = '';
		}
	}
	function decide(r: Rows[number], outcome: 'resumed' | 'unable' | 'void') {
		if (pending) return;
		const at = Date.now();
		if (at < (r.item.end?.at ?? r.item.started)) {
			clockError = true;
			return;
		}
		void save(resolveIncident(log, event, r.id, r.version, outcome, at));
	}
</script>

{#snippet correct(r: Rows[number])}
	<details>
		<summary>{t('incident_void')}</summary>
		<button class="button quiet" type="button" disabled={pending} onclick={() => decide(r, 'void')}
			>{t('warn_edit_confirm')}</button
		>
	</details>
{/snippet}

{#snippet summary(r: Rows[number])}
	{@const item = r.item}
	<div class="info">
		<strong
			>{people.find((p) => p.id === item.fencer)?.name ?? t('incident_person')} · {label(
				item.kind
			)}</strong
		>
		<small>{[item.at, item.by, stamp(item.started)].filter(Boolean).join(' · ')}</small>
		{#if r.overlap}<strong role="alert">{t('incident_overlap')}</strong>{/if}
		{#if item.end}
			<span
				>{t(item.end.outcome === 'resumed' ? 'incident_resumed' : 'incident_unable')} · {stamp(
					item.end.at
				)} · {duration(item.end.at - item.started)}</span
			>
		{/if}
	</div>
{/snippet}

{#each active as r (r.id)}
	{@const elapsed = now - r.item.started}
	{@const limit = (r.item.limit ?? 300) * 1000}
	<div class="entry live" class:late={elapsed >= limit}>
		{@render summary(r)}
		<strong role="timer">{duration(elapsed)} / {duration(limit)}</strong>
		{#if elapsed >= limit}<strong role="status">{t('incident_due')}</strong>{/if}
		{#if !r.conflict && !r.overlap}
			<button
				type="button"
				class="button quiet"
				disabled={pending}
				onclick={() => decide(r, 'resumed')}>{t('incident_resumed')}</button
			>
			<button
				type="button"
				class="button quiet"
				disabled={pending}
				onclick={() => decide(r, 'unable')}>{t('incident_unable')}</button
			>
		{/if}
		{#if !r.conflict}{@render correct(r)}{/if}
	</div>
{/each}
{#if clockError}<p role="alert">{t('incident_clock')}</p>{/if}
{#if failed || rows.some((r) => r.conflict)}<p role="alert">{t('incident_review')}</p>{/if}
{#if !open && rows.some((r) => r.overlap && !ongoing(r))}<p role="alert">
		{t('incident_overlap')}
	</p>{/if}
<details bind:open class="decisions">
	<summary>{t('incident_title')}{rows.length ? ' · ' + rows.length : ''}</summary>
	<form onsubmit={add}>
		<label
			>{t('competition_scope_label')}<select bind:value={kind} onchange={() => (different = false)}>
				{#each kinds as k (k)}<option value={k}>{label(k)}</option>{/each}
			</select></label
		>
		<label
			>{t('incident_person')}<select
				required
				bind:value={fencer}
				onchange={() => {
					selected = '';
					different = false;
				}}
			>
				<option value="">–</option>
				{#each people as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
			</select></label
		>
		<label
			>{t('call_room_col_bout')}<select
				required={kind !== 'absent'}
				disabled={!person}
				value={bout ? identity(bout) : ''}
				onchange={(e) => (selected = e.currentTarget.value)}
			>
				<option value="">–</option>
				{#each choices as b (identity(b))}<option value={identity(b)}>{b.label}</option>{/each}
			</select></label
		>
		<label
			>{t('referee_24d350')}<input
				required
				maxlength="100"
				list="referees"
				bind:value={by}
			/></label
		>
		{#if repeat}<label class="repeat"
				><input required type="checkbox" bind:checked={different} />{t('incident_repeat')}</label
			>{/if}
		<div class="actions">
			<button
				class="button"
				disabled={pending ||
					!by.trim() ||
					!person ||
					(!bout && kind !== 'absent') ||
					(kind === 'medical' && prior.active) ||
					(repeat && !different)}
				>{t(kind === 'medical' ? 'incident_start' : 'save_these_f15a6c')}</button
			>
			<small>{t('incident_help')}</small>
		</div>
	</form>
	{#each rows.filter((r) => !ongoing(r)) as r (r.id)}
		<div class="entry" class:voided={!!r.item.voided}>
			{@render summary(r)}
			{#if r.item.voided}<small>{t('incident_void')} · {stamp(r.item.voided)}</small>
			{:else if !r.conflict}
				{@render correct(r)}
			{/if}
		</div>
	{/each}
</details>

<style>
	.decisions {
		margin-block: 1rem;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
	}
	form {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
		gap: 1rem;
		margin-block: 1rem;
	}
	label,
	.info {
		display: grid;
		gap: 0.35rem;
		min-width: 0;
	}
	label {
		font-weight: 600;
	}
	input:not([type='checkbox']),
	select {
		width: 100%;
		min-width: 0;
		font-weight: 400;
	}
	.repeat,
	.actions {
		grid-column: 1/-1;
		display: flex;
		gap: 0.75rem;
		align-items: center;
	}
	.entry,
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
		align-items: center;
	}
	.entry {
		border-top: 1px solid var(--control-border);
		padding-block: 0.75rem;
	}
	.info {
		flex: 1 1 14rem;
		overflow-wrap: anywhere;
	}
	small,
	.voided {
		color: var(--ink-soft);
	}
	.live {
		border-left: 3px solid var(--accent);
		padding-left: 1rem;
	}
	.late {
		border-left-color: currentColor;
	}
	[role='timer'] {
		font-size: 1.25rem;
		font-variant-numeric: tabular-nums;
	}
</style>
