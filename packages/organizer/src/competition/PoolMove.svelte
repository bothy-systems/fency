<script lang="ts">
	// Manual pool fencer move / swap form (with required reason) for drawn multi-pool rounds.
	import { tick } from 'svelte';
	import { InputAction } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { DrawnPools } from '@fency/rules/competition';

	let {
		drawn,
		tag,
		team = false,
		refused,
		onmove
	}: {
		drawn: DrawnPools;
		tag: string;
		team?: boolean;
		refused?: string;
		onmove: (submitted: SubmitEvent, inRound: DrawnPools) => unknown;
	} = $props();
	// Keep the form and any previous refusal scoped to the draw it describes.
	let open = $state(false);
	let submitted = $state(false);
	let who: HTMLSelectElement;
	export async function show() {
		open = true;
		await tick();
		who?.focus();
	}
</script>

<details bind:open class="work-fold move work-section" hidden={drawn.pools.length < 2 || !open}>
	<summary>{t(team ? 'team_move_to_pool' : 'move_a_fencer_22ddfe')}</summary>
	<form
		oninput={() => (submitted = false)}
		onsubmit={(event) => {
			submitted = true;
			onmove(event, drawn);
		}}
	>
		<div class="field">
			<label for="mover{tag}">{t('who_c17b94')}</label>
			<select bind:this={who} id="mover{tag}" name="mover" required>
				<option value=""></option>
				{#each drawn.pools as pool, number (number)}
					{#each pool.fencers as fencer (fencer.id)}
						<option value={fencer.id}
							>{t('value1_pool_value2_cf813c', {
								value1: fencer.name,
								value2: number + 1
							})}</option
						>
					{/each}
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="pool{tag}">{t('to_f4b06e')}</label>
			<select id="pool{tag}" name="pool" required>
				{#each drawn.pools as pool, number (number)}
					<option value={number}
						>{t(team ? 'team_pool_count_upper' : 'pool_value1_value2_7bbd2c', {
							value1: number + 1,
							value2: pool.fencers.length
						})}</option
					>
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="swap{tag}">{t('or_swap_with_f31eba')}</label>
			<select id="swap{tag}" name="swap">
				<option value="">{t('nobody_6382b3')}</option>
				{#each drawn.pools as pool, number (number)}
					{#each pool.fencers as fencer (fencer.id)}
						<option value={fencer.id}
							>{t('value1_pool_value2_cf813c', {
								value1: fencer.name,
								value2: number + 1
							})}</option
						>
					{/each}
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="reason{tag}">{t('why_d3ae14')}</label>
			<InputAction>
				<input id="reason{tag}" name="reason" required pattern=".*\S.*" maxlength="200" />
				<button class="button quiet">{t('move_them_77000c')}</button>
			</InputAction>
		</div>
	</form>
	<p class="hint">{t(team ? 'team_pool_size_hint' : 'a_pool_keeps_7b3de7')}</p>
	{#if submitted && refused}<p class="error" role="alert">{refused}</p>{/if}
</details>

<style>
	.move {
		margin-block: var(--space-1) var(--space-2);
	}
	.move form {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
		gap: var(--space-2);
		align-items: end;
		margin-top: var(--space-2);
	}
	.move .field {
		margin: 0;
		min-width: 0;
	}
	.error {
		margin-bottom: var(--space-2);
	}
</style>
