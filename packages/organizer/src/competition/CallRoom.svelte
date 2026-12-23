<script lang="ts">
	// Call Room check-in queue for a DE tableau: displays bouts at or below `callRoomFrom` with
	// report-by clock times, video-review badges, and top/bottom fencer check-in toggles.
	import { Badge } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import { put, tableauBouts, type DrawnTableau } from '@fency/rules/competition';
	import { callRoomQueue } from '@fency/rules/schedule';

	let {
		event,
		table,
		team = false,
		callRoomFrom,
		callRoomMinutes,
		videoFrom,
		onwrites
	}: {
		event: string;
		table: DrawnTableau;
		team?: boolean;
		callRoomFrom: number;
		callRoomMinutes?: number;
		videoFrom?: number;
		onwrites: (writes: [string, unknown][], silent?: boolean) => unknown;
	} = $props();

	const entries = $derived(callRoomQueue(table, { callRoomFrom, callRoomMinutes, videoFrom }));

	function toggle(place: string, side: 0 | 1, checked: boolean) {
		const bout = tableauBouts(table).find((b) => b.place === place);
		if (!bout) return;
		const prev = bout.where.reported ?? [false, false];
		const reported: [boolean, boolean] = side === 0 ? [checked, prev[1]] : [prev[0], checked];
		void onwrites([put('where', event, bout.place, { ...bout.where, reported })], false);
	}
</script>

<details class="work-fold call-room work-section" open>
	<summary>{t('call_room_heading')} ({entries.length})</summary>
	{#if !entries.length}
		<p class="hint">{t('call_room_empty')}</p>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll wide call room tables.) -->
		<div class="scroll call-table" role="region" aria-label={t('call_room_heading')} tabindex="0">
			<table>
				<thead>
					<tr>
						<th scope="col">{t('call_room_col_call')}</th>
						<th scope="col">{t('call_room_col_bout')}</th>
						<th scope="col">{t(team ? 'team_entries_heading' : 'call_room_col_fencers')}</th>
					</tr>
				</thead>
				<tbody>
					{#each entries as entry (entry.place)}
						<tr class:ready={entry.ready}>
							<td class="time">{entry.callDate ?? ''} {entry.callTime || entry.boutTime || '-'}</td>
							<td>
								<div class="round-cell">
									<span>
										<strong>{say(entry.roundName)}</strong>{#if entry.piste}<span class="hint">
												· {t('piste_15e643')} {entry.piste}</span
											>{/if}
									</span>
									{#if entry.video}
										<Badge tone="accent" pill size="xs">{t('call_room_video_badge')}</Badge>
									{/if}
									{#if entry.ready}
										<Badge tone="good" pill size="xs">{t('call_room_ready')}</Badge>
									{/if}
								</div>
							</td>
							<td>
								<div class="fencers">
									<label>
										<input
											type="checkbox"
											checked={entry.top.reported}
											onchange={(e) => toggle(entry.place, 0, e.currentTarget.checked)}
										/>
										<span>#{entry.top.seed} {entry.top.name}</span>
									</label>
									<label>
										<input
											type="checkbox"
											checked={entry.bottom.reported}
											onchange={(e) => toggle(entry.place, 1, e.currentTarget.checked)}
										/>
										<span>#{entry.bottom.seed} {entry.bottom.name}</span>
									</label>
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</details>

<style>
	.call-room {
		margin-bottom: var(--space-3);
	}
	.call-room summary {
		font-weight: 700;
		cursor: pointer;
	}
	.call-table {
		margin-top: var(--space-2);
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	th,
	td {
		padding: var(--space-1) var(--space-2);
		text-align: start;
		border-bottom: 1px solid var(--rule);
		vertical-align: middle;
	}
	.time {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.round-cell {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.45rem;
	}
	.fencers {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
	}
	.fencers label {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		cursor: pointer;
	}
	tr.ready {
		background: color-mix(in srgb, var(--mint-soft) 45%, transparent);
	}
</style>
