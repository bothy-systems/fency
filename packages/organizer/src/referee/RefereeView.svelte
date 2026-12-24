<script module lang="ts">
	export type { RefereeEvent } from './jobs.ts';
</script>

<script lang="ts">
	// Shared referee & check-in desk phone view used both on fency.events (/referee/[id]) and
	// served directly from the desktop app's offline fency.local (http://<host-ip>:50180/referee/[id]).
	import type { AccountGate } from '../organizer.ts';
	import type { Snippet } from 'svelte';
	import { useI18n } from '../i18n/index.ts';
	const { label: say, title, t } = useI18n();
	import { competitionRegulations, get, keys, printed, put } from '@fency/rules/competition';
	import { isTeamCompetition } from '@fency/rules/events';
	import { localDay } from '../competition/competition-helpers.ts';
	import { PhoneSessionStore } from '../stores/phone-session.svelte.ts';
	import BestOfNineBout from './BestOfNineBout.svelte';
	import Bout from './Bout.svelte';
	import Desk from './Desk.svelte';
	import TeamBout from './TeamBout.svelte';
	import { refereeViewData, type Job, type RefereeEvent, type Run } from './jobs.ts';

	type PaymentStatus = 'paid' | 'free' | 'refunded' | 'disputed';

	let {
		competition,
		events,
		payments = {},
		desk = false,
		aliases,
		me,
		postLog,
		accountGate,
		devicePrefix,
		streamBase = '',
		streamToken = '',
		onrevoked,
		header
	}: {
		competition: { id: string; name: string };
		events: RefereeEvent[];
		payments?: Record<string, PaymentStatus>;
		desk?: boolean;
		aliases?: Record<string, string[]>;
		me: { id: string; label: string };
		accountGate?: AccountGate;
		postLog: (init: RequestInit) => Promise<Response>;
		devicePrefix?: string;
		streamBase?: string;
		streamToken?: string;
		onrevoked?: () => void;
		header?: Snippet;
	} = $props();

	const session = new PhoneSessionStore(() => ({
		competitionId: competition.id,
		actor: me.id,
		postLog,
		accountGate,
		devicePrefix,
		streamBase,
		streamToken,
		pollMs: 3000,
		onRevoked: onrevoked
	}));

	$effect(() => session.connect());

	const log = $derived(session.log);
	const ready = $derived(session.ready);
	const connected = $derived(session.connected);
	const waiting = $derived(session.waiting);
	const refused = $derived(session.refused);
	const receipt = $derived(session.receipt);
	function send(run: Run, hits: [number, number], winner: 0 | 1) {
		const team = isTeamCompetition(run.event);
		const sides = team ? run.teamSides : run.sides;
		const label = sides[0].name + ' ' + hits[0] + '–' + hits[1] + ' ' + sides[1].name;
		return session.result(team ? run.sendTeam(hits, winner) : run.send(hits, winner), label);
	}

	const derivedView = $derived(refereeViewData(log, events, me, say, t));
	const mine = $derived(derivedView.mine);
	const jobs = $derived(derivedView.jobs);
	const review = $derived(
		refused > 0 ||
			receipt?.state === 'review' ||
			receipt?.state === 'failed' ||
			jobs.some((job) => job.bouts.some((b) => b.asked))
	);
	const theirs = $derived(derivedView.theirs);
	const some = $derived(mine.some((event) => event.pools.length || event.bouts.length));

	const barred = (bout: Run) =>
		bout.sides.find((side) =>
			bout.given.some((card) => card.colour === 'black' && card.fencer === side.id)
		);
	let opened = $state<string | null>(null);
	const OPEN = $derived(`fency-open-${competition.id}`);
	let restored = false;
	$effect(() => {
		if (!ready || restored) return;
		restored = true;
		opened = sessionStorage.getItem(OPEN);
	});
	const show = (bout: string | null) => {
		opened = bout;
		if (bout) sessionStorage.setItem(OPEN, bout);
		else sessionStorage.removeItem(OPEN);
	};
	const begun = $derived(
		new Set(
			ready && !opened
				? jobs
						.flatMap((job) => job.bouts)
						.filter((bout) => (localStorage.getItem(`fency-bout-${bout.id}`) ?? '[]') !== '[]')
						.map((bout) => bout.id)
				: []
		)
	);
	const open = $derived(jobs.flatMap((job) => job.bouts).find((bout) => bout.id === opened));

	const rules = $derived(open && competitionRegulations(log, open.event.id));

	const gone = $derived.by(() => {
		if (!ready || !opened || open) return null;
		const [place, key] = opened.split('|');
		const found = mine.flatMap((event) => event.every).find((one) => one.place === place);
		const bout = found && 'bouts' in found && found.bouts.find((one) => one.key === key);
		const out = bout && [bout.right, bout.left].find((fencer) => fencer.out);
		if (out)
			return t('value1_has_value2_d62abe', {
				value1: out.name,
				value2: out.out === 'excluded' ? t('been_excluded_3f47e6') : t('withdrawn_fd60c4')
			});
		const what = found && 'bouts' in found ? 'pool' : t('bout_3c9175');
		const now = found && !theirs(found.where) && printed(found.where.referee);
		return t('the_value1_you_a23a15', {
			value1: what,
			value2: now ? t('has_been_given_5473a8', { value1: now }) : t('is_no_longer_318bcb')
		});
	});

	type InstallPromptEvent = Event & {
		prompt: () => Promise<void>;
		userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
	};
	const INSTALL_DISMISSED_KEY = 'fency-referee-install-dismissed';
	let installPrompt = $state<InstallPromptEvent | null>(null);
	let showIosHint = $state(false);
	let installDismissed = $state(false);

	const onBeforeInstall = (event: Event) => {
		event.preventDefault();
		installPrompt = event as InstallPromptEvent;
	};
	const onInstalled = () => {
		installPrompt = null;
		showIosHint = false;
	};

	$effect(() => {
		if (typeof window === 'undefined') return;
		const standalone =
			window.matchMedia?.('(display-mode: standalone)').matches ||
			(navigator as Navigator & { standalone?: boolean }).standalone === true;
		if (standalone) return;
		try {
			if (localStorage.getItem(INSTALL_DISMISSED_KEY) === '1') {
				installDismissed = true;
				return;
			}
		} catch {
			// Ignore storage errors.
		}
		const ua = navigator.userAgent ?? '';
		const isIos = /iPhone|iPad|iPod/i.test(ua);
		const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
		if (isIos && isSafari) showIosHint = true;

		window.addEventListener('beforeinstallprompt', onBeforeInstall);
		window.addEventListener('appinstalled', onInstalled);
		return () => {
			window.removeEventListener('beforeinstallprompt', onBeforeInstall);
			window.removeEventListener('appinstalled', onInstalled);
		};
	});

	async function triggerInstall() {
		if (!installPrompt) return;
		const promptEvent = installPrompt;
		installPrompt = null;
		await promptEvent.prompt();
		await promptEvent.userChoice.catch(() => {});
	}

	function dismissInstall() {
		installDismissed = true;
		installPrompt = null;
		showIosHint = false;
		try {
			localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
		} catch {
			// Ignore storage errors.
		}
	}
