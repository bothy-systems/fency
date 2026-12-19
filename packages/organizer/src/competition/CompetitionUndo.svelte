<script lang="ts">
	import type { EventController } from './competition-controller.svelte.ts';
	import { UndoAction } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	let {
		ctrl,
		eventTitle,
		undoChange
	}: { ctrl: EventController; eventTitle: string; undoChange: () => void } = $props();
	const mac =
		typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
	const action = $derived(ctrl.undoing ?? ctrl.redoing);
</script>

{#if action}
	<UndoAction
		label={t('undo_a8283a')}
		subject={action.short}
		description={t('undo_value1_77c6d6', {
			value1: action.detail + ' · ' + eventTitle
		})}
		{mac}
		onclick={ctrl.undoing ? undoChange : undefined}
		redo={ctrl.redoing
			? {
					label: t('redo_action'),
					description: [t('redo_action'), ctrl.redoing.detail, eventTitle].join(' · '),
					run: ctrl.redo
				}
			: undefined}
	/>
{/if}
