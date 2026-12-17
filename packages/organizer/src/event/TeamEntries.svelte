<script lang="ts">
	// Team entries & roster check-in for team events (FIE 45-touch relay, club & uni squads).
	// Writes team/<id>, present/<id>, member/<team>/<member>, and memberPresent/<team>/<member>.
	import { Autocomplete } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t, locale } = useI18n();
	import { tick } from 'svelte';
	import { put, type Fencer } from '@fency/rules/competition';
	import { title } from '@fency/rules/events';
	import type { State } from '@fency/rules/kept';
	import CaptainAccessModal from './CaptainAccessModal.svelte';
	import { createTeamEntriesController, type SiblingEvent } from './team-entries.svelte.ts';
	import TeamImport from './TeamImport.svelte';
	import TeamRoster from './TeamRoster.svelte';

	let {
		competitionId,
		event,
		eventTitle = '',
		events = [],
		log,
		entered,
		present,
		seeds,
		ready,
		drawnIn,
		set,
		id
	}: {
		competitionId: string;
		event: string;
		eventTitle?: string;
		events?: SiblingEvent[];
		log: State;
		entered: Fencer[];
		present: Fencer[];
		seeds: Map<string, number>;
		ready: boolean;
		drawnIn: Set<string>;
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
	} = $props();

	const ctrl = createTeamEntriesController({
		event: () => event,
		events: () => events,
		log: () => log,
		entered: () => entered,
		seeds: () => seeds,
		drawnIn: () => drawnIn,
		locale: () => locale,
		t,
		set: (sets) => set(sets),
		id: () => id()
	});

	const minimum = $derived(ctrl.minimum);

	export async function showMember(teamId: string, member: string) {
		ctrl.finding = '';
		if (!ctrl.expanded[teamId]) ctrl.toggleExpanded(teamId);
		await tick();
		const target =
			document.getElementById('member-' + teamId + '-' + member) ??
			document.getElementById('roster-' + teamId);
		target?.focus({ preventScroll: true });
		target?.scrollIntoView({ block: 'center' });
	}
	async function editTeam(teamId: string) {
		ctrl.editingTeam = teamId;
		await tick();
		document.getElementById('team-name')?.focus();
	}

	function saveTeam(submitted: SubmitEvent) {
		submitted.preventDefault();
		const form = submitted.currentTarget as HTMLFormElement;
		const saved = ctrl.saveTeamData({
			name: String(form.teamName.value ?? ''),
			club: String(form.club.value ?? ''),
			nation: String(form.nation.value ?? ''),
			rawRank: String(form.rank.value ?? '')
		});
		if (!saved) return;
		form.reset();
		form.teamName.focus();
	}
</script>

<h2 id="entries" class="sr-only">{t('team_entries_heading')}</h2>

