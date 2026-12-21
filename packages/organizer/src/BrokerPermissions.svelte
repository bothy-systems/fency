<script lang="ts">
	import { useI18n } from './i18n/index.ts';
	import type { BrokerTopics, BrokerPreset } from './machines.ts';
	const { t } = useI18n();
	let {
		preset,
		namespaces,
		pistes,
		topics = $bindable()
	}: {
		preset: BrokerPreset;
		namespaces: [string, string[]][];
		pistes: string[];
		topics?: BrokerTopics;
	} = $props();
	const directions = ['subscribe', 'publish'] as const;
	const active = $derived(topics ?? preset.defaults);
	let expanded = $state<string[]>([]);
	const prefixes = $derived(pistes.map((p) => 'openpiste/' + p + '/'));
	function includes(rules: string[], source: string, kind: string) {
		return rules.includes(source + '/#') || rules.includes(source + '/' + kind);
	}
	function toggle(direction: keyof BrokerTopics, source: string, kinds: string[], kind: string) {
		const rules = active[direction];
		const wildcard = source + '/#';
		const rule = source + '/' + kind;
		const outside = rules.filter((value) => !value.startsWith(source + '/'));
		// Removing one message from a namespace replaces # with the remaining
		// exact messages. Future protocol extensions then require an explicit grant.
		let next: string[];
		if (kind === '#') next = rules.includes(wildcard) ? outside : [...outside, wildcard];
		else if (rules.includes(wildcard))
			next = [...outside, ...kinds.filter((k) => k !== kind).map((k) => source + '/' + k)];
		else next = rules.includes(rule) ? rules.filter((r) => r !== rule) : [...rules, rule];
		topics = { ...active, [direction]: next };
	}
	function purpose(source: string, kind: string) {
		switch (kind) {
			case 'connection':
				return t('broker_connection');
			case 'lights':
				return t('broker_lights');
			case 'clock':
				return t('broker_clock');
			case 'contacts':
			case 'blade_contact':
				return t('broker_contacts');
			case 'score':
				return t('broker_score');
			case 'state':
				return t('machine_state');
			case 'fencers':
				return t('fencers_7be305');
			case 'match':
				return t('call_room_col_bout');
			case 'record':
				return source === 'software' ? t('broker_schedule') : t('broker_log');
			case 'event':
				return t('broker_event');
			case 'uw2f':
				return t('broker_passivity');
			case 'medical':
				return t('incident_medical');
			case 'video_review':
				return t('broker_var');
			case 'control':
				return t('broker_control');
			case 'capabilities':
				return t('broker_capabilities');
			case 'oprcp':
				return t('broker_remote');
			default:
				return kind;
		}
	}
</script>

{#snippet boxes(source: string, kinds: string[], kind: string)}
	{#each directions as direction (direction)}
		{@const allowed = includes(preset.available[direction], source, kind)}
		{@const checked = includes(active[direction], source, kind)}
		{@const partial =
			kind === '#' && !checked && active[direction].some((rule) => rule.startsWith(source + '/'))}
		<label class="permission"
			><input
				type="checkbox"
				aria-label={direction.toUpperCase() + ' ' + source + '/' + kind}
				disabled={!allowed}
				{checked}
				indeterminate={partial}
				onchange={() => toggle(direction, source, kinds, kind)}
			/></label
		>
	{/each}
{/snippet}
<section>
	<div class="bar">
		<strong>{t('broker_topics')}</strong>
		{#if topics}<button type="button" class="link-button" onclick={() => (topics = undefined)}
				>{t('broker_reset')}</button
			>{/if}
	</div>
	<p class="hint">{topics ? t('broker_custom') : t('broker_hint')}</p>
	{#if !topics && preset.role === 'software' && pistes.includes('+')}<p class="hint">
			{t('broker_level3')}
		</p>{/if}
	<div class="row titles">
		<span dir="ltr">{prefixes.length ? prefixes.join(' · ') : 'openpiste/{piste_id}/'}</span>
		{#each directions as direction (direction)}<span>{direction.toUpperCase()}</span>{/each}
	</div>
	{#each namespaces as [source, kinds] (source)}
		{@const open = expanded.includes(source)}
		<div class="row group">
			<button
				type="button"
				class="link-button"
				aria-label={source + '/#'}
				aria-expanded={open}
				onclick={() =>
					(expanded = open ? expanded.filter((s) => s !== source) : [...expanded, source])}
			>
				<span aria-hidden="true">{open ? '▾' : '▸'}</span> <code dir="ltr">{source}/#</code></button
			>
			{@render boxes(source, kinds, '#')}
		</div>
		{#if open}
			{#each kinds as kind (kind)}
				<div class="row message">
					<div>
						<code dir="ltr">{source}/{kind}</code>
						<div class="hint">{purpose(source, kind)}</div>
					</div>
					{@render boxes(source, kinds, kind)}
				</div>
			{/each}
		{/if}
	{/each}
	<details>
		<summary>{t('ux_preview')} · {'OPP2'}</summary>
		{#if !prefixes.length}<p>{t('broker_pistes')}</p>
		{:else}
			{#each directions as direction (direction)}
				<strong>{direction.toUpperCase()}</strong>
				{#if !active[direction].length}<div>{t('seeding_protect_none')}</div>{/if}
				{#each prefixes as prefix (prefix)}
					{#each active[direction] as rule (rule)}
						<code dir="ltr">{prefix}{rule}</code>
					{/each}
				{/each}
			{/each}
		{/if}
	</details>
</section>

<style>
	section {
		margin-block: var(--space-3);
		font-size: var(--text-sm);
		min-width: 0;
	}
	.bar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
	}
	.hint,
	.titles {
		color: var(--ink-soft);
		font-size: var(--text-xs);
	}
	p.hint {
		margin-block: var(--space-1) var(--space-2);
		max-width: none;
	}
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 6rem 6rem;
		align-items: center;
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
		padding-block: 0.2rem;
	}
	.titles {
		position: sticky;
		top: calc(-1 * var(--space-3));
		z-index: 1;
		background: var(--paper);
		padding-block: 0.5rem;
	}
	.titles span:first-child {
		max-height: 3.5rem;
		overflow: auto;
	}
	.titles span:not(:first-child) {
		text-align: center;
		font-weight: 600;
	}
	.group {
		background: var(--surface);
	}
	.group button {
		text-align: start;
		min-height: 2rem;
		padding-inline: 0.4rem;
	}
	.permission {
		display: grid;
		place-items: center;
		min-height: 2.1rem;
		cursor: pointer;
	}
	.permission:has(:disabled) {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.message {
		padding-inline-start: var(--space-2);
	}
	details {
		margin-block-start: var(--space-2);
	}
	details strong,
	details code {
		display: block;
		overflow-wrap: anywhere;
	}
	details strong {
		margin-block-start: var(--space-2);
	}
	@media (max-width: 36rem) {
		.row {
			grid-template-columns: minmax(0, 1fr) 4.6rem 4rem;
		}
		.titles {
			font-size: 0.65rem;
		}
	}
</style>
