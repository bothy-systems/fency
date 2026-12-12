// Hungarian federation age groups, not literal translations of the names:
// https://hunfencing.hu/wp-content/uploads/2025/09/2025-26-szezon-2025.08.21.-en-elfogadott-korosztalyos-besorolas_NEW.pdf
const ages: Record<string, string> = {
	serdülő: 'Under 15',
	újonc: 'Under 14',
	kadet: 'Cadet',
	felnőtt: 'Senior'
};

/** Store known imported age groups in English; the display layer translates them. */
export function cleanCategory(value: string): string {
	const clean = value
		.normalize('NFC')
		.replace(/\s+/gu, ' ')
		.trim()
		.replace(/^\p{L}/u, (letter) => letter.toUpperCase());
	const age = clean.replace(/ Team$/i, '');
	return (ages[age.toLowerCase()] ?? age) + (age === clean ? '' : ' Team');
}
