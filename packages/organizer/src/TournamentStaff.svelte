<script lang="ts">
	import RefereeEntry from './RefereeEntry.svelte';
	import SavedReferees from './SavedReferees.svelte';
	import { profile } from './referee-directory.ts';
	// Staff tab on Competition.svelte: Organisers and Referees & check-in desk, stacked cleanly
	// with metadata pills, inline editing, compact weapon toggles, smart club/nation autocomplete,
	// and FIE XML dropzone import.
	import { Autocomplete, InputAction } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t, locale } = useI18n();
	import { meant, type CompetitionFormat, type Gender, type Weapon } from '@fency/rules/events';
	import type { State } from '@fency/rules/kept';
	import { parseWeapons } from '@fency/rules/referee-draw';
	import { nationAutocompleteOptions } from './autocomplete.ts';
	import { useOrganizer, type Competition, type CompetitionPerson } from './organizer.ts';
	import RefereeFieFields from './RefereeFieFields.svelte';
	import RefereeImport from './RefereeImport.svelte';
	import RefereeUsage from './RefereeUsage.svelte';

	let {
		fencerClubs = [],
		competition,
		settled,
		organisers,
		referees,
		events = [],
		log,
		inviting = '',
		refereeing = '',
		act
	}: {
		fencerClubs?: (string | undefined)[];
		competition: Competition;
		settled: (retry: boolean) => Promise<unknown>;
		organisers: CompetitionPerson[];
		referees: CompetitionPerson[];
		events?: {
			id: string;
			weapon: Weapon;
			gender: Gender;
			category: string;
			format?: CompetitionFormat;
		}[];
		log?: State;
		inviting?: string;
		refereeing?: string;
		act: (action: string) => (event: SubmitEvent) => Promise<void>;
	} = $props();

	const organizer = useOrganizer();
	import { refereeClubs } from './referee-clubs.svelte.ts';
	const clubOptions = refereeClubs(
		() => competition.country,
		() => [...fencerClubs, ...referees.map((person) => person.club)]
	);
	const nationOptions = $derived(
		nationAutocompleteOptions({
			locale,
			preferred: [competition.country, ...referees.map((r) => r.nation)],
			nearbyGroup: t('country_group_nearby'),
			allGroup: t('country_group_all')
		})
	);

	let addWeapons = $state<string[]>([]);
	let editingId = $state<string | null>(null);
	let editWeapons = $state<string[]>([]);

	function startEdit(referee: CompetitionPerson) {
		editingId = referee.id;
		editWeapons = parseWeapons(referee.weapons);
	}

	async function saveEdit(submitted: SubmitEvent) {
		await act('update_referee')(submitted);
		editingId = null;
	}

	let email = $state('');
	let name = $state('');
	let desk = $state(false);
	const invitingReferee = $derived(desk || !!email.trim());

	async function submitAdd(submitted: SubmitEvent) {
		await act('referee')(submitted);
		addWeapons = [];
	}

	let copiedRefLink = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	async function copyRefereeLink() {
		const path = `${organizer.base}/referee/${competition.id}`;
		const url = typeof window !== 'undefined' ? new URL(path, window.location.origin).href : path;
		try {
			await navigator.clipboard?.writeText(url);
			copiedRefLink = true;
			clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => {
				copiedRefLink = false;
			}, 2500);
		} catch {
			// Ignore clipboard failures in restricted contexts.
		}
	}

	const formatWeapons = (raw?: string) => parseWeapons(raw).join(' · ');
	const categoryLabel = (code?: string) => {
		const c = (code ?? '').trim().toUpperCase();
		if (c === 'A') return t('referee_category_fie_a');
		if (c === 'B') return t('referee_category_fie_b');
		if (c === 'P') return t('referee_category_fie_p');
		if (c === 'N') return t('referee_category_national');
		return c;
	};
</script>

