import { mergeClubOptions } from './autocomplete.ts';
import { useOrganizer } from './organizer.ts';
export function refereeClubs(
	country: () => string | null | undefined,
	clubs: () => (string | undefined)[]
) {
	const organizer = useOrganizer();
	let countryClubs = $state<string[]>([]);

	$effect(() => {
		const code = (country() ?? '').trim().toUpperCase();
		if (!code) {
			countryClubs = [];
			return;
		}
		countryClubs = [];
		let cancelled = false;
		void organizer.api.lookup
			.clubs(code)
			.then((suggestions) => {
				if (cancelled || suggestions === null) return;
				countryClubs = suggestions;
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	});
	return () => mergeClubOptions(clubs(), countryClubs);
}
