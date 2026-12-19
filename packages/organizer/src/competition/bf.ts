// British Fencing's records, asked from an event's page through fency.events' API (its event's
// bf/[number]), by `ask`, the event's own requests (Rankings.svelte).
import type { BfMember } from '@fency/rules/bf';
import type { Fencer } from '@fency/rules/competition';
import type { useI18n } from '../i18n/index.ts';

/** A request about the event to the API: its path after the event's own. */
export type Ask = (path: string) => Promise<Response>;

export const today = () => new Date().toISOString().slice(0, 10);

/**
 * BF's record of a membership number: null when BF has nobody by it (only ranked fencers are
 * known), and it throws when BF can't be asked.
 */
export async function askBf(ask: Ask, licence: string) {
	const number = licence.replace(/^GBR[ -]*/i, '');
	const response = await ask(`/bf/${number}`);
	if (!response.ok) throw new Error(`BF answered ${response.status}`);
	const { member }: { member: BfMember | null } = await response.json();
	return member;
}

/** Only UK competitions run automatic British Fencing membership checks. */
export const isBfCompetition = (country: string | null | undefined) =>
	country?.trim().toUpperCase() === 'GBR';

/** A fencer whose licence could be a British Fencing membership number. */
export const isBfLicence = (fencer: Pick<Fencer, 'licence' | 'nation'>) =>
	/^GBR[ -]*\d{1,9}$/i.test(fencer.licence) ||
	(/^\d{1,9}$/.test(fencer.licence) && (!fencer.nation || fencer.nation === 'GBR'));

const same = (a: string, b: string) =>
	a.trim().toLowerCase().replaceAll(/\s+/g, ' ') === b.trim().toLowerCase().replaceAll(/\s+/g, ' ');

export type BfFlag = {
	tone: 'ok' | 'warn' | 'bad' | 'muted';
	label: string;
	detail: string;
};

/** Inline British Fencing status flag for an entered fencer, or null while pending / offline. */
export function bfStatus(
	fencer: Pick<Fencer, 'given' | 'family' | 'club' | 'licence' | 'nation'>,
	record: BfMember | null | false | undefined,
	t: ReturnType<typeof useI18n>['t']
): BfFlag | null {
	if (!isBfLicence(fencer) || record === undefined || record === false) return null;
	if (record === null) {
		return {
			tone: 'muted',
			label: t('bf_flag_unranked'),
			detail: t('bf_flag_unranked_detail')
		};
	}
	const details: string[] = [];
	const expired = Boolean(record.expires && record.expires < today());
	if (expired && record.expires)
		details.push(t('bf_flag_expired_detail', { value1: record.expires }));
	if (!same(`${fencer.given} ${fencer.family}`, `${record.given} ${record.family}`))
		details.push(t('bf_flag_name_detail', { value1: `${record.given} ${record.family}` }));
	if (record.club && !same(fencer.club, record.club))
		details.push(t('bf_flag_club_detail', { value1: record.club }));
	if (expired) {
		return { tone: 'bad', label: t('bf_flag_expired'), detail: details.join(' · ') };
	}
	if (details.length) {
		return { tone: 'warn', label: t('bf_flag_check'), detail: details.join(' · ') };
	}
	return {
		tone: 'ok',
		label: t('bf_flag_verified'),
		detail: record.expires
			? t('bf_flag_verified_to', { value1: record.expires })
			: t('bf_flag_verified_detail')
	};
}

/** Looks up missing British Fencing licences with bounded concurrency (max 4 at once). */
export function fetchBfBatch(
	licences: string[],
	ask: Ask,
	onRecord: (licence: string, record: BfMember | null | false) => void
) {
	let index = 0;
	const next = (): void => {
		const licence = licences[index++];
		if (!licence) return;
		void askBf(ask, licence)
			.then(
				(member) => onRecord(licence, member),
				() => onRecord(licence, false)
			)
			.finally(next);
	};
	for (let n = 0; n < Math.min(4, licences.length); n++) next();
}
