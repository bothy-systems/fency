<script lang="ts">
	// The referee's sound: on or off, how loud, and which signal, kept on this phone.
	import { Modal } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	import {
		MIN_VOLUME,
		playBuzzer,
		SOUND_TONES,
		writeSound,
		type SoundSettings,
		type SoundTone
	} from './piste-feedback.ts';

	const { t } = useI18n();

	let { sound = $bindable(), onclose }: { sound: SoundSettings; onclose: () => void } = $props();

	const names: Record<SoundTone, () => string> = {
		buzzer: () => t('ref_sound_buzzer'),
		beep: () => t('ref_sound_beep'),
		whistle: () => t('ref_sound_whistle')
	};

	/** Keeps the change and plays it, so that it's chosen by ear. */
	function change(next: Partial<SoundSettings>) {
		sound = { ...sound, ...next };
		writeSound(sound);
		playBuzzer('warn', sound);
	}
</script>

<Modal title={t('ref_sound')} closeLabel={t('ref_clock_done')} maxWidth="24rem" {onclose}>
	<div class="settings">
		<label class="row">
			<input
				type="checkbox"
				checked={sound.on}
				onchange={(e) => change({ on: e.currentTarget.checked })}
			/>
			{t('ref_sound_on')}
		</label>
		<label class="volume">
			<span>{t('ref_sound_volume')} <output>{sound.volume}%</output></span>
			<input
				type="range"
				aria-label={t('ref_sound_volume')}
				min={MIN_VOLUME}
				max="100"
				step="10"
				value={sound.volume}
				disabled={!sound.on}
				oninput={(e) => (sound = { ...sound, volume: e.currentTarget.valueAsNumber })}
				onchange={(e) => change({ volume: e.currentTarget.valueAsNumber })}
			/>
		</label>
		<div class="tones" role="radiogroup" aria-label={t('ref_sound')}>
			{#each SOUND_TONES as tone (tone)}
				<label class="row">
					<input
						type="radio"
						name="referee-sound-tone"
						checked={sound.tone === tone}
						disabled={!sound.on}
						onchange={() => change({ tone })}
					/>
					{names[tone]()}
				</label>
			{/each}
		</div>
		<button
			type="button"
			class="button quiet"
			disabled={!sound.on}
			onclick={() => playBuzzer('end', sound)}
		>
			{t('ref_sound_test')}
		</button>
	</div>
</Modal>

<style>
	.settings,
	.volume {
		display: grid;
		gap: var(--space-2);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 2.75rem;
	}
	.row input {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
		margin: 0;
	}
	.volume span {
		display: flex;
		justify-content: space-between;
	}
	.volume output {
		font-variant-numeric: tabular-nums;
	}
	.volume input {
		width: 100%;
		min-height: 2.75rem;
		margin: 0;
		padding: 0;
		accent-color: var(--accent);
	}
</style>
