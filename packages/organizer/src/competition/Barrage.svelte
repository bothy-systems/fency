<script lang="ts">
	// FIE o.86.2 (August 2026, p.28) settles a preliminary tableau exemption.
	// Unlike a local exact cut, this never eliminates the other tied fencers.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { BarrageBout, BarrageState } from '@fency/rules/competition';

	let {
		barrage,
		target: poolTarget = 5,
		team = false,
		onscore
	}: {
		barrage: BarrageState;
		target?: number;
		team?: boolean;
		onscore: (
			draws: string,
			bout: Pick<BarrageBout, 'key' | 'right' | 'left'>,
			hits: [number, number] | null,
			winner?: 'right' | 'left'
		) => unknown;
	} = $props();

	const target = $derived(barrage.exemption ? 5 : poolTarget);
	let drafts = $state<Record<string, [string, string]>>({});

	function draftFor(bout: BarrageBout): [string, string] {
		return (
			drafts[bout.key] ??
			(bout.result ? [String(bout.result.hits[0]), String(bout.result.hits[1])] : ['', ''])
		);
	}

	function parseHit(text: string): number | null {
		const trimmed = text.trim();
		if (!trimmed) return null;
		const n = Number(trimmed);
		return Number.isInteger(n) && n >= 0 && n <= target ? n : null;
	}

	function onInput(bout: BarrageBout, side: 0 | 1, value: string) {
		const cur = draftFor(bout);
		const next: [string, string] = side === 0 ? [value, cur[1]] : [cur[0], value];
		drafts = { ...drafts, [bout.key]: next };
		const r = parseHit(next[0]);
		const l = parseHit(next[1]);
		// An incomplete edit or a tie awaiting priority must revoke the old winner.
		if (r === null || l === null || r === l) {
			if (bout.result) void onscore(barrage.draw, bout, null);
			return;
		}
		void onscore(barrage.draw, bout, [r, l], r > l ? 'right' : 'left');
	}

	function pickPriority(bout: BarrageBout, winner: 'right' | 'left') {
		const cur = draftFor(bout);
		const r = parseHit(cur[0]);
		const l = parseHit(cur[1]);
		if (r === null || l === null || r !== l || r >= target) return;
		void onscore(barrage.draw, bout, [r, l], winner);
	}
</script>

<section
	class="barrage panel"
	id="barrage-{barrage.draw}"
	aria-labelledby="barrage-heading-{barrage.draw}"
>
	<h3 id="barrage-heading-{barrage.draw}">
		{barrage.exemption ? t('barrage_bye_heading') : t('barrage_heading')}
	</h3>
	<p class="hint">
		{barrage.exemption
			? t(team ? 'team_barrage_bye_intro' : 'barrage_bye_intro', { value1: barrage.spots })
			: barrage.spots === 1
				? t(team ? 'team_barrage_intro_one' : 'barrage_intro_one', {
						value1: barrage.fencers.length,
						value2: barrage.place
					})
				: t(team ? 'team_barrage_intro' : 'barrage_intro', {
						value1: barrage.fencers.length,
						value2: barrage.place,
						value3: barrage.spots
					})}
	</p>
	<div class="bouts">
		{#each barrage.bouts as bout (bout.key)}
			{@const val = draftFor(bout)}
			{@const r = parseHit(val[0])}
			{@const l = parseHit(val[1])}
			{@const tied = r !== null && l !== null && r === l}
			<div dir="ltr" class="bout-row" data-missing={!bout.result ? '' : undefined}>
				<span class="name right" class:won={bout.result?.winner === 'right'}>{bout.right.name}</span
				>
				<input
					type="number"
					min="0"
					max={target}
					aria-label={bout.right.name}
					value={val[0]}
					oninput={(e) => onInput(bout, 0, e.currentTarget.value)}
				/>
				<span class="sep">:</span>
				<input
					type="number"
					min="0"
					max={target}
					aria-label={bout.left.name}
					value={val[1]}
					oninput={(e) => onInput(bout, 1, e.currentTarget.value)}
				/>
				<span class="name" class:won={bout.result?.winner === 'left'}>{bout.left.name}</span>
				{#if tied && r === target}
					<span class="error" role="alert">{t('barrage_invalid_tie', { value1: target })}</span>
				{:else if tied}
					<span
						class="priority"
						tabindex="-1"
						role="group"
						aria-label={t('sparring_priority_winner')}
					>
						<button
							type="button"
							class="button quiet"
							aria-pressed={bout.result?.winner === 'right'}
							onclick={() => pickPriority(bout, 'right')}
						>
							{bout.right.name}
						</button>
						<button
							type="button"
							class="button quiet"
							aria-pressed={bout.result?.winner === 'left'}
							onclick={() => pickPriority(bout, 'left')}
						>
							{bout.left.name}
						</button>
					</span>
				{/if}
			</div>
		{/each}
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide tables horizontally.) -->
	<div class="scroll" role="region" aria-labelledby="barrage-heading-{barrage.draw}" tabindex="0">
		<table class="browse-table">
			<thead>
				<tr>
					<th scope="col" class="n">{t('place_e9463d')}</th>
					<th scope="col">{t('name_dcd1d5')}</th>
					<th scope="col" class="n">{barrage.exemption ? t('v_de5a6f') : t('vm_ccceec')}</th>
					<th scope="col" class="n">{t('ind_d7cf43')}</th>
					<th scope="col" class="n">{t('hs_6e314c')}</th>
				</tr>
			</thead>
			<tbody>
				{#each barrage.ranking as line (line.id)}
					<tr>
						<td class="n">{line.place}</td>
						<th scope="row">{line.fencer.name}</th>
						<td class="n"
							>{line.victories}{#if !barrage.exemption}/{line.bouts}{/if}</td
						>
						<td class="n">{line.indicator > 0 ? '+' : ''}{line.indicator}</td>
						<td class="n">{line.scored}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if barrage.complete}
		<p class="hint status" role="status">
			{barrage.exemption
				? t('barrage_bye_resolved', {
						value1: barrage.ranking
							.slice(0, barrage.spots)
							.map((line) => line.fencer.name)
							.join(', ')
					})
				: t('barrage_resolved')}
		</p>
	{:else if barrage.stillTied}
		<p class="error status" role="alert">
			{barrage.exemption ? t('barrage_bye_tied') : t('barrage_still_tied')}
		</p>
	{/if}
</section>

<style>
	.barrage {
		margin-top: var(--space-3);
		border-inline-start: 4px solid var(--sun-border);
	}
	h3 {
		margin: 0 0 0.25rem;
	}
	.bouts {
		display: grid;
		gap: var(--space-1);
		margin: var(--space-2) 0;
	}
	.bout-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}
	.name {
		min-width: 0;
		flex: 0 1 auto;
		overflow-wrap: anywhere;
	}
	.name.right {
		text-align: end;
	}
	.name.won {
		font-weight: 700;
	}
	input[type='number'] {
		width: 3.5rem;
		text-align: center;
	}
	.priority {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}
	.priority button[aria-pressed='true'] {
		background: var(--ink);
		color: var(--card);
		border-color: var(--ink);
	}
	.status {
		margin: var(--space-2) 0 0;
	}
</style>
