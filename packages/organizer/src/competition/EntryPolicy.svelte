<script module lang="ts">
	import { draftChannel } from './desk-drafts.svelte.ts';
	import type { EntryChecks } from '@fency/rules/eligibility';
	const channel = draftChannel<{ source: string; values: EntryChecks }>();
</script>

<script lang="ts">
	import { entrySuggestions, type EntryDefault } from '@fency/rules/entry-defaults';
	import { useOrganizer } from '../organizer.ts';
	import { canonicalJson } from '@fency/rules/backup';
	import { useI18n } from '../i18n/index.ts';
	const { t, locale } = useI18n();
	let {
		defaults,
		event,
		policy,
		locked,
		save
	}: {
		defaults: EntryDefault[];
		event: string;
		policy?: EntryChecks;
		locked: boolean;
		save: (checks: EntryChecks | undefined) => unknown;
	} = $props();
	import { tick, untrack } from 'svelte';
	const organizer = useOrganizer();
	const saved = untrack(() => channel(organizer, event));
	const source = untrack(() => canonicalJson(policy ?? {}));
	const resume = saved.read();
	let open = $state(!!resume);
	let draftSource = $state(resume?.source ?? source);
	let draft = $state<EntryChecks>(resume?.values ?? untrack(() => ({ ...policy })));
	function normalized(input: EntryChecks) {
		const checks = { ...input };
		for (const key of ['issuer', 'host'] as const) {
			const code = checks[key]?.trim().toUpperCase();
			if (code) checks[key] = code;
			else delete checks[key];
		}
		if (!checks.authorization) delete checks.authorization;
		if (!checks.ageInYear) delete checks.ageInYear;
		if (!checks.cutoff || checks.ageInYear) delete checks.cutoff;
		return checks;
	}
	const next = $derived(normalized(draft));
	const date = (iso: string) =>
		new Date(iso + 'T00:00:00Z').toLocaleDateString(locale, {
			dateStyle: 'medium',
			timeZone: 'UTC'
		});
	function title({ name, checks, season }: EntryDefault) {
		const action = checks.under
			? t('under_age', { age: checks.under })
			: checks.cutoff
				? t('entry_cutoff')
				: checks.issuer
					? t('entry_issuer')
					: checks.authorization
						? t('entry_authority')
						: undefined;
		return [name, action, season?.includes('/') && season].filter(Boolean).join(' · ');
	}
	function description({ name, checks }: EntryDefault) {
		return [
			checks.minAge && t('entry_min') + ' ' + checks.minAge,
			checks.cutoff && date(checks.cutoff),
			checks.ageInYear && t('entry_age_in_year'),
			checks.issuer && name !== checks.issuer && checks.issuer,
			checks.guardianUnder && t('entry_guardian') + ' ' + checks.guardianUnder,
			checks.hostLimit && t('entry_host_limit') + ' ' + checks.host + ' ' + checks.hostLimit,
			checks.issuer && checks.authorization && t('entry_authority'),
			checks.perNation && t('entry_limit') + ' ' + checks.perNation
		]
			.filter(Boolean)
			.join(' · ');
	}
	async function fill(option: EntryDefault, trigger: HTMLButtonElement) {
		const group = trigger.parentElement;
		const panel = trigger.closest('details');
		const keyboard = document.activeElement === trigger && trigger.matches(':focus-visible');
		draft = { ...draft, ...option.checks };
		await tick();
		if (keyboard) (group?.querySelector('button') ?? panel?.querySelector('input'))?.focus();
	}
	const { suggestions, checkSeason } = $derived(entrySuggestions(defaults, next, policy));
	const dirty = $derived(canonicalJson(next) !== source);
	const stale = $derived(dirty && draftSource !== source);
	$effect(() => {
		if (dirty) saved.save({ source: draftSource, values: $state.snapshot(draft) });
		else {
			saved.clear();
			draftSource = source;
		}
	});
	export function hasDraft() {
		return dirty;
	}
	export function discard() {
		saved.clear();
		draftSource = source;
		draft = { ...policy };
	}
	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (locked || stale) return;
		saved.clear();
		save(canonicalJson(next) === '{}' ? undefined : next);
	}
</script>

