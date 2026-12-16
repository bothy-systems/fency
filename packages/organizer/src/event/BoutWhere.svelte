<script lang="ts">
	// Piste, 4-referee crew (main, video, 2 assistants), branch-piste apply, and withdrawal controls
	// for a single direct-elimination bout card.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { printed, type Out, type tableau, type Where } from '@fency/rules/competition';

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

	const assistantName = (where: Where, role: 'V' | 'A', index = 0) =>
		(where.assistants ?? []).filter((a) => a.role === role)[index]?.referee ?? '';

	function setAssistant(role: 'V' | 'A', index: number, raw: string) {
		const name = raw.trim();
		const others = (bout.where.assistants ?? []).filter((a) => a.role !== role);
		const same = (bout.where.assistants ?? []).filter((a) => a.role === role);
		const nextSame = [...same];
		if (name) nextSame[index] = { role, referee: name };
		else nextSame.splice(index, 1);
		const cleaned = [...others, ...nextSame.filter((a) => a && a.referee.trim())];
		onwhere(bout, {
			...bout.where,
			assistants: cleaned.length ? cleaned : undefined
		});
	}

	const placed = (where: Where, paper = false) => {
		const fmt = (name: string) => (paper ? printed(name) : name);
		const videoNames = (where.assistants ?? [])
			.filter((a) => a.role === 'V')
			.map((a) => fmt(a.referee))
			.filter(Boolean);
		const assistNames = (where.assistants ?? [])
			.filter((a) => a.role === 'A')
			.map((a) => fmt(a.referee))
			.filter(Boolean);
		return [
			where.time,
			where.piste && t('piste_value1_53dc37', { value1: where.piste }),
			fmt(where.referee) && t('referee_value1_c202fa', { value1: fmt(where.referee) }),
			videoNames.length && t('de_bout_video_ref', { value1: videoNames.join(', ') }),
			assistNames.length && t('de_bout_assist_refs', { value1: assistNames.join(', ') })
		]
			.filter(Boolean)
			.join(' · ');
	};

	const lost = $derived(
		bout.top && bout.bottom && bout.out && bout.winner
			? `${other(bout.winner)} ${bout.out as Out}`
			: ''
	);
	const showVideo = $derived(roundSize <= (videoFrom ?? 0) || !!assistantName(bout.where, 'V'));
	const showJudges = $derived(
		roundSize <= (judgesFrom ?? videoFrom ?? 0) || !!assistantName(bout.where, 'A')
	);
</script>

<details class:set={placed(bout.where)}>
	<summary>
		<span class="screen"
			>{placed(bout.where) || (compact ? t('ux_more') : t('piste_referee_or_9d7158'))}</span
		>
		<span class="paper">{placed(bout.where, true)}</span>
	</summary>
	<div class="more">
		{#each ['piste', 'referee'] as const as field (field)}
			<label>
				{field === 'piste' ? t('piste_15e643') : t('referee_24d350')}
				<input
					value={bout.where[field]}
					maxlength="200"
					list={field === 'referee' ? 'referees' : undefined}
					onchange={(change) =>
						onwhere(bout, {
							...bout.where,
							[field]: change.currentTarget.value.trim(),
							...(field === 'referee' && { official: undefined })
						})}
				/>
			</label>
		{/each}
		{#if showVideo}
			<label>
				{t('de_bout_video_label')}
				<input
					value={assistantName(bout.where, 'V', 0)}
					maxlength="200"
					list={'referees'}
					onchange={(change) => setAssistant('V', 0, change.currentTarget.value)}
				/>
			</label>
		{/if}{#if showJudges}<label
				>{t('de_bout_assist_1_label')}
				<input
					value={assistantName(bout.where, 'A', 0)}
					maxlength="200"
					list={'referees'}
					onchange={(change) => setAssistant('A', 0, change.currentTarget.value)}
				/>
			</label>
			<label>
				{t('de_bout_assist_2_label')}
				<input
					value={assistantName(bout.where, 'A', 1)}
					maxlength="200"
					list={'referees'}
					onchange={(change) => setAssistant('A', 1, change.currentTarget.value)}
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
	}
	.paper {
		display: none;
	}
	.set summary {
		color: inherit;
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
