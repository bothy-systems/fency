// Canonical sporting confederations (FIE zones), constituent nations / linguistic bodies,
// super-regions (USA Regions 1-6), and GeoNames admin1 mappings to canonical jurisdiction IDs.

export type ZoneId = 'efc' | 'cpe' | 'fca' | 'cae' | 'ofc';

export type ZoneDefinition = {
	id: ZoneId;
	code: 'EFC' | 'CPE' | 'FCA' | 'CAE' | 'OFC';
	name: string;
	shortName: string;
	keywords?: readonly string[];
};

export const ZONES: readonly ZoneDefinition[] = [
	{
		id: 'efc',
		code: 'EFC',
		name: 'European Fencing Confederation',
		shortName: 'Europe',
		keywords: ['Europe', 'CEE']
	},
	{
		id: 'cpe',
		code: 'CPE',
		name: 'Pan-American Fencing Confederation',
		shortName: 'Pan-America',
		keywords: ['Americas', 'PanAm']
	},
	{
		id: 'fca',
		code: 'FCA',
		name: 'Fencing Confederation of Asia',
		shortName: 'Asia',
		keywords: ['Asia']
	},
	{
		id: 'cae',
		code: 'CAE',
		name: 'African Fencing Confederation',
		shortName: 'Africa',
		keywords: ['Africa']
	},
	{
		id: 'ofc',
		code: 'OFC',
		name: 'Oceania Fencing Confederation',
		shortName: 'Oceania',
		keywords: ['Oceania']
	}
];

