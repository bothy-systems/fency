<script lang="ts">
	// Open sparring workspace: quick bout entry (with rematches, 5/15/custom touch targets, and
	// priority tie-breaks), live standings, and a reverse-chronological bout log.
	import { ConfirmChange, SegmentedTabs } from '@fency/design/ui';
	import { tick } from 'svelte';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { Fencer } from '@fency/rules/competition';
	import type { SparringBout, SparringBoutRecord, SparringStandings } from '@fency/rules/sparring';

	let {
		entered,
		present,
		bouts,
		standings,
		onrecord,
		onremove
	}: {
		entered: Fencer[];
		present: Fencer[];
		bouts: SparringBout[];
		standings: SparringStandings;
		onrecord: (record: SparringBoutRecord) => unknown;
		onremove: (boutId: string) => unknown;
	} = $props();

	// Use checked-in fencers when at least two are present; otherwise allow everyone on the roster.
	const pool = $derived(present.length >= 2 ? present : entered);
	const eligibleIds = $derived(new Set(pool.map((f) => f.id)));
	const orderedPool = $derived(pool.toSorted((a, b) => a.name.localeCompare(b.name)));

	let fencerA = $state('');
	let fencerB = $state('');
	let hitsA = $state<number>();
	let hitsB = $state<number>();
	let targetMode = $state<'5' | '15' | 'custom'>('5');
	let customTarget = $state<number | undefined>(10);
	let sessionLabel = $state('');
	let priorityWinner = $state<0 | 1>();
	let problem = $state('');
	let firstScore = $state<HTMLInputElement>();
	let confirmChange: ConfirmChange;
	const targets = $derived([
		{ value: '5', label: '5' },
		{ value: '15', label: '15' },
		{ value: 'custom', label: t('sparring_target_custom') }
	] as const);
	const tied = $derived(hitsA !== undefined && hitsA === hitsB);
	function clearResult() {
		hitsA = undefined;
		hitsB = undefined;
		priorityWinner = undefined;
		problem = '';
	}
	function eligible(bout: SparringBout) {
		return eligibleIds.has(bout.a.id) && eligibleIds.has(bout.b.id);
	}
	async function rematch(bout: SparringBout) {
		if (
			(hitsA !== undefined || hitsB !== undefined) &&
			!(await confirmChange.ask(t('sparring_reset'), [bout.a.name + ' · ' + bout.b.name]))
		)
			return;
		if (!eligible(bout)) return;
		clearResult();
		fencerA = bout.a.id;
		fencerB = bout.b.id;
		if (bout.target) {
			targetMode = bout.target === 5 ? '5' : bout.target === 15 ? '15' : 'custom';
			if (targetMode === 'custom') customTarget = bout.target;
		}
		await tick();
		firstScore?.focus({ preventScroll: true });
		firstScore?.scrollIntoView({ block: 'nearest' });
	}
	const fencerAObj = $derived(orderedPool.find((f) => f.id === fencerA));
	const fencerBObj = $derived(orderedPool.find((f) => f.id === fencerB));

	function swap() {
		[fencerA, fencerB] = [fencerB, fencerA];
		[hitsA, hitsB] = [hitsB, hitsA];
		if (priorityWinner !== undefined) priorityWinner = priorityWinner === 0 ? 1 : 0;
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		problem = '';
		if (!fencerAObj || !fencerBObj || fencerA === fencerB) {
			problem = t('sparring_same_fencer');
			return;
		}
		if (hitsA === undefined || hitsB === undefined) return;
		const winner = hitsA > hitsB ? 0 : hitsB > hitsA ? 1 : priorityWinner;
		if (winner === undefined) return;
		const targetValue = targetMode === 'custom' ? customTarget : Number(targetMode);
		const round = sessionLabel.trim();
		const record: SparringBoutRecord = {
			a: fencerA,
			b: fencerB,
			hits: [hitsA, hitsB],
			winner,
			at: new Date().toISOString(),
			...(targetValue !== undefined && { target: targetValue }),
			...(round ? { round } : {})
		};
		void onrecord(record);
		clearResult();
		firstScore?.focus();
	}

	const formatRatio = (ratio: number) => ratio.toFixed(2);
	const formatInd = (ind: number) => (ind > 0 ? `+${ind}` : String(ind));
	const formatTime = (iso: string) => {
		const date = new Date(iso);
		return Number.isNaN(date.getTime())
			? ''
			: date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	};
</script>

<ConfirmChange
	bind:this={confirmChange}
	cancel={t('warn_edit_cancel')}
	confirm={t('sparring_again')}
/>
<h2 id="sparring" class="ranked">{t('sparring_heading')}</h2>

