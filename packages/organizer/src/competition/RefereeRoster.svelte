<script lang="ts">
	import RefereeEntry from '../RefereeEntry.svelte';
	import SavedReferees from '../SavedReferees.svelte';
	import { profile } from '../referee-directory.ts';
	import { tick } from 'svelte';
	import { Autocomplete, Modal } from '@fency/design/ui';
	import { randomId } from '@fency/rules/id';
	import { refereeName } from '@fency/rules/referee-identity';
	import { useI18n } from '../i18n/index.ts';
	import { useOrganizer } from '../organizer.ts';
	import { refereeClubs } from '../referee-clubs.svelte.ts';
	import {
		formatRefereeCategory,
		formatRefereeWeapons,
		type People,
		type PickReferee
	} from './referee-roster.ts';
	const organizer = useOrganizer();
	const { t, path } = useI18n();
	let {
		fencerClubs = [],
		competitionId,
		country,
		people,
		settled,
		inline = false
	}: {
		fencerClubs?: (string | undefined)[];
		competitionId: string;
		country?: string | null;
		people: People;
		settled: (retry: boolean) => Promise<unknown>;
		inline?: boolean;
	} = $props();
	let opened = $state(false);
	let pick = $state<PickReferee>();
	let name = $state('');
	let club = $state('');
	let request: { id: string; name: string; club: string } | undefined;
	let editingId = $state('');
	let removing = $state('');
	let problem = $state('');
	let busy = $state(false);
	let pending = $state<{ id: string; remove: boolean }>();
	const editable = $derived(organizer.lan?.()?.mode !== 'client');
	const existing = $derived(
		people.filter(
			(person) => person.id !== editingId && refereeName(person.label) === refereeName(name)
		)
	);
	const clubOptions = refereeClubs(
		() => (editable && (inline || opened) ? country : null),
		() => [...fencerClubs, ...people.map((person) => person.club)]
	);
	const uid = $props.id();
	function reset() {
		name = '';
		club = '';
		editingId = '';
		problem = '';
		removing = '';
		pending = undefined;
		request = undefined;
	}
	function startEdit(person: People[number]) {
		editingId = person.id;
		name = person.label;
		club = person.club ?? '';
		removing = '';
		problem = '';
	}
	let recovery = $state<string>();
	export function showSaved(id?: string) {
		show('');
		recovery = id ?? '';
	}
	export function show(initial: string, assign?: PickReferee) {
		reset();
		recovery = undefined;
		name = initial.slice(0, 120);
		pick = assign;
		opened = true;
	}
	function close() {
		if (!busy) {
			opened = false;
			pick = undefined;
			reset();
		}
	}
	async function verify(retry: boolean) {
		if (!pending || busy) return;
		busy = true;
		try {
			await settled(retry);
			await tick();
			const person = people.find((one) => one.id === pending?.id);
			if (
				pending.remove
					? !!person
					: !person || person.label !== request?.name || person.club !== request.club
			)
				return;
			if (pick && person) {
				pick({ referee: person.label, official: person.id });
				opened = false;
				pick = undefined;
			}
			reset();
		} finally {
			busy = false;
		}
	}
	async function save(body: FormData, remove = false) {
		if (busy || pending || !editable) return;
		busy = true;
		problem = '';
		const updating = !remove && !!editingId;
		if (!remove) {
			if (updating) {
				request = { id: editingId, name: name.trim(), club: club.trim() };
			} else if (!request || request.name !== name.trim() || request.club !== club.trim()) {
				// Only an unchanged retry may reuse a creation ID after a lost response.
				request = { id: randomId(), name: name.trim(), club: club.trim() };
			}
			body.set('id', request.id);
		}
		try {
			const { ok, answer } = await organizer.api.competitions.action(
				competitionId,
				remove ? 'unreferee' : updating ? 'update_roster_referee' : 'add_roster_referee',
				body
			);
			const id = remove ? removing : answer.id;
			if (!ok || !id) problem = answer.problem ?? t('this_laptop_couldnt_3f25c8');
			else pending = { id, remove };
		} catch {
			problem = t('this_laptop_couldnt_3f25c8');
		} finally {
			busy = false;
		}
		await verify(false);
	}
</script>

