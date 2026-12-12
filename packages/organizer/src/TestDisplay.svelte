<script lang="ts">
	import { Modal } from '@fency/design/ui';
	import type { VenueScreen } from '@fency/rules/pistes';
	import { useI18n } from './i18n/index.ts';
	import { testBoard } from './piste-monitor.ts';
	import PisteBoard from './PisteBoard.svelte';
	const { t } = useI18n();
	let { names, screen, onback }: { names: string[]; screen?: VenueScreen; onback: () => void } =
		$props();
	const sample = $derived(
		testBoard(screen?.pistes.length ? screen.pistes : names, t('machine_right'), t('machine_left'))
	);
</script>

<Modal fullBleed title={t('tv_test')} onclose={onback} closeLabel={t('tv_end_test')}>
	<PisteBoard
		embedded
		title={[t('tv_test'), screen?.name].filter(Boolean).join(' · ')}
		pistes={sample}
		mirror={screen?.mirror}
		{onback}
		backLabel={t('tv_end_test')}
	/>
</Modal>
