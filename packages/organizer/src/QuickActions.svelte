<script lang="ts">
	import { searchText } from './competition/roster.ts';
	import { tick } from 'svelte';
	import { canOpenShellDialog } from './navigation.ts';
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();

	let dialog: HTMLDialogElement;
	let search: HTMLInputElement;
	let query = $state('');
	let selected = $state(0);
	let actions = $state.raw<{ label: string; detail?: string; item: HTMLElement }[]>([]);
	const matches = $derived(
		actions.filter((a) =>
			searchText(query)
				.split(/\s+/)
				.every((word) => searchText(a.label + ' ' + (a.detail ?? '')).includes(word))
		)
	);
	export function open() {
		if (!canOpenShellDialog()) return;
		const primary = document.querySelector<HTMLElement>(
			'.event-actions .settle, .event-actions .recommendation :is(button,a)'
		);
		const destination = primary?.getAttribute('href');
		// A selector list returns document order, which would always put the sidebar first.
		const candidates = [
			...(primary ? [primary] : []),
			...document.querySelectorAll<HTMLElement>('main [data-scan-cards]'),
			...document.querySelectorAll<HTMLElement>('main .browse-tabs a:not([aria-current="page"])'),
			...document.querySelectorAll<HTMLElement>(
				'#sidebar .nav-row[href],#sidebar .section-all[href],#sidebar .app-settings'
			)
		];
		actions = candidates
			.filter(
				(item) => !destination || item === primary || item.getAttribute('href') !== destination
			)
			.filter(
				(item) =>
					!item.matches(':disabled,[hidden]') &&
					(item.getClientRects().length || item.closest('#sidebar'))
			)
			.map((item) => ({
				detail:
					item === primary && !destination
						? item.closest('.recommendation')?.querySelector('strong')?.textContent?.trim()
						: item.dataset.stage,
				label:
					item.getAttribute('aria-label') ||
					item.querySelector('.truncate')?.textContent?.trim() ||
					item.textContent?.replace(/\s*→$/, '').trim() ||
					'',
				item
			}))
			.filter((a) => a.label);
		query = '';
		selected = 0;
		dialog.showModal();
		document.getElementById('commands')?.scrollTo(0, 0);
		search.focus();
	}
	function choose(index: number) {
		const action = matches[index];
		if (!action) return;
		dialog.close();
		action.item.focus({ preventScroll: true });
		action.item.click();
	}
	async function keys(e: KeyboardEvent) {
		if (e.isComposing || e.defaultPrevented) return;
		if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			if (e.repeat) return;
			if (dialog.open) dialog.close();
			else open();
			return;
		}
		if (!dialog.open || e.target !== search || !matches.length) return;
		if (e.key === 'Enter') {
			e.preventDefault();
			choose(selected);
			return;
		}
		if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
		e.preventDefault();
		selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
		await tick();
		document.getElementById('cmd-' + selected)?.scrollIntoView({ block: 'nearest' });
	}
</script>

<svelte:window onkeydown={keys} />
<dialog bind:this={dialog} aria-label={t('ux_commands')}>
	<input
		type="search"
		bind:this={search}
		bind:value={query}
		oninput={() => {
			selected = 0;
			document.getElementById('commands')?.scrollTo(0, 0);
		}}
		aria-label={t('ux_search')}
		placeholder={t('ux_search')}
		role="combobox"
		aria-expanded="true"
		aria-controls="commands"
		aria-activedescendant={matches.length ? 'cmd-' + selected : undefined}
	/>
	<div id="commands" role="listbox" aria-label={t('ux_commands')}>
		{#each matches as action, i (action.item)}
			<button
				role="option"
				aria-selected={selected === i}
				id="cmd-{i}"
				onclick={() => choose(i)}
				tabindex="-1"
				><span>{action.label}</span>{#if action.detail}<small>{action.detail}</small>{/if}</button
			>
		{:else}<p>{t('ux_search')} · 0</p>{/each}
	</div>
	<form method="dialog"><button class="link-button">{t('warn_edit_cancel')}</button></form>
</dialog>

<style>
	[role='option'] {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		overflow-wrap: anywhere;
		width: 100%;
		background: transparent;
		border: 0;
		font: inherit;
		color: var(--ink);
		text-align: start;
		padding: 0.55rem 0.8rem;
		cursor: pointer;
	}
	[role='option']:hover,
	[aria-selected='true'] {
		background: var(--accent-soft);
		color: var(--accent);
	}
	small {
		text-align: end;
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}
	dialog {
		margin: 12vh auto auto;
		width: min(32rem, 90vw);
		background: var(--card);
		border: 1px solid var(--rule);
		color: var(--ink);
		box-shadow: 0 16px 64px #0003;
		padding: 0.8rem;
		border-radius: var(--radius);
	}
	dialog::backdrop {
		background: #10192055;
	}
	input {
		width: 100%;
	}
	#commands {
		max-height: 48vh;
		overflow: auto;
		margin-block: 0.6rem;
	}
</style>