/** Complete FIE continental confederation membership by IOC 3-letter federation code. */
export const ZONE_BY_IOC: Record<string, ZoneId> = {
	// Europe (EFC)
	ALB: 'efc',
	AND: 'efc',
	ARM: 'efc',
	AUT: 'efc',
	AZE: 'efc',
	BEL: 'efc',
	BIH: 'efc',
	BLR: 'efc',
	BUL: 'efc',
	CRO: 'efc',
	CYP: 'efc',
	CZE: 'efc',
	DEN: 'efc',
	ESP: 'efc',
	EST: 'efc',
	FIN: 'efc',
	FRA: 'efc',
	GBR: 'efc',
	GEO: 'efc',
	GER: 'efc',
	GRE: 'efc',
	HUN: 'efc',
	IRL: 'efc',
	ISL: 'efc',
	ISR: 'efc',
	ITA: 'efc',
	KOS: 'efc',
	LAT: 'efc',
	LIE: 'efc',
	LTU: 'efc',
	LUX: 'efc',
	MDA: 'efc',
	MKD: 'efc',
	MLT: 'efc',
	MNE: 'efc',
	MON: 'efc',
	NED: 'efc',
	NOR: 'efc',
	POL: 'efc',
	POR: 'efc',
	ROU: 'efc',
	RUS: 'efc',
	SLO: 'efc',
	SMR: 'efc',
	SRB: 'efc',
	SUI: 'efc',
	SVK: 'efc',
	SWE: 'efc',
	TUR: 'efc',
	UKR: 'efc',
	// Pan-America (CPE)
	ANT: 'cpe',
	ARG: 'cpe',
	ARU: 'cpe',
	BAH: 'cpe',
	BAR: 'cpe',
	BER: 'cpe',
	BIZ: 'cpe',
	BOL: 'cpe',
	BRA: 'cpe',
	CAN: 'cpe',
	CAY: 'cpe',
	CHI: 'cpe',
	COL: 'cpe',
	CRC: 'cpe',
	CUB: 'cpe',
	DMA: 'cpe',
	DOM: 'cpe',
	ECU: 'cpe',
	ESA: 'cpe',
	GRN: 'cpe',
	GUA: 'cpe',
	GUY: 'cpe',
	HAI: 'cpe',
	HON: 'cpe',
	ISV: 'cpe',
	IVB: 'cpe',
	JAM: 'cpe',
	LCA: 'cpe',
	MEX: 'cpe',
	NCA: 'cpe',
	PAN: 'cpe',
	PAR: 'cpe',
	PER: 'cpe',
	PUR: 'cpe',
	SKN: 'cpe',
	SUR: 'cpe',
	TTO: 'cpe',
	URU: 'cpe',
	USA: 'cpe',
	VEN: 'cpe',
	VIN: 'cpe',
	// Asia (FCA)
	AFG: 'fca',
	BAN: 'fca',
	BHU: 'fca',
	BRN: 'fca',
	BRU: 'fca',
	CAM: 'fca',
	CHN: 'fca',
	HKG: 'fca',
	INA: 'fca',
	IND: 'fca',
	IRI: 'fca',
	IRQ: 'fca',
	JOR: 'fca',
	JPN: 'fca',
	KAZ: 'fca',
	KGZ: 'fca',
	KOR: 'fca',
	KSA: 'fca',
	KUW: 'fca',
	LAO: 'fca',
	LBN: 'fca',
	MAC: 'fca',
	MAS: 'fca',
	MDV: 'fca',
	MGL: 'fca',
	MYA: 'fca',
	NEP: 'fca',
	OMA: 'fca',
	PAK: 'fca',
	PHI: 'fca',
	PLE: 'fca',
	PRK: 'fca',
	QAT: 'fca',
	SGP: 'fca',
	SRI: 'fca',
	SYR: 'fca',
	THA: 'fca',
	TJK: 'fca',
	TKM: 'fca',
	TLS: 'fca',
	TPE: 'fca',
	UAE: 'fca',
	UZB: 'fca',
	VIE: 'fca',
	YEM: 'fca',
	// Africa (CAE)
	ALG: 'cae',
	ANG: 'cae',
	BDI: 'cae',
	BEN: 'cae',
	BOT: 'cae',
	BUR: 'cae',
	CAF: 'cae',
	CGO: 'cae',
	CHA: 'cae',
	CIV: 'cae',
	CMR: 'cae',
	COD: 'cae',
	COM: 'cae',
	CPV: 'cae',
	DJI: 'cae',
	EGY: 'cae',
	ERI: 'cae',
	ETH: 'cae',
	GAB: 'cae',
	GAM: 'cae',
	GBS: 'cae',
	GEQ: 'cae',
	GHA: 'cae',
	GUI: 'cae',
	KEN: 'cae',
	LBA: 'cae',
	LBR: 'cae',
	LES: 'cae',
	MAD: 'cae',
	MAR: 'cae',
	MAW: 'cae',
	MLI: 'cae',
	MOZ: 'cae',
	MRI: 'cae',
	MTN: 'cae',
	NAM: 'cae',
	NGR: 'cae',
	NIG: 'cae',
	RSA: 'cae',
	RWA: 'cae',
	SDN: 'cae',
	SEN: 'cae',
	SEY: 'cae',
	SLE: 'cae',
	SOM: 'cae',
	SSD: 'cae',
	STP: 'cae',
	SWZ: 'cae',
	TAN: 'cae',
	TOG: 'cae',
	TUN: 'cae',
	UGA: 'cae',
	ZAM: 'cae',
	ZIM: 'cae',
	// Oceania (OFC)
	ASA: 'ofc',
	AUS: 'ofc',
	COK: 'ofc',
	FIJ: 'ofc',
	FSM: 'ofc',
	GUM: 'ofc',
	KIR: 'ofc',
	MHL: 'ofc',
	NRU: 'ofc',
	NZL: 'ofc',
	PLW: 'ofc',
	PNG: 'ofc',
	SAM: 'ofc',
	SOL: 'ofc',
	TGA: 'ofc',
	TUV: 'ofc',
	VAN: 'ofc'
};

export type ConstituentDefinition = {
	id: string;
	parentId: string;
	secondaryParents?: readonly string[];
	name: string;
	shortName?: string;
	commonwealth?: string;
	iso2?: string;
	flag?: string;
	geonamesAdmin1?: readonly string[];
	keywords?: readonly string[];
};

