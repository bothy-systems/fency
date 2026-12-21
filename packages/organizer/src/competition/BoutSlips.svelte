<script lang="ts">
	// Printable bout slips for every ready bout in a direct elimination tableau.
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import { printed, type DrawnTableau } from '@fency/rules/competition';
	import { get, type State } from '@fency/rules/kept';

	let {
		advantage,
		log,
		event,
		table,
		target,
		heading,
		tag,
		isTeam = false
	}: {
		advantage: (bout: DrawnTableau['ready'][number]) => 0 | 1 | null;
		log: State;
		event: string;
		table: DrawnTableau;
		target: number;
		heading: string;
		tag: string;
		isTeam?: boolean;
	} = $props();
</script>

<div dir="ltr" class="slips" data-part="slips{tag}">
	{#each table.ready as bout (bout.key)}
		{@const favoured = advantage(bout)}
		{@const singleBout =
			bout.name === 'Final' ||
			bout.key === '3/1' ||
			(bout.key.startsWith('p/') && bout.key.split('/')[2] === '2')}
		{@const slipMeta = isTeam ? get(log, 'matchMeta', event, `${table.id}/${bout.key}`) : undefined}
		<article class="slip">
			<header>
				<strong>{heading}</strong>
				<span
					>{say(bout.name)}{singleBout
						? ''
						: t('bout_value1_49b6c0', { value1: bout.number })}</span
				>
				<span>{t('piste_15e643')} <b>{bout.where.piste}</b></span>
				{#if bout.where.time}<span>{t('schedule_time_label')} <b>{bout.where.time}</b></span>{/if}
				<span>{t('referee_24d350')} <b>{printed(bout.where.referee)}</b></span>
			</header>
			{#each [bout.top!, bout.bottom!] as side, sideIdx (side.seed)}
				{@const slipCode = get(log, 'team', event, side.fencer.id)?.captainCode}
				{@const sideLabel =
					slipMeta !== undefined ? (slipMeta.slots123 === sideIdx ? '1–2–3' : '4–5–6') : ''}
				{@const affiliation = [side.fencer.division, side.fencer.club].filter(Boolean).join(' · ')}
				<p>
					<span>{side.seed}</span>
					<strong
						>{side.fencer.name}{#if favoured === sideIdx}{' '}<span class="p-mark"
								>{t('p_black_mark')}</span
							>{/if}{#if sideLabel}{' '}({sideLabel}){/if}</strong
					>
					<span>
						{affiliation}{#if slipCode}
							{' · '}<span class="slip-code"
								>{t('team_captain_code_short', { value1: slipCode })}</span
							>
						{/if}
					</span>
					<i></i>
				</p>
				<!-- A box for each hit, crossed off as it's given. -->
				<ol class="hits">
					{#each { length: target }, hit (hit)}<li>{hit + 1}</li>{/each}
				</ol>
			{/each}
			<footer>
				{#if favoured !== null}<span>{t('p_black_mark')} {t('team_pblack_advantage')}</span>{/if}
				<span>{t('to_value1_hits_e348a8', { value1: target })} <b></b></span>
				<span>{t('referees_signature_4b05f8')} <b></b></span>
				<span>{t('print_fencer_signatures')} <b></b></span>
			</footer>
		</article>
	{/each}
</div>

<style>
	/* Bout slips are paper only: one for each bout that's ready to be fenced. */
	.slips {
		display: none;
	}
	.slip {
		margin-bottom: 10pt;
		padding: 8pt 10pt;
		border: 1pt solid var(--ink);
		border-radius: 0;
		break-inside: avoid;
		position: relative;
	}
	.slip + .slip {
		margin-top: 10pt;
	}
	.slip + .slip::before {
		content: '';
		position: absolute;
		top: -6pt;
		left: 0;
		right: 0;
		border-top: 0.75pt dashed var(--ink-soft);
	}
	.slip header,
	.slip footer {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}
	.slip header strong {
		margin-right: auto;
	}
	.slip p {
		display: grid;
		grid-template-columns: 2rem 1fr 1fr 4rem;
		align-items: center;
		gap: var(--space-2);
		margin: var(--space-2) 0;
	}
	/* The box the referee writes the hits in, and the lines they write on. */
	.slip i {
		height: 2.5rem;
		border: 1px solid var(--ink);
	}
	.hits {
		display: flex;
		margin: 0 0 var(--space-2) 2rem;
		padding: 0;
		list-style: none;
		font-size: 7pt;
		color: var(--ink-soft);
	}
	.hits li {
		flex: 1;
		max-width: 1.6rem;
		height: 1.6rem;
		border: 1px solid var(--ink);
		margin-left: -1px;
		padding: 1px 2px;
	}
	.slip b {
		display: inline-block;
		min-width: 4rem;
		border-bottom: 1px solid var(--ink);
	}
	.slip footer b {
		min-width: 7rem;
	}
	.p-mark {
		display: inline-block;
		padding: 0 3pt;
		margin-left: 2pt;
		border: 0.75pt solid var(--ink);
		font-size: 8pt;
		font-weight: 700;
		line-height: 1.2;
		vertical-align: middle;
	}
</style>
