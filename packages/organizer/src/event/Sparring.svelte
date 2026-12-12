<script lang="ts">
	// Open sparring workspace: quick bout entry (with rematches, 5/15/custom touch targets, and
	// priority tie-breaks), live standings, and a reverse-chronological bout log.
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
	const orderedPool = $derived(pool.toSorted((a, b) => a.name.localeCompare(b.name)));

	let fencerA = $state('');
	let fencerB = $state('');
	let hitsA = $state('');
	let hitsB = $state('');
	let targetMode = $state<'5' | '15' | 'custom'>('5');
	let customTarget = $state('10');
	let sessionLabel = $state('');
	let priorityWinner = $state<0 | 1>();
	let problem = $state('');

	const parsedA = $derived(hitsA === '' ? null : Number(hitsA));
	const parsedB = $derived(hitsB === '' ? null : Number(hitsB));
	const validHits = $derived(
		parsedA !== null &&
			parsedB !== null &&
			Number.isInteger(parsedA) &&
			Number.isInteger(parsedB) &&
			parsedA >= 0 &&
			parsedB >= 0
	);
	const tied = $derived(validHits && parsedA === parsedB);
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
		if (!fencerA || !fencerB || fencerA === fencerB) {
			problem = t('sparring_same_fencer');
			return;
		}
		if (!validHits || parsedA === null || parsedB === null) return;
		const winner = parsedA > parsedB ? 0 : parsedB > parsedA ? 1 : priorityWinner;
		if (winner === undefined) return;
		const targetValue =
			targetMode === '5'
				? 5
				: targetMode === '15'
					? 15
					: Number.isInteger(Number(customTarget)) && Number(customTarget) > 0
						? Number(customTarget)
						: undefined;
		const round = sessionLabel.trim();
		const record: SparringBoutRecord = {
			a: fencerA,
			b: fencerB,
			hits: [parsedA, parsedB],
			winner,
			at: new Date().toISOString(),
			...(targetValue !== undefined && { target: targetValue }),
			...(round ? { round } : {})
		};
		void onrecord(record);
		hitsA = '';
		hitsB = '';
		priorityWinner = undefined;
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

<h2 id="sparring" class="ranked">{t('sparring_heading')}</h2>

{#if orderedPool.length < 2}
	<div class="panel">
		<p>{t('sparring_need_fencers')}</p>
	</div>
{:else}
	<div class="panel">
		<form class="entry" onsubmit={submit}>
			<div class="matchup">
				<div class="field who who-a">
					<label for="sparring-a">{t('sparring_fencer_a')}</label>
					<select
						id="sparring-a"
						name="fencerA"
						required
						onchange={() => (priorityWinner = undefined)}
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
						name="hitsA"
						type="number"
						inputmode="numeric"
						min="0"
						max="99"
						required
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
						bind:value={hitsB}
					/>
				</div>
				<div class="field who who-b">
					<label for="sparring-b">{t('sparring_fencer_b')}</label>
					<select
						id="sparring-b"
						name="fencerB"
						required
						onchange={() => (priorityWinner = undefined)}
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
					<div class="pills" role="group" aria-label={t('sparring_target')}>
						<button
							type="button"
							class="pill"
							class:on={targetMode === '5'}
							aria-pressed={targetMode === '5'}
							onclick={() => (targetMode = '5')}>5</button
						>
						<button
							type="button"
							class="pill"
							class:on={targetMode === '15'}
							aria-pressed={targetMode === '15'}
							onclick={() => (targetMode = '15')}>15</button
						>
						<button
							type="button"
							class="pill"
							class:on={targetMode === 'custom'}
							aria-pressed={targetMode === 'custom'}
							onclick={() => (targetMode = 'custom')}>{t('sparring_target_custom')}</button
						>
						{#if targetMode === 'custom'}
							<input
								class="custom-target"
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
									<strong class="hits">{bout.hits[0]} - {bout.hits[1]}</strong>
									<span class:won={bout.winner === 1}>{bout.b.name}</span>
								</span>
								<small>
									{[bout.round, bout.piste, formatTime(bout.at)].filter(Boolean).join(' · ')}
								</small>
							</div>
							<button type="button" class="link-button" onclick={() => onremove(bout.id)}
								>{t('sparring_remove')}</button
							>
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
		margin-bottom: var(--space-0);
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
		border-radius: var(--radius-sm);
		padding: var(--space-2) var(--space-3);
		margin: 0;
	}
	.priority legend {
		font-size: var(--text-sm);
		font-weight: 600;
		padding-inline: var(--space-1);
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
	.pills {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		align-items: center;
	}
	.pill {
		min-height: var(--target);
		padding: 0 0.75rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-sm);
		background: var(--paper);
		color: var(--ink-soft);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}
	.pill.on {
		border-color: var(--accent);
		background: var(--accent-soft);
		color: var(--accent);
	}
	.custom-target {
		width: 4.5rem;
		text-align: center;
	}
	.session {
		flex: 1 1 12rem;
		min-width: 0;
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
		padding: var(--space-1) var(--space-2);
		border-bottom: 1px solid var(--rule);
		text-align: left;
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
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2);
		padding-bottom: var(--space-2);
		border-bottom: 1px solid var(--rule);
	}
	.bout-line {
		min-width: 0;
	}
	.bout-line small {
		display: block;
		color: var(--ink-soft);
		font-size: var(--text-xs);
	}
	.names {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		align-items: baseline;
	}
	.won {
		font-weight: 700;
	}
	.hits {
		font-variant-numeric: tabular-nums;
		padding-inline: var(--space-1);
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
