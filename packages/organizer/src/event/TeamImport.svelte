<script lang="ts">
	// Bulk team entry import: upload FIE Team XML (CompetitionParEquipes / BaseCompetitionParEquipes)
	// or AskFRED / Sport:80 CSV/TSV, paste quick roster lines, or build teams grouped
	// by club/nation from another individual event in the same competition.
	import { FileDropzone, SegmentedTabs, type SegmentedTab } from '@fency/design/ui';
	import WorksheetPicker from './WorksheetPicker.svelte';
	import { ImportFile } from './import-file.svelte.ts';
	import { useI18n } from '../i18n/index.ts';
	const { title, t } = useI18n();
	import { fencers, put } from '@fency/rules/competition';
	import {
		isTeamCompetition,
		type CompetitionFormat,
		type CompetitionParticipants,
		type Gender,
		type Weapon
	} from '@fency/rules/events';
	import type { State } from '@fency/rules/kept';
	import { generateCaptainCode, type Team, type TeamMember } from '@fency/rules/team';
	import {
		buildTeamsFromFencers,
		mergeTeamImport,
		parseTeamImport,
		type ImportedTeam
	} from '@fency/rules/team-import';

	type SiblingEvent = {
		id: string;
		weapon: Weapon;
		gender: Gender;
		category: string;
		participants?: CompetitionParticipants;
		format?: CompetitionFormat;
	};

	let {
		event,
		events,
		log,
		teamList,
		membersByTeam,
		set,
		id
	}: {
		event: string;
		events: SiblingEvent[];
		log: State;
		teamList: Team[];
		membersByTeam: ReadonlyMap<string, TeamMember[]>;
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
	} = $props();

	const sourceEvents = $derived(
		events
			.filter((one) => one.id !== event && !isTeamCompetition(one))
			.map((one) => ({ ...one, entered: fencers(log, one.id) }))
			.filter((one) => one.entered.length > 0)
	);

	let mode = $state<'file' | 'paste' | 'event'>('file');
	const file = new ImportFile();
	let pastedText = $state('');
	let pickedSource = $state('');
	let groupBy = $state<'club' | 'nation'>('club');
	let notice = $state('');
	let openState = $state<boolean>();

	const modeTabs = $derived<SegmentedTab<'file' | 'paste' | 'event'>[]>([
		{ value: 'file', label: t('team_import_tab_file') },
		{ value: 'paste', label: t('team_import_tab_paste') },
		...(sourceEvents.length ? [{ value: 'event' as const, label: t('team_import_tab_event') }] : [])
	]);

	const activeSourceId = $derived(
		sourceEvents.some((one) => one.id === pickedSource) ? pickedSource : (sourceEvents[0]?.id ?? '')
	);

	const parsed = $derived.by((): { teams: ImportedTeam[]; error?: string } => {
		if (mode === 'event') {
			const src = sourceEvents.find((one) => one.id === activeSourceId);
			return { teams: src ? buildTeamsFromFencers(src.entered, groupBy, 4) : [] };
		}
		const text = mode === 'file' ? file.text : pastedText;
		const res = parseTeamImport(text);
		return { teams: res.teams, error: res.error };
	});

	const plan = $derived(mergeTeamImport(teamList, membersByTeam, parsed.teams));
	const totalNewMembers = $derived(
		plan.newTeams.reduce((n, one) => n + one.members.length, 0) +
			plan.addMembers.reduce((n, one) => n + one.members.length, 0)
	);
	const hasWork = $derived(plan.newTeams.length > 0 || plan.addMembers.length > 0);

	function readFile(picked: File) {
		openState = true;
		notice = '';
		return file.read(picked);
	}

	function clearDraft() {
		if (mode === 'file') file.clear();
		if (mode === 'paste') pastedText = '';
	}

	function commit() {
		if (!hasWork) return;
		const writes: [string, unknown][] = [];
		const usedCodes = new Set(
			teamList.map((one) => one.captainCode).filter((c): c is string => !!c)
		);
		for (const team of plan.newTeams) {
			const teamId = id();
			const captainCode = generateCaptainCode(usedCodes);
			usedCodes.add(captainCode);
			writes.push(
				put('team', event, teamId, {
					name: team.name,
					club: team.club,
					nation: team.nation,
					rank: team.rank,
					captainCode
				})
			);
			for (const member of team.members) {
				const memberId = id();
				writes.push(
					put('member', event, teamId, memberId, member),
					put('memberPresent', event, teamId, memberId, true)
				);
			}
		}
		for (const patch of plan.addMembers) {
			for (const member of patch.members) {
				const memberId = id();
				writes.push(
					put('member', event, patch.teamId, memberId, member),
					put('memberPresent', event, patch.teamId, memberId, true)
				);
			}
		}
		void set(writes);
		openState = false;
		notice = t('team_import_done', { value1: plan.newTeams.length, value2: totalNewMembers });
		clearDraft();
	}
</script>

