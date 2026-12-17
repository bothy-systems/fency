<script lang="ts">
	import { untrack } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Flag from './Flag.svelte';

	export type AutocompleteOption = {
		value: string;
		label?: string;
		flag?: string;
		detail?: string;
		keywords?: readonly string[];
		group?: string;
		id?: string;
		action?: () => void;
	};

	let {
		id,
		name,
		defaultValue,
		value = $bindable(),
		options = [],
		actions = [],
		oncommit,
		oncancel,
		placeholder,
		required = false,
		disabled = false,
		maxlength,
		minlength,
		pattern,
		title,
		autocomplete = 'off',
		autocapitalize,
		inputmode,
		class: className = '',
		inputClass = '',
		ariaLabel,
		listLabel,
		ariaLabelledby,
		ariaDescribedby,
		ariaInvalid,
		limit = 24,
		minChars = 0,
		preferAbove = false,
		filter = true,
		onselect,
		oninput,
		inputEl = $bindable<HTMLInputElement | null>(null)
	}: {
		id?: string;
		name?: string;
		defaultValue?: string;
		value?: string;
		options?: readonly AutocompleteOption[];
		actions?: readonly AutocompleteOption[];
		oncommit?: (value: string, suggestions: readonly AutocompleteOption[], enter: boolean) => void;
		oncancel?: () => void;
		placeholder?: string;
		required?: boolean;
		disabled?: boolean;
		maxlength?: number;
		minlength?: number;
		pattern?: string;
		title?: string;
		autocomplete?: HTMLInputAttributes['autocomplete'];
		autocapitalize?: HTMLInputAttributes['autocapitalize'];
		inputmode?: HTMLInputAttributes['inputmode'];
		class?: string;
		inputClass?: string;
		ariaLabel?: string;
		listLabel?: string;
		ariaLabelledby?: string;
		ariaDescribedby?: string;
		ariaInvalid?: boolean | 'true' | 'false';
		limit?: number;
		minChars?: number;
		preferAbove?: boolean;
		filter?: boolean;
		onselect?: (option: AutocompleteOption) => void;
		oninput?: (value: string) => void;
		inputEl?: HTMLInputElement | null;
	} = $props();

	let text = $state(untrack(() => value ?? defaultValue ?? ''));
	$effect(() => {
		if (value !== undefined) text = value;
	});
	$effect(() => {
		if (inputEl && defaultValue !== undefined) inputEl.defaultValue = defaultValue;
	});
	const current = $derived(value !== undefined ? value : text);

	const fallbackId = $props.id();
	const listboxId = $derived(`${id ?? fallbackId}-listbox`);
	let open = $state(false);
	let activeIndex = $state(-1);
	let listEl: HTMLSpanElement | null = $state(null);
	let listStyle = $state('');

	const fold = (raw: string) =>
		raw
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.toLowerCase()
			.trim();

	const setText = (next: string) => {
		text = next;
		if (value !== undefined) value = next;
	};

	const filtered = $derived.by(() => {
		if (!options.length) return [] as AutocompleteOption[];
		const needle = fold(current);
		if (needle.length < minChars) return [] as AutocompleteOption[];
		if (!filter || !needle) return options.slice(0, limit);

		const scored: { option: AutocompleteOption; tier: number; index: number }[] = [];
		for (const [index, option] of options.entries()) {
			const val = fold(option.value);
			const lbl = fold(option.label ?? option.value);
			const det = option.detail ? fold(option.detail) : '';
			const kws = (option.keywords ?? []).map(fold);

			let tier = 99;
			if (val === needle || lbl === needle) tier = 0;
			else if (kws.some((k) => k === needle)) tier = 1;
			else if (lbl.startsWith(needle) || val.startsWith(needle)) tier = 2;
			else if (
				lbl.split(/[\s\-/,()]+/).some((w) => w.startsWith(needle)) ||
				val.split(/[\s\-/,()]+/).some((w) => w.startsWith(needle))
			)
				tier = 3;
			else if (kws.some((k) => k.startsWith(needle))) tier = 4;
			else if (
				lbl.includes(needle) ||
				val.includes(needle) ||
				det.includes(needle) ||
				kws.some((k) => k.includes(needle))
			)
				tier = 5;

			if (tier < 99) scored.push({ option, tier, index });
		}

		scored.sort((a, b) => a.tier - b.tier || a.index - b.index);
		return scored.slice(0, limit).map((one) => one.option);
	});

	const matches = $derived([...filtered, ...actions]);
	const groupedMatches = $derived.by(() => {
		const groups: {
			name: string | null;
			items: { option: AutocompleteOption; index: number }[];
		}[] = [];
		for (const [index, option] of filtered.entries()) {
			const groupName = option.group ?? null;
			const last = groups.at(-1);
			if (last && last.name === groupName) {
				last.items.push({ option, index });
			} else {
				groups.push({ name: groupName, items: [{ option, index }] });
			}
		}
		return groups;
	});

	const showList = $derived(open && !disabled && matches.length > 0);

	function updatePosition() {
		if (!inputEl || typeof window === 'undefined') return;
		const rect = inputEl.getBoundingClientRect();
		const vv = window.visualViewport;
		const vw = vv?.width ?? window.innerWidth;
		const vh = vv?.height ?? window.innerHeight;
		const vTop = vv?.offsetTop ?? 0;
		const vLeft = vv?.offsetLeft ?? 0;
		const margin = 12;

		const width = Math.min(Math.max(rect.width, Math.min(260, vw - margin * 2)), vw - margin * 2);
		const left = Math.max(vLeft + margin, Math.min(rect.left, vLeft + vw - width - margin));
		const spaceBelow = vTop + vh - rect.bottom - 10;
		const spaceAbove = rect.top - vTop - 10;
		const flipAbove =
			(preferAbove && spaceAbove >= 120) || (spaceBelow < 180 && spaceAbove > spaceBelow);
		const maxHeight = Math.min(260, Math.max(120, flipAbove ? spaceAbove : spaceBelow));

		if (flipAbove) {
			const bottom = Math.max(margin, window.innerHeight - rect.top + 2);
			listStyle = `left:${Math.round(left)}px;width:${Math.round(width)}px;bottom:${Math.round(bottom)}px;top:auto;max-height:${Math.round(maxHeight)}px`;
		} else {
			const top = rect.bottom + 2;
			listStyle = `left:${Math.round(left)}px;width:${Math.round(width)}px;top:${Math.round(top)}px;bottom:auto;max-height:${Math.round(maxHeight)}px`;
		}
	}

	$effect(() => {
		if (!showList || !inputEl) return;
		updatePosition();
		const onMove = () => updatePosition();
		window.addEventListener('scroll', onMove, true);
		window.addEventListener('resize', onMove);
		window.visualViewport?.addEventListener('resize', onMove);
		window.visualViewport?.addEventListener('scroll', onMove);
		return () => {
			window.removeEventListener('scroll', onMove, true);
			window.removeEventListener('resize', onMove);
			window.visualViewport?.removeEventListener('resize', onMove);
			window.visualViewport?.removeEventListener('scroll', onMove);
		};
	});

	$effect(() => {
		const form = inputEl?.form;
		if (!form) return;
		const onReset = () => {
			queueMicrotask(() => {
				const fallback = defaultValue ?? inputEl?.defaultValue ?? '';
				if (inputEl && defaultValue !== undefined) inputEl.value = fallback;
				pending = false;
				setText(fallback);
				open = false;
				activeIndex = -1;
			});
		};
		form.addEventListener('reset', onReset);
		return () => form.removeEventListener('reset', onReset);
	});

	$effect(() => {
		if (activeIndex < 0 || !listEl) return;
		const item = listEl.querySelector<HTMLElement>(`[data-ac-index="${activeIndex}"]`);
		item?.scrollIntoView({ block: 'nearest' });
	});

	// Enter, native change and blur can all fire for the same edit.
	let pending = false;
	function commit(enter = false) {
		if (!pending) return;
		pending = false;
		oncommit?.(current, filtered, enter);
	}
	function select(option: AutocompleteOption) {
		pending = false;
		open = false;
		activeIndex = -1;
		if (option.action) {
			option.action();
			return;
		}
		setText(option.value);
		oninput?.(option.value);
		onselect?.(option);
	}

	function handleInput(event: Event & { currentTarget: HTMLInputElement }) {
		pending = true;
		const next = event.currentTarget.value;
		setText(next);
		open = true;
		activeIndex = -1;
		oninput?.(next);
	}

	function handleFocus() {
		if (
			!disabled &&
			(options.length > 0 || actions.length > 0) &&
			fold(current).length >= minChars
		) {
			open = true;
		}
	}

	function handleBlur() {
		commit();
		open = false;
		activeIndex = -1;
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			if (!matches.length) return;
			event.preventDefault();
			if (!open) {
				open = true;
				activeIndex = 0;
			} else {
				activeIndex = (activeIndex + 1) % matches.length;
			}
			return;
		}
		if (event.key === 'ArrowUp') {
			if (!matches.length) return;
			event.preventDefault();
			if (!open) {
				open = true;
				activeIndex = matches.length - 1;
			} else {
				activeIndex = activeIndex <= 0 ? matches.length - 1 : activeIndex - 1;
			}
			return;
		}
		if (event.key === 'Enter') {
			const picked = activeIndex >= 0 ? matches[activeIndex] : undefined;
			if (open && picked) {
				event.preventDefault();
				select(picked);
			} else {
				if (oncommit) {
					event.preventDefault();
					commit(true);
				}
				open = false;
				activeIndex = -1;
			}
			return;
		}
		if (event.key === 'Escape') {
			pending = false;
			oncancel?.();
			if (showList) {
				event.preventDefault();
				event.stopPropagation();
				open = false;
				activeIndex = -1;
			} else if (open) {
				open = false;
				activeIndex = -1;
			}
			return;
		}
		if (event.key === 'Tab') {
			open = false;
			activeIndex = -1;
		}
	}
