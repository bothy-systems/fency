<script lang="ts">
	// The organiser's competitions, and those they referee at: /competitions.
	import { lastVisit, localDay, isToday } from './competition-start.ts';
	import { readRememberedCompetition } from './machines.ts';
	import { EmptyState } from '@fency/design/ui';
	import { createCompetitionsController } from './controllers/competitions.svelte.ts';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, dates, title, t, locale } = useI18n();
	import { useOrganizer } from './organizer.ts';
	import GetTheApp from './GetTheApp.svelte';
	import Unreachable from './Unreachable.svelte';

	const organizer = useOrganizer();
	const ctrl = createCompetitionsController(organizer);
	const visit = ctrl.app ? lastVisit() : undefined;
	const lastId = ctrl.app ? (visit?.id ?? readRememberedCompetition()) : '';
	let today = $state(localDay(new Date()));
	$effect(() => {
		if (!ctrl.app) return;
		const timer = setInterval(() => (today = localDay(new Date())), 60000);
		return () => clearInterval(timer);
	});
	const listed = $derived.by(() => {
		const all = ctrl.data?.competitions ?? [];
		if (!ctrl.app) return all;
		const priority = (c: (typeof all)[number]) =>
			(isToday(c, today) ? 2 : 0) + Number(c.id === lastId);
		return all.toSorted((a, b) => priority(b) - priority(a));
	});
	let fileInput = $state<HTMLInputElement | null>(null);

	$effect(() => ctrl.connect());

	function pickBackup() {
		if (ctrl.app) void ctrl.pickDesktopBackup();
		else fileInput?.click();
	}

	async function onFileSelected(ev: Event) {
		const input = ev.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) await ctrl.parseWebBackupFile(file);
	}
</script>

<svelte:head><title>{t('your_competitions_fencyevents_483f76')}</title></svelte:head>
{#if ctrl.failed && !ctrl.data}<Unreachable onretry={ctrl.retry} />{/if}
{#if ctrl.data}<main class="wrap page-body">
		<div class="head-row">
			<h1>{t('your_competitions_f7d095')}</h1>
			<div class="import-actions">
				{#if ctrl.app && listed.length}<a class="button quiet" href={pagePath('/competitions/new')}
						>{t('set_up_a_acd45b')}</a
					>{/if}
				{#if !ctrl.app || listed.length}
					<button
						type="button"
						class={ctrl.app ? 'link-button' : 'button quiet'}
						disabled={ctrl.importBusy}
						onclick={pickBackup}
					>
						{t('backups_import_button')}
					</button>
				{/if}
			</div>
			<input
				bind:this={fileInput}
				type="file"
				accept=".fency,.json"
				hidden
				onchange={onFileSelected}
			/>
		</div>
		{#if ctrl.importProblem}
			<p class="error" role="alert">{ctrl.importProblem}</p>
		{/if}
		{#if ctrl.pendingImport}
			<section class="panel import-preview">
				<p>{ctrl.archiveLabel(ctrl.pendingImport)}</p>
				<div class="import-actions">
					<button
						type="button"
						class="button"
						disabled={ctrl.importBusy}
						onclick={ctrl.confirmImport}
					>
						{t('backups_import_confirm')}
					</button>
					<button
						type="button"
						class="link-button"
						disabled={ctrl.importBusy}
						onclick={ctrl.cancelImport}
					>
						{t('backups_import_cancel')}
					</button>
				</div>
			</section>
		{/if}
		{#if ctrl.data.competitions.length}
			<ul aria-label={t('your_competitions_f7d095')}>
				{#each listed as competition (competition.id)}
					<li>
						<div class="identity">
							<h2><a href={pagePath('/competitions/' + competition.id)}>{competition.name}</a></h2>
							{#if competition.venue}<span>{competition.venue}</span>{/if}
							{#if competition.events?.length}
								<span class="work-meta"
									>{competition.events.map((event) => title(event)).join(' · ')}</span
								>
							{/if}
						</div>
						<div class="date work-meta">
							<span>
								{#if ctrl.app && isToday(competition, today)}<strong>{t('ux_today')}</strong> ·
								{/if}{dates(competition)}
							</span>
							{#if visit?.id === competition.id}
								<span>
									{t('start_opened')} · {new Date(visit.at).toLocaleString(locale, {
										dateStyle: 'medium',
										timeStyle: 'short'
									})}
								</span>
							{/if}
						</div>
						<div class="visibility">
							<span>
								{competition.published
									? t('published_2ef42e')
									: t('not_published_c65200')}{#if competition.test}
									· {t('competition_test')}{/if}</span
							>
							{#if competition.id === lastId}
								<a class="button compact" href={pagePath('/competitions/' + competition.id)}
									>{t('screen_resume')}</a
								>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{:else}
			<EmptyState message={ctrl.app ? t('start_offline') : t('you_havent_set_accb50')}>
				{#snippet action()}
					<div class="import-actions">
						<a class="button" href={pagePath('/competitions/new')}>{t('set_up_a_acd45b')}</a>
						{#if ctrl.app}
							<a class="button quiet" href={pagePath('/join')}>{t('local_server_join_title')}</a>
							<button
								type="button"
								class="link-button"
								disabled={ctrl.importBusy}
								onclick={pickBackup}>{t('backups_import_button')}</button
							>
						{/if}
					</div>
				{/snippet}
			</EmptyState>
		{/if}
		{#if ctrl.data.refereeing.length}
			<h2>{t('where_youre_refereeing_200612')}</h2>
			<ul>
				{#each ctrl.data.refereeing as competition (competition.id)}
					<li>
						<h3>
							<a
								href={`${organizer.base}/referee/${competition.id}`}
								target={organizer.base && '_blank'}>{competition.name}</a
							>
						</h3>
						<span class="date work-meta">{dates(competition)}</span>
					</li>
				{/each}
			</ul>
		{/if}
		<GetTheApp />
	</main>{/if}

<style>
	.head-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.import-preview {
		margin-top: var(--space-3);
		display: grid;
		gap: var(--space-2);
	}
	.import-preview p {
		margin: 0;
		font-weight: 600;
	}
	.import-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.head-row h1,
	li h2,
	li h3 {
		margin: 0;
	}
	ul {
		container-type: inline-size;
		margin: var(--space-3) 0;
		padding: 0;
		list-style: none;
		border-block-start: 1px solid var(--rule);
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 32% 20%;
		align-items: baseline;
		gap: var(--space-1) var(--space-2);
		padding-block: var(--space-2);
		border-block-end: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	.identity,
	.date,
	.visibility {
		display: grid;
		gap: var(--space-1);
		min-width: 0;
	}
	.date {
		font-variant-numeric: tabular-nums;
	}
	.visibility {
		justify-items: end;
		text-align: end;
		font-size: var(--text-sm);
		font-weight: 600;
	}
	@container (max-width: 42rem) {
		li {
			grid-template-columns: minmax(0, 1fr);
		}
		.visibility {
			display: flex;
			flex-wrap: wrap;
			justify-content: space-between;
			align-items: center;
			text-align: start;
		}
	}
</style>
