<script lang="ts">
	import { Disclosure } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import type { CompetitionDetailData } from './data/api.ts';
	import type { CompetitionSessionStore } from './stores/tournament-session.svelte.ts';
	import { useDeskStatus } from './controllers/status-bar.svelte.ts';
	import { formatBackupTime } from './controllers/backups.svelte.ts';
	import { joinedPeers, recent, roleMessage } from './venue-activity.ts';
	import { handoff, latestScore, scoreAuthor, contact, type Duty } from './staff-handoff.ts';
	import TeamMatchSheet from './competition/TeamMatchSheet.svelte';
	let {
		data,
		session,
		join
	}: {
		data: CompetitionDetailData;
		session: CompetitionSessionStore;
		join: (ref?: string) => void;
	} = $props();
	const { t, title, path } = useI18n();
	const desk = useDeskStatus();
	const host = $derived(
		desk.localServer?.running && desk.localServer.competitionId === data.competition.id
			? desk.localServer
			: null
	);
	const peers = $derived(joinedPeers(host?.sessions ?? []));
	const active = $derived(peers.filter((p) => recent(Date.parse(p.lastSeenAt), desk.now)).length);
	const work = $derived(handoff(session.log, data.events, (writes) => session.write(writes)));
	const score = $derived(latestScore(session.log, data.events));
	const scoredEvent = $derived(score && data.events.find((e) => e.id === score.key.split('/')[1]));
	const author = $derived(
		score && scoreAuthor(score, host?.sessions ?? [], [...data.organisers, ...data.referees])
	);
	const assignments = $derived(
		work.duties.map((d) => {
			const ref = data.referees.find((r) => r.id === d.where.official && !r.desk && !r.lost);
			const seen = contact(
				peers.filter((p) => p.role === 'referee' && p.officialId === ref?.id),
				desk.now
			);
			return { d, ref, seen, name: ref?.name || ref?.email || d.where.referee };
		})
	);
	const expected = $derived(
		host && assignments.find((a) => a.ref && host.refereeCodes[a.ref.id] && !a.seen.last)
	);
	const vacant = $derived(assignments.find((a) => !a.name));
	const lineups = $derived(
		work.matches.flatMap((m) =>
			m.match.teams.map((team, i) => ({
				m,
				team,
				locked: m.locked[i],
				seen: contact(
					peers.filter(
						(p) => p.role === 'captain' && p.teamEventId === m.event.id && p.teamId === team.id
					),
					desk.now
				)
			}))
		)
	);
	const pending = $derived(lineups.filter((l) => !l.locked));
	const missing = $derived(pending[0]);
	let selected = $state<{ event: string; id: string } | null>(null);
	const opened = $derived(
		work.matches.find((m) => m.event.id === selected?.event && m.match.matchId === selected?.id)
	);
	function href(d: Duty) {
		return (
			path('/tournaments/' + data.competition.id + '/competitions/' + d.event.id) + '#' + d.tab
		);
	}
	function duty(d: Duty) {
		return [
			title(d.event),
			d.tab.startsWith('pools') ? t('pool_value1_29a55d', { value1: d.label }) : d.label,
			d.where.piste && t('piste_value1_53dc37', { value1: d.where.piste })
		]
			.filter(Boolean)
			.join(' · ');
	}
	function last(seen: ReturnType<typeof contact>) {
		return seen.active
			? t('staff_recent')
			: seen.last
				? t('venue_seen') + ' · ' + formatBackupTime(seen.last.lastSeenAt)
				: t('staff_not_joined');
	}
</script>

