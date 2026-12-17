<script lang="ts">
	// Visual piste editor shared across NewVenue, Venue, and Competition: shows pistes as removable
	// chips with dedicated controls to add numbered ranges (e.g. 1 to 12) or named pistes (e.g. Finals).
	// Submits a compact `pistes` hidden field compatible with the existing API and offline store.
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import { MAX_PISTES, readPistes, writePistes } from '@fency/rules/pistes';

	let {
		initial = [],
		idPrefix = 'pistes',
		showLegend = true
	}: {
		initial?: string[];
		idPrefix?: string;
		showLegend?: boolean;
	} = $props();

	let edited = $state<string[]>();
	let rangeFrom = $state<string>();
	let rangeTo = $state<string>();
	let named = $state('');
	const pistes = $derived(edited ?? initial);
	const initialKey = $derived(initial.join('\n'));

	$effect(() => {
		void initialKey;
		edited = undefined;
		rangeFrom = undefined;
		rangeTo = undefined;
		named = '';
	});

	const nextStart = $derived.by(() => {
		let max = 0;
		for (const one of pistes) {
			if (/^\d+$/.test(one)) max = Math.max(max, Number(one));
		}
		return max >= 999 ? 1 : max + 1;
	});

	const shownFrom = $derived(rangeFrom ?? String(nextStart));
	const shownTo = $derived(rangeTo ?? String(nextStart === 1 ? 12 : Math.min(999, nextStart + 7)));

	const merge = (extra: string[]) => readPistes([...pistes, ...extra].join(', '));

	// Untouched numbers are suggestions. Once edited, Save includes the pending range just like a typed name.
	const pending = $derived(Boolean(rangeFrom || rangeTo));
	const from = $derived(Number(shownFrom));
	const to = $derived(Number(shownTo));
	const valid = $derived(
		Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from && to <= 999
	);
	const range = $derived(
		valid && to - from < MAX_PISTES
			? Array.from({ length: to - from + 1 }, (_, i) => String(from + i))
			: []
	);
	const names = $derived(readPistes(named));
	const combined = $derived([...pistes, ...(pending ? range : []), ...names]);
	const exceedsLimit = (items: string[]) =>
		new Set(items.map((p) => p.toLowerCase())).size > MAX_PISTES;
	const tooMany = $derived(exceedsLimit(combined));
	const problem = $derived(
		(pending && (!valid || !range.length)) || tooMany
			? t('pistes_invalid_range', { value1: MAX_PISTES })
			: ''
	);
	let end: HTMLInputElement;
	$effect(() => {
		end.setCustomValidity(problem);
	});
	function addRange() {
		if (!valid || !range.length || exceedsLimit([...pistes, ...range, ...names])) {
			end.setCustomValidity(t('pistes_invalid_range', { value1: MAX_PISTES }));
			end.reportValidity();
			end.setCustomValidity(problem);
			return;
		}
		edited = merge(range);
		rangeFrom = undefined;
		rangeTo = undefined;
	}

	function addNamed() {
		if (!names.length || tooMany) return;
		edited = merge(names);
		named = '';
	}

	function removeOne(name: string) {
		edited = pistes.filter((one) => one !== name);
	}

	function clearAll() {
		edited = [];
		rangeFrom = undefined;
		rangeTo = undefined;
		named = '';
	}

	function onKey(action: () => void) {
		return (event: KeyboardEvent) => {
			if (event.key !== 'Enter') return;
			event.preventDefault();
			action();
		};
	}

	const submitted = $derived(readPistes(combined.join(', ')));
</script>

<fieldset class="pistes-editor" aria-label={showLegend ? undefined : t('pistes_label')}>
	{#if showLegend}<legend>{t('pistes_label')}</legend>{/if}
	<input type="hidden" name="pistes" value={writePistes(submitted)} />

	{#if pistes.length}
		<div class="chips-head">
			<span class="hint">{t('venue_pistes_count_plural', { count: pistes.length })}</span>
			<button type="button" class="link-button danger" onclick={clearAll}>
				{t('pistes_clear_all')}
			</button>
		</div>
		<ul class="chips" aria-label={t('pistes_label')}>
			{#each pistes as piste (piste)}
				<li>
					<span>{piste}</span>
					<button
						type="button"
						class="chip-remove"
						aria-label={t('pistes_remove_one', { value1: piste })}
						onclick={() => removeOne(piste)}
					>
						×
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="hint empty">{t('pistes_empty')}</p>
	{/if}

	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	<div class="adders aligned-fields">
		<div class="adder">
			<label for="{idPrefix}-from">{t('pistes_add_numbered')}</label>
			<div class="range-row">
				<input
					id="{idPrefix}-from"
					type="number"
					min="1"
					max="999"
					aria-label={t('pistes_range_from')}
					value={shownFrom}
					oninput={(event) => (rangeFrom = event.currentTarget.value)}
					onkeydown={onKey(addRange)}
				/>
				<span class="sep">{t('pistes_range_sep')}</span>
				<input
					id="{idPrefix}-to"
					bind:this={end}
					type="number"
					min="1"
					max="999"
					aria-label={t('pistes_range_to')}
					value={shownTo}
					oninput={(event) => (rangeTo = event.currentTarget.value)}
					onkeydown={onKey(addRange)}
				/>
				<button
					type="button"
					class="button quiet field-action"
					aria-label={t('pistes_add_numbered')}
					onclick={addRange}
				>
					{t('pistes_add_button')}
				</button>
			</div>
		</div>

		<div class="adder">
			<label for="{idPrefix}-named">{t('pistes_add_named')}</label>
			<div class="named-row">
				<input
					id="{idPrefix}-named"
					type="text"
					maxlength="200"
					placeholder={t('pistes_named_placeholder')}
					bind:value={named}
					onkeydown={onKey(addNamed)}
				/>
				<button
					type="button"
					class="button quiet field-action"
					aria-label={t('pistes_add_named')}
					onclick={addNamed}
				>
					{t('pistes_add_button')}
				</button>
			</div>
		</div>
	</div>
</fieldset>

<style>
	.pistes-editor {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}
	legend {
		padding: 0;
		margin-bottom: var(--space-1);
		font-weight: 700;
	}
	.empty {
		margin: 0;
	}
	.chips-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin: 0;
		padding: 0.5rem;
		list-style: none;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--surface);
	}
	.chips li {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.15rem 0.3rem 0.15rem 0.55rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius-xs);
		background: var(--card);
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.chip-remove {
		display: inline-grid;
		place-items: center;
		width: 1.35rem;
		height: 1.35rem;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--ink-soft);
		font: inherit;
		font-size: 0.95rem;
		line-height: 1;
		cursor: pointer;
	}
	.chip-remove:hover {
		background: var(--bad-soft);
		color: var(--bad);
	}
	.adders {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-2) var(--space-3);
	}
	.adder {
		display: grid;
		gap: 0.3rem;
		min-width: 0;
	}
	.adder:last-child {
		flex: 1 1 14rem;
	}
	.adder label {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--ink-soft);
	}
	.range-row,
	.named-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}
	.range-row input {
		width: 4.2rem;
		text-align: center;
	}
	.named-row input {
		flex: 1 1 9rem;
		min-width: 0;
	}
	.sep {
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
</style>
