<script lang="ts">
	// Print-only cut-out Captain Cards (2-column grid) and Venue Wall Poster for CaptainAccessModal.
	import { QrCode } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();
	import type { Team } from '@fency/rules/team';

	let {
		eventTitle = '',
		portalUrl = '',
		teams,
		linksByTeam,
		mode = null,
		cardsEl = $bindable<HTMLElement | undefined>(undefined),
		posterEl = $bindable<HTMLElement | undefined>(undefined)
	}: {
		eventTitle?: string;
		portalUrl?: string;
		teams: Team[];
		linksByTeam: Record<string, { url: string; code: string }>;
		mode: 'cards' | 'poster' | null;
		cardsEl?: HTMLElement | undefined;
		posterEl?: HTMLElement | undefined;
	} = $props();

	const spacedCode = (code: string) => code.split('').join(' ');
</script>

<section class="print-cards" class:active={mode === 'cards'} aria-hidden="true" bind:this={cardsEl}>
	{#each teams as team (team.id)}
		{@const link = linksByTeam[team.id]?.url || portalUrl}
		<div class="cut-card">
			<div class="cut-meta">
				{#if eventTitle}<p class="cut-event">{eventTitle}</p>{/if}
				<h3>{team.name}</h3>
				<p class="cut-code-label">{t('team_captain_code_column')}</p>
				<p class="cut-code">{team.captainCode ? spacedCode(team.captainCode) : '–'}</p>
				<p class="cut-help">{t('team_captain_card_scan_hint')}</p>
			</div>
			{#if link}
				<QrCode value={link} label={team.name} size={126} />
			{/if}
		</div>
	{/each}
</section>

<section
	class="print-poster"
	class:active={mode === 'poster'}
	aria-hidden="true"
	bind:this={posterEl}
>
	{#if eventTitle}<p class="poster-eyebrow">{eventTitle}</p>{/if}
	<h1>{t('team_captain_portal_title')}</h1>
	<p class="poster-sub">{t('team_captain_poster_steps')}</p>
	{#if portalUrl}
		<div class="poster-qr">
			<QrCode value={portalUrl} label={t('team_captain_venue_qr_label')} size={300} />
		</div>
		<p class="poster-url">{portalUrl}</p>
	{/if}
</section>

<style>
	.print-cards,
	.print-poster {
		display: none;
	}
	@media print {
		.print-cards.active {
			display: grid;
			grid-template-columns: repeat(2, 1fr);
			gap: 0.5rem;
			width: 100%;
		}
		.cut-card {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 0.6rem;
			padding: 0.7rem;
			border: 1px dashed var(--control-border);
			border-radius: var(--radius-xs);
			break-inside: avoid;
		}
		.cut-event {
			margin: 0;
			font-size: 0.75rem;
			color: var(--ink-soft);
		}
		.cut-meta h3 {
			margin: 0.15rem 0 0.35rem;
			font-size: 1.05rem;
		}
		.cut-code-label {
			margin: 0;
			font-size: 0.7rem;
			text-transform: uppercase;
			letter-spacing: 0.06em;
			color: var(--ink-soft);
		}
		.cut-code {
			margin: 0.1rem 0 0.35rem;
			font-family: var(--font-mono);
			font-size: 1.5rem;
			font-weight: 800;
			letter-spacing: 0.12em;
		}
		.cut-help {
			margin: 0;
			font-size: 0.72rem;
			color: var(--ink-soft);
		}
		.print-poster.active {
			display: grid;
			justify-items: center;
			gap: 0.8rem;
			padding: 2rem 1rem;
			text-align: center;
		}
		.poster-eyebrow {
			margin: 0;
			font-size: 1.1rem;
			color: var(--ink-soft);
		}
		.print-poster h1 {
			margin: 0;
			font-size: 2.2rem;
		}
		.poster-sub {
			margin: 0;
			font-size: 1.1rem;
		}
		.poster-url {
			margin: 0;
			font-family: var(--font-mono);
			font-size: 0.9rem;
			word-break: break-all;
		}
	}
</style>
