import { PLACES } from '@fency/rules/competition';
import type { useI18n } from '../i18n/index.ts';
export function entryColumns(
	t: ReturnType<typeof useI18n>['t'],
	shown: number,
	isUsa: boolean,
	showRegion: boolean,
	showHomeNation: boolean,
	showRating: boolean
) {
	const placeLabels = [
		t('ranking_2ef9d5'),
		t('ranking_second'),
		t('ranking_third'),
		t('ranking_fourth'),
		t('ranking_fifth')
	];

	return [
		['family', t('ffe_family'), 60],
		['given', t('ffe_given'), 60],
		['club', t('club_72e81f'), 100],
		...(showRegion
			? ([['division', isUsa ? t('division_field') : t('region_field'), 80]] as const)
			: []),
		['nation', t('nation_114113'), 3],
		...(showHomeNation ? ([['homeNation', t('home_nation_field'), 3]] as const) : []),
		['licence', t('licence_field'), 40],
		...(showRating ? ([['rating', t('rating_field'), 8]] as const) : []),
		['dob', t('dob_field'), 20],
		...PLACES.slice(0, shown).map((place, i) => [place, placeLabels[i] ?? '', 6] as const)
	] as const;
}