/** Constituent nations, Crown Dependencies, and sub-national linguistic federations. */
export const CONSTITUENTS: readonly ConstituentDefinition[] = [
	{
		id: 'gbr:eng',
		parentId: 'gbr',
		name: 'England',
		shortName: 'ENG',
		commonwealth: 'ENG',
		flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
		geonamesAdmin1: ['ENG'],
		keywords: ['ENG', 'England Fencing']
	},
	{
		id: 'gbr:sco',
		parentId: 'gbr',
		name: 'Scotland',
		shortName: 'SCO',
		commonwealth: 'SCO',
		flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
		geonamesAdmin1: ['SCT'],
		keywords: ['SCO', 'SCT', 'Scottish Fencing', 'Edinburgh', 'Glasgow', 'Aberdeen']
	},
	{
		id: 'gbr:wal',
		parentId: 'gbr',
		name: 'Wales',
		shortName: 'WAL',
		commonwealth: 'WAL',
		flag: '🏴󠁧󠁢󠁷󠁬󠁳󠁿',
		geonamesAdmin1: ['WLS'],
		keywords: ['WAL', 'WLS', 'Cymru', 'Welsh Fencing', 'Cardiff', 'Swansea']
	},
	{
		id: 'gbr:nir',
		parentId: 'gbr',
		secondaryParents: ['irl'],
		name: 'Northern Ireland',
		shortName: 'NIR',
		commonwealth: 'NIR',
		geonamesAdmin1: ['NIR'],
		keywords: ['NI', 'NIR', 'Belfast', 'Ulster', 'NI Fencing']
	},
	{
		id: 'gbr:jey',
		parentId: 'gbr',
		name: 'Jersey',
		shortName: 'JEY',
		commonwealth: 'JEY',
		iso2: 'JE',
		flag: '🇯🇪',
		keywords: ['JEY', 'Channel Islands']
	},
	{
		id: 'gbr:ggy',
		parentId: 'gbr',
		name: 'Guernsey',
		shortName: 'GGY',
		commonwealth: 'GGY',
		iso2: 'GG',
		flag: '🇬🇬',
		keywords: ['GGY', 'Channel Islands']
	},
	{
		id: 'gbr:iom',
		parentId: 'gbr',
		name: 'Isle of Man',
		shortName: 'IOM',
		commonwealth: 'IOM',
		iso2: 'IM',
		flag: '🇮🇲',
		keywords: ['IOM', 'Manx']
	},
	{
		id: 'bel:vsb',
		parentId: 'bel',
		name: 'Vlaanderen',
		shortName: 'VSB',
		geonamesAdmin1: ['VLG'],
		keywords: ['Flanders', 'VSB', 'Antwerpen', 'Gent', 'Leuven']
	},
	{
		id: 'bel:ffceb',
		parentId: 'bel',
		name: 'FFCEB',
		shortName: 'FFCEB',
		keywords: ['Francophone', 'Bruxelles', 'Wallonie']
	}
];

export type SuperRegionDefinition = {
	id: string;
	parentId: string;
	name: string;
	shortName: string;
	keywords?: readonly string[];
};

/** Intermediate super-regions (USA Fencing's 6 Regions grouping its 68 Divisions). */
export const SUPER_REGIONS: readonly SuperRegionDefinition[] = [
	{
		id: 'usa:r1',
		parentId: 'usa',
		name: 'Region 1',
		shortName: 'R1',
		keywords: ['Pacific Northwest']
	},
	{ id: 'usa:r2', parentId: 'usa', name: 'Region 2', shortName: 'R2', keywords: ['Midwest'] },
	{
		id: 'usa:r3',
		parentId: 'usa',
		name: 'Region 3',
		shortName: 'R3',
		keywords: ['Northeast', 'Mid-Atlantic']
	},
	{
		id: 'usa:r4',
		parentId: 'usa',
		name: 'Region 4',
		shortName: 'R4',
		keywords: ['West', 'Mountain']
	},
	{
		id: 'usa:r5',
		parentId: 'usa',
		name: 'Region 5',
		shortName: 'R5',
		keywords: ['South Central', 'Texas']
	},
	{ id: 'usa:r6', parentId: 'usa', name: 'Region 6', shortName: 'R6', keywords: ['Southeast'] }
];

/**
 * GeoNames admin1 code -> canonical jurisdiction ID per IOC country, enabling worldwide
 * automatic region resolution from `competitions.location.place.region`.
 */
