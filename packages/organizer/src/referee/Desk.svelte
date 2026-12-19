<script lang="ts">
	import ScanCheckIn from '../ScanCheckIn.svelte';
	// The check-in desk (/referee/<id>, for one the organisers put there): each event's entries by
	// family name, to tick off as they arrive, and to print as a compact sheet. Once an
	// event's pools are drawn, who's in it is settled, and the ticks are only shown.
	import { tick } from 'svelte';
	import { PrintHeader, printScoped, printTimestamp } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	import { fencers, put, stages } from '@fency/rules/competition';
	import PaymentBadge, { type PaymentBadgeStatus } from '../competition/PaymentBadge.svelte';
	const { title, t } = useI18n();

	type Event = Parameters<typeof title>[0] & { id: string; uploaded?: unknown };
	let {
		log,
		events,
		aliases,
		payments = {},
		set
	}: {
		log: Parameters<typeof fencers>[0];
		events: Event[];
		aliases?: Record<string, string[]>;
		payments?: Record<string, PaymentBadgeStatus>;
		set: (sets: [string, unknown][]) => unknown;
	} = $props();

	let find = $state('');
	let printing = $state<string>();
	let printedAt = $state('');
	let articleEls: Record<string, HTMLElement | undefined> = {};
	const fold = (text: string) =>
		text
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.toLowerCase();
	const sheets = $derived(
		events
			.filter((event) => !event.uploaded)
			.map((event) => {
				const entered = fencers(log, event.id).toSorted((a, b) =>
					fold(a.family || a.name).localeCompare(fold(b.family || b.name))
				);
				const eventStages = stages(log, event.id);
				const drawnIn = new Set(
					eventStages.flatMap((stage) =>
						stage.kind === 'pools'
							? (stage.drawn?.pools ?? []).flatMap((pool) => pool.fencers.map((one) => one.id))
							: (stage.table?.seeds ?? []).map((seeded) => seeded.fencer.id)
					)
				);
				const anyDrawn = eventStages.some((stage) =>
					stage.kind === 'pools' ? !!stage.drawn : !!stage.table
				);
				return {
					event,
					entered,
					shown: entered.filter((fencer) =>
						fold(`${fencer.name} ${fencer.club}`).includes(fold(find))
					),
					drawnIn,
					allDrawn:
						anyDrawn && entered.length > 0 && entered.every((fencer) => drawnIn.has(fencer.id))
				};
			})
	);

	async function printSheet(eventId: string) {
		// The whole of it, whatever was being looked for.
		find = '';
		printing = eventId;
		printedAt = printTimestamp();
		await tick();
		printScoped(articleEls[eventId] ?? null, {
			onDone: () => {
				if (printing === eventId) printing = undefined;
			}
		});
	}

	const onPrint = (ev: globalThis.Event) => {
		if (ev.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
		const active = document.activeElement;
		const target =
			sheets.find(
				(s) => s.entered.length > 0 && active && articleEls[s.event.id]?.contains(active)
			) ?? sheets.find((s) => s.entered.length > 0);
		if (!target) return;
		ev.preventDefault();
		void printSheet(target.event.id);
	};

	$effect(() => {
		window.addEventListener('fency-print', onPrint);
		return () => window.removeEventListener('fency-print', onPrint);
	});
</script>

<div class="desk">
	<div class="find no-print">
		<div class="find-label">
			<label for="find">{t('desk_find')}</label><ScanCheckIn {log} {events} {aliases} {set} />
		</div>
		<input id="find" type="search" bind:value={find} autocomplete="off" />
	</div>
	{#each sheets as { event, entered, shown, drawnIn, allDrawn } (event.id)}
		{@const presentCount = entered.filter(
			(fencer) => fencer.present || drawnIn.has(fencer.id)
		).length}
		<article class="panel" aria-labelledby="desk-{event.id}" bind:this={articleEls[event.id]}>
			{#if printing === event.id}
				<PrintHeader
					title={title(event)}
					meta={[
						t('desk_here', { value1: presentCount, value2: entered.length }),
						printedAt ? t('print_printed_at', { value1: printedAt }) : ''
					]
						.filter(Boolean)
						.join(' · ')}
				/>
			{/if}
			<header class="no-print">
				<h2 id="desk-{event.id}">{title(event)}</h2>
				<p>{t('desk_here', { value1: presentCount, value2: entered.length })}</p>
				<button class="button quiet" disabled={!entered.length} onclick={() => printSheet(event.id)}
					>{t('desk_print')}</button
				>
			</header>
			{#if allDrawn}<p class="note no-print">{t('desk_drawn')}</p>{/if}
			{#if shown.length}
				<div class="scroll">
					<table>
						<thead>
							<tr>
								<th scope="col">{t('desk_here_heading')}</th>
								<th scope="col">{t('desk_name')}</th>
								<th scope="col">{t('desk_club')}</th>
								<th scope="col">{t('desk_licence')}</th>
								<th scope="col" class="sig-col print-only">{t('print_signature_column')}</th>
							</tr>
						</thead>
						<tbody>
							{#each shown as fencer (fencer.id)}
								{@const inDraw = drawnIn.has(fencer.id)}
								{@const pay = payments[fencer.id]}
								<tr class:here={fencer.present || inDraw}>
									<td class="tick-td">
										<label class="tick-cell">
											<input
												type="checkbox"
												aria-label={t('desk_tick', { value1: fencer.name })}
												checked={fencer.present || inDraw}
												disabled={inDraw}
												onchange={(change) =>
													set([put('present', event.id, fencer.id, change.currentTarget.checked)])}
											/>
										</label>
									</td>
									<td>
										<div class="who-cell">
											<span>
												{fencer.family
													? `${fencer.family.toUpperCase()} ${fencer.given}`
													: fencer.name}
											</span>
											{#if pay}
												<PaymentBadge status={pay} />
											{/if}
										</div>
									</td>
									<td>{fencer.club}</td>
									<td class="nowrap">{fencer.licence}</td>
									<td class="sig-col print-only"></td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{:else}
				<p>{entered.length ? t('desk_none_found') : t('desk_none_entered')}</p>
			{/if}
		</article>
	{/each}
</div>

<style>
	.find-label {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		flex-wrap: wrap;
		margin-bottom: var(--space-1);
		font-weight: bold;
	}
	.find {
		min-width: 0;
	}
	.find input {
		width: 100%;
	}

	.desk {
		display: grid;
		gap: var(--space-3);
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-2);
	}
	header h2 {
		margin: 0;
	}
	header p {
		margin: 0;
		flex: 1 1 auto;
		white-space: nowrap;
		color: var(--ink-soft);
	}
	th,
	td {
		padding: var(--space-1);
		vertical-align: middle;
		border-bottom: 1px solid var(--rule);
		overflow-wrap: anywhere;
	}
	th:first-child {
		width: 1%;
	}
	.tick-td {
		padding: 0;
	}
	.tick-cell {
		display: grid;
		place-items: center;
		min-width: var(--target);
		min-height: var(--target);
		cursor: pointer;
	}
	tr.here td {
		color: var(--ink-soft);
	}
	input[type='checkbox'] {
		display: block;
		width: 1.5rem;
		height: 1.5rem;
		margin: 0;
	}
	.who-cell {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.45rem;
	}
	.nowrap {
		white-space: nowrap;
	}

	@media print {
		table {
			font-size: 9.5pt;
		}
		th,
		td {
			padding: 3pt 4pt;
		}
		.sig-col {
			display: table-cell;
			width: 9rem;
		}
		input[type='checkbox'] {
			width: 0.85rem;
			height: 0.85rem;
			margin: 0 auto;
		}
	}
</style>
