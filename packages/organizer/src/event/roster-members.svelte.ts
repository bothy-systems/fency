import { untrack } from 'svelte';
import type { BfMember } from '@fency/rules/bf';
import type { Fencer } from '@fency/rules/competition';
import { fetchBfBatch, isBfLicence, type Ask } from './bf.ts';

export function rosterMembers(fencers: () => Fencer[], ask: Ask) {
	const bfRecords = $state<Record<string, BfMember | null | false | undefined>>({});
	$effect(() => {
		const missing = [
			...new Set(
				fencers()
					.filter(isBfLicence)
					.map((fencer) => fencer.licence)
			)
		].filter((licence) => !untrack(() => licence in bfRecords));
		if (!missing.length) return;
		for (const licence of missing) bfRecords[licence] = undefined;
		fetchBfBatch(missing, ask, (licence, record) => {
			bfRecords[licence] = record;
		});
	});
	return bfRecords;
}
