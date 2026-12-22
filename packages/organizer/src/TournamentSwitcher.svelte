<script lang="ts">
	// Top competition switcher popover inside the organizer sidebar.
	import { Icon } from '@fency/design/ui';
	import { tick } from 'svelte';
	import { useI18n } from './i18n/index.ts';
	import type { ShellController } from './controllers/shell.svelte.ts';

	const { path: pagePath, t, dates } = useI18n();

	let { ctrl }: { ctrl: ShellController } = $props();

	const duplicates = $derived.by(() => {
		const seen = new Set<string>();
		const names = new Set<string>();
		for (const { name } of ctrl.competitions) {
			if (seen.has(name)) names.add(name);
			seen.add(name);
		}
		return names;
	});
	let open = $state(false);
	let rootEl = $state<HTMLDivElement | null>(null);
	let triggerBtn = $state<HTMLButtonElement | null>(null);

	$effect(() => {
		void ctrl.path;
		open = false;
	});

	$effect(() => {
		if (!open) return;
		const outside = (ev: Event) => {
			if (rootEl && ev.target instanceof Node && !rootEl.contains(ev.target)) {
				open = false;
			}
		};
		const onKeyDown = (ev: KeyboardEvent) => {
			if (
				ev.key === 'Escape' ||
				((ev.metaKey || ev.ctrlKey) && ['k', ','].includes(ev.key.toLowerCase()))
			) {
				if (ev.key === 'Escape') {
					ev.preventDefault();
					ev.stopPropagation();
				}
				open = false;
				triggerBtn?.focus();
			} else if (rootEl && ev.target instanceof Node && rootEl.contains(ev.target)) {
				if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.isComposing) return;
				const items = [...rootEl.querySelectorAll<HTMLAnchorElement>('[role=menuitem]')];
				const index = ev.target instanceof HTMLAnchorElement ? items.indexOf(ev.target) : -1;
				const last = items.length - 1;
				const target = {
					ArrowDown: index === last ? 0 : index + 1,
					ArrowUp: index <= 0 ? last : index - 1,
					Home: 0,
					End: last
				}[ev.key];
				if (target === undefined) return;
				ev.preventDefault();
				items[target]?.focus();
			}
		};
		window.addEventListener('pointerdown', outside);
		window.addEventListener('focusin', outside);
		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('pointerdown', outside);
			window.removeEventListener('focusin', outside);
			window.removeEventListener('keydown', onKeyDown, true);
		};
	});
</script>

{#if ctrl.activeCompetition}
	<div class="switcher" bind:this={rootEl}>
		<button
			type="button"
			class="switcher-btn"
			bind:this={triggerBtn}
			aria-expanded={open}
			aria-haspopup="menu"
			aria-controls="competition-switcher-menu"
			onkeydown={async (event) => {
				if (open || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
				if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
				event.preventDefault();
				open = true;
				await tick();
				const items = rootEl?.querySelectorAll<HTMLAnchorElement>('[role=menuitem]');
				if (items) items[event.key === 'ArrowUp' ? items.length - 1 : 0]?.focus();
			}}
			onmousedown={(event) => {
				if (event.button === 0) triggerBtn?.focus({ preventScroll: true });
			}}
			onclick={() => (open = !open)}
		>
			<span class="switcher-text">
				<span class="sr-only">{t('competition_449303')}</span>
				<span class="switcher-name" title={ctrl.activeCompetition.name}
					>{ctrl.activeCompetition.name}</span
				>
				{#if duplicates.has(ctrl.activeCompetition.name)}<small
						>{dates(ctrl.activeCompetition)}</small
					>{/if}
			</span>
			<span class="switcher-icon"><Icon name="chevronsUpDown" size={15} /></span>
		</button>

		{#if open}
			<div
				id="competition-switcher-menu"
				class="switcher-menu"
				role="menu"
				aria-label={t('sidebar_switch_competition')}
			>
				<div class="menu-kicker">{t('sidebar_switch_competition')}</div>
				<ul class="menu-list">
					{#each ctrl.competitions as comp (comp.id)}
						{@const selected = comp.id === ctrl.activeCompetition.id}
						<li>
							<a
								role="menuitem"
								class="menu-item"
								class:selected
								href={pagePath(`/tournaments/${comp.id}`)}
								title={comp.name}
							>
								<span class="switcher-text"
									><span class="truncate">{comp.name}</span>
									{#if duplicates.has(comp.name)}<small>{dates(comp)}</small>{/if}</span
								>
								{#if selected}
									<span class="menu-check"><Icon name="check" size={14} /></span>
								{/if}
							</a>
						</li>
					{/each}
				</ul>
				<div class="menu-divider"></div>
				<a role="menuitem" class="menu-item muted" href={pagePath('/tournaments')}
					>{t('your_competitions_f7d095')}</a
				>
				<a role="menuitem" class="menu-item accent" href={pagePath('/tournaments/new')}
					>+ {t('set_up_a_acd45b')}</a
				>
			</div>
		{/if}
	</div>
{:else if !ctrl.app || !(ctrl.here('/tournaments') || ctrl.path === '/' || ctrl.here('/tournaments/new'))}
	<a
		class="switcher-empty"
		href={pagePath('/tournaments/new')}
		aria-current={ctrl.here('/tournaments/new')}>+ {t('set_up_a_acd45b')}</a
	>
{/if}

<style>
	.switcher {
		position: relative;
	}
	.switcher-btn {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		padding: 0.45rem 0.65rem;
		border: 0;
		min-height: var(--target);
		background: transparent;
		color: var(--ink);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.switcher-btn:hover {
		background: var(--hover);
	}
	.switcher-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 0.08rem;
	}
	.switcher-name {
		font-size: var(--text);
		font-weight: 700;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		line-height: 1.25;
	}
	.switcher-icon {
		display: inline-flex;
		color: var(--ink-soft);
		flex-shrink: 0;
	}
	.switcher-menu {
		position: absolute;
		inset-inline: 0;
		top: calc(100% + 4px);
		z-index: 30;
		background: var(--card);
		border: 1px solid var(--ink);
		padding: 0.3rem 0;
		max-height: 20rem;
		overflow-y: auto;
	}
	.menu-kicker {
		padding: 0.25rem 0.65rem;
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-soft);
	}
	.menu-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.menu-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		padding: 0.4rem 0.65rem;
		color: var(--ink);
		text-decoration: none;
		font-size: var(--text-sm);
	}
	.menu-item:hover {
		background: var(--hover);
	}
	.menu-item.selected {
		background: var(--accent-soft);
		font-weight: 600;
	}
	.menu-item.muted {
		color: var(--ink-soft);
		font-size: var(--text-xs);
	}
	.menu-item.muted:hover {
		color: var(--ink);
	}
	.menu-item.accent {
		color: var(--good);
		font-weight: 600;
		font-size: var(--text-xs);
	}
	.menu-check {
		display: inline-flex;
		color: var(--accent);
		flex-shrink: 0;
	}
	.menu-divider {
		height: 1px;
		background: var(--rule);
		margin: 0.25rem 0;
	}
	.truncate {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.switcher-empty {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.5rem 0.65rem;
		border: 0;
		background: transparent;
		color: var(--accent);
		font-weight: 600;
		text-decoration: none;
		text-align: center;
	}
	.switcher-empty:hover {
		background: var(--accent-soft);
	}
	@media (pointer: coarse) {
		.menu-item {
			padding-block: 0.65rem;
		}
	}
</style>
