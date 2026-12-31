<script lang="ts">
	import { useI18n } from '../i18n/index.ts';

	const { t } = useI18n();

	type ClockHandle = {
		readonly running: boolean;
		readonly remainingMs: number;
		readonly formatted: string;
		halt: () => void;
		allez: () => void;
		toggle: () => void;
		reset: (ms?: number) => void;
		set: (ms: number) => void;
		adjust: (deltaMs: number) => void;
	};

	let {
		clock,
		modeLabel = '',
		tone = 'normal',
		presets = [180_000, 60_000],
		prominent = false,
		startLabel,
		stopLabel,
		oninteract
	}: {
		clock: ClockHandle;
		modeLabel?: string;
		tone?: 'normal' | 'warn' | 'accent';
		presets?: number[];
		/** Enlarged Allez/Halt touch target for on-piste referee scoring. */
		prominent?: boolean;
		startLabel?: string;
		stopLabel?: string;
		oninteract?: () => void;
	} = $props();

	const resolvedStart = $derived(startLabel ?? t('allez_a1e624'));
	const resolvedStop = $derived(stopLabel ?? t('halt_0fd998'));

	let adjustOpen = $state(false);
	let minutesInput = $state('3');
	let secondsInput = $state('00');

	// FIE t.44.3: a time can be put back to the nearest hundredth of a second.
	function syncInputs() {
		const hundredths = Math.ceil(clock.remainingMs / 10);
		const seconds = (hundredths % 6000) / 100;
		minutesInput = String(Math.floor(hundredths / 6000));
		secondsInput = Number.isInteger(seconds)
			? String(seconds).padStart(2, '0')
			: seconds.toFixed(2).padStart(5, '0');
	}

	function toggleAdjust() {
		if (!adjustOpen) {
			clock.halt();
			syncInputs();
		}
		adjustOpen = !adjustOpen;
	}

	function handleToggleClock() {
		oninteract?.();
		if (adjustOpen) adjustOpen = false;
		clock.toggle();
	}

	function applyDelta(deltaMs: number) {
		clock.adjust(deltaMs);
		syncInputs();
	}

	function applyPreset(ms: number) {
		clock.set(ms);
		syncInputs();
	}

	function applyCustom(event: SubmitEvent) {
		event.preventDefault();
		const m = Math.max(0, Math.min(9, Math.floor(Number(minutesInput) || 0)));
		const s = Math.max(0, Math.min(59.99, Number(secondsInput) || 0));
		clock.set(m * 60_000 + Math.round(s * 100) * 10);
		adjustOpen = false;
	}

	const formatPreset = (ms: number) => {
		const sec = Math.round(ms / 1000);
		return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
	};
</script>