{#if ctrl.hasFallback}
	<p class="hint" role="status">
		{t('team_fallback')} · {ctrl.fallbackSource ? title(ctrl.fallbackSource) : '–'}
		{#if !drawnIn.size}<button class="link-button" onclick={() => ctrl.useFallback(true)}
				>{t('undo_a8283a')}</button
			>{/if}
	</p>
{/if}

<div class="team-head">
	<p class="count">
		<strong>{present.length}</strong> / {ctrl.teamList.length}
		{t('team_checked_in_count')}
	</p>
	<div class="head-actions">
		{#if ctrl.anySeededOrRanked && ctrl.teamList.length >= 2}
			<label class="sorting">
				<span>{t('sort_by')}</span>
				<select bind:value={ctrl.sort}>
					<option value="seeding">{t('sort_by_seeding')}</option>
					<option value="name">{t('name_dcd1d5')}</option>
				</select>
			</label>
		{/if}
		{#if ctrl.checkable.some((one) => !one.present)}
			<button type="button" class="button quiet" onclick={() => ctrl.setEveryonePresent(true)}>
				{t('everyone_is_here_d33f87')}
			</button>
		{/if}
		{#if ctrl.checkable.some((one) => one.present)}
			<button type="button" class="link-button" onclick={() => ctrl.setEveryonePresent(false)}>
				{t('team_check_all_out')}
			</button>
		{/if}
		{#if ctrl.teamList.length >= 2 && !drawnIn.size}
			<button type="button" class="button quiet" onclick={ctrl.seedFromMembers}>
				{t('team_seed_top3_button')}
			</button>

			{#if ctrl.individualSources.length > 0}
				<div class="seed-event-group">
					<select
						aria-label={t('team_seed_from_event_placeholder')}
						bind:value={ctrl.seedSourceEvent}
					>
						<option value="">{t('team_seed_from_event_placeholder')}</option>
						{#each ctrl.individualSources as src (src.event.id)}
							<option value={src.event.id}>{title(src.event)}</option>
						{/each}
					</select>
					<button
						type="button"
						class="button quiet"
						disabled={!ctrl.seedSourceEvent}
						onclick={ctrl.seedFromIndividualEvent}
					>
						{t('team_seed_from_event_button')}
					</button>
					{#if ctrl.canFallback}<button
							class="button quiet"
							type="button"
							onclick={() => ctrl.useFallback()}>{t('team_fallback')}</button
						>{/if}
				</div>
			{/if}
		{/if}
		{#if ctrl.teamList.length > 0}
			<button type="button" class="button quiet" onclick={() => (ctrl.accessOpen = true)}>
				{t('team_captain_access_button')}
			</button>
		{/if}
	</div>
</div>

<TeamImport
	{event}
	{events}
	{log}
	teamList={ctrl.teamList}
	membersByTeam={ctrl.membersByTeam}
	{set}
	{id}
/>

<form class="work-section work-rule add-team" onsubmit={saveTeam}>
	<h3>{ctrl.editing ? t('team_edit_heading') : t('team_add_heading')}</h3>
	<div class="team-fields aligned-fields dense">
		<label class="field">
			<span class="work-label">{t('team_name_label')}</span>
			<input
				id="team-name"
				data-add={!ctrl.editing ? true : undefined}
				name="teamName"
				required
				maxlength="80"
				placeholder={t('team_name_placeholder')}
				value={ctrl.editing?.name ?? ''}
			/>
		</label>
		<div class="field">
			<label id="team-club-label" for="team-club">{t('club_72e81f')}</label>
			<Autocomplete
				id="team-club"
				name="club"
				maxlength={100}
				ariaLabelledby="team-club-label"
				value={ctrl.editing?.club ?? ''}
				options={ctrl.clubOptions}
			/>
		</div>
		<div class="field short">
			<label id="team-nation-label" for="team-nation">{t('nation_114113')}</label>
			<Autocomplete
				id="team-nation"
				name="nation"
				maxlength={3}
				ariaLabelledby="team-nation-label"
				value={ctrl.editing?.nation ?? ''}
				options={ctrl.nationOptions}
			/>
		</div>
		<label class="field short">
			<span class="work-label">{t('ranking_2ef9d5')}</span>
			<input name="rank" type="number" min="1" max="9999" value={ctrl.editing?.rank ?? ''} />
		</label>
		<div class="form-actions">
			<button class="button field-action"
				>{ctrl.editing ? t('save_the_change_d4566a') : t('team_add_button')}</button
			>
			{#if ctrl.editing}
				<button type="button" class="link-button" onclick={() => (ctrl.editingTeam = null)}>
					{t('card_cancel')}
				</button>
			{/if}
		</div>
	</div>
</form>

{#if ctrl.teamList.length > 5}
	<p class="find-box">
		<input
			type="search"
			bind:value={ctrl.finding}
			placeholder={t('team_filter_placeholder')}
			aria-label={t('team_filter_placeholder')}
		/>
	</p>
{/if}

{#if !ready}
	<p class="hint">{t('opening_this_laptops_bc820f')}</p>
{:else if !ctrl.teamList.length}
	<p class="hint">{t('team_entries_empty')}</p>
{:else}
	<ul class="teams">
		{#each ctrl.filtered as team (team.id)}
			{@const members = ctrl.membersByTeam.get(team.id) ?? []}
			{@const hereCount = ctrl.readyCount(members)}
			{@const isOpen = !!ctrl.expanded[team.id]}
			{@const locked = drawnIn.has(team.id)}
			{@const seed = seeds.get(team.id)}
			<li class="panel team-card" class:here={team.present}>
				<div class="team-row">
					<label class="checkin">
						<input
							type="checkbox"
							data-check={!team.present ? '' : undefined}
							checked={team.present}
							disabled={locked}
							onchange={(e) => set([put('present', event, team.id, e.currentTarget.checked)])}
						/>
						<span class="team-title">
							{#if seed}<span class="seed-pill">#{seed}</span>{/if}
							<strong class="work-name">{team.name}</strong>
							{#if team.club && team.club.trim().toLowerCase() !== team.name
										.trim()
										.toLowerCase()}<span class="meta">{team.club}</span>{/if}
							{#if team.nation}<span class="meta">{team.nation}</span>{/if}
							{#if team.rank}<span class="meta">{t('ranking_2ef9d5')} {team.rank}</span>{/if}
						</span>
					</label>
					<div class="team-controls">
						{#if !members.length}
							<span class="meta">{t('team_roster_empty')}</span>
						{:else if hereCount < minimum}
							<span class="squad-badge warn">
								{t('team_squad_short', {
									value1: hereCount,
									value2: members.length,
									value3: minimum
								})}
							</span>
						{:else}
							<span class="squad-badge">
								{t('team_squad_here', { value1: hereCount, value2: members.length })}
							</span>
						{/if}
						<button
							type="button"
							class="button quiet"
							id={'roster-' + team.id}
							aria-expanded={isOpen}
							onclick={() => ctrl.toggleExpanded(team.id)}
						>
							{isOpen ? t('team_hide_roster') : t('team_roster_button')}
						</button>
						<button type="button" class="link-button" onclick={() => editTeam(team.id)}>
							{t('team_edit_button')}
						</button>
						{#if !locked}
							<button type="button" class="link-button" onclick={() => ctrl.removeTeam(team.id)}>
								{t('remove_c3812f')}
							</button>
						{/if}
					</div>
				</div>

				{#if isOpen}
					<TeamRoster
						{event}
						{team}
						{members}
						clubOptions={ctrl.clubOptions}
						nationOptions={ctrl.nationOptions}
						{set}
						{id}
					/>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

{#if ctrl.accessOpen}
	<CaptainAccessModal
		{competitionId}
		{event}
		{eventTitle}
		teams={ctrl.teamList}
		{set}
		onclose={() => (ctrl.accessOpen = false)}
	/>
{/if}

<style>
	.team-head,
	.head-actions,
	.seed-event-group,
	.team-row,
	.team-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.team-head {
		justify-content: space-between;
		margin-bottom: var(--space-3);
	}
	.count {
		margin: 0;
	}
	.sorting {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.sorting select,
	.seed-event-group select,
	.head-actions .button {
		height: var(--target);
		min-height: var(--target);
	}
	.sorting select,
	.seed-event-group select {
		padding-block: 0;
	}
	.sorting select,
	.seed-event-group select {
		width: auto;
		max-width: 100%;
		min-width: 0;
	}
	.seed-event-group {
		gap: var(--space-1);
		max-width: 100%;
		min-width: 0;
	}
	.add-team {
		margin-bottom: var(--space-3);
	}
	.add-team h3 {
		margin: 0 0 var(--space-2);
		font-size: var(--text);
	}
	.team-fields {
		display: grid;
		grid-template-columns: minmax(10rem, 2fr) minmax(8rem, 1.3fr) 5.5rem 6rem auto;
		gap: var(--space-2);
		align-items: end;
	}
	@media (max-width: 68rem) {
		.team-fields {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.form-actions {
			grid-column: 1 / -1;
		}
	}
	@media (max-width: 34rem) {
		.team-fields {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.field {
		display: grid;
		gap: 0.25rem;
		min-width: 0;
		margin: 0;
		font-size: var(--text-sm);
	}
	.form-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: var(--target);
	}
	.form-actions .button {
		white-space: nowrap;
	}
	.find-box {
		max-width: 24rem;
		margin-bottom: var(--space-2);
	}
	.teams {
		display: grid;
		gap: var(--space-2);
		padding: 0;
		margin: 0;
		list-style: none;
	}
	.team-card {
		padding: var(--space-2) var(--space-3);
	}
	.team-card.here {
		border-inline-start: 3px solid var(--accent);
	}
	.team-row {
		justify-content: space-between;
	}
	.checkin {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
		cursor: pointer;
	}
	.checkin input[type='checkbox'] {
		flex-shrink: 0;
		width: 1rem;
		height: 1rem;
		margin: 0;
	}
	.team-title {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.4rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.seed-pill,
	.squad-badge {
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}
	.seed-pill {
		white-space: nowrap;
		font-weight: 700;
		color: var(--ink-soft);
	}
	.meta {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.squad-badge {
		overflow-wrap: anywhere;
		padding: 0.15rem 0.5rem;
		border-radius: var(--radius-xs);
		background: var(--mint-soft);
		color: var(--good);
		font-weight: 600;
	}
	.squad-badge.warn {
		background: var(--sun-soft);
		color: var(--sun-ink);
	}
</style>