{#if orderedPool.length < 2}
	<div class="panel">
		<p>{t('sparring_need_fencers')}</p>
	</div>
{:else}
	<div class="panel">
		<form class="entry" onsubmit={submit}>
			<div dir="ltr" class="matchup">
				<div class="field who who-a">
					<label for="sparring-a">{t('sparring_fencer_a')}</label>
					<select
						id="sparring-a"
						name="fencerA"
						required
						onchange={clearResult}
						bind:value={fencerA}
					>
						<option value=""></option>
						{#each orderedPool as fencer (fencer.id)}
							<option value={fencer.id}>{fencer.name}</option>
						{/each}
					</select>
				</div>
				<div class="field score score-a">
					<label for="sparring-hits-a"
						>{t('sparring_hits')}<span class="sr-only">
							({fencerAObj?.name ?? t('sparring_fencer_a')})</span
						></label
					>
					<input
						id="sparring-hits-a"
						bind:this={firstScore}
						name="hitsA"
						type="number"
						inputmode="numeric"
						min="0"
						max="99"
						required
						oninput={() => (priorityWinner = undefined)}
						bind:value={hitsA}
					/>
				</div>
				<button
					type="button"
					class="button quiet swap"
					aria-label={t('sparring_swap')}
					onclick={swap}>⇄</button
				>
				<div class="field score score-b">
					<label for="sparring-hits-b"
						>{t('sparring_hits')}<span class="sr-only">
							({fencerBObj?.name ?? t('sparring_fencer_b')})</span
						></label
					>
					<input
						id="sparring-hits-b"
						name="hitsB"
						type="number"
						inputmode="numeric"
						min="0"
						max="99"
						required
						oninput={() => (priorityWinner = undefined)}
						bind:value={hitsB}
					/>
				</div>
				<div class="field who who-b">
					<label for="sparring-b">{t('sparring_fencer_b')}</label>
					<select
						id="sparring-b"
						name="fencerB"
						required
						onchange={clearResult}
						bind:value={fencerB}
					>
						<option value=""></option>
						{#each orderedPool as fencer (fencer.id)}
							<option value={fencer.id}>{fencer.name}</option>
						{/each}
					</select>
				</div>
			</div>

			{#if tied && fencerAObj && fencerBObj}
				<fieldset class="priority">
					<legend>{t('sparring_priority_winner')}</legend>
					<label>
						<input type="radio" required name="priority" value={0} bind:group={priorityWinner} />
						{fencerAObj.name}
					</label>
					<label>
						<input type="radio" required name="priority" value={1} bind:group={priorityWinner} />
						{fencerBObj.name}
					</label>
				</fieldset>
			{/if}

			<div class="meta">
				<div class="field target-field">
					<span class="field-label">{t('sparring_target')}</span>
					<div class="targets">
						<SegmentedTabs items={targets} bind:value={targetMode} label={t('sparring_target')} />
						{#if targetMode === 'custom'}
							<input
								class="custom-target"
								required
								type="number"
								inputmode="numeric"
								min="1"
								max="99"
								aria-label={t('sparring_target')}
								bind:value={customTarget}
							/>
						{/if}
					</div>
				</div>
				<div class="field session">
					<label for="sparring-round">{t('sparring_session_label')}</label>
					<input
						id="sparring-round"
						name="round"
						maxlength="40"
						placeholder={t('sparring_session_placeholder')}
						bind:value={sessionLabel}
					/>
				</div>
				<button class="button record" type="submit">{t('sparring_record')}</button>
			</div>

			{#if problem}
				<p class="error" role="alert">{problem}</p>
			{/if}
		</form>
	</div>

	<div class="layout">
		<div class="panel">
			<h3>{t('sparring_standings')}</h3>
			{#if standings.rows.length}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide tables horizontally.) -->
				<div class="scroll" role="region" aria-label={t('sparring_standings')} tabindex="0">
					<table class="standings">
						<thead>
							<tr>
								<th scope="col" class="n"><span class="sr-only">{t('place_e9463d')}</span>#</th>
								<th scope="col">{t('fencer_464e1e')}</th>
								<th scope="col" class="n">{t('sparring_bouts_col')}</th>
								<th scope="col" class="n">{t('sparring_wins_col')}</th>
								<th scope="col" class="n">{t('sparring_losses_col')}</th>
								<th scope="col" class="n">{t('sparring_ratio_col')}</th>
								<th scope="col" class="n">{t('sparring_ind_col')}</th>
								<th scope="col" class="n">{t('sparring_hs_col')}</th>
								<th scope="col" class="n">{t('sparring_hr_col')}</th>
							</tr>
						</thead>
						<tbody>
							{#each standings.rows as row (row.fencer.id)}
								<tr>
									<td class="n">{row.place}</td>
									<th scope="row">
										<strong>{row.fencer.name}</strong>
										{#if row.fencer.club}<small>{row.fencer.club}</small>{/if}
									</th>
									<td class="n">{row.bouts}</td>
									<td class="n">{row.victories}</td>
									<td class="n">{row.losses}</td>
									<td class="n">{formatRatio(row.ratio)}</td>
									<td class="n">{formatInd(row.indicator)}</td>
									<td class="n">{row.scored}</td>
									<td class="n">{row.received}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{:else}
				<p class="empty">{t('sparring_no_bouts')}</p>
			{/if}
		</div>

		<div class="panel">
			<h3>{t('sparring_recent_bouts')} ({bouts.length})</h3>
			{#if bouts.length}
				<ul class="bout-log">
					{#each bouts as bout (bout.id)}
						<li>
							<div class="bout-line">
								<span class="names">
									<span class:won={bout.winner === 0}>{bout.a.name}</span>
									<strong class="hits">{bout.hits[0]}</strong>
									<span class:won={bout.winner === 1}>{bout.b.name}</span><strong class="hits"
										>{bout.hits[1]}</strong
									>
								</span>
								<small>
									{[bout.round, bout.piste, formatTime(bout.at)].filter(Boolean).join(' · ')}
								</small>
							</div>
							<div class="bout-actions">
								{#if eligible(bout)}
									<button type="button" class="link-button" onclick={() => rematch(bout)}
										>{t('sparring_again')}<span class="sr-only">
											· {bout.a.name} · {bout.b.name}</span
										></button
									>
								{/if}
								<button type="button" class="link-button remove" onclick={() => onremove(bout.id)}
									>{t('sparring_remove')}<span class="sr-only">
										· {bout.a.name} · {bout.b.name}</span
									></button
								>
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="empty">{t('sparring_no_bouts')}</p>
			{/if}
		</div>
	</div>
{/if}

<style>
	.entry {
		--entry-height: max(var(--target), 2.75rem);
		display: grid;
		gap: var(--space-3);
	}
	.matchup {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 5rem auto 5rem minmax(0, 1fr);
		grid-template-areas: 'a sa swap sb b';
		gap: var(--space-2);
		align-items: end;
	}
	.who-a {
		grid-area: a;
	}
	.score-a {
		grid-area: sa;
	}
	.swap {
		grid-area: swap;
		min-width: 2.5rem;
		padding-inline: var(--space-2);
	}
	.score-b {
		grid-area: sb;
	}
	.who-b {
		grid-area: b;
	}
	.field {
		margin: 0;
		min-width: 0;
	}
	.field-label {
		display: block;
		font-weight: 600;
		margin-bottom: 0;
	}
	.score input {
		text-align: center;
		font-variant-numeric: tabular-nums;
		font-weight: 700;
	}
	.priority {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		padding: var(--space-2) var(--space-3);
		margin: 0;
	}
	.priority legend {
		font-size: var(--text-sm);
		font-weight: 600;
		text-align: end;
	}
	.priority label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		cursor: pointer;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: end;
	}
	.targets,
	.bout-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		align-items: center;
	}
	.bout-actions {
		flex-direction: column;
		align-items: end;
		justify-content: center;
	}
	.bout-actions .remove {
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	.bout-actions button {
		white-space: nowrap;
	}
	.custom-target {
		width: 4.5rem;
		text-align: center;
	}
	.session {
		flex: 1 1 12rem;
		min-width: 0;
	}
	.targets :global(.fency-segmented) {
		min-height: var(--entry-height);
		align-items: stretch;
	}
	.entry input:not([type='radio']),
	.entry select {
		min-height: var(--entry-height);
	}
	.swap,
	.record {
		min-height: calc(var(--entry-height) - 2px);
		margin-bottom: 2px;
		align-self: end;
	}
	.record {
		margin-inline-start: auto;
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
		gap: var(--space-3);
		margin-top: var(--space-3);
		align-items: start;
	}
	.layout > .panel {
		min-width: 0;
	}
	.standings {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}
	.standings th,
	.standings td {
		padding: var(--space-1);
		border-bottom: 1px solid var(--rule);
		text-align: start;
	}
	.standings .n {
		text-align: end;
	}
	.standings th small {
		display: block;
		color: var(--ink-soft);
		font-size: var(--text-xs);
		font-weight: 400;
	}
	.bout-log {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: var(--space-2);
	}
	.bout-log li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-2);
		padding-bottom: var(--space-2);
		border-bottom: 1px solid var(--rule);
	}
	.bout-line {
		overflow-wrap: anywhere;
		min-width: 0;
	}
	.bout-line small {
		display: block;
		color: var(--ink-soft);
		font-size: var(--text-xs);
	}
	.names {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 3ch;
		align-items: baseline;
		gap: 0.125rem var(--space-1);
	}
	.bout-line small {
		margin-block-start: var(--space-0);
	}
	.won {
		font-weight: 700;
	}
	.hits {
		font-variant-numeric: tabular-nums;
		text-align: end;
	}
	.empty {
		color: var(--ink-soft);
		margin: 0;
	}
	@media (max-width: 56rem) {
		.matchup {
			grid-template-columns: minmax(0, 1fr) 4.5rem;
			grid-template-areas:
				'a sa'
				'swap swap'
				'b sb';
		}
		.swap {
			justify-self: start;
		}
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
