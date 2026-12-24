<script lang="ts">
	// Expandable squad member editor for one team inside TeamEntries.svelte.
	import { untrack } from 'svelte';
	import { Autocomplete, type AutocompleteOption } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import { put } from '@fency/rules/competition';
	import type { Team, TeamMember } from '@fency/rules/team';
	import { parseQuickRosterNames } from '@fency/rules/team-import';
	import {
		fencerSuggestionNames,
		fencerSuggestionOptions,
		type FencerSuggestion
	} from '../autocomplete.ts';

	let {
		event,
		team,
		members,
		country = '',
		ready = true,
		ask,
		clubOptions = [],
		nationOptions = [],
		set,
		id
	}: {
		event: string;
		team: Team;
		members: TeamMember[];
		country?: string;
		ready?: boolean;
		ask?: (path: string) => Promise<Response>;
		clubOptions?: readonly AutocompleteOption[];
		nationOptions?: readonly AutocompleteOption[];
		set: (sets: [string, unknown][]) => unknown;
		id: () => string;
	} = $props();

	let pasteOpen = $state(false);
	let pasteText = $state('');

	let family = $state('');
	let given = $state('');
	let memberClub = $state(untrack(() => team.club));
	let memberNation = $state(untrack(() => team.nation));
	let licence = $state('');
	let memberRank = $state<number | string | null>('');
	let lastTeamDefaults = untrack(() => ({ club: team.club, nation: team.nation }));

	$effect(() => {
		const nextClub = team.club;
		const nextNation = team.nation;
		if (untrack(() => memberClub) === lastTeamDefaults.club) memberClub = nextClub;
		if (untrack(() => memberNation) === lastTeamDefaults.nation) memberNation = nextNation;
		lastTeamDefaults = { club: nextClub, nation: nextNation };
	});

	// Debounced inline fencer lookup while typing a family name (same flow as EntryForm.svelte).
	let inlineMatches = $state<FencerSuggestion[]>([]);
	let lookupSeq = 0;
	let suppressLookupFor = '';
	let suggested = $state<{ club: string; nation: string; licence: string }>();

	$effect(() => {
		const fam = family.trim();
		const giv = given.trim();
		const query = [giv, fam].filter(Boolean).join(' ');
		const nation = memberNation.trim().toUpperCase() || country.trim().toUpperCase();
		const lookup = ask;
		if (!lookup || !ready || fam.length < 3 || query === suppressLookupFor) {
			lookupSeq++;
			inlineMatches = [];
			return;
		}
		inlineMatches = [];
		const seq = ++lookupSeq;
		const params = new URLSearchParams({ q: query, country });
		const timer = setTimeout(() => {
			if (/^[A-Z]{3}$/.test(nation)) params.set('nation', nation);
			void Promise.resolve()
				.then(() => lookup(`/fencers?${params}`))
				.then(async (response) => {
					if (!response.ok || seq !== lookupSeq) return;
					const body = (await response.json()) as { fencers?: FencerSuggestion[] };
					if (seq === lookupSeq && Array.isArray(body.fencers)) {
						inlineMatches = body.fencers;
					}
				})
				.catch(() => {});
		}, 250);
		return () => {
			clearTimeout(timer);
			lookupSeq++;
		};
	});

	const fencerDropdown = $derived(fencerSuggestionOptions(inlineMatches));

	function pickFencer(option: AutocompleteOption) {
		const key = `${option.value}\0${option.label ?? option.value}\0${option.detail ?? ''}`;
		const picked = fencerDropdown.byOption.get(key);
		if (!picked) return;
		const parsed = fencerSuggestionNames(picked);
		suppressLookupFor = [parsed.given, parsed.family].filter(Boolean).join(' ');
		family = parsed.family;
		given = parsed.given;
		const nextClub = picked.club || team.club;
		const nextNation = picked.nation || team.nation;
		const nextLicence = picked.licence || '';
		if (picked.club || suggested?.club === memberClub) memberClub = nextClub;
		if (picked.nation || suggested?.nation === memberNation) memberNation = nextNation;
		if (picked.licence || suggested?.licence === licence) licence = nextLicence;
		suggested = { club: nextClub, nation: nextNation, licence: nextLicence };
		inlineMatches = [];
	}

	function addMember(submitted: SubmitEvent) {
		submitted.preventDefault();
		const fam = family.trim();
		const giv = given.trim();
		if (!fam && !giv) return;
		const club = memberClub.trim() || team.club;
		const nation = (memberNation.trim() || team.nation).toUpperCase().slice(0, 3);
		const lic = licence.trim();
		const rawRank = String(memberRank ?? '').trim();
		const rank =
			rawRank && Number.isInteger(Number(rawRank)) && Number(rawRank) > 0 ? Number(rawRank) : null;
		const memberId = id();
		void set([
			put('member', event, team.id, memberId, {
				family: fam || giv,
				given: fam ? giv : '',
				club,
				nation,
				licence: lic,
				rank
			}),
			put('memberPresent', event, team.id, memberId, true)
		]);
		family = '';
		given = '';
		memberClub = team.club;
		memberNation = team.nation;
		licence = '';
		memberRank = '';
		suppressLookupFor = '';
		suggested = undefined;
		inlineMatches = [];
		document.getElementById(`roster-family-${team.id}`)?.focus();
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
									class="link-button danger"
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
		<form class="add-member aligned-fields dense" onsubmit={addMember}>
			<div class="m-field">
				<label id="roster-family-label-{team.id}" for="roster-family-{team.id}"
					>{t('ffe_family')}</label
				>
				<Autocomplete
					id="roster-family-{team.id}"
					name="family"
					options={fencerDropdown.options}
					filter={false}
					minChars={3}
					pattern=".*\S.*"
					required
					autocomplete="family-name"
					ariaLabelledby="roster-family-label-{team.id}"
					maxlength={60}
					bind:value={family}
					oninput={() => (suppressLookupFor = '')}
					onselect={pickFencer}
				/>
			</div>
			<label class="m-field">
				<span>{t('ffe_given')}</span>
				<input
					name="given"
					autocomplete="given-name"
					maxlength="60"
					bind:value={given}
					oninput={() => (suppressLookupFor = '')}
				/>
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
					bind:value={memberClub}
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
					bind:value={memberNation}
					options={nationOptions}
				/>
			</div>
			<label class="m-field">
				<span>{t('licence_field')}</span>
				<input name="licence" maxlength="40" bind:value={licence} />
			</label>
			<label class="m-field short">
				<span>{t('ranking_2ef9d5')}</span>
				<input name="memberRank" type="number" min="1" max="9999" bind:value={memberRank} />
			</label>
			<button class="button quiet field-action add-btn">{t('team_add_member_button')}</button>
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
	.add-btn {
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
