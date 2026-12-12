<script lang="ts">
	// Inline confirmation banner shown before mutating a scored bout that feeds downstream rounds.
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();

	let {
		message,
		onconfirm,
		oncancel
	}: {
		message: string;
		onconfirm: () => void;
		oncancel: () => void;
	} = $props();
</script>

<p class="error tools">
	<span role="alert">{message}</span>
	<button type="button" class="button quiet" onclick={onconfirm}>{t('warn_edit_confirm')}</button>
	<button type="button" class="link-button" onclick={oncancel}>{t('warn_edit_cancel')}</button>
</p>