<div class="clock-shell">
	<div class="clock-row">
		<button
			type="button"
			class="clock-btn"
			class:prominent
			class:running={clock.running}
			class:warn={tone === 'warn' && !clock.running}
			class:accent={tone === 'accent' && !clock.running}
			aria-label={clock.running ? resolvedStop : resolvedStart}
			onclick={handleToggleClock}
		>
			<span class="clock-read">
				{#if modeLabel}<span class="mode-label">{modeLabel}</span>{/if}
				<output
					class="time"
					role="timer"
					aria-live="off"
					aria-label={t('time_left_fc891b')}
					class:up={!clock.remainingMs}
				>
					{clock.formatted}
				</output>
			</span>
			<span class="clock-pill" class:halt={clock.running} class:up={!clock.remainingMs}>
				{#if clock.running}
					{resolvedStop}
				{:else if clock.remainingMs}
					{resolvedStart}
				{:else}
					{t('time_33b934')}
				{/if}
			</span>
		</button>

		<button type="button" class="adjust-btn" aria-expanded={adjustOpen} onclick={toggleAdjust}>
			<span class="adjust-sym" aria-hidden="true">±</span>
			<span>{t('ref_clock_adjust')}</span>
		</button>
	</div>

	{#if adjustOpen}
		<div class="adjust-drawer">
			<div class="adjust-head">
				<strong>{t('ref_clock_adjust_title')}</strong>
				<button type="button" class="link-button" onclick={() => (adjustOpen = false)}>
					{t('ref_clock_done')}
				</button>
			</div>
			<div class="delta-grid">
				<button type="button" class="button quiet" onclick={() => applyDelta(-10_000)}>
					{t('ref_clock_delta_sec', { value1: '−10' })}
				</button>
				<button type="button" class="button quiet" onclick={() => applyDelta(-1_000)}>
					{t('ref_clock_delta_sec', { value1: '−1' })}
				</button>
				<button type="button" class="button quiet" onclick={() => applyDelta(1_000)}>
					{t('ref_clock_delta_sec', { value1: '+1' })}
				</button>
				<button type="button" class="button quiet" onclick={() => applyDelta(10_000)}>
					{t('ref_clock_delta_sec', { value1: '+10' })}
				</button>
			</div>
			<div class="preset-row">
				<div class="presets">
					{#each presets as ms (ms)}
						<button type="button" class="button quiet" onclick={() => applyPreset(ms)}>
							{formatPreset(ms)}
						</button>
					{/each}
				</div>
				<form class="custom-form" onsubmit={applyCustom}>
					<input
						type="number"
						min="0"
						max="9"
						inputmode="numeric"
						aria-label={t('ref_clock_minutes')}
						bind:value={minutesInput}
					/>
					<span aria-hidden="true">:</span>
					<input
						type="number"
						min="0"
						max="59.99"
						step="0.01"
						inputmode="decimal"
						aria-label={t('ref_clock_seconds')}
						bind:value={secondsInput}
					/>
					<button type="submit" class="button">{t('ref_clock_set')}</button>
				</form>
			</div>
		</div>
	{/if}
</div>

<style>
	.clock-shell {
		display: grid;
		gap: var(--space-1);
	}

	.clock-row {
		display: flex;
		align-items: stretch;
		gap: var(--space-1);
		min-width: 0;
	}

	.clock-btn {
		flex: 1 1 auto;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		min-height: 3.25rem;
		padding: 0.35rem 0.65rem;
		border: 2px solid var(--control-border);
		border-radius: var(--radius);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}

	.clock-btn.prominent {
		min-height: clamp(5rem, 15.5dvh, 7rem);
		padding: 0.55rem clamp(0.45rem, 2.5vw, 0.9rem);
		gap: clamp(0.35rem, 2.5vw, 1rem);
	}

	.clock-btn.running,
	.clock-btn.accent {
		border-color: var(--accent);
		background: var(--accent-soft);
	}

	.clock-btn.prominent.running {
		border-color: var(--bad-border);
		background: var(--bad-soft);
	}

	.clock-btn.warn {
		border-color: var(--warn-border);
		background: var(--warn-soft);
	}

	.clock-read {
		display: grid;
		min-width: 0;
	}

	.mode-label {
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		color: var(--ink-soft);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.time {
		min-width: 5ch;
		font-size: clamp(1.55rem, 5.5vw, 2.05rem);
		font-weight: 700;
		line-height: 1.05;
		font-variant-numeric: tabular-nums;
	}

	.clock-btn.prominent .time {
		min-width: 0;
		font-size: clamp(1.55rem, 6.8vw, 2.75rem);
	}

	.time.up {
		color: var(--bad);
	}

	.clock-pill {
		flex-shrink: 0;
		padding: 0.35rem 0.75rem;
		border-radius: var(--radius-sm);
		background: var(--accent);
		color: var(--card);
		font-size: var(--text-sm);
		font-weight: 700;
		white-space: nowrap;
	}

	.clock-btn.prominent .clock-pill {
		min-width: clamp(4rem, 20vw, 5.5rem);
		padding: 0.6rem clamp(0.55rem, 3vw, 1.25rem);
		font-size: clamp(0.95rem, 3.8vw, 1.3rem);
		text-align: center;
	}

	.clock-pill.halt {
		background: var(--bad-soft);
		color: var(--bad);
		border: 1px solid var(--bad-border);
	}

	.clock-btn.prominent .clock-pill.halt {
		background: var(--bad);
		color: var(--card);
		border-color: var(--bad);
	}

	.clock-pill.up {
		background: var(--surface);
		color: var(--bad);
		border: 1px solid var(--bad-border);
	}

	.adjust-btn {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		align-content: center;
		min-width: 3.6rem;
		padding: 0.35rem 0.55rem;
		border: 1px solid var(--control-border);
		border-radius: var(--radius);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		font-size: var(--text-xs);
		font-weight: 700;
		cursor: pointer;
	}

	.adjust-btn:hover {
		background: var(--hover);
	}

	.adjust-sym {
		font-size: 1rem;
		line-height: 1;
	}

	.adjust-drawer {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-2);
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: var(--paper);
	}

	.adjust-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		font-size: var(--text-sm);
	}

	.delta-grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: var(--space-1);
	}

	.delta-grid .button {
		min-height: 2.6rem;
		padding: 0.35rem 0.25rem;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}

	.preset-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.presets {
		display: flex;
		gap: var(--space-1);
	}

	.presets .button {
		min-height: 2.3rem;
		padding: 0.25rem 0.55rem;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}

	.custom-form {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		margin-left: auto;
	}

	.custom-form input {
		width: 3.1rem;
		min-height: 2.3rem;
		padding: 0.25rem 0.35rem;
		text-align: center;
		font-size: var(--text-sm);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.custom-form input:last-of-type {
		width: 4.2rem;
	}

	.custom-form .button {
		min-height: 2.3rem;
		padding: 0.25rem 0.65rem;
		font-size: var(--text-sm);
	}
</style>
