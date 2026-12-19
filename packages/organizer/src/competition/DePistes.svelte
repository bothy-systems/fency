<script lang="ts">
	// DE section-to-piste/referee bulk assignment + live work-stealing auto-assign with FIE rest
	// guard, event referee rotation, and automatic mid-quarter club-conflict swapping.
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import type { DrawnTableau } from '@fency/rules/competition';
	import type { CompetitionFormat } from '@fency/rules/events';
	import type { State } from '@fency/rules/kept';
	import { deSectionCount, deSectionLabel } from './bouts.ts';
	import { createDePistesController } from './de-pistes.svelte.ts';
	import { crewReview } from '@fency/rules/referee-draw';
	import DeAutoBar from './DeAutoBar.svelte';
	import RefereeField from './RefereeField.svelte';
	import DeRefPicker from './DeRefPicker.svelte';
	import DeSchedule, { type EventRef } from './DeSchedule.svelte';

	let {
		log,
		event,
		table,
		venuePistes = [],
		workingRefs = [],
		weapon,
		format,
		eventDate,
		videoFrom,
		open = false,
		onopen,
		onclose,
		onwrites
	}: {
		log: State;
		event: string;
		table: DrawnTableau;
		venuePistes?: string[];
		workingRefs?: EventRef[];
		weapon?: 'foil' | 'epee' | 'sabre';
		format?: CompetitionFormat | null;
		eventDate?: string;
		videoFrom?: number;
		open?: boolean;
		onopen: () => void;
		onclose: () => void;
		onwrites: (writes: [string, unknown][], silent?: boolean) => unknown;
	} = $props();

	let pisteField = $state<HTMLInputElement>();
	const review = $derived(open ? crewReview(table, workingRefs, videoFrom) : []);
	const ctrl = createDePistesController({
		log: () => log,
		event: () => event,
		table: () => table,
		venuePistes: () => venuePistes,
		workingRefs: () => workingRefs,
		t,
		onclose: () => onclose(),
		onwrites: (writes, silent) => onwrites(writes, silent)
	});
	export function resting() {
		return ctrl.liveResult.resting;
	}
</script>