</script>

<svelte:head
	><title
		>{t(desk ? 'desk_title' : 'refereeing_value1_8b8c15', {
			value1: competition.name
		})}</title
	></svelte:head
>

{#if !open && header}{@render header()}{/if}
<main class="narrow" class:scoring={!!open}>
	{#if !open}<h1>{competition.name}</h1>{/if}
	{#if !open || !ready || !connected || waiting > 0}
		<p class="status" class:pending={!connected || waiting > 0 || review} role="status">
			{#if !ready}
				{t('opening_this_phones_90c691')}
			{:else if review}
				<strong>{receipt?.state === 'failed' ? t('ref_save_failed') : t('ref_review')}</strong>
				{#if receipt?.state === 'review' || receipt?.state === 'failed'}
					· {receipt.label}{/if}
			{:else if receipt?.state === 'saving'}
				{t('saving_23e392')}
			{:else if receipt?.state === 'saved'}
				<strong>{t('ref_phone')}</strong> · {receipt.label}
				{#if waiting > 1}{t('value1_to_send_b7e26a', { value1: waiting })}{/if}
				{#if !connected}<br />{t('no_connection_82de3a')}{/if}
			{:else if !waiting && receipt?.state === 'received'}
				<strong>{devicePrefix ? t('ref_desk') : t('ref_cloud')}</strong> · {receipt.label}
				{#if !connected}<br />{t('no_connection_82de3a')}{/if}
			{:else if !connected && !waiting}
				<strong>{t('no_connection_82de3a')}</strong>
			{:else if connected && !waiting}
				{desk ? t('desk_as') : t('refereeing_as_f74338')} <strong>{me.label}</strong>{t(
					'everything_is_sent_842627'
				)}
			{:else}
				{#if !connected}<strong>{t('no_connection_82de3a')}</strong>{/if}
				{t('saved_on_this_ebe1cc', {
					value1: waiting ? t('value1_to_send_b7e26a', { value1: waiting }) : ''
				})}
			{/if}
		</p>
	{/if}

	{#if !open && !desk && !installDismissed && (installPrompt || showIosHint)}
		<div class="install-bar">
			{#if installPrompt}
				<button type="button" class="button quiet" onclick={triggerInstall}>
					{t('ref_install_app')}
				</button>
			{:else}
				<span>{t('ref_install_ios_hint')}</span>
			{/if}
			<button type="button" class="link-button" onclick={dismissInstall}>
				{t('live_alerts_dismiss')}
			</button>
		</div>
	{/if}

	{#if refused}
		<p class="error" role="alert">{t('something_you_sent_61e2f3')}</p>
	{/if}

	{#if gone}
		<p class="error">
			<span role="alert">{gone}</span>
			<button class="link-button" onclick={() => show(null)}>{t('ok_565339')}</button>
		</p>
	{/if}

	{#if desk}
		{#if ready}<Desk
				{aliases}
				{log}
				{events}
				{payments}
				set={(writes) => session.write(writes)}
			/>{/if}
	{:else if open}
		{#key open.id}
			{#if open.event.format === 'best_of_9'}
				<BestOfNineBout
					eventId={open.event.id}
					matchId={open.matchId}
					stageHits={open.target}
					title={open.title}
					sides={open.teamSides}
					epee={open.event.weapon === 'epee'}
					saved={open.kept ? [open.kept.hits[1], open.kept.hits[0]] : null}
					{log}
					onwrites={(writes) => session.write(writes)}
					onresult={(victories, winner) => send(open, victories, winner)}
					onclose={() => show(null)}
				/>
			{:else if isTeamCompetition(open.event)}
				<TeamBout
					eventId={open.event.id}
					matchId={open.matchId}
					title={open.title}
					sides={open.teamSides}
					epee={open.event.weapon === 'epee'}
					{log}
					onwrites={(writes) => session.write(writes)}
					onresult={(hits, winner) => send(open, hits, winner)}
					onclose={() => show(null)}
				/>
			{:else}
				<Bout
					title={open.title}
					sides={open.sides}
					target={open.target}
					epee={open.event.weapon === 'epee'}
					weapon={open.event.weapon}
					isDe={open.isDe}
					seeds={open.seeds}
					poolPCards={open.poolPCards}
					poolRanks={open.poolRanks}
					kept={open.kept}
					cards={open.given.filter((one) =>
						one.boutId ? one.boutId === open.boutId : one.at === open.at
					)}
					storage="fency-bout-{open.id}"
					onresult={(hits, winner) => send(open, hits, winner)}
					boutId={open.boutId}
					cardGuide={rules?.cardGuide}
					groupNeeded={rules?.authority === 'FIE'}
					oncard={(id, fencer, colour, offence) =>
						session.write([
							put('card', open.event.id, id, {
								fencer,
								colour,
								at: open.at,
								boutId: open.boutId,
								by: me.label,
								...(offence && !colour.startsWith('p-') ? { offence } : {}),
								...(colour === 'black' ? { issued: localDay() } : {})
							})
						])}
					onback={(id) => {
						const event = open.event.id;
						const card = get(session.log, 'card', event, id);
						if (
							!card ||
							card.appeal ||
							card.reported ||
							session.log.get(keys.card(event, id))?.length !== 1
						)
							return;
						if (card.boutId ? card.boutId !== open.boutId : card.at !== open.at) return;
						return session.write([put('card', event, id, null)]);
					}}
					onclose={() => show(null)}
				/>
			{/if}
		{/key}
	{:else}
		{#if ready && !some}
			<p class="panel">{t('you_havent_been_6603d8')}</p>
		{/if}
		{#snippet line(job: Job & { next?: Run; after?: Run }, bout: Run)}
			<li class:next={bout === job.next}>
				{#if bout === job.next}
					<small>{begun.has(bout.id) ? t('in_progress_c1f88e') : t('next_on_the_c26259')}</small>
				{/if}
				<span class="who">
					<span class:won={bout.kept?.winner === 1}>{bout.sides[1].name}</span>
					<span class="result" class:kept={!!bout.kept}
						>{bout.kept ? `${bout.kept.hits[1]}–${bout.kept.hits[0]}` : t('v_4c9448')}</span
					>
					<span class:won={bout.kept?.winner === 0}>{bout.sides[0].name}</span>
				</span>
				{#if bout === job.after}<small class="stopped">{t('get_ready_9d54d3')}</small>{/if}
				{#if bout.asked}
					<small class="stopped"> {t('two_different_scores_c2e525')} </small>
				{/if}
				{#if barred(bout) && !bout.kept}
					<small class="stopped">
						{t('value1_has_a_2ad96e', { value1: barred(bout)!.name })}
					</small>
					{#if bout.given.some((card) => card.colour === 'black' && (card.boutId ? card.boutId === bout.boutId : card.at === bout.at))}
						<button class="link-button" onclick={() => show(bout.id)}>
							{t('open_the_bout_77418f')}
						</button>
					{/if}
				{:else if bout === job.next}
					<button class="button" onclick={() => show(bout.id)}>
						{begun.has(bout.id) ? t('carry_on_with_c9e506') : t('start_the_bout_1c2463')}
					</button>
				{:else if bout.kept}
					<button
						class="link-button"
						aria-label={t('correct_value1_against_5e1582', {
							value1: bout.sides[1].name,
							value2: bout.sides[0].name
						})}
						onclick={() => show(bout.id)}
					>
						{t('correct_aca01a')}
					</button>
				{/if}
			</li>
		{/snippet}
		{#each jobs as job (job.id)}
			{@const next = job.bouts.find((bout) => !bout.kept && !barred(bout))}
			{@const after = job.bouts.find((bout) => !bout.kept && !barred(bout) && bout !== next)}
			{@const now = job.bouts.filter(
				(bout) => bout === next || bout === after || bout.asked || (!bout.kept && barred(bout))
			)}
			{@const fenced = job.bouts.filter((bout) => bout.kept && !now.includes(bout))}
			{@const later = job.bouts.filter((bout) => !bout.kept && !now.includes(bout))}
			<article class="panel" aria-label={job.name}>
				<h2>{job.name}</h2>
				<p class="about">
					{title(job.event)}{job.bouts.length > 1
						? t('value1_of_value2_8edf5b', {
								value1: job.bouts.filter((bout) => bout.kept).length,
								value2: job.bouts.length
							})
						: ''}
				</p>
				{#if job.bouts.length > 1}
					<progress
						value={job.bouts.filter((bout) => bout.kept).length}
						max={job.bouts.length}
						aria-label={job.name}
					></progress>
				{/if}
				<ol>
					{#each now as bout (bout.id)}{@render line({ ...job, next, after }, bout)}{/each}
				</ol>
				{#if later.length}
					<details>
						<summary>{t('value1_more_to_1017d9', { value1: later.length })}</summary>
						<ol>
							{#each later as bout (bout.id)}{@render line(job, bout)}{/each}
						</ol>
					</details>
				{/if}
				{#if fenced.length}
					<details>
						<summary>{t('value1_fenced_correct_4685a3', { value1: fenced.length })}</summary>
						<ol>
							{#each fenced as bout (bout.id)}{@render line(job, bout)}{/each}
						</ol>
					</details>
				{/if}
				{#if !next && job.bouts.length > 1}
					<p>{t('every_bout_is_8c456e')}</p>
				{/if}
			</article>
		{/each}
	{/if}
</main>

<style>
	.status {
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	.status:empty {
		display: none;
	}
	.status.pending {
		padding: var(--space-2);
		border: 1px solid var(--sun-border);
		border-radius: var(--radius);
		background: var(--sun-soft);
		color: var(--sun-ink);
	}
	.install-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		margin-top: var(--space-2);
		padding: 0.45rem 0.65rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--paper);
		font-size: var(--text-xs);
		line-height: 1.35;
		color: var(--ink-soft);
	}
	.install-bar > .link-button {
		flex-shrink: 0;
		white-space: nowrap;
	}
	progress {
		display: block;
		margin-bottom: var(--space-2);
	}
	.who {
		flex: 1 1 11rem;
		min-width: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center;
		gap: var(--space-1);
	}
	.who > span {
		overflow-wrap: anywhere;
		text-align: center;
	}
	.result {
		min-width: 4.5ch;
		text-align: center;
		font-variant-numeric: tabular-nums;
		color: var(--ink-soft);
	}
	.result.kept {
		padding: var(--space-0) var(--space-1);
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--ink);
		font-weight: 700;
		white-space: nowrap;
	}
	.next .who {
		flex-basis: 100%;
	}

	article {
		margin-top: var(--space-3);
	}

	.about {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1) var(--space-2);
		padding-block: var(--space-2);
		border-top: 1px solid var(--rule);
	}

	li > .link-button {
		flex-shrink: 0;
		white-space: nowrap;
	}

	.next {
		margin-block: var(--space-2);
		padding: var(--space-2);
		background: var(--mint-soft);
		border: 1px solid var(--control-border);
		border-radius: var(--radius-sm);
	}

	.next small {
		flex-basis: 100%;
	}

	.next .button {
		flex-basis: 100%;
		min-height: 3.5rem;
	}

	small {
		color: var(--ink-soft);
	}

	summary {
		padding-block: var(--space-2);
	}

	.won {
		font-weight: 700;
	}

	.stopped {
		flex-basis: 100%;
	}

	main.scoring {
		padding-block: var(--space-1) var(--space-2);
	}

	main.scoring .status {
		padding: 0.35rem 0.65rem;
		margin-bottom: var(--space-1);
		font-size: var(--text-xs);
	}
</style>