</script>

{#snippet optionRow(option: AutocompleteOption, index: number)}
	<span
		id={`${listboxId}-${index}`}
		role="option"
		tabindex={-1}
		data-ac-index={index}
		aria-selected={index === activeIndex}
		class="ac-option"
		class:command={!!option.action}
		class:active={index === activeIndex}
		onmousedown={(event) => {
			event.preventDefault();
		}}
		onclick={() => select(option)}
		onkeydown={(event) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				select(option);
			}
		}}
		onpointermove={() => {
			if (activeIndex !== index) activeIndex = index;
		}}
	>
		<span class="ac-label"
			>{#if option.flag}<Flag code={option.flag} />{' '}{/if}{option.label ?? option.value}</span
		>
		{#if option.detail}
			<span class="ac-detail">{option.detail}</span>
		{/if}
	</span>
{/snippet}

<span class="ac-wrap {className}">
	<input
		bind:this={inputEl}
		type="text"
		{id}
		{name}
		value={current}
		{placeholder}
		{required}
		{disabled}
		{maxlength}
		{minlength}
		{pattern}
		{title}
		{autocomplete}
		{autocapitalize}
		{inputmode}
		class={inputClass || undefined}
		role="combobox"
		aria-autocomplete="list"
		aria-expanded={showList}
		aria-controls={showList ? listboxId : undefined}
		aria-activedescendant={showList && activeIndex >= 0 ? `${listboxId}-${activeIndex}` : undefined}
		aria-label={ariaLabel}
		aria-labelledby={ariaLabelledby}
		aria-describedby={ariaDescribedby}
		aria-invalid={ariaInvalid}
		oninput={handleInput}
		onfocus={handleFocus}
		onclick={actions.length ? handleFocus : undefined}
		onblur={handleBlur}
		onchange={oncommit ? () => commit() : undefined}
		onkeydown={handleKeydown}
	/>
	{#if showList}
		<span
			bind:this={listEl}
			id={listboxId}
			role="listbox"
			class="ac-list"
			class:with-actions={actions.length > 0}
			style={listStyle}
			aria-label={listLabel ?? (ariaLabel ? `${ariaLabel} suggestions` : undefined)}
		>
			<span class="ac-results">
				{#each groupedMatches as group, groupIndex (`${groupIndex}\0${group.name ?? ''}`)}
					{#if group.name}
						{@const groupLabelId = `${listboxId}-group-${groupIndex}`}
						<span class="ac-group-wrap" role="group" aria-labelledby={groupLabelId}>
							<span id={groupLabelId} class="ac-group" role="presentation">{group.name}</span>
							{#each group.items as { option, index } (`${index}\0${option.value}\0${option.detail ?? ''}`)}
								{@render optionRow(option, index)}
							{/each}
						</span>
					{:else}
						{#each group.items as { option, index } (`${index}\0${option.value}\0${option.detail ?? ''}`)}
							{@render optionRow(option, index)}
						{/each}
					{/if}
				{/each}
			</span>
			{#if actions.length}
				<span class="ac-actions">
					{#each actions as option, index (option.value)}
						{@render optionRow(option, filtered.length + index)}
					{/each}
				</span>
			{/if}
		</span>
	{/if}
</span>

<style>
	.ac-wrap {
		position: relative;
		display: block;
		width: 100%;
		min-width: 0;
	}
	.ac-wrap > input {
		width: 100%;
		min-width: 0;
	}
	.ac-list {
		position: fixed;
		display: block;
		z-index: 60;
		margin: 0;
		padding: 0.25rem;
		max-height: 16rem;
		overflow-y: auto;
		overscroll-behavior: contain;
		background: var(--card, #ffffff);
		border: 1px solid var(--control-border, #505a5f);
		border-radius: var(--radius-sm, 0px);
		box-shadow: 0 8px 24px rgba(11, 12, 12, 0.14);
		box-sizing: border-box;
	}
	.ac-group-wrap {
		display: block;
	}
	.ac-group-wrap:not(:first-child) {
		margin-top: 0.2rem;
		border-top: 1px solid var(--rule, #b1b4b6);
		padding-top: 0.2rem;
	}
	.ac-group {
		display: block;
		padding: 0.35rem 0.55rem 0.2rem;
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		color: var(--ink-soft, #505a5f);
	}
	.ac-option {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.45rem 0.55rem;
		border-radius: var(--radius-xs, 0px);
		cursor: pointer;
		font-weight: 400;
		text-align: left;
		color: var(--ink, #0b0c0c);
		line-height: 1.35;
	}
	.ac-option.command {
		color: var(--link);
		font-weight: 600;
	}
	.ac-results {
		display: contents;
	}
	.ac-list.with-actions {
		display: flex;
		flex-direction: column;
	}
	.with-actions .ac-results {
		display: block;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.ac-actions {
		flex: none;
	}
	.with-actions .ac-results .ac-option {
		display: grid;
		gap: 0.1rem;
		grid-template-columns: minmax(0, 1fr);
	}
	.with-actions .ac-results :is(.ac-detail, .ac-label) {
		max-width: none;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.ac-results:has(.ac-option) + .ac-actions {
		border-top: 1px solid var(--rule);
	}
	.ac-option.active,
	.ac-option:hover {
		background: var(--hover, #e5e4e2);
		box-shadow: inset 3px 0 0 var(--ink, #0b0c0c);
	}
	.ac-option.active {
		font-weight: 600;
	}
	@media (forced-colors: active) {
		.ac-option.active {
			outline: 2px solid Highlight;
			outline-offset: -2px;
		}
	}
	.ac-label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ac-detail {
		max-width: 48%;
		overflow: hidden;
		text-overflow: ellipsis;
		flex-shrink: 0;
		font-size: 0.82em;
		color: var(--ink-soft, #505a5f);
		white-space: nowrap;
	}
</style>