<!-- An address that was never signed in with and looks mistyped: the email may have gone nowhere. -->
{#snippet slip(invited: { name: string; email: string; lost: boolean })}
	{#if invited.lost}
		<small class="slip" role="note">{t('the_email_to_ec7ce9')}</small>
	{:else if !invited.name && meant(invited.email)}
		<small class="slip" role="note">
			{t('did_you_mean_d84abc', { value1: meant(invited.email) })}
		</small>
	{/if}
{/snippet}

<div class="staff-stack">
	<section class="work-section" id="organisers" aria-labelledby="organisers-title">
		<header class="section-head">
			<h2>
				<span id="organisers-title">{t('organisers_0faa27')}</span>
				<span class="count-pill">{organisers.length}</span>
			</h2>
		</header>
		<ul class="roster">
			{#each organisers as organiser (organiser.id)}
				<li>
					<div class="person">
						<div class="person-main">
							<strong>{organiser.name || t('not_signed_in_797c5b')}</strong>
							<span class="sub">{organiser.email}</span>
						</div>
						{@render slip(organiser)}
					</div>
					<form onsubmit={act('dismiss')}>
						<input type="hidden" name="account" value={organiser.id} />
						<button
							class="link-button"
							aria-label={t('take_off_value1_4671f3', { value1: organiser.email })}
							>{t('take_off_c2ed15')}</button
						>
					</form>
				</li>
			{/each}
		</ul>
		<form class="invite compact-invite" onsubmit={act('invite')}>
			<div class="field">
				<label for="email">{t('add_an_organiser_eeb424')}</label>
				<InputAction>
					<input
						id="email"
						name="email"
						type="email"
						autocomplete="off"
						required
						maxlength="200"
						defaultValue={inviting}
					/>
					<button class="button quiet">{t('add_them_aa43c4')}</button>
				</InputAction>
			</div>
		</form>
	</section>

	<section class="work-section" id="referees" aria-labelledby="referees-title">
		<header class="section-head">
			<h2>
				<span id="referees-title">{t('referees_dde5e7')}</span>
				<span class="count-pill">{referees.length}</span>
			</h2>
			<div class="head-links">
				<button type="button" class="button quiet compact" onclick={copyRefereeLink}>
					{copiedRefLink ? t('ref_link_copied') : t('ref_copy_link')}
				</button>
				<a
					class="button quiet compact"
					href={`${organizer.base}/referee/${competition.id}`}
					target={organizer.base && '_blank'}
				>
					{t('the_referees_page_bb5cf5')}
				</a>
				<a
					class="button quiet compact"
					href={`${organizer.base}/referee/${competition.id}?desk`}
					target={organizer.base && '_blank'}
				>
					{t('desk_page')}
				</a>
			</div>
		</header>

		<SavedReferees
			competitionId={competition.id}
			{settled}
			roster={referees
				.filter((person) => !person.desk && person.name)
				.map((person) => ({ id: person.id, ...profile(person.name, person) }))}
		/>
		{#if referees.length}
			<ul class="roster">
				{#each referees as referee (referee.id)}
					{@const importedOnly = referee.email.endsWith('.invalid')}
					{@const weaponSummary = formatWeapons(referee.weapons)}
					<li class:editing={editingId === referee.id}>
						{#if editingId === referee.id}
							<form class="edit-form" onsubmit={saveEdit}>
								<input type="hidden" name="account" value={referee.id} />
								<input type="hidden" name="weapons" value={editWeapons.join(',')} />
								<div class="edit-head">
									<strong>{referee.name || t('not_signed_in_797c5b')}</strong>
									{#if !importedOnly}<span class="sub">{referee.email}</span>{/if}
								</div>
								<div class="fie-grid edit-grid">
									<div class="field">
										<label for={`edit-club-${referee.id}`}>{t('their_club_d84038')}</label>
										<Autocomplete
											id={`edit-club-${referee.id}`}
											name="club"
											maxlength={100}
											defaultValue={referee.club ?? ''}
											options={clubOptions()}
										/>
									</div>
									<RefereeFieFields
										prefix={`edit-${referee.id}`}
										nation={referee.nation ?? ''}
										category={referee.category ?? ''}
										licence={referee.licence ?? ''}
										{nationOptions}
										bind:weapons={editWeapons}
									/>
								</div>
								<div class="edit-foot">
									{#if !importedOnly || referee.desk}<label class="desk-check">
											<input type="checkbox" name="desk" value="yes" checked={!!referee.desk} />
											{t('desk_checkbox')}
										</label>{/if}
									<div class="row-actions">
										<button class="button compact">{t('save_the_change_d4566a')}</button>
										<button type="button" class="link-button" onclick={() => (editingId = null)}
											>{t('card_cancel')}</button
										>
									</div>
								</div>
							</form>
						{:else}
							<div class="person">
								<div class="person-main">
									<strong>{referee.name || t('not_signed_in_797c5b')}</strong>
									{#if !importedOnly}<span class="sub">{referee.email}</span>{/if}
									{#if referee.club}<span class="sub">{referee.club}</span>{/if}
								</div>
								<div class="pills">
									{#if referee.division}<span class="pill">{referee.division}</span>{/if}
									{#if referee.nation}<span class="pill">{referee.nation}</span>{/if}
									{#if referee.category}<span class="pill accent"
											>{categoryLabel(referee.category)}</span
										>{/if}
									{#if weaponSummary}<span class="pill">{weaponSummary}</span>{/if}
									{#if referee.licence}<span class="licence">{referee.licence}</span>{/if}
									{#if referee.desk}<span class="pill desk">{t('desk_marker')}</span>{/if}
								</div>
								{#if !importedOnly}{@render slip(referee)}{/if}
							</div>
							<div class="row-actions">
								<button type="button" class="link-button" onclick={() => startEdit(referee)}>
									{t('team_edit_button')}
								</button>
								<form onsubmit={act('unreferee')}>
									<input type="hidden" name="account" value={referee.id} />
									<button
										class="link-button"
										aria-label={t('take_off_referee_9fd999', {
											value1: importedOnly ? referee.name : referee.email
										})}
									>
										{t('take_off_c2ed15')}
									</button>
								</form>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<RefereeEntry open={!!refereeing}
			><form class="add-ref" onsubmit={submitAdd}>
				<input type="hidden" name="weapons" value={addWeapons.join(',')} />
				<div class="add-primary">
					<div class="field">
						<label for="referee">{t('share_email')}</label>
						<input
							id="referee"
							name="email"
							type="email"
							autocomplete="off"
							maxlength="200"
							bind:value={email}
							disabled={!!name.trim()}
							required={invitingReferee}
						/>
					</div>
					<div class="field">
						<label for="referee-name">{t('name_dcd1d5')}</label>
						<input
							id="referee-name"
							name="name"
							autocomplete="off"
							maxlength="120"
							bind:value={name}
							disabled={invitingReferee}
							required={!invitingReferee}
						/>
					</div>
					<div class="field">
						<label for="referee-club">{t('their_club_d84038')}</label>
						<Autocomplete id="referee-club" name="club" maxlength={100} options={clubOptions()} />
					</div>
					<button class="button quiet field-action" disabled={!name.trim() && !email.trim()}
						>{invitingReferee ? t('team_captain_email_send') : t('pistes_add_button')}</button
					>
				</div>
				<label class="desk-check">
					<input
						type="checkbox"
						name="desk"
						value="yes"
						bind:checked={desk}
						disabled={!!name.trim()}
					/>
					{t('desk_checkbox')}
				</label>
				<details class="more">
					<summary>{t('referee_fie_details_summary')}</summary>
					<div class="fie-grid">
						<RefereeFieFields prefix="referee" {nationOptions} bind:weapons={addWeapons} />
					</div>
				</details>
			</form></RefereeEntry
		>

		<RefereeImport onsubmit={act('import_referees')} />
	</section>
</div>
{#if log}
	<RefereeUsage {log} {competition} {events} {referees} />
{/if}

<style>
	.staff-stack {
		display: grid;
		gap: var(--space-3);
	}
	.section-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	h2 {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		margin: 0;
	}
	.count-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.5rem;
		padding: 0.1rem 0.45rem;
		border-radius: var(--radius-xs);
		background: var(--surface);
		font-size: var(--text-sm);
		font-weight: 700;
		color: var(--ink-soft);
	}
	.head-links {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
	}
	.roster {
		margin: 0 0 var(--space-3);
		padding: 0;
		list-style: none;
	}
	.roster li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-1) var(--space-2);
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
	}
	.roster li.editing {
		display: block;
		background: var(--surface);
		margin-inline: calc(var(--space-2) * -1);
		padding: var(--space-2);
		border-radius: var(--radius-sm);
	}
	.person {
		display: grid;
		gap: 0.25rem;
		flex: 1 1 14rem;
		min-width: 0;
	}
	.person-main {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.25rem var(--space-2);
	}
	.sub {
		font-size: var(--text-sm);
		color: var(--ink-soft);
		overflow-wrap: anywhere;
	}
	.pills {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
	}
	.pills:empty {
		display: none;
	}
	.pill {
		display: inline-flex;
		align-items: center;
		padding: 0.12rem 0.45rem;
		border-radius: var(--radius-xs);
		background: var(--surface);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--ink);
		white-space: nowrap;
	}
	.pill.accent {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.pill.desk {
		background: var(--surface);
		color: var(--ink-soft);
	}
	.licence {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--ink-soft);
	}
	.row-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-shrink: 0;
	}
	.row-actions .link-button {
		font-size: var(--text-sm);
		font-weight: 400;
		color: var(--ink-soft);
	}
	.compact-invite {
		max-width: 30rem;
	}
	.add-ref {
		display: grid;
		gap: var(--space-2);
	}
	.add-primary {
		display: grid;
		grid-template-columns: minmax(13rem, 1.4fr) minmax(10rem, 1fr) minmax(9rem, 1fr) minmax(
				8rem,
				max-content
			);
		gap: var(--space-2);
		align-items: end;
	}
	@media (max-width: 68rem) {
		.add-primary {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 36rem) {
		.add-primary {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.add-primary input:disabled {
		background: var(--surface);
		border-color: var(--rule);
		cursor: not-allowed;
	}
	.add-primary .field,
	.fie-grid .field {
		margin: 0;
		min-width: 0;
	}
	.desk-check {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		font-size: var(--text-sm);
	}
	.more summary {
		cursor: pointer;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--ink-soft);
	}
	.fie-grid {
		display: grid;
		grid-template-columns: 7.5rem minmax(9rem, 1fr) minmax(9rem, 1fr) auto;
		gap: var(--space-2);
		align-items: end;
		margin-top: var(--space-2);
	}
	.fie-grid.edit-grid {
		grid-template-columns: minmax(9rem, 1fr) 7.5rem minmax(8.5rem, 1fr) minmax(8.5rem, 1fr) auto;
	}
	@media (max-width: 72rem) {
		.fie-grid,
		.fie-grid.edit-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 36rem) {
		.fie-grid,
		.fie-grid.edit-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.edit-form {
		display: grid;
		gap: var(--space-2);
	}
	.edit-head,
	.edit-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.slip {
		display: block;
		font-weight: 700;
		color: var(--bad);
	}
</style>
