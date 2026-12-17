// Curated regional / divisional catalogues for 33 active fencing federations,
// with searchable local aliases, cities, abbreviations, and IANA timezones for
// multi-timezone nations (USA, CAN, AUS, BRA, MEX).

export type RegionEntry = {
	name: string;
	slug?: string;
	detail?: string;
	keywords?: readonly string[];
	zones?: readonly string[];
};

export const REGIONS_BY_NATION: Record<string, readonly RegionEntry[]> = {
	GBR: [
		{ name: 'London', detail: 'England', keywords: ['LON', 'Greater London'] },
		{
			name: 'South East',
			detail: 'England',
			keywords: ['SE', 'Surrey', 'Kent', 'Sussex']
		},
		{
			name: 'Southern',
			detail: 'England',
			keywords: ['SOU', 'Oxford', 'Oxfordshire', 'Hampshire', 'Berkshire', 'Buckinghamshire']
		},
		{
			name: 'Eastern',
			detail: 'England',
			keywords: [
				'EA',
				'East Anglia',
				'Cambridge',
				'Cambridgeshire',
				'Essex',
				'Norfolk',
				'Suffolk',
				'Hertfordshire'
			]
		},
		{
			name: 'South West',
			detail: 'England',
			keywords: [
				'SW',
				'Bristol',
				'Bath',
				'Devon',
				'Cornwall',
				'Somerset',
				'Dorset',
				'Gloucestershire'
			]
		},
		{
			name: 'West Midlands',
			detail: 'England',
			keywords: ['WM', 'Birmingham', 'Coventry', 'Warwickshire', 'Staffordshire']
		},
		{
			name: 'East Midlands',
			detail: 'England',
			keywords: ['EM', 'Nottingham', 'Leicester', 'Derby', 'Lincolnshire', 'Northamptonshire']
		},
		{
			name: 'Yorkshire',
			detail: 'England',
			keywords: ['YRK', 'Leeds', 'Sheffield', 'York', 'Humberside']
		},
		{
			name: 'North West',
			detail: 'England',
			keywords: ['NW', 'Manchester', 'Liverpool', 'Lancashire', 'Cheshire', 'Cumbria']
		},
		{
			name: 'North East',
			detail: 'England',
			keywords: ['NE', 'Newcastle', 'Durham', 'Northumberland', 'Teesside']
		},
		{
			name: 'Scotland',
			detail: 'Home Nation',
			keywords: ['SCO', 'Edinburgh', 'Glasgow', 'Aberdeen', 'Scottish Fencing']
		},
		{
			name: 'North and the Islands',
			slug: 'north',
			detail: 'Scotland',
			keywords: ['Highlands', 'Aberdeen', 'Inverness', 'Orkney', 'Shetland', 'Moray']
		},
		{
			name: 'Tayside, Fife and Stirling',
			slug: 'central',
			detail: 'Scotland',
			keywords: ['Central Scotland', 'Dundee', 'Stirling', 'Fife', 'Perth', 'St Andrews']
		},
		{
			name: 'Edinburgh and the Lothians',
			slug: 'edinburgh',
			detail: 'Scotland',
			keywords: ['Lothians', 'Midlothian', 'East Lothian', 'West Lothian', 'Borders']
		},
		{
			name: 'Glasgow and the West',
			slug: 'west',
			detail: 'Scotland',
			keywords: ['West Scotland', 'Strathclyde', 'Ayrshire', 'Lanarkshire', 'Renfrewshire']
		},
		{
			name: 'Wales',
			detail: 'Home Nation',
			keywords: ['WAL', 'Cymru', 'Cardiff', 'Swansea', 'Welsh Fencing']
		},
		{
			name: 'North Wales',
			slug: 'north',
			detail: 'Wales',
			keywords: ['Y Gogledd', 'Bangor', 'Wrexham', 'Abergele', 'Mold', 'Deeside']
		},
		{
			name: 'Mid and West Wales',
			slug: 'mid',
			detail: 'Wales',
			keywords: [
				'Y Canolbarth a’r Gorllewin',
				'Aberystwyth',
				'Carmarthen',
				'Pembrokeshire',
				'Powys'
			]
		},
		{
			name: 'Swansea and Bridgend',
			slug: 'west',
			detail: 'Wales',
			keywords: ['Abertawe a Phen-y-bont', 'Swansea', 'Bridgend', 'Neath', 'Port Talbot']
		},
		{
			name: 'Cardiff and the South East',
			slug: 'south',
			detail: 'Wales',
			keywords: ['Caerdydd a’r De-ddwyrain', 'South Wales', 'Cardiff', 'Newport', 'Monmouth']
		},
		{
			name: 'Northern Ireland',
			detail: 'Home Nation',
			keywords: ['NI', 'NIR', 'Belfast', 'Ulster']
		},
		{ name: 'Channel Islands', detail: 'British Fencing', keywords: ['Jersey', 'Guernsey'] },
		{ name: 'Isle of Man', detail: 'British Fencing', keywords: ['IOM'] }
	],
	USA: [
		// East Coast (America/New_York, America/Detroit, America/Indiana)
		{
			name: 'Metropolitan NYC',
			detail: 'Region 3',
			keywords: ['Metro NYC', 'New York', 'NYC', 'Manhattan', 'Brooklyn'],
			zones: ['America/New_York']
		},
		{
			name: 'New Jersey',
			detail: 'Region 3',
			keywords: ['NJ'],
			zones: ['America/New_York']
		},
		{
			name: 'New England',
			detail: 'Region 3',
			keywords: ['NE', 'Boston', 'Massachusetts', 'MA'],
			zones: ['America/New_York']
		},
		{
			name: 'Capitol',
			detail: 'Region 3',
			keywords: ['DC', 'Washington DC', 'Northern Virginia', 'MD'],
			zones: ['America/New_York']
		},
		{
			name: 'Philadelphia',
			detail: 'Region 3',
			keywords: ['PA', 'Philly'],
			zones: ['America/New_York']
		},
		{
			name: 'Connecticut',
			detail: 'Region 3',
			keywords: ['CT'],
			zones: ['America/New_York']
		},
		{
			name: 'Long Island',
			detail: 'Region 3',
			keywords: ['LI', 'NY'],
			zones: ['America/New_York']
		},
		{
			name: 'Westchester-Rockland',
			detail: 'Region 3',
			keywords: ['NY', 'Westchester'],
			zones: ['America/New_York']
		},
		{
			name: 'Hudson-Berkshire',
			detail: 'Region 3',
			keywords: ['NY', 'Albany'],
			zones: ['America/New_York']
		},
		{
			name: 'Maryland',
			detail: 'Region 3',
			keywords: ['MD', 'Baltimore'],
			zones: ['America/New_York']
		},
		{
			name: 'Virginia',
			detail: 'Region 3',
			keywords: ['VA', 'Richmond'],
			zones: ['America/New_York']
		},
		{
			name: 'Georgia',
			detail: 'Region 6',
			keywords: ['GA', 'Atlanta'],
			zones: ['America/New_York']
		},
		{
			name: 'North Carolina',
			detail: 'Region 6',
			keywords: ['NC', 'Charlotte', 'Raleigh', 'Durham'],
			zones: ['America/New_York']
		},
		{
			name: 'Gold Coast',
			detail: 'Region 6',
			keywords: ['FL', 'Miami', 'Fort Lauderdale'],
			zones: ['America/New_York']
		},
		{
			name: 'South Florida',
			detail: 'Region 6',
			keywords: ['FL', 'Tampa', 'Sarasota'],
			zones: ['America/New_York']
		},
		{
			name: 'Central Florida',
			detail: 'Region 6',
			keywords: ['FL', 'Orlando'],
			zones: ['America/New_York']
		},
		{
			name: 'North Florida',
			detail: 'Region 6',
			keywords: ['FL', 'Jacksonville'],
			zones: ['America/New_York']
		},
		{
			name: 'South Carolina',
			detail: 'Region 6',
			keywords: ['SC'],
			zones: ['America/New_York']
		},
		{
			name: 'Western Pennsylvania',
			detail: 'Region 2',
			keywords: ['PA', 'Pittsburgh'],
			zones: ['America/New_York']
		},
		{
			name: 'Western New York',
			detail: 'Region 3',
			keywords: ['NY', 'Buffalo', 'Rochester'],
			zones: ['America/New_York']
		},
		{
			name: 'Central Pennsylvania',
			detail: 'Region 3',
			keywords: ['PA'],
			zones: ['America/New_York']
		},
		{
			name: 'Harrisburg',
			detail: 'Region 3',
			keywords: ['PA'],
			zones: ['America/New_York']
		},
		{
			name: 'Northeast Pennsylvania',
			detail: 'Region 3',
			keywords: ['PA'],
			zones: ['America/New_York']
		},
		{
			name: 'Delaware',
			detail: 'Region 3',
			keywords: ['DE'],
			zones: ['America/New_York']
		},
		{
			name: 'Green Mountain',
			detail: 'Region 3',
			keywords: ['VT', 'Vermont'],
			zones: ['America/New_York']
		},
		{
			name: 'Maine',
			detail: 'Region 3',
			keywords: ['ME'],
			zones: ['America/New_York']
		},
		{
			name: 'New Hampshire',
			detail: 'Region 3',
			keywords: ['NH'],
			zones: ['America/New_York']
		},
		{
			name: 'Rhode Island',
			detail: 'Region 3',
			keywords: ['RI'],
			zones: ['America/New_York']
		},
		{
			name: 'Michigan',
			detail: 'Region 2',
			keywords: ['MI', 'Detroit', 'Ann Arbor'],
			zones: ['America/Detroit', 'America/New_York']
		},
		{
			name: 'Indiana',
			detail: 'Region 2',
			keywords: ['IN', 'Indianapolis'],
			zones: ['America/Indiana/Indianapolis', 'America/New_York']
		},
		{
			name: 'Columbus',
			detail: 'Region 2',
			keywords: ['OH', 'Ohio'],
			zones: ['America/New_York']
		},
		{
			name: 'North Coast',
			detail: 'Region 2',
			keywords: ['OH', 'Cleveland'],
			zones: ['America/New_York']
		},
		{
			name: 'Southwest Ohio',
			detail: 'Region 2',
			keywords: ['OH', 'Cincinnati'],
			zones: ['America/New_York']
		},
		{
			name: 'Kentucky',
			detail: 'Region 2',
			keywords: ['KY', 'Louisville'],
			zones: ['America/New_York']
		},
		{
			name: 'West Virginia',
			detail: 'Region 2',
			keywords: ['WV'],
			zones: ['America/New_York']
		},
		// West Coast (America/Los_Angeles)
		{
			name: 'Northern California',
			detail: 'Region 4',
			keywords: ['NorCal', 'CA', 'Bay Area', 'San Francisco', 'San Jose', 'Silicon Valley'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Southern California',
			detail: 'Region 4',
			keywords: ['SoCal', 'CA', 'Los Angeles', 'LA'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Orange Coast',
			detail: 'Region 4',
			keywords: ['OC', 'CA', 'Orange County', 'Irvine'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'San Diego',
			detail: 'Region 4',
			keywords: ['SD', 'CA'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Central California',
			detail: 'Region 4',
			keywords: ['CA', 'Sacramento', 'Fresno'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Pacific Coast',
			detail: 'Region 4',
			keywords: ['CA', 'Santa Barbara', 'Ventura'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Inland Empire',
			detail: 'Region 4',
			keywords: ['CA', 'Riverside'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Mt. Diablo',
			detail: 'Region 4',
			keywords: ['CA', 'East Bay'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Western Washington',
			detail: 'Region 1',
			keywords: ['WA', 'Seattle', 'Bellevue'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Oregon',
			detail: 'Region 1',
			keywords: ['OR', 'Portland'],
			zones: ['America/Los_Angeles']
		},
		{
			name: 'Nevada',
			detail: 'Region 4',
			keywords: ['NV', 'Las Vegas', 'Reno'],
			zones: ['America/Los_Angeles']
		},
		// Central (America/Chicago)
		{
			name: 'Illinois',
			detail: 'Region 2',
			keywords: ['IL', 'Chicago'],
			zones: ['America/Chicago']
		},
		{
			name: 'Midwest',
			detail: 'Region 2',
			keywords: ['WI', 'Illinois', 'Milwaukee'],
			zones: ['America/Chicago']
		},
		{
			name: 'North Texas',
			detail: 'Region 5',
			keywords: ['TX', 'Dallas', 'Fort Worth', 'DFW'],
			zones: ['America/Chicago']
		},
		{
			name: 'Gulf Coast',
			detail: 'Region 5',
			keywords: ['TX', 'Houston'],
			zones: ['America/Chicago']
		},
		{
			name: 'South Texas',
			detail: 'Region 5',
			keywords: ['TX', 'Austin', 'San Antonio'],
			zones: ['America/Chicago']
		},
		{
			name: 'Minnesota',
			detail: 'Region 2',
			keywords: ['MN', 'Minneapolis', 'St. Paul'],
			zones: ['America/Chicago']
		},
		{
			name: 'Gateway',
			detail: 'Region 2',
			keywords: ['MO', 'St. Louis'],
			zones: ['America/Chicago']
		},
		{
			name: 'Tennessee',
			detail: 'Region 6',
			keywords: ['TN', 'Nashville', 'Memphis'],
			zones: ['America/Chicago', 'America/New_York']
		},
		{
			name: 'Alabama',
			detail: 'Region 6',
			keywords: ['AL', 'Birmingham'],
			zones: ['America/Chicago']
		},
		{
			name: 'Louisiana',
			detail: 'Region 5',
			keywords: ['LA', 'New Orleans'],
			zones: ['America/Chicago']
		},
		{
			name: 'Oklahoma',
			detail: 'Region 5',
			keywords: ['OK'],
			zones: ['America/Chicago']
		},
		{
			name: 'Kansas',
			detail: 'Region 5',
			keywords: ['KS', 'Kansas City'],
			zones: ['America/Chicago']
		},
		{
			name: 'Iowa',
			detail: 'Region 2',
			keywords: ['IA'],
			zones: ['America/Chicago']
		},
		{
			name: 'Nebraska',
			detail: 'Region 5',
			keywords: ['NE', 'Omaha'],
			zones: ['America/Chicago']
		},
		{
			name: 'Arkansas',
			detail: 'Region 5',
			keywords: ['AR'],
			zones: ['America/Chicago']
		},
		{
			name: 'Mississippi',
			detail: 'Region 6',
			keywords: ['MS'],
			zones: ['America/Chicago']
		},
		// Mountain (America/Denver, America/Phoenix)
		{
			name: 'Colorado',
			detail: 'Region 4',
			keywords: ['CO', 'Denver', 'Boulder'],
			zones: ['America/Denver']
		},
		{
			name: 'Mountain West',
			detail: 'Region 4',
			keywords: ['UT', 'ID', 'MT', 'WY', 'Salt Lake City'],
			zones: ['America/Denver']
		},
		{
			name: 'Arizona',
			detail: 'Region 4',
			keywords: ['AZ', 'Phoenix', 'Tucson'],
			zones: ['America/Phoenix', 'America/Denver']
		},
		{
			name: 'New Mexico',
			detail: 'Region 4',
			keywords: ['NM', 'Albuquerque'],
			zones: ['America/Denver']
		},
		{
			name: 'Border Texas',
			detail: 'Region 5',
			keywords: ['TX', 'El Paso'],
			zones: ['America/Denver', 'America/Chicago']
		},
		// Pacific & Alaska
		{
			name: 'Hawaii',
			detail: 'Region 4',
			keywords: ['HI', 'Honolulu'],
			zones: ['Pacific/Honolulu']
		},
		{
			name: 'Alaska',
			detail: 'Region 1',
			keywords: ['AK', 'Anchorage'],
			zones: ['America/Anchorage']
		}
	],
	FRA: [
		{ name: 'Île-de-France', detail: 'FFE', keywords: ['IDF', 'Paris'] },
		{ name: 'Auvergne-Rhône-Alpes', detail: 'FFE', keywords: ['ARA', 'Lyon', 'Grenoble'] },
		{ name: 'Nouvelle-Aquitaine', detail: 'FFE', keywords: ['Bordeaux'] },
		{ name: 'Occitanie', detail: 'FFE', keywords: ['Toulouse', 'Montpellier'] },
		{ name: 'Hauts-de-France', detail: 'FFE', keywords: ['Lille'] },
		{ name: 'Grand Est', detail: 'FFE', keywords: ['Strasbourg', 'Nancy', 'Reims'] },
		{ name: "Provence-Alpes-Côte d'Azur", detail: 'FFE', keywords: ['PACA', 'Marseille', 'Nice'] },
		{ name: 'Pays de la Loire', detail: 'FFE', keywords: ['Nantes'] },
		{ name: 'Bretagne', detail: 'FFE', keywords: ['Rennes', 'Brest'] },
		{ name: 'Normandie', detail: 'FFE', keywords: ['Rouen', 'Caen'] },
		{ name: 'Bourgogne-Franche-Comté', detail: 'FFE', keywords: ['Dijon', 'Besançon'] },
		{ name: 'Centre-Val de Loire', detail: 'FFE', keywords: ['Orléans', 'Tours'] },
		{ name: 'Corse', detail: 'FFE', keywords: ['Ajaccio'] },
		{
			name: 'Outre-Mer',
			detail: 'FFE',
			keywords: ['DOM-TOM', 'Guadeloupe', 'Martinique', 'Réunion']
		}
	],
	GER: [
		{ name: 'Bayern', detail: 'DFB', keywords: ['BY', 'München', 'Munich', 'Nürnberg'] },
		{
			name: 'Baden-Württemberg',
			detail: 'DFB',
			keywords: ['BW', 'Stuttgart', 'Tauberbischofsheim', 'Heidenheim']
		},
		{
			name: 'Nordrhein-Westfalen',
			detail: 'DFB',
			keywords: ['NRW', 'Köln', 'Bonn', 'Düsseldorf', 'Dormagen']
		},
		{ name: 'Hessen', detail: 'DFB', keywords: ['HE', 'Frankfurt', 'Offenbach'] },
		{ name: 'Niedersachsen', detail: 'DFB', keywords: ['NI', 'Hannover'] },
		{ name: 'Berlin', detail: 'DFB', keywords: ['BE'] },
		{ name: 'Hamburg', detail: 'DFB', keywords: ['HH'] },
		{ name: 'Sachsen', detail: 'DFB', keywords: ['SN', 'Leipzig', 'Dresden'] },
		{ name: 'Brandenburg', detail: 'DFB', keywords: ['BB', 'Potsdam'] },
		{ name: 'Rheinland-Pfalz', detail: 'DFB', keywords: ['RP', 'Mainz', 'Koblenz'] },
		{ name: 'Schleswig-Holstein', detail: 'DFB', keywords: ['SH', 'Kiel'] },
		{ name: 'Thüringen', detail: 'DFB', keywords: ['TH', 'Erfurt', 'Jena'] },
		{ name: 'Saarland', detail: 'DFB', keywords: ['SL', 'Saarbrücken'] },
		{ name: 'Sachsen-Anhalt', detail: 'DFB', keywords: ['ST', 'Halle', 'Magdeburg'] },
		{ name: 'Bremen', detail: 'DFB', keywords: ['HB'] },
		{ name: 'Mecklenburg-Vorpommern', detail: 'DFB', keywords: ['MV', 'Rostock'] }
	],
	ITA: [
		{ name: 'Lombardia', detail: 'FIS', keywords: ['Milano', 'Milan', 'Brescia', 'Bergamo'] },
		{ name: 'Lazio', detail: 'FIS', keywords: ['Roma', 'Rome', 'Frascati'] },
		{ name: 'Piemonte', detail: 'FIS', keywords: ['Torino', 'Turin'] },
		{ name: 'Veneto', detail: 'FIS', keywords: ['Venezia', 'Padova', 'Verona', 'Mestre'] },
		{
			name: 'Toscana',
			detail: 'FIS',
			keywords: ['Firenze', 'Florence', 'Pisa', 'Livorno', 'Siena']
		},
		{ name: 'Emilia-Romagna', detail: 'FIS', keywords: ['Bologna', 'Modena', 'Parma'] },
		{ name: 'Campania', detail: 'FIS', keywords: ['Napoli', 'Naples', 'Salerno'] },
		{ name: 'Sicilia', detail: 'FIS', keywords: ['Catania', 'Palermo', 'Siracusa'] },
		{ name: 'Puglia', detail: 'FIS', keywords: ['Bari', 'Foggia'] },
		{ name: 'Liguria', detail: 'FIS', keywords: ['Genova', 'Genoa'] },
		{ name: 'Friuli-Venezia Giulia', detail: 'FIS', keywords: ['Trieste', 'Udine'] },
		{ name: 'Marche', detail: 'FIS', keywords: ['Jesi', 'Ancona'] },
		{ name: 'Abruzzo', detail: 'FIS' },
		{ name: 'Calabria', detail: 'FIS' },
		{ name: 'Sardegna', detail: 'FIS', keywords: ['Cagliari'] },
		{ name: 'Umbria', detail: 'FIS', keywords: ['Perugia', 'Terni'] },
		{ name: 'Trentino-Alto Adige', detail: 'FIS', keywords: ['Bolzano', 'Trento'] },
		{ name: 'Basilicata', detail: 'FIS' },
		{ name: 'Molise', detail: 'FIS' },
		{ name: "Valle d'Aosta", detail: 'FIS' }
	],
	ESP: [
		{ name: 'Madrid', detail: 'RFEE', keywords: ['MAD', 'Comunidad de Madrid'] },
		{ name: 'Cataluña', detail: 'RFEE', keywords: ['CAT', 'Barcelona', 'Catalunya'] },
		{ name: 'Andalucía', detail: 'RFEE', keywords: ['AND', 'Sevilla', 'Málaga'] },
		{
			name: 'Comunidad Valenciana',
			detail: 'RFEE',
			keywords: ['VAL', 'Valencia', 'Alicante', 'Comunitat Valenciana']
		},
		{ name: 'País Vasco', detail: 'RFEE', keywords: ['Euskadi', 'Bilbao', 'San Sebastián'] },
		{ name: 'Castilla y León', detail: 'RFEE', keywords: ['Valladolid', 'Burgos'] },
		{ name: 'Galicia', detail: 'RFEE', keywords: ['Vigo', 'A Coruña'] },
		{ name: 'Aragón', detail: 'RFEE', keywords: ['Zaragoza'] },
		{ name: 'Asturias', detail: 'RFEE', keywords: ['Oviedo', 'Gijón'] },
		{ name: 'Murcia', detail: 'RFEE' },
		{ name: 'Canarias', detail: 'RFEE' },
		{ name: 'Islas Baleares', detail: 'RFEE', keywords: ['Mallorca'] },
		{ name: 'Navarra', detail: 'RFEE', keywords: ['Pamplona'] },
		{ name: 'Cantabria', detail: 'RFEE', keywords: ['Santander'] },
		{ name: 'Castilla-La Mancha', detail: 'RFEE' },
		{ name: 'Extremadura', detail: 'RFEE' },
		{ name: 'La Rioja', detail: 'RFEE' }
	],
	CAN: [
		{
			name: 'Ontario',
			detail: 'CFF',
			keywords: ['ON', 'Toronto', 'Ottawa'],
			zones: ['America/Toronto']
		},
		{
			name: 'Québec',
			detail: 'CFF',
			keywords: ['QC', 'Quebec', 'Montréal', 'Montreal'],
			zones: ['America/Montreal', 'America/Toronto']
		},
		{
			name: 'British Columbia',
			detail: 'CFF',
			keywords: ['BC', 'Vancouver', 'Victoria'],
			zones: ['America/Vancouver']
		},
		{
			name: 'Alberta',
			detail: 'CFF',
			keywords: ['AB', 'Calgary', 'Edmonton'],
			zones: ['America/Edmonton']
		},
		{ name: 'Manitoba', detail: 'CFF', keywords: ['MB', 'Winnipeg'], zones: ['America/Winnipeg'] },
		{
			name: 'Saskatchewan',
			detail: 'CFF',
			keywords: ['SK', 'Saskatoon', 'Regina'],
			zones: ['America/Winnipeg', 'America/Edmonton']
		},
		{ name: 'Nova Scotia', detail: 'CFF', keywords: ['NS', 'Halifax'], zones: ['America/Halifax'] },
		{ name: 'New Brunswick', detail: 'CFF', keywords: ['NB'], zones: ['America/Halifax'] },
		{
			name: 'Newfoundland and Labrador',
			detail: 'CFF',
			keywords: ['NL'],
			zones: ['America/St_Johns']
		},
		{
			name: 'Prince Edward Island',
			detail: 'CFF',
			keywords: ['PE', 'PEI'],
			zones: ['America/Halifax']
		}
	],
	AUS: [
		{
			name: 'New South Wales',
			detail: 'AFF',
			keywords: ['NSW', 'Sydney'],
			zones: ['Australia/Sydney']
		},
		{
			name: 'Victoria',
			detail: 'AFF',
			keywords: ['VIC', 'Melbourne'],
			zones: ['Australia/Melbourne']
		},
		{
			name: 'Queensland',
			detail: 'AFF',
			keywords: ['QLD', 'Brisbane'],
			zones: ['Australia/Brisbane']
		},
		{
			name: 'Western Australia',
			detail: 'AFF',
			keywords: ['WA', 'Perth'],
			zones: ['Australia/Perth']
		},
		{
			name: 'South Australia',
			detail: 'AFF',
			keywords: ['SA', 'Adelaide'],
			zones: ['Australia/Adelaide']
		},
		{
			name: 'Australian Capital Territory',
			detail: 'AFF',
			keywords: ['ACT', 'Canberra'],
			zones: ['Australia/Sydney']
		},
		{
			name: 'Tasmania',
			detail: 'AFF',
			keywords: ['TAS', 'Hobart'],
			zones: ['Australia/Melbourne', 'Australia/Hobart']
		}
	],
	NED: [
		{ name: 'Noord-Holland', detail: 'KNAS', keywords: ['Amsterdam', 'Haarlem'] },
		{
			name: 'Zuid-Holland',
			detail: 'KNAS',
			keywords: ['Rotterdam', 'Den Haag', 'Leiden', 'Delft']
		},
		{ name: 'Utrecht', detail: 'KNAS' },
		{ name: 'Noord-Brabant', detail: 'KNAS', keywords: ['Eindhoven', 'Tilburg', 'Breda'] },
		{ name: 'Gelderland', detail: 'KNAS', keywords: ['Arnhem', 'Nijmegen'] },
		{ name: 'Overijssel', detail: 'KNAS', keywords: ['Enschede', 'Zwolle'] },
		{ name: 'Limburg', detail: 'KNAS', keywords: ['Maastricht'] },
		{ name: 'Groningen', detail: 'KNAS' },
		{ name: 'Friesland', detail: 'KNAS' },
		{ name: 'Flevoland', detail: 'KNAS', keywords: ['Almere'] },
		{ name: 'Drenthe', detail: 'KNAS' },
		{ name: 'Zeeland', detail: 'KNAS' }
	],
	POL: [
		{ name: 'Mazowieckie', detail: 'PZS', keywords: ['Warszawa', 'Warsaw'] },
		{ name: 'Śląskie', detail: 'PZS', keywords: ['Katowice', 'Gliwice'] },
		{ name: 'Małopolskie', detail: 'PZS', keywords: ['Kraków', 'Krakow'] },
		{ name: 'Pomorskie', detail: 'PZS', keywords: ['Gdańsk', 'Gdansk'] },
		{ name: 'Wielkopolskie', detail: 'PZS', keywords: ['Poznań', 'Poznan', 'Konin'] },
		{ name: 'Dolnośląskie', detail: 'PZS', keywords: ['Wrocław', 'Wroclaw'] },
		{ name: 'Łódzkie', detail: 'PZS', keywords: ['Łódź', 'Lodz'] },
		{ name: 'Zachodniopomorskie', detail: 'PZS', keywords: ['Szczecin'] },
		{ name: 'Kujawsko-Pomorskie', detail: 'PZS', keywords: ['Toruń', 'Bydgoszcz'] },
		{ name: 'Lubelskie', detail: 'PZS', keywords: ['Lublin'] },
		{ name: 'Podkarpackie', detail: 'PZS', keywords: ['Rzeszów', 'Mielec'] },
		{ name: 'Podlaskie', detail: 'PZS', keywords: ['Białystok'] },
		{ name: 'Warmińsko-Mazurskie', detail: 'PZS', keywords: ['Olsztyn'] },
		{ name: 'Opolskie', detail: 'PZS', keywords: ['Opole'] },
		{ name: 'Lubuskie', detail: 'PZS' },
		{ name: 'Świętokrzyskie', detail: 'PZS', keywords: ['Kielce'] }
	],
	HUN: [
		{ name: 'Budapest', detail: 'MVSZ', keywords: ['BP'] },
		{ name: 'Pest', detail: 'MVSZ' },
		{ name: 'Hajdú-Bihar', detail: 'MVSZ', keywords: ['Debrecen'] },
		{ name: 'Győr-Moson-Sopron', detail: 'MVSZ', keywords: ['Győr'] },
		{ name: 'Csongrád-Csanád', detail: 'MVSZ', keywords: ['Szeged'] },
		{ name: 'Baranya', detail: 'MVSZ', keywords: ['Pécs'] },
		{ name: 'Borsod-Abaúj-Zemplén', detail: 'MVSZ', keywords: ['Miskolc'] },
		{ name: 'Fejér', detail: 'MVSZ', keywords: ['Székesfehérvár'] },
		{ name: 'Komárom-Esztergom', detail: 'MVSZ', keywords: ['Tata', 'Tatabánya'] },
		{ name: 'Veszprém', detail: 'MVSZ' },
		{ name: 'Vas', detail: 'MVSZ', keywords: ['Szombathely'] },
		{ name: 'Bács-Kiskun', detail: 'MVSZ', keywords: ['Kecskemét'] },
		{ name: 'Békés', detail: 'MVSZ' },
		{ name: 'Heves', detail: 'MVSZ' },
		{ name: 'Nógrád', detail: 'MVSZ' },
		{ name: 'Somogy', detail: 'MVSZ' },
		{ name: 'Szabolcs-Szatmár-Bereg', detail: 'MVSZ' },
		{ name: 'Jász-Nagykun-Szolnok', detail: 'MVSZ' },
		{ name: 'Tolna', detail: 'MVSZ' },
		{ name: 'Zala', detail: 'MVSZ' }
	],
	JPN: [
		{ name: 'Tokyo', detail: 'FJE', keywords: ['東京都', '東京'] },
		{ name: 'Kanagawa', detail: 'FJE', keywords: ['神奈川県', '横浜'] },
		{ name: 'Osaka', detail: 'FJE', keywords: ['大阪府', '大阪'] },
		{ name: 'Kyoto', detail: 'FJE', keywords: ['京都府', '京都'] },
		{ name: 'Aichi', detail: 'FJE', keywords: ['愛知県', '名古屋'] },
		{ name: 'Saitama', detail: 'FJE', keywords: ['埼玉県'] },
		{ name: 'Chiba', detail: 'FJE', keywords: ['千葉県'] },
		{ name: 'Hyogo', detail: 'FJE', keywords: ['兵庫県', '神戸'] },
		{ name: 'Fukuoka', detail: 'FJE', keywords: ['福岡県'] },
		{ name: 'Hokkaido', detail: 'FJE', keywords: ['北海道', '札幌'] },
		{ name: 'Miyagi', detail: 'FJE', keywords: ['宮城県', '仙台'] },
		{ name: 'Wakayama', detail: 'FJE', keywords: ['和歌山県'] },
		{ name: 'Gifu', detail: 'FJE', keywords: ['岐阜県'] },
		{ name: 'Oita', detail: 'FJE', keywords: ['大分県'] },
		{ name: 'Kagawa', detail: 'FJE', keywords: ['香川県'] }
	],
	IRL: [
		{ name: 'Leinster', detail: 'Fencing Ireland', keywords: ['Dublin', 'Kildare', 'Wicklow'] },
		{ name: 'Munster', detail: 'Fencing Ireland', keywords: ['Cork', 'Limerick', 'Kerry'] },
		{ name: 'Connacht', detail: 'Fencing Ireland', keywords: ['Galway', 'Sligo'] },
		{ name: 'Ulster', detail: 'Fencing Ireland', keywords: ['Belfast', 'Donegal', 'Derry'] }
	],
	NZL: [
		{ name: 'Auckland', detail: 'FeNZ', keywords: ['AKL', 'North Island'] },
		{ name: 'Wellington', detail: 'FeNZ', keywords: ['WLG', 'Central'] },
		{ name: 'Canterbury', detail: 'FeNZ', keywords: ['Christchurch', 'Mid South'] },
		{ name: 'Otago', detail: 'FeNZ', keywords: ['Dunedin', 'South'] },
		{ name: 'Waikato', detail: 'FeNZ', keywords: ['Hamilton'] },
		{ name: 'Bay of Plenty', detail: 'FeNZ', keywords: ['Tauranga'] }
	],
	BEL: [
		{
			name: 'Vlaanderen',
			detail: 'VSB',
			keywords: ['Flanders', 'Antwerpen', 'Antwerp', 'Gent', 'Ghent', 'Leuven', 'Brugge']
		},
		{ name: 'Bruxelles', detail: 'FFCEB', keywords: ['Brussels', 'Brussel'] },
		{
			name: 'Wallonie',
			detail: 'FFCEB',
			keywords: ['Wallonia', 'Liège', 'Namur', 'Charleroi', 'Mons']
		}
	],
	SUI: [
		{ name: 'Genève', detail: 'Swiss Fencing', keywords: ['GE', 'Geneva'] },
		{ name: 'Vaud', detail: 'Swiss Fencing', keywords: ['VD', 'Lausanne'] },
		{ name: 'Zürich', detail: 'Swiss Fencing', keywords: ['ZH', 'Zurich'] },
		{ name: 'Bern', detail: 'Swiss Fencing', keywords: ['BE', 'Berne', 'Biel'] },
		{ name: 'Basel', detail: 'Swiss Fencing', keywords: ['BS', 'BL', 'Bâle'] },
		{ name: 'Ticino', detail: 'Swiss Fencing', keywords: ['TI', 'Lugano'] },
		{ name: 'Neuchâtel', detail: 'Swiss Fencing', keywords: ['NE'] },
		{ name: 'Fribourg', detail: 'Swiss Fencing', keywords: ['FR'] },
		{ name: 'Valais', detail: 'Swiss Fencing', keywords: ['VS', 'Sion'] },
		{ name: 'Luzern', detail: 'Swiss Fencing', keywords: ['LU', 'Lucerne'] },
		{ name: 'St. Gallen', detail: 'Swiss Fencing', keywords: ['SG'] },
		{ name: 'Aargau', detail: 'Swiss Fencing', keywords: ['AG'] }
	],
	AUT: [
		{ name: 'Wien', detail: 'ÖFV', keywords: ['Vienna', 'W'] },
		{ name: 'Steiermark', detail: 'ÖFV', keywords: ['Graz', 'Styria'] },
		{ name: 'Oberösterreich', detail: 'ÖFV', keywords: ['Linz', 'Upper Austria'] },
		{ name: 'Salzburg', detail: 'ÖFV', keywords: ['SBG'] },
		{ name: 'Tirol', detail: 'ÖFV', keywords: ['Innsbruck', 'Tyrol'] },
		{ name: 'Niederösterreich', detail: 'ÖFV', keywords: ['Lower Austria', 'Mödling'] },
		{ name: 'Kärnten', detail: 'ÖFV', keywords: ['Klagenfurt', 'Carinthia'] },
		{ name: 'Vorarlberg', detail: 'ÖFV', keywords: ['Dornbirn', 'Bregenz'] },
		{ name: 'Burgenland', detail: 'ÖFV' }
	],
	SWE: [
		{ name: 'Stockholm', detail: 'SvFF', keywords: ['STHLM'] },
		{ name: 'Skåne', detail: 'SvFF', keywords: ['Malmö', 'Lund', 'Helsingborg'] },
		{ name: 'Västra Götaland', detail: 'SvFF', keywords: ['Göteborg', 'Gothenburg'] },
		{ name: 'Uppsala', detail: 'SvFF' },
		{ name: 'Östergötland', detail: 'SvFF', keywords: ['Linköping', 'Norrköping'] },
		{ name: 'Örebro', detail: 'SvFF' },
		{ name: 'Kalmar', detail: 'SvFF' },
		{ name: 'Västerbotten', detail: 'SvFF', keywords: ['Umeå'] }
	],
	NOR: [
		{ name: 'Oslo', detail: 'NF' },
		{ name: 'Akershus', detail: 'NF', keywords: ['Bærum', 'Asker', 'Lillestrøm'] },
		{ name: 'Vestland', detail: 'NF', keywords: ['Bergen'] },
		{ name: 'Trøndelag', detail: 'NF', keywords: ['Trondheim'] },
		{ name: 'Rogaland', detail: 'NF', keywords: ['Stavanger'] },
		{ name: 'Agder', detail: 'NF', keywords: ['Kristiansand'] },
		{ name: 'Troms', detail: 'NF', keywords: ['Tromsø'] }
	],
	DEN: [
		{ name: 'Hovedstaden', detail: 'DFF', keywords: ['København', 'Copenhagen', 'Hellerup'] },
		{ name: 'Midtjylland', detail: 'DFF', keywords: ['Aarhus'] },
		{ name: 'Syddanmark', detail: 'DFF', keywords: ['Odense'] },
		{ name: 'Sjælland', detail: 'DFF', keywords: ['Roskilde'] },
		{ name: 'Nordjylland', detail: 'DFF', keywords: ['Aalborg'] }
	],
	FIN: [
		{ name: 'Uusimaa', detail: 'SM5L', keywords: ['Helsinki', 'Espoo', 'Vantaa'] },
		{ name: 'Pirkanmaa', detail: 'SM5L', keywords: ['Tampere'] },
		{ name: 'Varsinais-Suomi', detail: 'SM5L', keywords: ['Turku'] },
		{ name: 'Pohjois-Pohjanmaa', detail: 'SM5L', keywords: ['Oulu'] },
		{ name: 'Keski-Suomi', detail: 'SM5L', keywords: ['Jyväskylä'] },
		{ name: 'Pohjois-Savo', detail: 'SM5L', keywords: ['Kuopio'] }
	],
	POR: [
		{ name: 'Lisboa', detail: 'FPE', keywords: ['Lisbon'] },
		{ name: 'Porto', detail: 'FPE', keywords: ['Oporto'] },
		{ name: 'Coimbra', detail: 'FPE' },
		{ name: 'Braga', detail: 'FPE' },
		{ name: 'Setúbal', detail: 'FPE' },
		{ name: 'Aveiro', detail: 'FPE' },
		{ name: 'Faro', detail: 'FPE', keywords: ['Algarve'] },
		{ name: 'Madeira', detail: 'FPE', keywords: ['Funchal'] },
		{ name: 'Açores', detail: 'FPE', keywords: ['Azores'] }
	],
	GRE: [
		{ name: 'Attiki', detail: 'EOX', keywords: ['Athens', 'Athina', 'Piraeus'] },
		{ name: 'Kentriki Makedonia', detail: 'EOX', keywords: ['Thessaloniki'] },
		{ name: 'Kriti', detail: 'EOX', keywords: ['Crete', 'Heraklion'] },
		{ name: 'Dytiki Ellada', detail: 'EOX', keywords: ['Patras'] },
		{ name: 'Thessalia', detail: 'EOX', keywords: ['Larissa', 'Volos'] },
		{ name: 'Ipeiros', detail: 'EOX', keywords: ['Ioannina'] }
	],
	ROU: [
		{ name: 'București', detail: 'FRS', keywords: ['Bucharest', 'B'] },
		{ name: 'Brașov', detail: 'FRS', keywords: ['BV'] },
		{ name: 'Satu Mare', detail: 'FRS', keywords: ['SM'] },
		{ name: 'Dolj', detail: 'FRS', keywords: ['Craiova', 'DJ'] },
		{ name: 'Cluj', detail: 'FRS', keywords: ['Cluj-Napoca', 'CJ'] },
		{ name: 'Iași', detail: 'FRS', keywords: ['IS'] },
		{ name: 'Constanța', detail: 'FRS', keywords: ['CT'] },
		{ name: 'Bihor', detail: 'FRS', keywords: ['Oradea', 'BH'] },
		{ name: 'Timiș', detail: 'FRS', keywords: ['Timișoara', 'TM'] },
		{ name: 'Mureș', detail: 'FRS', keywords: ['Târgu Mureș', 'MS'] }
	],
	CZE: [
		{ name: 'Praha', detail: 'ČŠS', keywords: ['Prague'] },
		{ name: 'Jihomoravský', detail: 'ČŠS', keywords: ['Brno'] },
		{ name: 'Středočeský', detail: 'ČŠS', keywords: ['Bělá pod Bezdězem'] },
		{ name: 'Moravskoslezský', detail: 'ČŠS', keywords: ['Ostrava'] },
		{ name: 'Plzeňský', detail: 'ČŠS', keywords: ['Plzeň', 'Pilsen'] },
		{ name: 'Ústecký', detail: 'ČŠS', keywords: ['Teplice', 'Ústí nad Labem'] },
		{ name: 'Liberecký', detail: 'ČŠS', keywords: ['Liberec'] },
		{ name: 'Olomoucký', detail: 'ČŠS', keywords: ['Olomouc'] },
		{ name: 'Královéhradecký', detail: 'ČŠS', keywords: ['Hradec Králové'] }
	],
	UKR: [
		{ name: 'Kyiv', detail: 'NFFU', keywords: ['Kiev', 'Київ'] },
		{ name: 'Lviv', detail: 'NFFU', keywords: ['Львів'] },
		{ name: 'Kharkiv', detail: 'NFFU', keywords: ['Харків'] },
		{ name: 'Odesa', detail: 'NFFU', keywords: ['Odessa', 'Одеса'] },
		{ name: 'Mykolaiv', detail: 'NFFU', keywords: ['Миколаїв'] },
		{ name: 'Dnipro', detail: 'NFFU', keywords: ['Dnipropetrovsk', 'Дніпро'] },
		{ name: 'Zakarpattia', detail: 'NFFU', keywords: ['Uzhhorod', 'Ужгород'] },
		{ name: 'Khmelnytskyi', detail: 'NFFU', keywords: ['Хмельницький'] },
		{ name: 'Cherkasy', detail: 'NFFU', keywords: ['Черкаси'] }
	],
	ISR: [
		{ name: 'Tel Aviv', detail: 'IFA', keywords: ['TLV', 'Ramat Gan', 'Herzliya'] },
		{ name: 'Central', detail: 'IFA', keywords: ['Kfar Saba', 'Petah Tikva', 'Netanya', 'Rishon'] },
		{ name: 'North', detail: 'IFA', keywords: ['Maalot', 'Akko', 'Acre', 'Galilee'] },
		{ name: 'Haifa', detail: 'IFA', keywords: ['Krayot'] },
		{ name: 'Jerusalem', detail: 'IFA', keywords: ['JLM'] },
		{ name: 'South', detail: 'IFA', keywords: ['Beer Sheva', 'Ashkelon', 'Ashdod'] }
	],
	BRA: [
		{
			name: 'São Paulo',
			detail: 'CBE',
			keywords: ['SP', 'Sao Paulo'],
			zones: ['America/Sao_Paulo']
		},
		{
			name: 'Rio de Janeiro',
			detail: 'CBE',
			keywords: ['RJ', 'Rio'],
			zones: ['America/Sao_Paulo']
		},
		{
			name: 'Rio Grande do Sul',
			detail: 'CBE',
			keywords: ['RS', 'Porto Alegre'],
			zones: ['America/Sao_Paulo']
		},
		{
			name: 'Paraná',
			detail: 'CBE',
			keywords: ['PR', 'Curitiba'],
			zones: ['America/Sao_Paulo']
		},
		{
			name: 'Minas Gerais',
			detail: 'CBE',
			keywords: ['MG', 'Belo Horizonte'],
			zones: ['America/Sao_Paulo']
		},
		{
			name: 'Distrito Federal',
			detail: 'CBE',
			keywords: ['DF', 'Brasília'],
			zones: ['America/Sao_Paulo']
		},
		{
			name: 'Pernambuco',
			detail: 'CBE',
			keywords: ['PE', 'Recife'],
			zones: ['America/Recife']
		},
		{
			name: 'Bahia',
			detail: 'CBE',
			keywords: ['BA', 'Salvador'],
			zones: ['America/Bahia']
		},
		{
			name: 'Santa Catarina',
			detail: 'CBE',
			keywords: ['SC', 'Florianópolis'],
			zones: ['America/Sao_Paulo']
		}
	],
	MEX: [
		{
			name: 'Ciudad de México',
			detail: 'FME',
			keywords: ['CDMX', 'Mexico City', 'DF'],
			zones: ['America/Mexico_City']
		},
		{
			name: 'Nuevo León',
			detail: 'FME',
			keywords: ['NL', 'Monterrey'],
			zones: ['America/Monterrey', 'America/Mexico_City']
		},
		{
			name: 'Jalisco',
			detail: 'FME',
			keywords: ['JAL', 'Guadalajara'],
			zones: ['America/Mexico_City']
		},
		{
			name: 'Baja California',
			detail: 'FME',
			keywords: ['BC', 'Tijuana', 'Mexicali'],
			zones: ['America/Tijuana']
		},
		{
			name: 'Estado de México',
			detail: 'FME',
			keywords: ['EDOMEX', 'Toluca'],
			zones: ['America/Mexico_City']
		},
		{
			name: 'Yucatán',
			detail: 'FME',
			keywords: ['YUC', 'Mérida'],
			zones: ['America/Merida', 'America/Mexico_City']
		},
		{
			name: 'Puebla',
			detail: 'FME',
			keywords: ['PUE'],
			zones: ['America/Mexico_City']
		},
		{
			name: 'Querétaro',
			detail: 'FME',
			keywords: ['QRO'],
			zones: ['America/Mexico_City']
		}
	],
	ARG: [
		{ name: 'Ciudad de Buenos Aires', detail: 'FAE', keywords: ['CABA', 'Capital Federal'] },
		{ name: 'Buenos Aires', detail: 'FAE', keywords: ['PBA', 'La Plata', 'Mar del Plata'] },
		{ name: 'Córdoba', detail: 'FAE', keywords: ['CBA'] },
		{ name: 'Santa Fe', detail: 'FAE', keywords: ['Rosario'] },
		{ name: 'Mendoza', detail: 'FAE', keywords: ['MZA'] },
		{ name: 'Tucumán', detail: 'FAE' }
	],
	KOR: [
		{ name: 'Seoul', detail: 'KFF', keywords: ['서울'] },
		{ name: 'Gyeonggi', detail: 'KFF', keywords: ['경기', 'Hwaseong', 'Suwon', 'Seongnam'] },
		{ name: 'Busan', detail: 'KFF', keywords: ['부산'] },
		{ name: 'Incheon', detail: 'KFF', keywords: ['인천'] },
		{ name: 'Daejeon', detail: 'KFF', keywords: ['대전'] },
		{ name: 'Daegu', detail: 'KFF', keywords: ['대구'] },
		{ name: 'Gwangju', detail: 'KFF', keywords: ['광주'] },
		{ name: 'Ulsan', detail: 'KFF', keywords: ['울산'] },
		{ name: 'Chungnam', detail: 'KFF', keywords: ['충남'] },
		{ name: 'Jeonbuk', detail: 'KFF', keywords: ['전북', 'Iksan'] },
		{ name: 'Gyeongbuk', detail: 'KFF', keywords: ['경북'] },
		{ name: 'Gangwon', detail: 'KFF', keywords: ['강원'] }
	],
	CHN: [
		{ name: 'Beijing', detail: 'CFA', keywords: ['北京'] },
		{ name: 'Shanghai', detail: 'CFA', keywords: ['上海'] },
		{ name: 'Guangdong', detail: 'CFA', keywords: ['广东', 'Guangzhou', 'Shenzhen'] },
		{ name: 'Jiangsu', detail: 'CFA', keywords: ['江苏', 'Nanjing', 'Suzhou'] },
		{ name: 'Zhejiang', detail: 'CFA', keywords: ['浙江', 'Hangzhou'] },
		{ name: 'Shandong', detail: 'CFA', keywords: ['山东', 'Jinan', 'Qingdao'] },
		{ name: 'Liaoning', detail: 'CFA', keywords: ['辽宁', 'Shenyang'] },
		{ name: 'Tianjin', detail: 'CFA', keywords: ['天津'] },
		{ name: 'Fujian', detail: 'CFA', keywords: ['福建', 'Xiamen', 'Fuzhou'] },
		{ name: 'Sichuan', detail: 'CFA', keywords: ['四川', 'Chengdu'] },
		{ name: 'Anhui', detail: 'CFA', keywords: ['安徽', 'Hefei'] },
		{ name: 'Hubei', detail: 'CFA', keywords: ['湖北', 'Wuhan'] }
	],
	RSA: [
		{ name: 'Gauteng', detail: 'FFSA', keywords: ['Johannesburg', 'Pretoria', 'GP'] },
		{ name: 'Western Cape', detail: 'FFSA', keywords: ['Cape Town', 'WC'] },
		{ name: 'KwaZulu-Natal', detail: 'FFSA', keywords: ['Durban', 'KZN'] },
		{ name: 'Eastern Cape', detail: 'FFSA', keywords: ['Gqeberha', 'Port Elizabeth', 'EC'] },
		{ name: 'Free State', detail: 'FFSA', keywords: ['Bloemfontein', 'FS'] },
		{ name: 'Limpopo', detail: 'FFSA', keywords: ['LP'] }
	]
};
