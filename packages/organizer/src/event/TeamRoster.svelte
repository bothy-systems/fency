<script lang="ts">
	// Expandable squad member editor for one team inside TeamEntries.svelte.
	import { Autocomplete, type AutocompleteOption } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { put } from '@fency/rules/competition';
	import type { Team, TeamMember } from '@fency/rules/team';
	import { parseQuickRosterNames } from '@fency/rules/team-import';

	let {
		event,
		team,
		members,
		clubOptions = [],
		nationOptions = [],
		set,
		id
	}: {
		event: string;
		team: Team;
		members: TeamMember[];
		clubOptions?: readonly AutocompleteOption[];
		nationOptions?: readonly AutocompleteOption[];
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
	} = $props();

	let pasteOpen = $state(false);
	let pasteText = $state('');

	function addMember(submitted: SubmitEvent) {
		submitted.preventDefault();
		const form = submitted.currentTarget as HTMLFormElement;
		const family = String(form.family.value ?? '').trim();
		const given = String(form.given.value ?? '').trim();
		if (!family && !given) return;
		const club = String(form.memberClub.value ?? '').trim() || team.club;
		const nation = (String(form.memberNation.value ?? '').trim() || team.nation)
			.toUpperCase()
			.slice(0, 3);
		const licence = String(form.licence.value ?? '').trim();
		const rawRank = String(form.memberRank.value ?? '').trim();
		const rank =
			rawRank && Number.isInteger(Number(rawRank)) && Number(rawRank) > 0 ? Number(rawRank) : null;
		const memberId = id();
		void set([
			put('member', event, team.id, memberId, {
				family: family || given,
				given: family ? given : '',
				club,
				nation,
				licence,
				rank
			}),
			put('memberPresent', event, team.id, memberId, true)
		]);
		form.reset();
		form.family.focus();
	}

	function addPasted(submitted: SubmitEvent) {
		submitted.preventDefault();
		const parsed = parseQuickRosterNames(pasteText, { club: team.club, nation: team.nation });
		if (!parsed.length) return;
		const writes: [string, unknown][] = [];
		for (const member of parsed) {
			const memberId = id();
			writes.push(
				put('member', event, team.id, memberId, member),
				put('memberPresent', event, team.id, memberId, true)
			);
		}
		void set(writes);
		pasteText = '';
		pasteOpen = false;
	}

	function removeMember(memberId: string) {
		void set([
			put('member', event, team.id, memberId, null),
			put('memberPresent', event, team.id, memberId, null)
		]);
	}
</script>