{#if session.ready && (host || score || assignments.length || lineups.length)}
	<section id="staff-handoff" class="work-section" aria-label={t('comp_tab_staff')}>
		{#if expected?.ref || missing || vacant || score}
			<div class="summary">
				{#if expected?.ref}
					{@const ref = expected.ref}
					<div>
						<strong>{expected.name} · {t('staff_not_joined')}</strong><small
							>{duty(expected.d)}</small
						>
					</div>
					<button class="button compact" type="button" onclick={() => join(ref.id)}
						>{t('team_captain_show_qr')}</button
					>
				{:else if missing}
					<div>
						<strong>{missing.team.name} · {t('team_captain_waiting_short')}</strong><small
							>{title(missing.m.event)} · {missing.m.match.heading}</small
						>
					</div>
					<button
						class="button compact"
						type="button"
						onclick={() => (selected = { event: missing.m.event.id, id: missing.m.match.matchId })}
						>{t('ux_review')}</button
					>
				{:else if vacant}
					<strong>{duty(vacant.d)}</strong><a class="button compact" href={href(vacant.d)}
						>{t('give_the_ready_a23b7d')}</a
					>
				{/if}
				{#if score}<div class="score">
						<span
							>{t('staff_last_score')} ·
							<strong>{author || t('opp2_device_unassigned')}</strong></span
						><small
							>{#if scoredEvent}{title(scoredEvent)} ·
							{/if}{formatBackupTime(score.at)}</small
						>
					</div>{/if}
			</div>
		{/if}
		{#if assignments.length}
			<Disclosure
				label={t('staff_assignments')}
				detail={t('staff_assignments_filled', {
					value1: assignments.filter((a) => a.name).length,
					value2: assignments.length
				})}
			>
				<div class="rows" class:remote={!host}>
					{#each assignments as a (a.d.event.id + '/' + a.d.tab + '/' + a.d.key)}
						<a href={href(a.d)}>{duty(a.d)}</a><strong>{a.name || '–'}</strong>
						{#if host}<span>{a.ref && host.refereeCodes[a.ref.id] ? last(a.seen) : ''}</span>
							<span
								>{#if a.ref && host?.refereeCodes[a.ref.id]}<button
										class="link-button"
										type="button"
										onclick={() => join(a.ref?.id)}>{t('team_captain_show_qr')}</button
									>{/if}</span
							>{/if}
					{/each}
				</div>
			</Disclosure>
		{/if}
		{#if lineups.length}
			<Disclosure
				label={t('team_captain_access_button')}
				detail={t('team_captain_locked_short') +
					' · ' +
					(lineups.length - pending.length) +
					' / ' +
					lineups.length}
			>
				<div class="rows">
					{#each lineups as l (l.m.event.id + '/' + l.m.match.matchId + '/' + l.team.id)}
						<span>{title(l.m.event)} · {l.m.match.heading}</span>
						<strong>{l.team.name}</strong>
						<span
							>{l.locked
								? t('team_captain_locked_short')
								: t('team_captain_waiting_short')}{#if host}<small>{last(l.seen)}</small>{/if}</span
						>
						<button
							type="button"
							class="link-button"
							onclick={() => (selected = { event: l.m.event.id, id: l.m.match.matchId })}
							>{t('ux_review')}</button
						>
					{/each}
				</div>
			</Disclosure>
		{/if}
		{#if host}
			<Disclosure
				label={t('venue_joined')}
				detail={t('venue_recent', { value1: active, value2: peers.length })}
			>
				<div class="rows">
					{#each peers as peer (peer.peerId)}
						<strong>{peer.label}</strong><span>{t(roleMessage[peer.role])}</span>
						<span>{last(contact([peer], desk.now))}</span><span
							>{t('local_server_device_writes', { value1: peer.entriesWritten })}</span
						>
					{/each}
				</div>
				{#if !peers.length}<p class="hint">{t('local_server_devices_none')}</p>{/if}
				<button class="link-button" type="button" onclick={() => join()}
					>{t('local_server_tab_desk')} · {t('team_captain_show_qr')}</button
				>
			</Disclosure>
		{/if}
	</section>
{/if}
{#if opened}
	<TeamMatchSheet
		competitionId={data.competition.id}
		event={opened.event.id}
		format={opened.event.format}
		eventTitle={title(opened.event)}
		log={session.log}
		matchId={opened.match.matchId}
		heading={opened.match.heading}
		teams={opened.match.teams}
		onwrites={(writes) => session.write(writes)}
		onsyncscore={opened.match.onsyncscore}
		onclose={() => (selected = null)}
	/>
{/if}

<style>
	#staff-handoff {
		container-type: inline-size;
		overflow-wrap: anywhere;
		margin-bottom: var(--space-3);
		border-bottom: 1px solid var(--rule);
	}
	.summary {
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
		padding-bottom: 0.75rem;
	}
	.score:only-child {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		width: 100%;
		justify-content: space-between;
	}
	.score:not(:only-child) {
		margin-inline-start: auto;
		text-align: end;
	}
	small {
		display: block;
		color: var(--ink-soft);
	}
	.rows {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1.2fr) minmax(0, 1.2fr) minmax(5rem, auto);
		gap: 0.75rem 1rem;
		align-items: center;
	}
	.rows.remote {
		grid-template-columns: 1fr 1fr;
	}
	.rows.remote > :nth-child(even),
	.rows > :nth-child(4n) {
		justify-self: end;
		text-align: end;
	}
	@container (max-width:38rem) {
		.score:not(:only-child) {
			width: 100%;
			text-align: start;
		}
		.rows {
			grid-template-columns: 1fr 1fr;
			row-gap: 0.375rem;
		}
		.rows > :nth-child(4n + 1),
		.rows > :nth-child(4n + 2) {
			border-top: 1px solid var(--rule);
			padding-top: 0.625rem;
		}
		.rows > :nth-child(even) {
			text-align: end;
		}
	}
</style>