{#if ctrl.saved?.active}
	<DeAutoBar
		saved={{
			...ctrl.saved,
			restMinutes: Math.max(table.minimumRest ?? 0, ctrl.saved.restMinutes ?? 10)
		}}
		{open}
		activeRefCount={ctrl.activeRefCount}
		resting={ctrl.liveResult.resting}
		conflicts={ctrl.liveResult.conflicts}
		{onopen}
		{onclose}
		onstop={ctrl.stopAutopilot}
		oncallnow={table.minimumRest ? undefined : ctrl.callNow}
	/>
{/if}

{#if open}
	<section class="work-section pods-panel" aria-labelledby="de-pods-heading-{table.id}">
		<header class="pods-head">
			<h3 id="de-pods-heading-{table.id}">
				{workingRefs.length ? t('de_pods_heading_refs') : t('de_pods_heading')}
			</h3>
			<button type="button" class="link-button" onclick={onclose}>{t('de_pods_close')}</button>
		</header>

		<div class="field pistes-row">
			<label for="de-pods-pistes-{table.id}">{t('de_pods_pistes_label')}</label>
			<div class="inline aligned-fields">
				<input
					id="de-pods-pistes-{table.id}"
					value={ctrl.pistesText}
					bind:this={pisteField}
					oninput={(e) => (ctrl.pistesDraft = e.currentTarget.value)}
				/>
				{#if ctrl.options.length}
					<button
						type="button"
						class="button quiet field-action"
						disabled={!ctrl.parsedPistes.length}
						onclick={ctrl.fillPodsFromPistes}
					>
						{t('de_pods_fill')}
					</button>
				{/if}
			</div>
		</div>

		{#if workingRefs.length}
			<DeRefPicker
				{workingRefs}
				selectedIds={ctrl.selectedRefSet}
				canFill={ctrl.options.length > 0}
				ontoggle={ctrl.toggleRef}
				onfill={ctrl.fillRefsFromPool}
			/>
		{/if}

		{#if ctrl.options.length && ctrl.selectedOption}
			<div class="field">
				<span class="label-text">{t('de_pods_depth_label')}</span>
				<div class="depth-pills" role="group" aria-label={t('de_pods_depth_label')}>
					{#each ctrl.options as opt (opt.through)}
						<button
							type="button"
							class="depth-pill"
							aria-pressed={ctrl.selectedOption.through === opt.through}
							onclick={() => ctrl.selectDepth(opt.through)}
						>
							<strong>{say(opt.throughName)}</strong>
							<span>{deSectionCount(t, opt.podCount)}</span>
						</button>
					{/each}
				</div>
			</div>

			<div class="pod-grid">
				{#each ctrl.podRows as row (row.key)}
					{@const label = deSectionLabel(t, ctrl.podRows.length, row.pod.index)}
					{@const rowRefChoices = workingRefs.filter(
						(r) => ctrl.selectedRefSet.has(r.id) || r.id === row.official
					)}
					<div class="pod-row">
						<div class="pod-info">
							<strong>{label}</strong>
							<span class="pod-seed"
								>{#if row.pod.topSeed}#{row.pod.topSeed.seed} {row.pod.topSeed.name}{/if}</span
							>
							<span class="pod-left">
								{t('shell_remaining')} · {row.pod.bouts.length}
							</span>
						</div>
						<div class="pod-inputs">
							<label class="sr-only" for="pod-piste-{table.id}-{row.pod.index}">
								{t('de_pod_piste_aria', { value1: label })}
							</label>
							<input
								id="pod-piste-{table.id}-{row.pod.index}"
								class="piste-input"
								value={row.piste}
								placeholder={t('piste_15e643')}
								oninput={(e) => ctrl.setPodOverride(row.key, { piste: e.currentTarget.value })}
							/>
							<RefereeField
								label={t('de_pod_referee_aria', { value1: label })}
								name={rowRefChoices.find((ref) => ref.id === row.official)?.label ?? ''}
								officialId={row.official}
								eligible={rowRefChoices}
								onpick={({ official }) => {
									if (official && !ctrl.selectedRefSet.has(official)) ctrl.toggleRef(official);
									ctrl.setPodOverride(row.key, { official });
								}}
							/>
						</div>
					</div>
				{/each}
			</div>
		{/if}

		<div class="autopilot-setup">
			<h4>{t('de_autopilot_heading')}</h4>
			<p class="hint">{t('de_autopilot_help')}</p>
			<div class="autopilot-fields">
				<label>
					<span>{t('de_autopilot_stop_label')}</span>
					<select
						value={String(ctrl.stopThrough)}
						onchange={(e) => (ctrl.stopDraft = Number(e.currentTarget.value))}
					>
						{#each ctrl.stopChoices as choice (choice.value)}
							<option value={String(choice.value)}>{choice.label}</option>
						{/each}
					</select>
				</label>
				<label>
					<span>{t('de_autopilot_rest_label')}</span>
					<select
						value={String(ctrl.restMinutes)}
						onchange={(e) => (ctrl.restDraft = Number(e.currentTarget.value))}
					>
						{#if table.minimumRest && ![5, 10].includes(table.minimumRest)}<option
								value={String(table.minimumRest)}
								>{t('de_autopilot_rest_badge', { value1: table.minimumRest })}</option
							>{/if}
						<option disabled={(table.minimumRest ?? 0) > 10} value="10"
							>{t('de_autopilot_rest_10')}</option
						>
						<option disabled={(table.minimumRest ?? 0) > 5} value="5"
							>{t('de_autopilot_rest_5')}</option
						>
						<option disabled={!!table.minimumRest} value="0">{t('de_autopilot_rest_off')}</option>
					</select>
				</label>
				{#if workingRefs.length}
					<label class="sticky-check">
						<input
							type="checkbox"
							checked={ctrl.autoRef}
							onchange={(e) => (ctrl.autoRefDraft = e.currentTarget.checked)}
						/>
						<span>{t('de_autopilot_auto_ref')}</span>
					</label>
					{#if ctrl.autoRef}
						<label class="sticky-check">
							<input
								type="checkbox"
								checked={ctrl.stickyRef}
								onchange={(e) => (ctrl.stickyDraft = e.currentTarget.checked)}
							/>
							<span>{t('de_autopilot_sticky_ref')}</span>
						</label>
					{/if}
				{/if}
			</div>
		</div>

		<DeSchedule
			{event}
			{table}
			pistes={ctrl.parsedPistes.length ? ctrl.parsedPistes : venuePistes}
			onaddpistes={() => pisteField?.focus()}
			refs={workingRefs}
			candidateIds={ctrl.selectedRefs.length
				? new Set(ctrl.selectedRefs.map((ref) => ref.id))
				: undefined}
			restMinutes={ctrl.restMinutes}
			{weapon}
			{format}
			{eventDate}
			{videoFrom}
			{onwrites}
		/>

		{#if review.length}
			<details class="crew-review">
				<summary>{t('ref_review')} · {review.length}</summary>
				<ul>
					{#each review as item (item.place + item.role + item.slot)}
						<li>
							{item.bout} ·
							<strong
								>{t(
									item.role === 'P'
										? 'referee_24d350'
										: item.role === 'V'
											? 'de_bout_video_label'
											: item.slot === 0
												? 'de_bout_assist_1_label'
												: 'de_bout_assist_2_label'
								)}</strong
							>{item.name ? ' · ' + item.name : ''}
						</li>
					{/each}
				</ul>
			</details>
		{/if}
		<div class="pods-actions">
			<button type="button" class="button" onclick={ctrl.startAutopilot}>
				{ctrl.saved?.active
					? t('de_autopilot_update')
					: ctrl.options.length
						? t('de_pods_assign_and_autopilot')
						: t('de_autopilot_start')}
			</button>
			{#if ctrl.options.length}
				<button
					type="button"
					class="button quiet"
					disabled={ctrl.totalPodBouts === 0}
					onclick={ctrl.applyPodsOnly}
				>
					{t('de_pods_assign_only', { value1: ctrl.totalPodBouts })}
				</button>
			{/if}
			{#if ctrl.saved?.active}
				<button type="button" class="link-button" onclick={ctrl.stopAutopilot}>
					{t('de_autopilot_stop')}
				</button>
			{/if}
		</div>
	</section>
{/if}

<style>
	.crew-review {
		font-size: var(--text-sm);
		margin-block: var(--space-2);
	}
	:is(.pistes-row .inline, .depth-pills, .autopilot-fields, .pods-actions, .pods-head) {
		display: flex;
		flex-wrap: wrap;
	}
	.pods-actions {
		align-items: center;
	}
	:is(.label-text, .pod-info, .autopilot-fields label) {
		font-size: var(--text-sm);
	}
	:is(.pods-head, .autopilot-fields, .pods-actions) {
		gap: var(--space-2);
	}

	.pods-panel {
		margin-bottom: var(--space-3);
		display: grid;
		gap: var(--space-3);
	}
	.pods-head {
		justify-content: space-between;
		align-items: flex-start;
	}
	.pods-head h3 {
		margin: 0;
	}
	.pistes-row .inline,
	.depth-pills {
		gap: var(--space-1);
	}
	.pistes-row input {
		flex: 1 1 12rem;
		max-width: 20rem;
	}
	.label-text {
		display: block;
		font-weight: 700;
		margin-bottom: 0.35rem;
	}
	.depth-pill {
		display: inline-flex;
		align-items: baseline;
		gap: 0.45rem;
		padding: 0.4rem 0.7rem;
		font: 400 var(--text-sm) / 1.2 var(--font-body);
		color: var(--ink);
		background: var(--card);
		border: 1px solid var(--control-border);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.depth-pill span,
	.pod-seed,
	.pod-left {
		color: var(--ink-soft);
	}
	.depth-pill[aria-pressed='true'] {
		color: var(--accent);
		background: var(--accent-soft);
		border-color: var(--accent-border);
	}
	.depth-pill[aria-pressed='true'] span {
		color: inherit;
	}
	.pod-grid {
		container-type: inline-size;
		border-top: 1px solid var(--rule);
	}
	.pod-row {
		display: grid;
		grid-template-columns: minmax(0, 2fr) 5rem minmax(0, 1fr);
		align-items: center;
		gap: var(--space-2);
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
	}
	.pod-info {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.7fr) minmax(0, 1.5fr);
		gap: var(--space-2);
		align-items: baseline;
		overflow-wrap: anywhere;
		font-variant-numeric: tabular-nums;
	}
	.pod-left {
		text-align: end;
	}
	.pod-inputs {
		display: contents;
	}
	.pod-row :global(.ac-wrap),
	.piste-input {
		min-width: 0;
		width: 100%;
	}

	@container (max-width: 46rem) {
		.pod-row {
			grid-template-columns: 5rem minmax(0, 1fr);
		}
		.pod-info {
			grid-column: 1/-1;
		}
	}
	.autopilot-fields label {
		display: grid;
		gap: 0.25rem;
		min-width: 0;
	}

	.autopilot-setup {
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	.autopilot-setup h4 {
		margin: 0 0 0.2rem;
		font-size: var(--text);
	}
	.autopilot-setup .hint {
		margin: 0 0 var(--space-2);
	}
	.autopilot-fields {
		align-items: flex-end;
	}
	.autopilot-fields .sticky-check {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		padding-bottom: 0.45rem;
	}
</style>
