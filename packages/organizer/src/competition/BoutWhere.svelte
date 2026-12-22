<script lang="ts">
	import RefereeField from './RefereeField.svelte';
	// Piste, 4-referee crew (main, video, 2 assistants), branch-piste apply, and withdrawal controls
	// for a single direct-elimination bout card.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { Out, tableau, Where } from '@fency/rules/competition';
	import { formatPiste, getRoster, printedReferee } from './referee-roster.ts';

	const roster = getRoster();

	type Table = NonNullable<ReturnType<typeof tableau>>;
	type Bout = Table['tables'][number]['bouts'][number];
	type Side = 'top' | 'bottom';

	let {
		bout,
		compact = false,
		roundSize,
		videoFrom,
		judgesFrom,
		feeders = 0,
		onwhere,
		onbranch,
		onleft
	}: {
		bout: Bout;
		compact?: boolean;
		roundSize: number;
		videoFrom?: number;
		judgesFrom?: number;
		feeders?: number;
		onwhere: (bout: Bout, where: Where) => void;
		onbranch?: (bout: Bout) => void;
		onleft: (bout: Bout, choice: string) => void;
	} = $props();

	const sides = ['top', 'bottom'] as const;
	const other = (side: Side) => (side === 'top' ? 'bottom' : 'top');

	const assistant = (where: Where, role: 'V' | 'A', index = 0) =>
		(where.assistants ?? []).filter((a) => a.role === role)[index];

	function setAssistant(role: 'V' | 'A', index: number, raw: string, official?: string) {
		const name = raw.trim();
		const others = (bout.where.assistants ?? []).filter((a) => a.role !== role);
		const same = (bout.where.assistants ?? []).filter((a) => a.role === role);
		const nextSame = [...same];
		if (name) nextSame[index] = { role, referee: name, official };
		else nextSame.splice(index, 1);
		const cleaned = [...others, ...nextSame.filter((a) => a && a.referee.trim())];
		onwhere(bout, {
			...bout.where,
			assistants: cleaned.length ? cleaned : undefined
		});
	}

	const fmt = (name: string, official?: string) => printedReferee(name, official, roster.people);

	const placed = (where: Where) => {
		const videoNames = (where.assistants ?? [])
			.filter((a) => a.role === 'V')
			.map((a) => fmt(a.referee, a.official))
			.filter(Boolean);
		const assistNames = (where.assistants ?? [])
			.filter((a) => a.role === 'A')
			.map((a) => fmt(a.referee, a.official))
			.filter(Boolean);
		const mainRef = fmt(where.referee, where.official);
		return [
			where.time,
			formatPiste(where.piste, (v) => t('piste_value1_53dc37', { value1: v })),
			mainRef && t('referee_value1_c202fa', { value1: mainRef }),
			videoNames.length && t('de_bout_video_ref', { value1: videoNames.join(', ') }),
			assistNames.length && t('de_bout_assist_refs', { value1: assistNames.join(', ') })
		]
			.filter(Boolean)
			.join('\u00A0· ');
	};

	const lost = $derived(
		bout.top && bout.bottom && bout.out && bout.winner
			? `${other(bout.winner)} ${bout.out as Out}`
			: ''
	);
	const showVideo = $derived(roundSize <= (videoFrom ?? 0) || !!assistant(bout.where, 'V'));
	const showJudges = $derived(
		roundSize <= (judgesFrom ?? videoFrom ?? 0) || !!assistant(bout.where, 'A')
	);
</script>

