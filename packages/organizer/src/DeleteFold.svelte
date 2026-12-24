<script lang="ts">
	// Deleting something for good, the same way for a tournament, a venue and a payout profile:
	// folded at the foot of its page, what goes with it said, and a box to tick first.
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();

	let {
		summary,
		help,
		confirm,
		busy = false,
		onsubmit
	}: {
		summary: string;
		help: string;
		confirm: string;
		busy?: boolean;
		onsubmit: (event: SubmitEvent) => unknown;
	} = $props();
</script>

<details class="work-fold work-section">
	<summary>{summary}</summary>
	<form {onsubmit}>
		<p>{help}</p>
		<label class="check">
			<input type="checkbox" name="sure" value="yes" required />
			{confirm}
		</label>
		<button class="button danger" disabled={busy}>{t('delete_it_for_5bea5c')}</button>
	</form>
</details>
