<script lang="ts">
	// Where to download the fency.events app (apps/fency/desktop): its newest release, put there by
	// its release.sh. Shown only outside the app, as nobody in it needs the download.
	import { useI18n } from './i18n/index.ts';
	import DesktopAppGraphic from './DesktopAppGraphic.svelte';
	const { t } = useI18n();

	let { title = t('app_title'), text = t('app_blurb') }: { title?: string; text?: string } =
		$props();
	const DOWNLOADS = 'https://fency.events/download/';
	const inApp = !!globalThis.window?.__TAURI__;

	type Platform = 'mac' | 'windows' | 'linux';
	let primary = $state<Platform>('mac');

	$effect(() => {
		const ua = navigator.userAgent;
		if (/Windows/i.test(ua)) primary = 'windows';
		else if (/Linux/i.test(ua) && !/Android/i.test(ua)) primary = 'linux';
		else primary = 'mac';
	});

	const platforms: { id: Platform; label: () => string }[] = [
		{ id: 'mac', label: () => t('machines_app_mac') },
		{ id: 'windows', label: () => t('machines_app_windows') },
		{ id: 'linux', label: () => t('machines_app_linux') }
	];
</script>

{#snippet platformIcon(id: Platform)}
	{#if id === 'mac'}
		<svg class="os-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path
				d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.58.68-1.1 1.79-.96 2.84 1.04.08 2.09-.52 2.72-1.3"
			/>
		</svg>
	{:else if id === 'windows'}
		<svg class="os-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path
				d="M4 4h7.3v7.3H4V4zm8.7 0H20v7.3h-7.3V4zM4 12.7h7.3V20H4v-7.3zm8.7 0H20V20h-7.3v-7.3z"
			/>
		</svg>
	{:else}
		<svg class="os-icon os-linux" viewBox="1 1 22 22" fill="currentColor" aria-hidden="true">
			<path
				fill-rule="evenodd"
				clip-rule="evenodd"
				d="M12 2.2c-2.2 0-3.7 1.65-3.7 3.9 0 1.25.2 2.2-.35 3.15-.8 1.35-2.3 3.35-2.55 5.45-.15 1.3.35 2.4 1.15 3.1-.7.45-1.35 1.1-1.35 1.85 0 .95 1.1 1.45 2.55 1.45 1.15 0 2.05-.35 2.7-.85.5.12 1.02.18 1.55.18s1.05-.06 1.55-.18c.65.5 1.55.85 2.7.85 1.45 0 2.55-.5 2.55-1.45 0-.75-.65-1.4-1.35-1.85.8-.7 1.3-1.8 1.15-3.1-.25-2.1-1.75-4.1-2.55-5.45-.55-.95-.35-1.9-.35-3.15 0-2.25-1.5-3.9-3.7-3.9Zm-1.35 3.25a.85.85 0 1 1 0 1.7.85.85 0 0 1 0-1.7Zm2.7 0a.85.85 0 1 1 0 1.7.85.85 0 0 1 0-1.7ZM12 7.55c.95 0 1.75.45 1.75.95 0 .45-.8.95-1.75.95s-1.75-.5-1.75-.95c0-.5.8-.95 1.75-.95Zm0 2.95c-2.15 0-3.55 1.95-3.55 4.45 0 2.2 1.3 3.75 3.55 3.75s3.55-1.55 3.55-3.75c0-2.5-1.4-4.45-3.55-4.45Z"
			/>
		</svg>
	{/if}
{/snippet}

{#if !inApp}
	<section class="app-card" aria-labelledby="get-the-app">
		<div class="layout">
			<div class="body">
				<h2 id="get-the-app">{title}</h2>
				<p class="blurb">{text}</p>
				<div class="tools downloads">
					{#each platforms as platform (platform.id)}
						<a class="button" class:quiet={platform.id !== primary} href="{DOWNLOADS}{platform.id}">
							{@render platformIcon(platform.id)}
							<span>{platform.label()}</span>
						</a>
					{/each}
				</div>
			</div>

			<figure class="stage">
				<div class="art">
					<DesktopAppGraphic label={t('app_graphic_label')} />
				</div>
			</figure>
		</div>
	</section>
{/if}

<style>
	.app-card {
		container-type: inline-size;
		overflow: hidden;
		background: var(--card);
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
	}

	.app-card::before {
		content: '';
		display: block;
		height: 3px;
		background: linear-gradient(
			to right,
			var(--foil) 0 33.33%,
			var(--epee) 33.33% 66.66%,
			var(--sabre) 66.66% 100%
		);
	}

	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
		align-items: stretch;
	}

	.body {
		display: flex;
		flex-direction: column;
		justify-content: center;
		padding: var(--space-4);
		min-width: 0;
	}

	h2 {
		margin: 0 0 var(--space-2);
	}

	.blurb {
		margin: 0 0 var(--space-3);
		color: var(--ink-soft);
	}

	.downloads {
		margin: 0;
		gap: var(--space-1);
	}

	.downloads .button {
		gap: 0.45em;
		padding-inline: 0.8em;
		font-size: var(--text-sm);
		white-space: nowrap;
	}

	.os-icon {
		width: 1.12em;
		height: 1.12em;
		flex: 0 0 auto;
	}

	.os-linux {
		width: 1.2em;
		height: 1.2em;
	}

	.stage {
		display: grid;
		place-items: center;
		margin: 0;
		padding: var(--space-3);
		min-width: 0;
		background: var(--surface);
		border-inline-start: 1px solid var(--rule);
	}

	.art {
		width: 100%;
		max-width: 28rem;
	}

	@container (max-width: 48rem) {
		.layout {
			grid-template-columns: 1fr;
		}

		.body {
			padding: var(--space-3);
		}

		.stage {
			border-inline-start: none;
			border-top: 1px solid var(--rule);
		}
	}

	@media print {
		.app-card {
			border: 0;
			box-shadow: none;
		}

		.app-card::before,
		.stage {
			display: none;
		}
	}
</style>