<details class:set={placed(bout.where)}>
	<summary>
		<span class="screen"
			>{placed(bout.where) || (compact ? t('ux_more') : t('piste_referee_or_9d7158'))}</span
		>
		<span class="paper">{placed(bout.where)}</span>
	</summary>
	<div class="more">
		<label
			>{t('piste_15e643')}
			<input
				value={bout.where.piste}
				maxlength="200"
				onchange={(change) =>
					onwhere(bout, { ...bout.where, piste: change.currentTarget.value.trim() })}
			/></label
		>
		<label
			>{t('referee_24d350')}
			<RefereeField
				label={t('referee_24d350')}
				officialId={bout.where.official}
				name={bout.where.referee}
				onpick={(person) => onwhere(bout, { ...bout.where, ...person })}
			/></label
		>
		{#if showVideo}
			<label>
				{t('de_bout_video_label')}
				<RefereeField
					label={t('de_bout_video_label')}
					officialId={assistant(bout.where, 'V', 0)?.official}
					name={assistant(bout.where, 'V', 0)?.referee ?? ''}
					onpick={(person) => setAssistant('V', 0, person.referee, person.official)}
				/>
			</label>
		{/if}{#if showJudges}<label
				>{t('de_bout_assist_1_label')}
				<RefereeField
					label={t('de_bout_assist_1_label')}
					officialId={assistant(bout.where, 'A', 0)?.official}
					name={assistant(bout.where, 'A', 0)?.referee ?? ''}
					onpick={(person) => setAssistant('A', 0, person.referee, person.official)}
				/>
			</label>
			<label>
				{t('de_bout_assist_2_label')}
				<RefereeField
					label={t('de_bout_assist_2_label')}
					officialId={assistant(bout.where, 'A', 1)?.official}
					name={assistant(bout.where, 'A', 1)?.referee ?? ''}
					onpick={(person) => setAssistant('A', 1, person.referee, person.official)}
				/>
			</label>
		{/if}
		{#if onbranch && bout.where.piste.trim() && feeders > 0}
			<button type="button" class="link-button branch-apply" onclick={() => onbranch(bout)}>
				{t('de_branch_apply', {
					value1: bout.where.piste.trim(),
					value2: feeders
				})}
			</button>
		{/if}
		{#if bout.top && bout.bottom}
			<label>
				{t('no_bout_a79777')}
				<select
					value={lost}
					onchange={(change) => {
						// Finish any pending crew edit before a withdrawal replaces the bout.
						change.currentTarget.focus({ preventScroll: true });
						const choice = change.currentTarget.value;
						change.currentTarget.value = lost;
						onleft(bout, choice);
					}}
				>
					<option value="">{t('its_fenced_4f5e23')}</option>
					{#each sides as side (side)}
						<option value="{side} withdrew"
							>{t('value1_withdrew_d70543', {
								value1: bout[side]!.fencer.name
							})}</option
						>
						<option value="{side} excluded"
							>{t('value1_was_excluded_682a69', {
								value1: bout[side]!.fencer.name
							})}</option
						>
					{/each}
				</select>
			</label>
		{/if}
	</div>
</details>

<style>
	details {
		font-size: var(--text-sm);
		border-top: 1px solid var(--rule);
	}
	summary {
		padding: var(--space-0) var(--space-1);
		font-weight: 400;
		color: var(--ink-soft);
		cursor: pointer;
	}
	.paper {
		display: none;
	}
	.set summary {
		color: inherit;
		list-style: none;
	}
	.set summary::-webkit-details-marker {
		display: none;
	}
	.more {
		display: grid;
		gap: 0.3rem;
		padding: 0 var(--space-1) var(--space-1);
	}
	.more label {
		display: grid;
		grid-template-columns: minmax(4.5rem, auto) minmax(0, 1fr);
		align-items: center;
		gap: 0.4rem;
	}
	.more :global(.ac-wrap input),
	.more input,
	.more select {
		min-width: 0;
		min-height: max(var(--target), 2.75rem);
		padding: 0.1em 0.4em;
		font-size: var(--text-sm);
	}
	.more select {
		padding-inline-end: 2.2em;
	}
	@media print {
		.more,
		details:not(.set) {
			display: none;
		}
		.screen {
			display: none;
		}
		.paper {
			display: inline;
		}
		summary {
			list-style: none;
		}
	}
</style>
