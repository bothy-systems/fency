<script lang="ts">
	// Transparent broadcast lower-third (or top) scoreboard overlay for OBS Browser Source, vMix,
	// and YouTube Live. Driven by live Cyrano UDP / OpenPiste MQTT / SSE LivePiste snapshots.
	import { Flag } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { label: say, t } = useI18n();
	import type { LivePiste, LiveSide } from '@fency/piste/live';
	import { COLOURS } from '@fency/rules/kept';

	let {
		item,
		title = '',
		mirrored = false,
		position = 'bottom',
		embedded = false
	}: {
		item: LivePiste | null;
		title?: string;
		mirrored?: boolean;
		position?: 'bottom' | 'top';
		/** When true, renders inline inside a preview frame instead of fixing to the transparent viewport. */
		embedded?: boolean;
	} = $props();

	$effect(() => {
		if (embedded || typeof document === 'undefined') return;
		document.documentElement.classList.add('fency-broadcast-overlay');
		return () => {
			document.documentElement.classList.remove('fency-broadcast-overlay');
		};
	});

	const first = $derived(
		!item
			? null
			: mirrored
				? { side: item.right, role: 'right' as const }
				: { side: item.left, role: 'left' as const }
	);
	const second = $derived(
		!item
			? null
			: mirrored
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
		Boolean(
			item &&
			((role === 'right' && item.priority === 'R') || (role === 'left' && item.priority === 'L'))
		);
	const teamNameFor = (role: 'right' | 'left') =>
		!item?.team ? '' : role === 'right' ? item.team.rightTeam : item.team.leftTeam;
</script>

{#snippet overlaySide(side: LiveSide, role: 'right' | 'left', colour: 'red' | 'green')}
	{@const pcard = pcardKind(side.pcard)}
	{@const teamName = teamNameFor(role)}
	<div
		class="side {colour}"
		class:lit={side.light}
		class:off={side.white}
		class:won={side.status === 'V'}
	>
		<span class="lamp-strip" aria-hidden="true">
			<span class="lamp hit" class:on={side.light}></span>
			<span class="lamp white" class:on={side.white}></span>
		</span>
		<div class="who">
			{#if side.nation}
				<span class="nation"><Flag code={side.nation} />{side.nation}</span>
			{/if}
			<div class="names">
				{#if teamName}
					<span class="primary">{teamName}</span>
					{#if side.name && side.name !== teamName}
						<span class="secondary">{side.name}</span>
					{/if}
				{:else}
					<span class="primary">{side.name || '–'}</span>
				{/if}
			</div>
			<div class="marks">
				{#if side.pBlack && side.status !== 'V' && side.status !== 'D'}
					<span class="mark pblack" title={t('team_pblack_advantage')}>{t('p_black_mark')}</span>
				{/if}
				{#if hasPriority(role)}
					<span class="mark priority">{t('strip_view_priority_badge')}</span>
				{/if}
				{#if side.yellow}
					<span class="pen-card yellow" aria-label={say(COLOURS.yellow)}></span>
				{/if}
				{#if side.red}
					<span class="pen-card red" aria-label={say(COLOURS.red)}></span>
				{/if}
				{#if pcard}
					<span class="mark pcard {pcard}">{pcardLabel(pcard)}</span>
				{/if}
			</div>
		</div>
		<span class="score">{side.score !== '' ? side.score : '0'}</span>
	</div>
{/snippet}

<div
	class="stage"
	class:embedded
	class:top={position === 'top'}
	data-overlay="broadcast"
	data-piste={item?.piste ?? ''}
	data-updated-at={item?.updatedAt ?? 0}
>
	{#if item && first && second}
		<div class="bug" role="region" aria-label={t('piste_value1_53dc37', { value1: item.piste })}>
			<div class="meta-bar">
				<span class="piste-tag">{t('piste_value1_53dc37', { value1: item.piste })}</span>
				{#if item.context}
					<span class="context">{item.context}</span>
				{:else if title}
					<span class="context">{title}</span>
				{/if}
				{#if item.team}
					<span class="relay-tag">
						{t('strip_view_team_leg', { value1: item.team.leg, value2: item.team.totalLegs })} ·
						{t('strip_view_team_target', { value1: item.team.target })}
					</span>
				{/if}
			</div>
			<div class="score-bar">
				{@render overlaySide(first.side, first.role, 'red')}
				<div class="clock-box" class:live={item.state === 'F'} class:paused={item.state === 'P'}>
					<!-- FIE m.42.7.5 (December 2026): only ever the apparatus's own time, never a guess. -->
					<span class="clock">{item.stopwatch || '--:--'}</span>
				</div>
				{@render overlaySide(second.side, second.role, 'green')}
			</div>
		</div>
	{/if}
</div>

<style>
	:global(html.fency-broadcast-overlay),
	:global(html.fency-broadcast-overlay body) {
		background: transparent !important;
		margin: 0;
		padding: 0;
		overflow: hidden;
	}
	.stage {
		position: fixed;
		inset: 0;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		padding: 0 3vw 3.5vh;
		pointer-events: none;
		font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
	}
	.stage.top {
		align-items: flex-start;
		padding: 3vh 3vw 0;
	}
	.stage.embedded {
		position: relative;
		inset: auto;
		padding: 1rem;
		pointer-events: auto;
	}
	.bug {
		width: min(100%, 64rem);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.35rem;
	}
	.meta-bar {
		display: inline-flex;
		align-items: center;
		gap: 0.65rem;
		padding: 0.25rem 0.85rem;
		border-radius: 999px;
		background: rgba(15, 23, 42, 0.88);
		color: #f8fafc;
		font-size: 0.85rem;
		font-weight: 600;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.32);
	}
	.piste-tag {
		color: #93c5fd;
	}
	.relay-tag {
		color: #fde68a;
	}
	.score-bar {
		width: 100%;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: stretch;
		border-radius: 0.55rem;
		overflow: hidden;
		background: rgba(15, 23, 42, 0.94);
		color: #f8fafc;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
		border: 1px solid rgba(255, 255, 255, 0.14);
	}
	.side {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		padding: 0.55rem 0.85rem;
		min-width: 0;
		position: relative;
		transition: background-color 120ms ease;
	}
	.side.green {
		flex-direction: row-reverse;
	}
	.side.red {
		border-left: 5px solid #dc2626;
	}
	.side.green {
		border-right: 5px solid #16a34a;
	}
	.side.red.lit {
		background: rgba(220, 38, 38, 0.38);
	}
	.side.green.lit {
		background: rgba(22, 163, 74, 0.38);
	}
	.side.off {
		background: rgba(248, 250, 252, 0.22);
	}
	.side.won {
		background: rgba(0, 112, 60, 0.32);
	}
	.lamp-strip {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		flex-shrink: 0;
	}
	.lamp {
		width: 0.65rem;
		height: 0.65rem;
		border-radius: 50%;
		background: rgba(255, 255, 255, 0.14);
	}
	.side.red .lamp.hit.on {
		background: #ef4444;
		box-shadow: 0 0 10px #ef4444;
	}
	.side.green .lamp.hit.on {
		background: #22c55e;
		box-shadow: 0 0 10px #22c55e;
	}
	.lamp.white.on {
		background: #ffffff;
		box-shadow: 0 0 10px #ffffff;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		min-width: 0;
		flex: 1;
	}
	.side.green .who {
		flex-direction: row-reverse;
		text-align: right;
	}
	.nation {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-size: 0.8rem;
		font-weight: 700;
		color: #cbd5e1;
		flex-shrink: 0;
	}
	.names {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}
	.primary {
		font-size: clamp(1rem, 1.5vw, 1.35rem);
		font-weight: 700;
		line-height: 1.15;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.secondary {
		font-size: 0.78rem;
		color: #cbd5e1;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.marks {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		flex-shrink: 0;
	}
	.mark {
		padding: 0.1rem 0.35rem;
		border-radius: 0.25rem;
		font-size: 0.72rem;
		font-weight: 800;
		letter-spacing: 0.03em;
	}
	.mark.priority {
		background: #f59e0b;
		color: #0f172a;
	}
	.mark.pblack {
		background: #1e293b;
		color: #f8fafc;
		border: 1px solid #94a3b8;
	}
	.mark.py {
		background: #facc15;
		color: #0f172a;
	}
	.mark.pr {
		background: #ef4444;
		color: #ffffff;
	}
	.mark.pb {
		background: #020617;
		color: #ffffff;
		border: 1px solid #f8fafc;
	}
	.pen-card {
		width: 0.65rem;
		height: 0.95rem;
		border-radius: 2px;
		display: inline-block;
		flex-shrink: 0;
	}
	.pen-card.yellow {
		background: #facc15;
	}
	.pen-card.red {
		background: #ef4444;
	}
	.score {
		font-size: clamp(1.5rem, 2.4vw, 2.15rem);
		font-weight: 800;
		font-variant-numeric: tabular-nums;
		min-width: 2.1ch;
		text-align: center;
		flex-shrink: 0;
	}
	.clock-box {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0 1.05rem;
		background: #020617;
		border-left: 1px solid rgba(255, 255, 255, 0.12);
		border-right: 1px solid rgba(255, 255, 255, 0.12);
	}
	.clock {
		font-size: clamp(1.25rem, 2vw, 1.75rem);
		font-weight: 800;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.04em;
		color: #f8fafc;
	}
	.clock-box.live .clock {
		color: #86efac;
	}
	.clock-box.paused .clock {
		color: #fde047;
	}
</style>
