<script lang="ts">
	import type { EntryChecks } from '@fency/rules/eligibility';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		policy,
		locked,
		save
	}: { policy?: EntryChecks; locked: boolean; save: (checks: EntryChecks | undefined) => unknown } =
		$props();
	// This editor is keyed to the saved policy by the parent, so local drafts
	// survive polling and reset after a preset switch, undo or remote update.
	import { untrack } from 'svelte';
	let open = $state(false);
	const draft = $state<EntryChecks>(untrack(() => ({ ...policy })));
	function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
		e.preventDefault();
		if (locked) return;
		const form = new FormData(e.currentTarget);
		const text = (key: string) =>
			String(form.get(key) ?? '')
				.trim()
				.toUpperCase();
		const next: EntryChecks = {};
		for (const field of ['minAge', 'under', 'guardianUnder', 'perNation', 'hostLimit'] as const) {
			if (text(field)) next[field] = Number(text(field));
		}
		if (next.under && text('cutoff')) next.cutoff = text('cutoff');
		if (text('issuer')) next.issuer = text('issuer');
		if (form.has('authorization')) next.authorization = true;
		if (next.hostLimit && text('host')) next.host = text('host');
		else delete next.hostLimit;
		save(Object.keys(next).length ? next : undefined);
	}
</script>

<details class="checks" bind:open>
	<summary>{t('entry_checks')}{policy ? ' · ' + t('offer_saved') : ''}</summary>
	{#if open}<p class="hint">{t('entry_setup_help')}</p>

		<form onsubmit={submit}>
			<fieldset disabled={locked}>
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
						required={!!draft.cutoff}
						type="number"
						min="1"
						max="121"
						bind:value={draft.under}
					/></label
				>
				<label
					>{t('entry_cutoff')}<input name="cutoff" type="date" bind:value={draft.cutoff} /></label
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
					><input type="checkbox" name="authorization" bind:checked={draft.authorization} />{t(
						'entry_authority'
					)}</label
				>
			</fieldset>
			{#if !locked}<div class="tools">
					<button class="button" type="submit">{t('save_these_f15a6c')}</button>
					{#if policy}<button type="button" class="link-button" onclick={() => save(undefined)}
							>{t('import_clear')}</button
						>{/if}
				</div>{/if}
		</form>{/if}
</details>

<style>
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
