<script lang="ts">
	// Renaming an event on its competition's page: a new category, the part of its name that's typed.
	import { InputAction } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	let {
		event,
		cancel,
		send
	}: {
		event: { id: string; category: string };
		cancel: () => void;
		send: (event: SubmitEvent) => unknown;
	} = $props();
</script>

<div class="rename">
	<form class="field" onsubmit={send}>
		<input type="hidden" name="id" value={event.id} />
		<label for="category-{event.id}">{t('event_rename_category')}</label>
		<InputAction>
			<input
				id="category-{event.id}"
				name="category"
				list="categories"
				required
				maxlength="40"
				value={event.category}
			/>
			<button class="button quiet">{t('save_the_change_d4566a')}</button>
		</InputAction>
	</form>
	<button type="button" class="link-button" onclick={cancel}>{t('warn_edit_cancel')}</button>
</div>

<style>
	.rename {
		display: flex;
		align-items: end;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
	}
	.rename .link-button {
		min-height: var(--target);
	}
	.rename form {
		flex: 1 1 20rem;
		min-width: 0;
		max-width: 26rem;
		margin: var(--space-1) 0 0;
	}
	.rename label {
		font-size: var(--text-sm);
	}
</style>