<details class="checks" bind:open>
	<summary
		>{t('entry_checks')}{dirty
			? ' · ' + t('checks_dirty')
			: policy
				? ' · ' + (checkSeason ? t('entry_check_season') : t('offer_saved'))
				: ''}</summary
	>
	{#if open}
		{#if !locked && !stale && suggestions.length}
			<div class="defaults">
				<strong>{t('entry_defaults')}</strong>
				<div class="choices">
					{#each suggestions as option (canonicalJson(option))}
						<button type="button" class="link-button" onclick={(e) => fill(option, e.currentTarget)}
							><span>{title(option)}</span>{#if description(option)}<small
									>{description(option)}</small
								>{/if}</button
						>
					{/each}
				</div>
			</div>
		{/if}
		<p class="hint">{t('entry_setup_help')}</p>

		{#if stale}<p role="alert">{t('checks_stale')}</p>{/if}
		<form onsubmit={submit}>
			<fieldset disabled={locked || !!stale}>
				<label
					>{t('entry_min')}<input
						name="minAge"
						type="number"
						min="1"
						max="120"
						bind:value={draft.minAge}
					/></label
				>
				<label
					>{t('entry_under')}<input
						name="under"
						required={!!draft.cutoff && !draft.ageInYear}
						type="number"
						min="1"
						max="121"
						bind:value={draft.under}
					/></label
				>
				<label
					>{t('entry_cutoff')}<input
						name="cutoff"
						type="date"
						disabled={!!draft.ageInYear}
						bind:value={draft.cutoff}
					/></label
				>
				<label
					>{t('entry_guardian')}<input
						name="guardianUnder"
						type="number"
						min="1"
						max="120"
						bind:value={draft.guardianUnder}
					/></label
				>
				<label
					>{t('entry_limit')}<input
						name="perNation"
						type="number"
						min="1"
						bind:value={draft.perNation}
					/></label
				>
				<label
					>{t('entry_host')}<input
						name="host"
						pattern={'[a-zA-Z]{3}'}
						maxlength="3"
						placeholder={t('referee_nation_placeholder')}
						bind:value={draft.host}
						required={!!draft.hostLimit}
					/></label
				>
				<label
					>{t('entry_host_limit')}<input
						name="hostLimit"
						type="number"
						min="1"
						bind:value={draft.hostLimit}
						required={!!draft.host}
					/></label
				>
				<label
					>{t('entry_issuer')}<input
						name="issuer"
						pattern={'[a-zA-Z]{3}'}
						maxlength="3"
						placeholder={t('fie_df3cb9')}
						bind:value={draft.issuer}
					/></label
				>
				<label class="authorization"
					><input type="checkbox" name="ageInYear" bind:checked={draft.ageInYear} />{t(
						'entry_age_in_year'
					)}</label
				>
				<label class="authorization"
					><input type="checkbox" name="authorization" bind:checked={draft.authorization} />{t(
						'entry_authority'
					)}</label
				>
			</fieldset>
			<div class="tools">
				{#if !locked && !stale}
					<button class="button" type="submit">{t('save_these_f15a6c')}</button>
				{/if}
				{#if dirty}<button type="button" class="link-button" onclick={discard}
						>{t('entry_discard')}</button
					>
				{:else if policy && !locked}<button
						type="button"
						class="link-button"
						onclick={() => save(undefined)}>{t('import_clear')}</button
					>{/if}
			</div>
		</form>{/if}
</details>

<style>
	.defaults {
		margin-block: var(--space-2);
		font-size: var(--text-sm);
	}
	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr));
		gap: var(--space-2);
		margin-top: var(--space-1);
		align-items: start;
	}
	.choices button {
		display: block;
		text-align: start;
		white-space: normal;
		text-decoration: none;
		justify-self: start;
	}
	.choices span {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.choices small {
		display: block;
		color: var(--ink-soft);
		font-size: var(--text-sm);
		font-weight: 400;
		margin-top: 0.25rem;
	}
	.checks {
		margin-block: 1.25rem;
	}
	fieldset {
		padding: 0;
		border: 0;
		margin: 1rem 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(12rem, 100%), 1fr));
		align-items: end;
		gap: 1rem;
	}
	label {
		display: grid;
		gap: 0.35rem;
		font-weight: 600;
		font-size: var(--text-sm);
		min-width: 0;
	}
	input:not([type='checkbox']) {
		width: 100%;
		font-weight: 400;
		min-width: 0;
	}
	.authorization {
		grid-column: 1/-1;
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
</style>