{#snippet body()}
	<SegmentedTabs
		items={modeTabs}
		bind:value={mode}
		variant="tabs"
		label={t('team_import_heading')}
		onchange={() => (notice = '')}
	/>

	{#if mode === 'file'}
		<FileDropzone
			accept=".xlsx,.xml,.csv,.tsv,.txt,text/xml,application/xml,text/csv,text/plain"
			fileName={file.name}
			regionLabel={t('team_import_heading')}
			inputLabel={t('import_drop_cta')}
			buttonLabel={t('import_drop_cta')}
			orLabel={t('import_drop_or')}
			hint={t('team_import_formats')}
			clearLabel={t('team_clear_file')}
			onfile={readFile}
			onclear={clearDraft}
		/>
		<WorksheetPicker
			{file}
			reset={() => {
				notice = '';
			}}
		/>
	{:else if mode === 'paste'}
		<textarea
			rows="4"
			bind:value={pastedText}
			aria-label={t('team_import_tab_paste')}
			placeholder={t('team_import_paste_placeholder')}></textarea>
	{:else}
		<div class="event-pick">
			<label class="pick-field">
				<span>{t('team_import_event_pick')}</span>
				<select value={activeSourceId} onchange={(e) => (pickedSource = e.currentTarget.value)}>
					{#each sourceEvents as src (src.id)}
						<option value={src.id}>{title(src)} ({src.entered.length})</option>
					{/each}
				</select>
			</label>
			<label class="pick-field">
				<span>{t('team_import_group_by')}</span>
				<select bind:value={groupBy}>
					<option value="club">{t('team_import_group_club')}</option>
					<option value="nation">{t('team_import_group_nation')}</option>
				</select>
			</label>
		</div>
	{/if}

	{#if mode === 'file' && file.failed}
		<p class="error" role="alert">
			{file.name} · {file.isWorkbook ? t('import_bad_workbook') : t('import_choose_other')}
		</p>
	{:else if parsed.error}
		<p class="error" role="alert">{parsed.error}</p>
	{:else if parsed.teams.length}
		<div class="preview">
			<p class="summary">
				<strong>
					{t('team_import_preview_summary', {
						value1: plan.newTeams.length,
						value2: totalNewMembers
					})}
				</strong>
				{#if plan.skippedTeams}
					<span class="hint">
						· {t('team_import_merged_note', { value1: plan.skippedTeams })}
					</span>
				{/if}
			</p>
			<ul class="preview-list">
				{#each parsed.teams.slice(0, 6) as team (team.name)}
					<li>
						<strong>{team.name}</strong>
						{#if team.club || team.nation}
							<span class="meta">{[team.club, team.nation].filter(Boolean).join(' · ')}</span>
						{/if}
						{#if team.members.length}
							<span class="members">
								{team.members.map((m) => `${m.given} ${m.family}`.trim()).join(', ')}
							</span>
						{/if}
					</li>
				{/each}
				{#if parsed.teams.length > 6}
					<li class="meta">
						{t('and_value1_more_77c14b', { value1: parsed.teams.length - 6 })}
					</li>
				{/if}
			</ul>
			<div class="preview-actions">
				{#if hasWork}
					<button type="button" class="button" onclick={commit}>
						{plan.newTeams.length
							? t('team_import_commit', { value1: plan.newTeams.length })
							: t('team_import_commit_members', { value1: totalNewMembers })}
					</button>
				{:else}
					<p class="hint">{t('team_import_none')}</p>
				{/if}
				{#if mode === 'paste'}
					<button type="button" class="link-button" onclick={clearDraft}>{t('card_cancel')}</button>
				{/if}
			</div>
		</div>
	{/if}
{/snippet}

<section
	class="work-section team-import"
	class:work-rule={!teamList.length}
	aria-labelledby="team-import-heading"
>
	{#if !teamList.length}
		<h3 id="team-import-heading">{t('team_import_heading')}</h3>
		{@render body()}
	{:else}
		<details
			class="import-fold"
			open={openState ?? false}
			ontoggle={(toggled) => (openState = toggled.currentTarget.open)}
		>
			<summary><h3 id="team-import-heading">{t('team_import_heading')}</h3></summary>
			{@render body()}
		</details>
	{/if}
	{#if notice}<p class="note" aria-live="polite">{notice}</p>{/if}
</section>

<style>
	.team-import {
		display: grid;
		gap: var(--space-2);
		margin-bottom: var(--space-3);
	}
	h3 {
		margin: 0;
		font-size: var(--text);
	}
	.import-fold {
		display: grid;
		gap: var(--space-2);
	}
	.import-fold > summary {
		cursor: pointer;
		font-weight: 700;
	}
	.import-fold > summary h3 {
		display: inline;
	}
	.preview-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.meta {
		margin: 0;
		max-width: none;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	textarea {
		width: 100%;
		min-height: 5.5rem;
		padding: var(--space-2);
		font-family: inherit;
		font-size: var(--text-sm);
		resize: vertical;
	}
	.event-pick {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
		gap: var(--space-2);
	}
	.pick-field {
		display: grid;
		gap: 0.25rem;
		font-size: var(--text-sm);
	}
	.preview {
		display: grid;
		gap: var(--space-2);
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	.summary,
	.note,
	.error {
		margin: 0;
		font-size: var(--text-sm);
	}
	.preview-list {
		display: grid;
		gap: 0.35rem;
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: var(--text-sm);
	}
	.preview-list li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.4rem;
	}
	.members {
		color: var(--ink-soft);
	}
</style>
