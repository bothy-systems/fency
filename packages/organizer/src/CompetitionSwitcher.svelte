<script lang="ts">
	// Top competition switcher popover inside the organizer sidebar.
	import { Icon } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	import type { ShellController } from './controllers/shell.svelte.ts';

	const { path: pagePath, t } = useI18n();

	let { ctrl }: { ctrl: ShellController } = $props();

	let open = $state(false);
	let rootEl = $state<HTMLDivElement | null>(null);
	let triggerBtn = $state<HTMLButtonElement | null>(null);

	$effect(() => {
		void ctrl.path;
		open = false;
	});

	$effect(() => {
		if (!open) return;
		const onPointerDown = (ev: PointerEvent) => {
			if (rootEl && ev.target instanceof Node && !rootEl.contains(ev.target)) {
				open = false;
			}
		};
		const onKeyDown = (ev: KeyboardEvent) => {
			if (ev.key === 'Escape') {
				ev.stopPropagation();
				open = false;
				triggerBtn?.focus();
			}
		};
		window.addEventListener('pointerdown', onPointerDown);
		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('pointerdown', onPointerDown);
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
			onclick={() => (open = !open)}
		>
			<span class="switcher-text">
				<span class="switcher-kicker">{t('competition_449303')}</span>
				<span class="switcher-name" title={ctrl.activeCompetition.name}
					>{ctrl.activeCompetition.name}</span
				>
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
								href={pagePath(`/competitions/${comp.id}`)}
								title={comp.name}
							>
								<span class="truncate">{comp.name}</span>
								{#if selected}
									<span class="menu-check"><Icon name="check" size={14} /></span>
								{/if}
							</a>
						</li>
					{/each}
				</ul>
				<div class="menu-divider"></div>
				<a role="menuitem" class="menu-item muted" href={pagePath('/competitions')}
					>{t('your_competitions_f7d095')}</a
				>
				<a role="menuitem" class="menu-item accent" href={pagePath('/competitions/new')}
					>+ {t('set_up_a_acd45b')}</a
				>
			</div>
		{/if}
	</div>
{:else if !ctrl.app || !(ctrl.here('/competitions') || ctrl.path === '/' || ctrl.here('/competitions/new'))}
	<a
		class="switcher-empty"
		href={pagePath('/competitions/new')}
		aria-current={ctrl.here('/competitions/new')}>+ {t('set_up_a_acd45b')}</a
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
		border: 1px solid var(--rule);
		border-radius: var(--radius-sm);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.switcher-btn:hover {
		border-color: var(--ink);
	}
	.switcher-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 0.08rem;
	}
	.switcher-kicker {
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-soft);
		line-height: 1.1;
	}
	.switcher-name {
		font-size: var(--text-sm);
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
		font-size: 0.68rem;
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
		border: 1px solid var(--accent);
		background: var(--card);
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
