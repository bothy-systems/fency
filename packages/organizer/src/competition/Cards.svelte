<script lang="ts">
	// FIE Technical t.149–150 and t.159 distinguish disciplinary exclusion from a
	// P-black loss (t.124.3.b). Only an ordinary black card prompts exclusion here.
	// The cards given in the event: the list, a black card that hasn't yet excluded its fencer, and
	// a form to note one a referee didn't send. The page keeps the log.
	import { useI18n } from '../i18n/index.ts';
	const { label: say, t } = useI18n();
	import {
		OFF_PISTE,
		offPisteCard,
		reportDue,
		suggestedCard,
		type Regulations,
		COLOURS,
		type Card,
		type Fencer
	} from '@fency/rules/competition';
	import type { BoutChoice } from './bouts.ts';

	let {
		given,
		regulations,
		follow,
		excluded,
		present,
		bouts = [],
		members,
		exclude,
		note,
		back
	}: {
		/** In a team event, everyone in the teams: a card is one's own, or the whole team's. */
		members?: { id: string; teamId: string; name: string }[];
		regulations: Regulations;
		follow: (
			id: string,
			details: Pick<Card, 'offence' | 'offPiste' | 'appeal' | 'issued' | 'reported'>
		) => Promise<void>;
		given: (Card & { id: string; name: string })[];
		/** Those already out of the event for a black card. */
		excluded: Set<string>;
		present: Fencer[];
		bouts?: BoutChoice[];
		exclude: (fencer: string) => unknown;
		note: (
			fencer: string,
			colour: Card['colour'],
			at: string,
			offence?: Card['offence'],
			member?: string,
			/** An offence off the piste (t.168), and who by if they aren't entered. */
			off?: { person?: string }
		) => unknown;
		/** Takes a card back. */
		back: (card: string) => unknown;
	} = $props();

	let chosenFencer = $state('');
	let chosenMember = $state('');
	let chosenAt = $state('');
	let person = $state('');
	const theirBouts = $derived(
		chosenFencer ? bouts.filter((bout) => bout.fencers.includes(chosenFencer)) : bouts
	);

	/** Stands for an offence off the piste among the groups: group 3 in the table at t.170. */
	const OFF = '168';
	let offence = $state<NonNullable<Card['offence']> | typeof OFF | ''>('');
	const stranger = $derived(chosenFencer === OFF_PISTE);
	const offPiste = $derived(stranger || offence === OFF);
	/** Someone off the piste can disturb any bout, not only their own. */
	const relevantBouts = $derived(offPiste ? bouts : theirBouts);
	const people = $derived([...new Set(given.flatMap((one) => one.person || []))]);
	const allGroups = ['1', '2', '3', '4', '119a', '119b'] as const;
	const offences = $derived(regulations.cardGuide?.map((item) => item.offence) ?? allGroups);
	const title = (group: NonNullable<Card['offence']> | typeof OFF) =>
		group === OFF
			? t('offence_off_piste')
			: group === '119a' || group === '119b'
				? 't.' + group
				: t('offence_group') + ' ' + group;
	const selected = $derived(relevantBouts.find((b) => b.at === chosenAt));
	const allowP = $derived(selected?.poolPCards ?? regulations.poolPCards ?? true);
	const advice = $derived(
		offPiste
			? offPisteCard(given, { fencer: chosenFencer, member: chosenMember, person })
			: suggestedCard(
					given,
					chosenFencer,
					selected?.boutId ?? '',
					offence === OFF ? undefined : offence || undefined,
					regulations.cardGuide,
					chosenMember
				)
	);
	const appeals = ['pending', 'upheld', 'overturned'] as const;
	async function update(e: SubmitEvent, card: Card & { id: string }) {
		e.preventDefault();
		const form = e.currentTarget as HTMLFormElement;
		const values = new FormData(form);
		const appeal = appeals.find((a) => a === values.get('appeal'));
		const issued = String(values.get('issued') ?? '');
		const reported = String(values.get('reported') ?? '');
		const chosen = values.get('offence');
		const group = chosen === OFF ? '3' : allGroups.find((one) => one === chosen);
		await follow(card.id, {
			...(group ? { offence: group } : card.person ? { offence: card.offence } : {}),
			...(chosen === OFF ? { offPiste: true } : {}),
			...(appeal ? { appeal } : {}),
			...(issued ? { issued } : {}),
			...(reported ? { reported } : {})
		});
		form.closest('details')?.removeAttribute('open');
	}
	const colours = Object.entries(COLOURS) as [Card['colour'], string][];
	function noted(submitted: SubmitEvent) {
		submitted.preventDefault();
		const form = submitted.currentTarget as HTMLFormElement;
		const colour = colours.find(([one]) => one === form.colour.value)?.[0];
		if (colour)
			void note(
				form.carded.value,
				colour,
				chosenAt,
				advice && offence !== OFF ? offence || undefined : undefined,
				chosenMember || undefined,
				offPiste ? { ...(stranger && { person: person.trim() }) } : undefined
			);
		offence = '';
		chosenMember = '';
		chosenFencer = '';
		person = '';
		chosenAt = '';
		form.reset();
	}
