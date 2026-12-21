<script lang="ts">
	// Printable bout slips for every ready bout in a direct elimination tableau.
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import type { DrawnTableau, Where } from '@fency/rules/competition';
	import { get, type State } from '@fency/rules/kept';
	import { getRoster, printedReferee } from './referee-roster.ts';

	const roster = getRoster();

	let {
		advantage,
		entrySeeds,
		log,
		event,
		table,
		target,
		heading,
		tag,
		isTeam = false
	}: {
		advantage: (bout: DrawnTableau['ready'][number]) => 0 | 1 | null;
		entrySeeds?: ReadonlyMap<string, number>;
		log: State;
		event: string;
		table: DrawnTableau;
		target: number;
		heading: string;
		tag: string;
		isTeam?: boolean;
	} = $props();

	const crew = (where: Where, role: 'V' | 'A') =>
		(where.assistants ?? [])
			.filter((a) => a.role === role)
			.map((a) => printedReferee(a.referee, a.official, roster.people))
			.filter(Boolean)
			.join(', ');
</script>

<div dir="ltr" class="slips" data-part="slips{tag}">
	{#each table.ready as bout (bout.key)}
		{@const favoured = advantage(bout)}
		{@const singleBout =
			bout.name === 'Final' ||
			bout.key === '3/1' ||
			(bout.key.startsWith('p/') && bout.key.split('/')[2] === '2')}
		{@const slipMeta = isTeam ? get(log, 'matchMeta', event, `${table.id}/${bout.key}`) : undefined}
		{@const mainRef = printedReferee(bout.where.referee, bout.where.official, roster.people)}
		{@const videoRefs = crew(bout.where, 'V')}
		{@const assistRefs = crew(bout.where, 'A')}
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
				<span>{t('referee_24d350')} <b>{mainRef}</b></span>
				{#if videoRefs}<span>{t('de_bout_video_ref', { value1: videoRefs })}</span>{/if}
				{#if assistRefs}<span>{t('de_bout_assist_refs', { value1: assistRefs })}</span>{/if}
			</header>
			{#each [bout.top!, bout.bottom!] as side, sideIdx (side.seed)}
				{@const slipCode = get(log, 'team', event, side.fencer.id)?.captainCode}
				{@const sideLabel =
					slipMeta !== undefined ? (slipMeta.slots123 === sideIdx ? '1–2–3' : '4–5–6') : ''}
				{@const affiliation = [side.fencer.division, side.fencer.club].filter(Boolean).join(' · ')}
				{@const initSeed = entrySeeds?.get(side.fencer.id)}
				<p>
					<span class="seed-col">
						<strong>{side.seed}</strong>
						<small>{sideIdx === 0 ? t('slip_side_right') : t('slip_side_left')}</small>
					</span>
					<strong
						>{side.fencer.name}{#if favoured === sideIdx}{' '}<span class="p-mark"
								>{t('p_black_mark')}{#if initSeed}{' '}({t('slip_initial_seed', {
										value1: initSeed
									})}){/if}</span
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
			<div class="piste-notes">
				<span
					>{t('slip_periods_label')}: 1. <em class="box-sm"></em> 2. <em class="box-sm"></em> 3.
					<em class="box-sm"></em></span
				>
				<span
					>{t('slip_priority_label')}: <em class="chk"></em>
					{t('slip_side_r_short')} &nbsp;<em class="chk"></em>
					{t('slip_side_l_short')}</span
				>
				<span
					>{t('slip_cards_label')}: <em class="chk"></em>
					{t('slip_card_yellow_short')} <em class="chk"></em>
					{t('slip_card_red_short')} <em class="chk"></em>
					{t('slip_card_black_short')} &nbsp;·&nbsp; {t('slip_pcard_prefix')}: <em class="chk"></em>
					{t('slip_pcard_yellow_short')} <em class="chk"></em>
					{t('slip_pcard_red_short')} <em class="chk"></em>
					{t('slip_pcard_black_short')}</span
				>
			</div>
			<footer>
				{#if favoured !== null}<span>{t('p_black_mark')} {t('team_pblack_advantage')}</span>{/if}
				<span>{t('to_value1_hits_e348a8', { value1: target })}</span>
				<span>{t('referees_signature_4b05f8')} <b></b></span>
				<span>{t('slip_fencer_signature', { value1: bout.top!.fencer.name })} <b></b></span>
				<span>{t('slip_fencer_signature', { value1: bout.bottom!.fencer.name })} <b></b></span>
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
		font-size: 8.5pt;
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
		gap: 4pt 12pt;
	}
	.slip header strong {
		margin-right: auto;
	}
	.slip p {
		display: grid;
		grid-template-columns: 4.2rem 1.25fr 1fr 3.6rem;
		align-items: center;
		gap: var(--space-2);
		margin: 5pt 0 3pt;
	}
	.seed-col {
		display: grid;
		line-height: 1.15;
	}
	.seed-col small {
		font-size: 6.8pt;
		color: var(--ink-soft);
		font-weight: 400;
	}
	/* The box the referee writes the hits in, and the lines they write on. */
	.slip i {
		height: 2.1rem;
		border: 1px solid var(--ink);
	}
	.hits {
		display: flex;
		margin: 0 0 5pt 4.2rem;
		padding: 0;
		list-style: none;
		font-size: 7pt;
		color: var(--ink-soft);
	}
	.hits li {
		flex: 1;
		max-width: 1.45rem;
		height: 1.45rem;
		border: 1px solid var(--ink);
		margin-left: -1px;
		padding: 1px 2px;
	}
	.piste-notes {
		display: flex;
		flex-wrap: wrap;
		gap: 4pt 12pt;
		margin: 5pt 0 6pt;
		padding: 4pt 0;
		border-top: 0.5pt solid var(--rule);
		border-bottom: 0.5pt solid var(--rule);
		font-size: 7.5pt;
	}
	.box-sm {
		display: inline-block;
		width: 24pt;
		height: 10pt;
		border-bottom: 0.75pt solid var(--ink);
		vertical-align: bottom;
		margin-right: 3pt;
	}
	.chk {
		display: inline-block;
		width: 7pt;
		height: 7pt;
		border: 0.75pt solid var(--ink);
		vertical-align: -1pt;
		margin-left: 2pt;
	}
	.slip b {
		display: inline-block;
		min-width: 3.5rem;
		border-bottom: 1px solid var(--ink);
	}
	.slip footer b {
		min-width: 6.5rem;
	}
	.p-mark {
		display: inline-block;
		padding: 0 3pt;
		margin-left: 2pt;
		border: 0.75pt solid var(--ink);
		font-size: 7.5pt;
		font-weight: 700;
		line-height: 1.2;
		vertical-align: middle;
	}
</style>