<div class="roster">
	{#if members.length}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide tables horizontally.) -->
		<div class="scroll" role="region" aria-label={team.name} tabindex="0">
			<table class="member-table">
				<thead>
					<tr>
						<th scope="col">{t('team_member_here')}</th>
						<th scope="col">{t('name_dcd1d5')}</th>
						<th scope="col">{t('club_72e81f')}</th>
						<th scope="col">{t('licence_field')}</th>
						<th scope="col" class="n">{t('ranking_2ef9d5')}</th>
						<th scope="col"><span class="sr-only">{t('remove_c3812f')}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each members as member (member.id)}
						<tr>
							<td>
								<input
									type="checkbox"
									checked={member.present}
									aria-label={member.name}
									onchange={(e) =>
										set([put('memberPresent', event, team.id, member.id, e.currentTarget.checked)])}
								/>
							</td>
							<th scope="row" tabindex="-1" id={'member-' + team.id + '-' + member.id}
								>{member.name}</th
							>
							<td>{member.club}</td>
							<td>{member.licence}</td>
							<td class="n">{member.rank ?? '–'}</td>
							<td class="right">
								<button
									type="button"
									class="link-button"
									aria-label="{t('remove_c3812f')}: {member.name}"
									onclick={() => removeMember(member.id)}
								>
									{t('remove_c3812f')}
								</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="hint">{t('team_roster_empty')}</p>
	{/if}

	{#if pasteOpen}
		<form class="paste-squad" onsubmit={addPasted}>
			<input
				type="text"
				bind:value={pasteText}
				placeholder={t('team_roster_paste_placeholder')}
				aria-label={t('team_roster_paste_toggle')}
			/>
			<button class="button quiet">{t('team_roster_paste_add')}</button>
			<button type="button" class="link-button" onclick={() => (pasteOpen = false)}>
				{t('card_cancel')}
			</button>
		</form>
	{:else}
		<form class="add-member" onsubmit={addMember}>
			<label class="m-field">
				<span>{t('ffe_family')}</span>
				<input name="family" autocomplete="family-name" required maxlength="60" />
			</label>
			<label class="m-field">
				<span>{t('ffe_given')}</span>
				<input name="given" autocomplete="given-name" maxlength="60" />
			</label>
			<div class="m-field">
				<label id="roster-club-label-{team.id}" for="roster-club-{team.id}"
					>{t('club_72e81f')}</label
				>
				<Autocomplete
					id="roster-club-{team.id}"
					name="memberClub"
					maxlength={100}
					ariaLabelledby="roster-club-label-{team.id}"
					defaultValue={team.club}
					value={team.club}
					options={clubOptions}
				/>
			</div>
			<div class="m-field short">
				<label id="roster-nation-label-{team.id}" for="roster-nation-{team.id}"
					>{t('nation_114113')}</label
				>
				<Autocomplete
					id="roster-nation-{team.id}"
					name="memberNation"
					maxlength={3}
					ariaLabelledby="roster-nation-label-{team.id}"
					defaultValue={team.nation}
					value={team.nation}
					options={nationOptions}
				/>
			</div>
			<label class="m-field">
				<span>{t('licence_field')}</span>
				<input name="licence" maxlength="40" />
			</label>
			<label class="m-field short">
				<span>{t('ranking_2ef9d5')}</span>
				<input name="memberRank" type="number" min="1" max="9999" />
			</label>
			<button class="button quiet add-btn">{t('team_add_member_button')}</button>
		</form>
		<p class="roster-foot">
			<button type="button" class="link-button" onclick={() => (pasteOpen = true)}>
				{t('team_roster_paste_toggle')}
			</button>
		</p>
	{/if}
</div>

<style>
	.roster {
		margin-top: var(--space-2);
		padding-top: var(--space-2);
		border-top: 1px solid var(--rule);
	}
	.member-table {
		width: 100%;
		border-collapse: collapse;
		margin-bottom: var(--space-2);
		font-size: var(--text-sm);
	}
	.member-table th,
	.member-table td {
		padding: 0.4rem 0.45rem;
		border-bottom: 1px solid var(--rule);
		text-align: start;
		vertical-align: middle;
	}
	.member-table th:first-child,
	.member-table td:first-child {
		width: 3rem;
		text-align: center;
	}
	.member-table input[type='checkbox'] {
		display: block;
		width: 1.5rem;
		height: 1.5rem;
		margin: 0 auto;
	}
	.member-table .right {
		text-align: end;
	}
	.add-member {
		display: grid;
		grid-template-columns:
			minmax(7rem, 1.3fr) minmax(6.5rem, 1.1fr) minmax(5rem, 1fr) 4.8rem minmax(6.5rem, 1.1fr)
			5rem auto;
		gap: var(--space-1);
		align-items: end;
	}
	@media (max-width: 70rem) {
		.add-member {
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
		}
	}
	.m-field {
		display: grid;
		gap: 0.2rem;
		min-width: 0;
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.m-field input {
		height: var(--target);
		min-height: var(--target);
		padding-block: 0;
	}
	.add-btn {
		height: var(--target);
		min-height: var(--target);
		white-space: nowrap;
	}
	.roster-foot {
		margin: var(--space-1) 0 0;
		max-width: none;
		font-size: var(--text-sm);
	}
	.paste-squad {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.paste-squad input {
		flex: 1 1 14rem;
		min-width: 0;
		height: var(--target);
		min-height: var(--target);
		padding-block: 0;
	}
	.paste-squad .button {
		height: var(--target);
		min-height: var(--target);
	}
</style>