</script>

<div class="work-section discipline">
	{#each given.filter((one) => one.colour === 'black' && one.appeal !== 'overturned' && !one.person && !excluded.has(one.fencer)) as one (one.id)}
		<div class="error">
			<span role="alert">
				{t('value1_has_a_f17fe9', {
					value1: one.name,
					value2: one.at ? ` (${one.at})` : ''
				})}
			</span>
			<button class="button quiet" onclick={() => exclude(one.fencer)}>
				{t('exclude_value1_d36c44', { value1: one.name })}
			</button>
		</div>
	{/each}
	{#if given.length}
		<ul class="card-log">
			{#each given as one (one.id)}
				<li>
					<div>
						<div class="fencer">
							<strong>{one.name}</strong><span class="penalty {one.colour}"
								>{say(COLOURS[one.colour])}</span
							>
						</div>
						<small
							>{[
								one.at,
								one.offPiste ? title(OFF) : one.offence ? title(one.offence) : '',
								one.by,
								one.appeal
									? t(
											one.appeal === 'pending'
												? 'appeal_pending'
												: one.appeal === 'upheld'
													? 'card_upheld'
													: 'card_overturned'
										)
									: ''
							]
								.filter(Boolean)
								.join(' · ')}</small
						>
						{#if !one.colour.startsWith('p-')}
							{@const due = reportDue(one, regulations.reportDays)}
							<details>
								<summary
									>{t('decision_details')}{#if one.reported}
										· {t('report_sent')} {one.reported}{:else if due}
										· {t('report_by')} {due}{/if}</summary
								>
								<form class="follow" onsubmit={(e) => update(e, one)}>
									<!-- t.163: the group goes with every card, so a card noted without one can be given it. -->
									{#if !one.person}<label
											>{t('offence_group')}<select
												name="offence"
												value={one.offPiste ? OFF : (one.offence ?? '')}
												><option value="">–</option>{#each allGroups as group (group)}<option
														value={group}>{title(group)}</option
													>{/each}<option value={OFF}>{title(OFF)}</option></select
											></label
										>{/if}
									<label
										>{t('appeal')}<select name="appeal" value={one.appeal ?? ''}
											><option value="">–</option>
											<option value="pending">{t('appeal_pending')}</option><option value="upheld"
												>{t('card_upheld')}</option
											><option value="overturned">{t('card_overturned')}</option></select
										></label
									>
									{#if one.colour === 'black'}
										<label
											>{t('card_issued')}<input
												type="date"
												name="issued"
												value={one.issued ?? ''}
											/></label
										>
										<label
											>{t('report_sent')}<input
												type="date"
												name="reported"
												value={one.reported ?? ''}
											/></label
										>
									{/if}
									<button class="button quiet">{t('save_these_f15a6c')}</button>
								</form>
							</details>{/if}
					</div>
					<button
						class="link-button"
						aria-label={t('take_back_value1s_8fcce9', {
							value1: one.name,
							value2: say(COLOURS[one.colour])
						})}
						onclick={() => back(one.id)}>{t('take_back_7d2a64')}</button
					>
				</li>
			{/each}
		</ul>
	{:else}
		<p>{t('no_cards_yet_14d124')}</p>
	{/if}
	<form class="carding" onsubmit={noted}>
		<div class="field">
			<label for="carded">{t(members ? 'fencer_team_column' : 'fencer_464e1e')}</label>
			<select
				id="carded"
				name="carded"
				required
				bind:value={chosenFencer}
				onchange={() => {
					chosenAt = '';
					chosenMember = '';
					offence = '';
				}}
			>
				<option value=""></option>
				{#each present as fencer (fencer.id)}
					<option value={fencer.id}>{fencer.name}</option>
				{/each}
				<option value={OFF_PISTE}>{t('card_not_entered')}</option>
			</select>
		</div>
		{#if stranger}
			<!-- Written the same way each time, or picked from those already carded: t.168 counts by person. -->
			<div class="field">
				<label for="carded-person">{t('name_dcd1d5')}</label>
				<input
					id="carded-person"
					required
					pattern=".*\S.*"
					maxlength="100"
					autocomplete="off"
					list="carded-people"
					bind:value={person}
				/>
				<datalist id="carded-people"
					>{#each people as name (name)}<option value={name}></option>{/each}</datalist
				>
			</div>
		{:else if members && chosenFencer}
			<!-- t.132.2: a warning can be to the whole team, for the whole match. -->
			<div class="field bout-field">
				<label for="carded-member">{t('fencer_464e1e')}</label>
				<select
					id="carded-member"
					required={offPiste}
					bind:value={chosenMember}
					onchange={() => {
						if (!offPiste) offence = '';
					}}
				>
					<option value="">{t('card_whole_team')}</option>
					{#each members.filter((one) => one.teamId === chosenFencer) as one (one.id)}
						<option value={one.id}>{one.name}</option>
					{/each}
				</select>
			</div>
		{/if}
		<div class="field">
			<label for="colour">{t('card_be3702')}</label>
			{#key [advice, allowP, offPiste].join(':')}<select
					id="colour"
					name="colour"
					required
					value={advice ?? 'yellow'}
				>
					<!-- No P-yellow for a new card: it went in 2026 (FIE t.124). Old ones keep the name. -->
					{#each colours as [colour, label] (colour)}
						{#if offPiste ? colour === 'yellow' || colour === 'black' : colour !== 'p-yellow' && (!colour.startsWith('p-') || (allowP && !advice))}<option
								value={colour}>{say(label)}</option
							>{/if}
					{/each}
				</select>{/key}
		</div>
		{#if bouts.length}
			<div class="field bout-field">
				<label for="card-bout">{t('card_bout_optional')}</label>
				<select
					id="card-bout"
					name="at"
					bind:value={chosenAt}
					onchange={() => {
						if (!offPiste) offence = '';
					}}
				>
					<option value="">{t('card_bout_none')}</option>
					{#each relevantBouts as bout (bout.at)}
						<option value={bout.at}>{bout.label}</option>
					{/each}
				</select>
			</div>
		{/if}
		{#if chosenFencer && !stranger && offences.length}
			<div class="field bout-field">
				<label for="group">{t('offence_group')}</label>
				<!-- The other groups count within one of the fencer's own bouts. -->
				<select
					id="group"
					bind:value={offence}
					onchange={() => {
						if (!theirBouts.some((bout) => bout.at === chosenAt)) chosenAt = '';
					}}
					><option value="">–</option
					>{#each theirBouts.some((bout) => bout.boutId && bout.at === chosenAt) ? offences : [] as group (group)}<option
							value={group}>{title(group)}</option
						>{/each}<option value={OFF}>{title(OFF)}</option></select
				>
			</div>
		{/if}
		<button class="button">{t('note_this_card_06b121')}</button>
	</form>
</div>

<style>
	.ranked {
		margin-top: var(--space-4);
	}
	.discipline {
		max-width: var(--form);
		container-type: inline-size;
		padding-block: var(--space-2);
	}
	.carding {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 13rem);
		gap: var(--space-1);
		align-items: end;
		padding-top: var(--space-2);
	}
	.follow {
		display: flex;
		gap: var(--space-1);
		flex-wrap: wrap;
		align-items: end;
		padding-block: var(--space-1);
	}
	.follow label {
		display: grid;
		min-width: 0;
		gap: var(--space-1);
	}
	.carding button {
		justify-self: start;
		grid-column: 1/-1;
	}
	.carding .field {
		min-width: 0;
		margin: 0;
	}
	.card-log {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card-log li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: start;
		gap: var(--space-1);
		padding-block: 0.75rem;
		border-bottom: 1px solid var(--rule);
	}
	.card-log small {
		display: block;
		color: var(--ink-soft);
	}
	.card-log strong,
	.card-log small {
		overflow-wrap: anywhere;
	}
	@container (max-width: 36rem) {
		.carding {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
		.carding .bout-field {
			grid-column: 1 / -1;
		}
	}
	.fencer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}
	.error {
		padding: 0.75rem;
		margin-bottom: var(--space-1);
	}
</style>
