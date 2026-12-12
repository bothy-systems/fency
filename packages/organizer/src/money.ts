// Money is held in each currency's smallest Stripe unit (pence, cents, yen); this is how it's shown.

/**
 * Currencies Stripe takes in whole units rather than hundredths (https://docs.stripe.com/currencies#zero-decimal).
 * Note: HUF and UGX are two-decimal on Stripe's API despite having no circulating subunit.
 */
const ZERO_DECIMAL = new Set([
	'bif',
	'clp',
	'djf',
	'gnf',
	'jpy',
	'kmf',
	'krw',
	'mga',
	'pyg',
	'rwf',
	'vnd',
	'vuv',
	'xaf',
	'xof',
	'xpf'
]);

/** How many decimal places a Stripe currency uses (0 for JPY/KRW, 2 for GBP/EUR/USD/etc.). */
export const minorUnitsOf = (currency: string) =>
	ZERO_DECIMAL.has(currency.trim().toLowerCase()) ? 0 : 2;

/**
 * Formats an integer Stripe minor-unit amount for display: "£35" / "£35.00" (exact), "€35", "¥3,500".
 */
export function formatMoney(amount: number, currency: string, locale = 'en-GB', exact = false) {
	const code = currency.trim().toUpperCase();
	const decimals = minorUnitsOf(code);
	const divisor = 10 ** decimals;
	const major = amount / divisor;
	const fractional = decimals > 0 && (exact || amount % divisor !== 0);
	return major.toLocaleString(locale, {
		style: 'currency',
		currency: code,
		minimumFractionDigits: fractional ? decimals : 0,
		maximumFractionDigits: decimals
	});
}

/** Minor units as a spreadsheet decimal string: (1250, 'gbp') → "12.50", (3500, 'jpy') → "3500". */
export function decimalMoney(amount: unknown, currency: string) {
	const decimals = minorUnitsOf(currency);
	return ((Number(amount) || 0) / 10 ** decimals).toFixed(decimals);
}

/** "£35", or "£35.00" with `exact`, for a column of figures that line up. */
export const pounds = (pence: number, exact = false) => formatMoney(pence, 'GBP', 'en-GB', exact);

/** Pence as a spreadsheet's pounds: 1250 → "12.50". */
export const gbp = (pence: unknown) => decimalMoney(pence, 'gbp');
