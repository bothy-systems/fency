<script lang="ts">
	import { tick } from 'svelte';
	import { randomId } from '@fency/rules/id';
	import { refereeName } from '@fency/rules/referee-identity';
	import { useOrganizer } from './organizer.ts';
	import { useI18n } from './i18n/index.ts';
	import { changeDirectory, profileKey, readDirectory, type Profile } from './referee-directory.ts';

	let {
		competitionId,
		roster,
		settled
	}: {
		competitionId: string;
		roster: Profile[];
		settled: (retry: boolean) => Promise<unknown>;
	} = $props();
	const organizer = useOrganizer();
	const { t } = useI18n();
	const key = $derived('fency-referees:' + (organizer.account()?.id ?? 'local'));
	let saved = $state<Profile[]>([]);
	let query = $state('');
	let problem = $state('');
	let busy = $state(false);
	let pending = $state<Profile>();
	const requests = new Map<string, string>();
	const present = $derived(new Set(roster.map(profileKey)));
	const known = $derived(new Map(saved.map((person) => [profileKey(person), person])));
	const unsaved = $derived(
		roster.filter((person) => {
			const previous = known.get(profileKey(person));
			return (
				!previous || previous.category !== person.category || previous.weapons !== person.weapons
			);
		})
	);
	const filtered = $derived(
		saved
			.filter((person) => refereeName(Object.values(person).join(' ')).includes(refereeName(query)))
			.toSorted((a, b) => a.name.localeCompare(b.name))
	);

	function load(storageKey: string) {
		try {
			saved = readDirectory(storageKey);
		} catch {
			saved = [];
			problem = t('this_laptop_couldnt_3f25c8');
		}
	}
	$effect(() => {
		const storageKey = key;
		load(storageKey);
		const refresh = (event: StorageEvent) => {
			if (!event.key || event.key === storageKey) load(storageKey);
		};
		window.addEventListener('storage', refresh);
		return () => window.removeEventListener('storage', refresh);
	});
	function change(people: Profile[], remove = false) {
		try {
			saved = changeDirectory(key, people, remove);
			problem = '';
			if (!remove) query = '';
		} catch {
			problem = t('this_laptop_couldnt_3f25c8');
		}
	}

	async function add(person: Profile) {
		if (busy) return;
		busy = true;
		problem = '';
		const identity = profileKey(person);
		const token = JSON.stringify([key, competitionId, person]);
		try {
			if (!pending) {
				if (present.has(identity)) return;
				const id = requests.get(token) ?? randomId();
				requests.set(token, id);
				const body = new FormData();
				for (const [field, value] of Object.entries(person)) body.set(field, value);
				body.set('id', id);
				const { ok, answer } = await organizer.api.competitions.action(
					competitionId,
					'add_roster_referee',
					body
				);
				if (!ok || !answer.id) {
					problem = answer.problem ?? t('this_laptop_couldnt_3f25c8');
					return;
				}
				requests.delete(token);
			}
			const retry = !!pending;
			pending = person;
			await settled(retry);
			await tick();
			if (present.has(identity)) pending = undefined;
		} catch {
			if (!pending) problem = t('this_laptop_couldnt_3f25c8');
		} finally {
			busy = false;
		}
	}
</script>

{#if organizer.lan?.()?.mode !== 'client' && (saved.length || roster.length || problem)}
	<details class="more">
		<summary>{t('ref_saved')} ({saved.length}) <span class="hint">{t('local_only')}</span></summary>

		{#if unsaved.length}
			<button
				type="button"
				class="link-button"
				disabled={busy || !!pending}
				onclick={() => change(unsaved)}>{t('ref_keep')} ({unsaved.length})</button
			>
		{/if}
		{#if problem}<p role="alert">{problem}</p>{/if}
		{#if pending && !busy}
			{@const person = pending}
			<p role="alert">
				{t('ref_refresh')}
				<button type="button" class="link-button" onclick={() => add(person)}
					>{t('try_again_5b5ded')}</button
				>
			</p>
		{/if}
		{#if saved.length > 6 || query}
			<input
				type="search"
				aria-label={t('ux_search')}
				placeholder={t('ux_search')}
				bind:value={query}
			/>
		{/if}
		{#if query}<span class="hint" role="status">{t('ref_saved')} ({filtered.length})</span>{/if}
		<div class="directory">
			{#each filtered as person (profileKey(person))}
				{@const details = [
					person.club,
					person.nation,
					person.licence,
					person.category,
					person.weapons
				]
					.filter(Boolean)
					.join(' · ')}
				{@const identity = [person.name, details].filter(Boolean).join(' · ')}
				<div class="entry">
					<div>
						<strong>{person.name}</strong>{#if details}<div class="hint">{details}</div>{/if}
					</div>
					{#if present.has(profileKey(person))}
						<span class="hint">{t('ref_in_roster')}</span>
					{:else}
						<button
							type="button"
							class="button compact quiet"
							aria-label={t('add_value1_470600', { value1: identity })}
							disabled={busy || !!pending}
							onclick={() => add(person)}>{t('pistes_add_button')}</button
						>
					{/if}
					<button
						type="button"
						class="link-button"
						aria-label={t('ref_forget') + ' · ' + identity}
						disabled={busy || !!pending}
						onclick={() => change([person], true)}>{t('ref_forget')}</button
					>
				</div>
			{/each}
		</div>
	</details>
{/if}

<style>
	details {
		margin-block: var(--space-2);
	}
	summary .hint {
		margin-inline-start: var(--space-1);
		font-weight: 400;
	}
	details > button {
		margin-bottom: var(--space-1);
	}
	.entry > span,
	.entry > .button {
		min-inline-size: 5rem;
		text-align: center;
	}

	.entry {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
		padding-block: var(--space-1);
	}
	.directory {
		max-height: 18rem;
		overflow: auto;
	}
	.entry {
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	.entry > div {
		flex: 1 1 9rem;
		min-width: 0;
	}
	input {
		width: 100%;
	}
</style>
