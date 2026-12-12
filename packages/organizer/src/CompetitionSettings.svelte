<script lang="ts">
	// Settings tab on Competition.svelte: competition details (name, venue, country, dates) and
	// competition deletion behind a confirmation checkbox.
	import { useI18n } from './i18n/index.ts';
	const { t } = useI18n();
	import CompetitionBackups from './CompetitionBackups.svelte';
	import Details from './Details.svelte';
	import type { Competition, CompetitionPerson, Venue } from './organizer.ts';

	let {
		data,
		venues,
		changing,
		act
	}: {
		data: {
			competition: Competition;
			events: Record<string, unknown>[];
			organisers: CompetitionPerson[];
			referees: CompetitionPerson[];
		};
		venues: Venue[];
		changing?: Record<string, string>;
		act: (action: string) => (event: SubmitEvent) => Promise<void>;
	} = $props();

	const competition = $derived(data.competition);
	const screens = $derived(venues.find((v) => v.id === competition.place)?.screens ?? []);
</script>

<div class="tab-stack narrow-form">
	<section
		class="work-section settings-form"
		id="competition-details"
		aria-labelledby="details-title"
	>
		<h2 id="details-title">{t('change_its_name_23f86c')}</h2>
		<form onsubmit={act('change')}>
			<Details details={changing ?? competition} {venues} />
			<button class="button quiet">{t('save_these_f15a6c')}</button>
		</form>
	</section>

	<CompetitionBackups
		{competition}
		events={data.events}
		organisers={data.organisers}
		referees={data.referees}
		{screens}
	/>

	<details class="work-fold work-section settings-form danger">
		<summary>{t('delete_this_competition_70ab96')}</summary>
		<form onsubmit={act('delete')}>
			<p>{t('its_events_fencers_c0c9fe')}</p>
			<label class="check sure">
				<input type="checkbox" name="sure" value="yes" required />
				{t('im_sure_delete_724819', { value1: competition.name })}
			</label>
			<button class="button quiet">{t('delete_it_for_5bea5c')}</button>
		</form>
	</details>
</div>

<style>
	.tab-stack {
		display: grid;
		gap: var(--space-3);
		align-items: start;
	}
	.narrow-form {
		max-width: 48rem;
	}
	h2 {
		margin: 0 0 var(--space-2);
	}
	.settings-form form {
		margin-top: var(--space-3);
		max-width: 40rem;
	}
	.sure {
		margin-bottom: var(--space-3);
	}
</style>
