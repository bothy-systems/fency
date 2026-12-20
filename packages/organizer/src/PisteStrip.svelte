<script lang="ts">
	// Spectator view. FIE Material Rules m.60.2 (August 2026, p. 50) also require
	// the individual period at specified events. LivePiste only models a team leg.
	import { Flag } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { label: say, t } = useI18n();
	import type { LivePiste, LiveSide } from '@fency/piste/live';
	import { COLOURS } from '@fency/rules/kept';

	let {
		item,
		mirrored = false,
		single = false
	}: {
		item: LivePiste;
		mirrored?: boolean;
		single?: boolean;
	} = $props();

	const STATES: Record<string, string> = $derived({
		F: t('fencing_be3454'),
		H: t('machine_halt'),
		P: t('machine_pause'),
		E: t('machine_ending'),
		W: t('machine_waiting')
	});

	const first = $derived(
		mirrored
			? { side: item.right, role: 'right' as const }
			: { side: item.left, role: 'left' as const }
	);
	const second = $derived(
		mirrored
			? { side: item.left, role: 'left' as const }
			: { side: item.right, role: 'right' as const }
	);

	const pcardKind = (code: string) => {
		const up = code.toUpperCase();
		if (up === '1' || up === 'Y') return 'py';
		if (up === '2' || up === 'R') return 'pr';
		if (up === '3' || up === 'B') return 'pb';
		return '';
	};
	const pcardLabel = (kind: string) => (kind === 'py' ? 'P-Y' : kind === 'pr' ? 'P-R' : 'P-B');
	const hasPriority = (role: 'right' | 'left') =>
		(role === 'right' && item.priority === 'R') || (role === 'left' && item.priority === 'L');
	const teamNameFor = (role: 'right' | 'left') =>
		role === 'right' ? (item.team?.rightTeam ?? '') : (item.team?.leftTeam ?? '');
</script>