{#snippet content()}
	{#if editable}
		<p class="hint">{t('ref_scope')}</p>
		{#if !pick}
			<SavedReferees
				{recovery}
				{competitionId}
				{settled}
				roster={people.map((person) => ({ id: person.id, ...profile(person.label, person) }))}
			/>
		{/if}
		{#if pending}
			{#if !busy}<p role="alert">
					{t('ref_refresh')}
					<button type="button" class="link-button" onclick={() => verify(true)}
						>{t('try_again_5b5ded')}</button
					>
					<button type="button" class="link-button" onclick={reset}
						>{t('live_alerts_dismiss')}</button
					>
				</p>{/if}
		{/if}
		<RefereeEntry direct={!inline}>
			{#if !pending}
				<form
					onsubmit={(e) => {
						e.preventDefault();
						if (name.trim()) void save(new FormData(e.currentTarget));
					}}
				>
					<div>
						<label for={uid + '-name'}>{t('name_dcd1d5')}</label>
						<input
							id={uid + '-name'}
							name="name"
							bind:value={name}
							required
							maxlength="120"
							disabled={busy}
						/>
					</div>
					<div>
						<label for={uid + '-club'}>{t('their_club_d84038')}</label>
						<Autocomplete
							id={uid + '-club'}
							name="club"
							bind:value={club}
							maxlength={100}
							options={clubOptions()}
							disabled={busy}
						/>
					</div>
					{#if existing.length}<div class="hint" role="status">
							{t('ref_same')}
							{#each existing as person (person.id)}
								<div>
									{[person.label, person.club, person.nation, person.licence]
										.filter(Boolean)
										.join(' · ')}
								</div>
							{/each}
						</div>{/if}
					<button class="button" class:field-action={inline} disabled={busy || !name.trim()}
						>{editingId
							? t('save_the_change_d4566a')
							: pick
								? t('ref_add_assign')
								: inline
									? t('pistes_add_button')
									: t('add_this_referee_ecd05d')}</button
					>
					{#if editingId}
						<button type="button" class="link-button" onclick={reset}>{t('derive_close')}</button>
					{/if}
				</form>
			{/if}</RefereeEntry
		>
		{#if problem}<p role="alert">{problem}</p>{/if}
	{/if}
	{#if !pick}
		{#if !inline && organizer.account()}<a
				href={path('/tournaments/' + competitionId) + '#referees'}>{t('comp_tab_staff')} →</a
			>{/if}
		{#each people as person (person.id)}
			{@const category = formatRefereeCategory(person.category, t)}
			{@const weapons = formatRefereeWeapons(person.weapons, t)}
			{@const meta = [person.club, person.division, person.nation].filter(Boolean).join(' · ')}
			{@const identity = [person.label, person.club, person.division, person.nation, person.licence]
				.filter(Boolean)
				.join(' · ')}
			<div class="person">
				<div class="person-main">
					<strong>{person.label}</strong>
					{#if meta}<span class="sub">{meta}</span>{/if}
				</div>
				<div class="pills">
					{#if category}<span class="pill accent">{category}</span>{/if}
					{#if weapons}<span class="pill">{weapons}</span>{/if}
					{#if person.licence}<span class="licence">{person.licence}</span>{/if}
				</div>
				{#if editable && !organizer.account()}
					<div class="person-actions">
						<button
							class="link-button"
							disabled={busy || !!pending}
							type="button"
							onclick={() => startEdit(person)}>{t('team_edit_button')}</button
						>
						<button
							class="link-button"
							aria-label={removing === person.id
								? t('yes_remove_it_1ca134') + ' · ' + identity
								: t('remove_value1_0ab4d0', { value1: identity })}
							disabled={busy || !!pending}
							type="button"
							onclick={() => {
								if (removing !== person.id) {
									removing = person.id;
									return;
								}
								const body = new FormData();
								body.set('account', person.id);
								void save(body, true);
							}}>{removing === person.id ? t('yes_remove_it_1ca134') : t('remove_c3812f')}</button
						>
					</div>
				{/if}
			</div>
		{/each}
	{/if}
{/snippet}
{#if inline}
	<section class="work-section" id="referees">
		<h2 class="work-title">{t('referees_dde5e7')} ({people.length})</h2>
		{@render content()}
	</section>
{:else if opened}
	<Modal
		title={pick ? t('add_this_referee_ecd05d') : t('referees_dde5e7')}
		closeLabel={t('derive_close')}
		onclose={close}
		maxWidth="32rem"
		hideOnPrint
	>
		{@render content()}
	</Modal>
{/if}

<style>
	form,
	form > div {
		display: grid;
		gap: var(--space-1);
		min-width: 0;
	}
	form {
		gap: var(--space-2);
		margin-block: var(--space-2);
	}
	form button {
		justify-self: start;
	}
	.work-section form {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
	}
	.work-section form > div {
		flex: 1 1 13rem;
	}
	.work-section form > .hint {
		flex-basis: 100%;
		order: 1;
	}
	.person {
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr) minmax(0, auto);
		align-items: center;
		gap: var(--space-2);
		padding-block: var(--space-2);
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	.person-main {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.25rem var(--space-2);
		min-width: 0;
	}
	.sub {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}
	.pills {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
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
	.licence {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--ink-soft);
		white-space: nowrap;
	}
	.person-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		white-space: nowrap;
	}
</style>