export const GEONAMES_ADMIN1: Record<string, Record<string, string>> = {
	GBR: {
		ENG: 'gbr:eng',
		SCT: 'gbr:sco',
		WLS: 'gbr:wal',
		NIR: 'gbr:nir'
	},
	FRA: {
		'11': 'fra:ile-de-france',
		'84': 'fra:auvergne-rhone-alpes',
		'75': 'fra:nouvelle-aquitaine',
		'76': 'fra:occitanie',
		'32': 'fra:hauts-de-france',
		'44': 'fra:grand-est',
		'93': 'fra:provence-alpes-cote-d-azur',
		'52': 'fra:pays-de-la-loire',
		'53': 'fra:bretagne',
		'28': 'fra:normandie',
		'27': 'fra:bourgogne-franche-comte',
		'24': 'fra:centre-val-de-loire',
		'94': 'fra:corse'
	},
	GER: {
		'02': 'ger:bayern',
		'01': 'ger:baden-wurttemberg',
		'07': 'ger:nordrhein-westfalen',
		'05': 'ger:hessen',
		'06': 'ger:niedersachsen',
		'16': 'ger:berlin',
		'04': 'ger:hamburg',
		'13': 'ger:sachsen',
		'11': 'ger:brandenburg',
		'08': 'ger:rheinland-pfalz',
		'10': 'ger:schleswig-holstein',
		'15': 'ger:thuringen',
		'09': 'ger:saarland',
		'14': 'ger:sachsen-anhalt',
		'03': 'ger:bremen',
		'12': 'ger:mecklenburg-vorpommern'
	},
	ITA: {
		'09': 'ita:lombardia',
		'07': 'ita:lazio',
		'12': 'ita:piemonte',
		'20': 'ita:veneto',
		'16': 'ita:toscana',
		'05': 'ita:emilia-romagna',
		'04': 'ita:campania',
		'15': 'ita:sicilia',
		'13': 'ita:puglia',
		'08': 'ita:liguria',
		'06': 'ita:friuli-venezia-giulia',
		'10': 'ita:marche',
		'01': 'ita:abruzzo',
		'03': 'ita:calabria',
		'14': 'ita:sardegna',
		'18': 'ita:umbria',
		'17': 'ita:trentino-alto-adige',
		'02': 'ita:basilicata',
		'11': 'ita:molise',
		'19': 'ita:valle-d-aosta'
	},
	ESP: {
		'29': 'esp:madrid',
		'56': 'esp:cataluna',
		'51': 'esp:andalucia',
		'60': 'esp:comunidad-valenciana',
		'59': 'esp:pais-vasco',
		'55': 'esp:castilla-y-leon',
		'58': 'esp:galicia',
		'52': 'esp:aragon',
		'34': 'esp:asturias',
		'31': 'esp:murcia',
		'53': 'esp:canarias',
		'07': 'esp:islas-baleares',
		'32': 'esp:navarra',
		'39': 'esp:cantabria',
		'54': 'esp:castilla-la-mancha',
		'57': 'esp:extremadura',
		'27': 'esp:la-rioja'
	},
	CAN: {
		'08': 'can:ontario',
		'10': 'can:quebec',
		'02': 'can:british-columbia',
		'01': 'can:alberta',
		'03': 'can:manitoba',
		'11': 'can:saskatchewan',
		'07': 'can:nova-scotia',
		'04': 'can:new-brunswick',
		'05': 'can:newfoundland-and-labrador',
		'09': 'can:prince-edward-island'
	},
	AUS: {
		'02': 'aus:new-south-wales',
		'07': 'aus:victoria',
		'04': 'aus:queensland',
		'08': 'aus:western-australia',
		'05': 'aus:south-australia',
		'01': 'aus:australian-capital-territory',
		'06': 'aus:tasmania'
	},
	NED: {
		'07': 'ned:noord-holland',
		'11': 'ned:zuid-holland',
		'09': 'ned:utrecht',
		'06': 'ned:noord-brabant',
		'03': 'ned:gelderland',
		'15': 'ned:overijssel',
		'05': 'ned:limburg',
		'04': 'ned:groningen',
		'02': 'ned:friesland',
		'16': 'ned:flevoland',
		'01': 'ned:drenthe',
		'10': 'ned:zeeland'
	},
	POL: {
		'78': 'pol:mazowieckie',
		'83': 'pol:slaskie',
		'77': 'pol:malopolskie',
		'82': 'pol:pomorskie',
		'86': 'pol:wielkopolskie',
		'72': 'pol:dolnoslaskie',
		'74': 'pol:lodzkie',
		'87': 'pol:zachodniopomorskie',
		'73': 'pol:kujawsko-pomorskie',
		'75': 'pol:lubelskie',
		'80': 'pol:podkarpackie',
		'81': 'pol:podlaskie',
		'85': 'pol:warminsko-mazurskie',
		'79': 'pol:opolskie',
		'76': 'pol:lubuskie',
		'84': 'pol:swietokrzyskie'
	},
	BEL: {
		VLG: 'bel:vsb',
		BRU: 'bel:ffceb:bruxelles',
		WAL: 'bel:ffceb:wallonie'
	},
	AUT: {
		'09': 'aut:wien',
		'06': 'aut:steiermark',
		'04': 'aut:oberosterreich',
		'05': 'aut:salzburg',
		'07': 'aut:tirol',
		'03': 'aut:niederosterreich',
		'02': 'aut:karnten',
		'08': 'aut:vorarlberg',
		'01': 'aut:burgenland'
	},
	SUI: {
		GE: 'sui:geneve',
		VD: 'sui:vaud',
		ZH: 'sui:zurich',
		BE: 'sui:bern',
		BS: 'sui:basel',
		BL: 'sui:basel',
		TI: 'sui:ticino',
		NE: 'sui:neuchatel',
		FR: 'sui:fribourg',
		VS: 'sui:valais',
		LU: 'sui:luzern',
		SG: 'sui:st-gallen',
		AG: 'sui:aargau'
	},
	IRL: {
		L: 'irl:leinster',
		M: 'irl:munster',
		C: 'irl:connacht',
		U: 'irl:ulster'
	},
	USA: {
		// Single-division states (direct Division node under Regions 1-6)
		AK: 'usa:r1:alaska',
		OR: 'usa:r1:oregon',
		WA: 'usa:r1:western-washington',
		IA: 'usa:r2:iowa',
		IL: 'usa:r2:illinois',
		IN: 'usa:r2:indiana',
		KY: 'usa:r2:kentucky',
		MI: 'usa:r2:michigan',
		MN: 'usa:r2:minnesota',
		MO: 'usa:r2:gateway',
		WI: 'usa:r2:midwest',
		WV: 'usa:r2:west-virginia',
		CT: 'usa:r3:connecticut',
		DC: 'usa:r3:capitol',
		DE: 'usa:r3:delaware',
		MA: 'usa:r3:new-england',
		MD: 'usa:r3:maryland',
		ME: 'usa:r3:maine',
		NH: 'usa:r3:new-hampshire',
		NJ: 'usa:r3:new-jersey',
		RI: 'usa:r3:rhode-island',
		VA: 'usa:r3:virginia',
		VT: 'usa:r3:green-mountain',
		AZ: 'usa:r4:arizona',
		CO: 'usa:r4:colorado',
		HI: 'usa:r4:hawaii',
		ID: 'usa:r4:mountain-west',
		MT: 'usa:r4:mountain-west',
		NM: 'usa:r4:new-mexico',
		NV: 'usa:r4:nevada',
		UT: 'usa:r4:mountain-west',
		WY: 'usa:r4:mountain-west',
		AR: 'usa:r5:arkansas',
		KS: 'usa:r5:kansas',
		LA: 'usa:r5:louisiana',
		NE: 'usa:r5:nebraska',
		OK: 'usa:r5:oklahoma',
		AL: 'usa:r6:alabama',
		GA: 'usa:r6:georgia',
		MS: 'usa:r6:mississippi',
		NC: 'usa:r6:north-carolina',
		SC: 'usa:r6:south-carolina',
		TN: 'usa:r6:tennessee',
		// Multi-division / regional states mapped to their USA Fencing Super-Region
		ND: 'usa:r2',
		OH: 'usa:r2',
		SD: 'usa:r2',
		NY: 'usa:r3',
		PA: 'usa:r3',
		CA: 'usa:r4',
		TX: 'usa:r5',
		FL: 'usa:r6'
	}
};