{#snippet fencerSide(side: LiveSide, role: 'right' | 'left', colour: 'red' | 'green')}
	{@const pcard = pcardKind(side.pcard)}
	{@const teamName = teamNameFor(role)}
	<div
		class="side {colour}"
		class:lit={side.light}
		class:off={side.white}
		class:won={side.status === 'V'}
	>
		<div class="lamps" aria-hidden="true">
			<span class="lamp hit" class:on={side.light}></span>
			<span class="lamp white" class:on={side.white}></span>
		</div>
		<div class="who">
			<div class="identity">
				{#if side.nation}
					<span class="nation">
						<Flag code={side.nation} />{side.nation}
					</span>
				{/if}
				{#if teamName}
					<span class="team-name">{teamName}</span>
					{#if side.name && side.name !== teamName}
						<span class="fencer-sub">{side.name}</span>
					{/if}
				{:else}
					<span class="name">{side.name || '–'}</span>
				{/if}
			</div>
			<div class="badges">
				{#if side.pBlack && side.status !== 'V' && side.status !== 'D'}
					<span class="badge pblack" title={t('team_pblack_advantage')}
						><span aria-hidden="true">{t('p_black_mark')}</span><span class="sr-only"
							>{t('team_pblack_advantage')}</span
						></span
					>
				{/if}
				{#if hasPriority(role)}
					<span class="badge priority"
						><span aria-hidden="true">{t('strip_view_priority_badge')}</span><span class="sr-only"
							>{t('strip_view_priority')}</span
						></span
					>
				{/if}
				{#if side.yellow}
					<span class="pen-card yellow"
						><span aria-hidden="true">{t('strip_view_yellow_badge')}</span><span class="sr-only"
							>{say(COLOURS.yellow)}</span
						></span
					>
				{/if}
				{#if side.red}
					<span class="pen-card red"
						><span aria-hidden="true">{t('strip_view_red_badge')}</span><span class="sr-only"
							>{say(COLOURS.red)}</span
						></span
					>
				{/if}
				{#if pcard}
					<span class="badge pcard {pcard}"
						><span aria-hidden="true">{pcardLabel(pcard)}</span><span class="sr-only"
							>{say(
								pcard === 'py'
									? COLOURS['p-yellow']
									: pcard === 'pr'
										? COLOURS['p-red']
										: COLOURS['p-black']
							)}</span
						></span
					>
				{/if}
			</div>
		</div>
		<div class="score">
			{#if side.status === 'V'}
				<span class="win-mark" aria-hidden="true">{t('v_de5a6f')}</span>
				<span class="sr-only">{t('winner_105dc7')} </span>
			{/if}{side.score || '0'}
		</div>
	</div>
{/snippet}

<article
	class="strip"
	class:single
	class:fencing={item.state === 'F'}
	class:machine={item.source === 'machine'}
>
	<div class="strip-head">
		<h2 class="piste-tag">{t('piste_value1_53dc37', { value1: item.piste })}</h2>
		{#if item.context}<span class="context">{item.context}</span>{/if}
		{#if item.team}
			<span class="leg-pill">
				{t('strip_view_team_leg', { value1: item.team.leg, value2: item.team.totalLegs })} ·
				{t('strip_view_team_target', { value1: item.team.target })}
			</span>
		{/if}
		<span class="state" class:live={item.state === 'F'}>
			{#if item.source === 'machine' && item.state === 'F'}
				<span class="dot" aria-hidden="true"></span>
			{/if}
			{STATES[item.state] ?? ''}
		</span>
	</div>

	<div dir="ltr" class="arena">
		{@render fencerSide(first.side, first.role, 'red')}
		<div class="centre" class:empty={!single && !item.stopwatch}>
			<!-- m.51.8 and Annex B (pp. 45, 77). Preserve the feed's fractional seconds.
				A snapshot without timing data must never be rendered as elapsed time. -->
			<div class="clock">{item.stopwatch || (single ? '--:--' : '')}</div>
			{#if item.team}
				<div class="centre-leg">
					<span
						>{t('strip_view_team_leg', {
							value1: item.team.leg,
							value2: item.team.totalLegs
						})}</span
					>
					<span class="centre-target"
						>{t('strip_view_team_target', { value1: item.team.target })}</span
					>
				</div>
			{/if}
		</div>
		{@render fencerSide(second.side, second.role, 'green')}
	</div>
</article>

<style>
	.strip {
		container-type: size;
		container-name: strip;
		display: flex;
		flex-direction: column;
		background: var(--card);
		border: 1px solid var(--card-border);
		border-radius: var(--radius);
		overflow: hidden;
		min-width: 0;
		min-height: 0;
	}
	.strip.fencing {
		border-color: var(--tv-border-active);
	}
	.strip-head {
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: clamp(0.4rem, 1.4cqi, 1.2rem);
		padding: clamp(0.35rem, 2.2cqh, 1.2rem) clamp(0.6rem, 2.4cqi, 2rem);
		background: var(--tv-surface-alt);
		border-bottom: 1px solid var(--card-border);
		font-size: clamp(0.85rem, min(2.8cqi, 6cqh), 2.1rem);
		line-height: 1.2;
		flex-shrink: 0;
	}
	.piste-tag {
		margin: 0;
		flex-shrink: 0;
		white-space: nowrap;
		font-size: inherit;
		font-weight: 800;
		letter-spacing: 0.03em;
		text-transform: uppercase;
	}
	.context {
		min-width: 0;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.state {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
		color: var(--muted);
		font-weight: 600;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.state.live {
		color: var(--green);
	}
	.dot {
		width: 0.55em;
		height: 0.55em;
		border-radius: 50%;
		background: var(--green);
	}
	.arena {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: stretch;
	}
	.side {
		display: flex;
		flex-direction: column;
		justify-content: flex-start;
		padding: clamp(0.5rem, 3cqh, 2.4rem) clamp(0.6rem, 2.4cqi, 2.5rem);
		gap: clamp(0.35rem, 2cqh, 1.4rem);
		min-width: 0;
		min-height: 0;
		transition: background 0.12s ease;
	}
	.side.red.lit {
		--muted: var(--tv-muted-lit);
		background: color-mix(in srgb, var(--red) 28%, var(--card));
	}
	.side.green.lit {
		--muted: var(--tv-muted-lit);
		background: color-mix(in srgb, var(--green) 26%, var(--card));
	}
	.side.off {
		box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.75);
	}
	.side.green {
		text-align: right;
	}
	.lamps {
		display: flex;
		gap: clamp(0.3rem, 0.9cqi, 0.85rem);
		height: clamp(0.55rem, 3.2cqh, 1.8rem);
		flex-shrink: 0;
	}
	.side.green .lamps {
		flex-direction: row-reverse;
	}
	.lamp {
		border-radius: 999px;
		background: var(--tv-lamp-off);
	}
	.lamp.hit {
		flex: 3;
	}
	.lamp.white {
		flex: 1;
	}
	.side.red .lamp.hit.on {
		background: var(--red);
		box-shadow: 0 0 18px var(--red);
	}
	.side.green .lamp.hit.on {
		background: var(--green);
		box-shadow: 0 0 18px var(--green);
	}
	.lamp.white.on {
		background: #ffffff;
		box-shadow: 0 0 14px #ffffff;
	}
	.who,
	.identity {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.who {
		gap: clamp(0.25rem, 1.5cqh, 0.9rem);
	}
	.identity {
		gap: clamp(0.1rem, 0.6cqh, 0.4rem);
	}
	.nation {
		display: inline-flex;
		align-items: center;
		gap: 0.35em;
		font-size: clamp(0.75rem, min(2.5cqi, 5.5cqh), 2.2rem);
		line-height: 1.1;
		color: var(--muted);
		font-weight: 700;
		letter-spacing: 0.04em;
	}
	.side.green .nation {
		justify-content: flex-end;
	}
	.name,
	.team-name {
		font-weight: 700;
		font-size: clamp(1rem, min(3.7cqi, 9cqh), 4.25rem);
		line-height: 1.14;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: break-word;
	}
	.fencer-sub {
		color: var(--muted);
		font-size: clamp(0.8rem, min(2.5cqi, 5.5cqh), 2.2rem);
		font-weight: 600;
		line-height: 1.2;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.leg-pill {
		padding: 0.12em 0.55em;
		border-radius: 999px;
		background: var(--tv-badge-bg);
		border: 1px solid var(--tv-badge-border);
		color: var(--fg);
		font-weight: 700;
		font-size: 0.8em;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.single .leg-pill {
		display: none;
	}
	.badges {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: clamp(0.3rem, 0.9cqi, 0.7rem);
		min-height: clamp(1.35rem, 5.2cqh, 2.8rem);
	}
	.side.green .badges {
		justify-content: flex-end;
	}
	.pen-card {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		font-size: clamp(0.75rem, min(2.2cqi, 4.8cqh), 1.5rem);
		min-width: 1.45em;
		height: 1.85em;
		padding: 0 0.35em;
		border-radius: 0.22em;
		font-weight: 800;
		line-height: 1;
		white-space: nowrap;
	}
	.pen-card.yellow {
		background: var(--tv-yellow);
		color: #111;
	}
	.pen-card.red {
		background: var(--tv-red-card);
		color: #fff;
	}
	.badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		font-size: clamp(0.75rem, min(2.2cqi, 4.8cqh), 1.5rem);
		height: 1.85em;
		padding: 0 0.55em;
		border-radius: 0.22em;
		font-weight: 800;
		letter-spacing: 0.04em;
		line-height: 1;
		white-space: nowrap;
	}
	.badge.priority {
		background: var(--gold);
		color: #111;
	}
	.badge.pblack {
		background: var(--tv-badge-bg);
		color: var(--fg);
		border: 1px solid currentColor;
	}
	.badge.py {
		background: var(--tv-yellow);
		color: #111;
	}
	.badge.pr {
		background: var(--tv-red-card);
		color: #fff;
	}
	.badge.pb {
		background: #000;
		color: #fff;
		border: 1px solid #fff;
	}
	.score {
		margin-top: auto;
		font-size: clamp(2.5rem, min(16.5cqi, 38cqh), 18rem);
		font-weight: 800;
		line-height: 0.92;
		white-space: nowrap;
	}
	.win-mark {
		margin-inline-end: 0.15em;
		font-size: 0.55em;
		vertical-align: middle;
	}
	.side.won .score {
		color: var(--gold);
	}
	.centre {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: clamp(0.25rem, 1.5cqh, 1rem);
		padding: clamp(0.4rem, 1.8cqh, 1.5rem) clamp(0.45rem, 1.6cqi, 1.75rem);
		border-inline: 1px solid var(--card-border);
		background: var(--tv-surface-alt);
		min-width: clamp(4.5rem, 21cqi, 20rem);
	}
	.centre.empty {
		min-width: 0;
		padding: 0;
		border-inline-end: 0;
		background: transparent;
	}
	.centre-leg {
		display: none;
		flex-direction: column;
		align-items: center;
		gap: 0.15em;
		color: var(--muted);
		font-weight: 700;
		font-size: clamp(0.85rem, min(2.4cqi, 5cqh), 2rem);
	}
	.single .centre-leg {
		display: flex;
	}
	.centre-target {
		color: var(--gold);
		font-size: 0.88em;
		letter-spacing: 0.03em;
	}
	.clock {
		font-size: clamp(1.25rem, min(7.2cqi, 18cqh), 7.5rem);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.03em;
		white-space: nowrap;
	}
	@media (max-width: 38rem) {
		.strip {
			container-type: inline-size;
		}
	}
	@container strip (max-width: 24rem) {
		.arena {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.centre {
			grid-column: 1 / -1;
			order: -1;
			min-width: 0;
			flex-direction: row;
			flex-wrap: wrap;
			justify-content: center;
			gap: 0.4rem 0.9rem;
			padding: 0.45rem 0.75rem;
			border-inline: 0;
			border-bottom: 1px solid var(--card-border);
		}
		.centre.empty {
			display: none;
		}
		.centre-leg {
			flex-direction: row;
			gap: 0.45rem;
		}
		.side {
			padding: 0.7rem;
		}
		.clock {
			font-size: clamp(1.35rem, 7.5cqi, 2.2rem);
		}
		.name,
		.team-name {
			font-size: clamp(1.05rem, 5cqi, 1.65rem);
		}
		.score {
			font-size: clamp(2.5rem, 15cqi, 4.5rem);
		}
	}
</style>
