// Local workbook import for the web desk and offline desktop app. Read cached values only.
// Do not evaluate formulas, resolve external links or unpack embedded media.
import { unzipSync, strFromU8 } from 'fflate';

export type Worksheet = { name: string; text: string | null };
export const workbookLimit = 16 * 1024 * 1024;

function invalid(): never {
	throw new Error('Unsupported or oversized workbook');
}

function strings(node: Element) {
	return Array.from(node.getElementsByTagNameNS('*', 't'))
		.filter((t) => t.parentElement?.localName !== 'rPh')
		.map((t) => t.textContent)
		.join('');
}

function formats(styles?: XMLDocument) {
	const codes = new Map(
		Array.from(styles?.querySelectorAll('numFmts > numFmt') ?? [], (el) => [
			el.getAttribute('numFmtId'),
			el.getAttribute('formatCode') ?? ''
		])
	);
	return Array.from(styles?.querySelectorAll('cellXfs > xf') ?? [], (xf) => {
		const id = xf.getAttribute('numFmtId');
		const code = (codes.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
		if (
			[
				14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58
			].includes(Number(id)) ||
			/[yd]/i.test(code)
		)
			return 'date';
		return /^0{2,32}$/.test(code) ? code : '';
	});
}

export function worksheets(bytes: ArrayBuffer): Worksheet[] {
	let budget = 32 * 1024 * 1024;
	const files = unzipSync(new Uint8Array(bytes), {
		filter(entry) {
			if (
				!/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|styles\.xml|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(
					entry.name
				)
			)
				return false;
			budget -= entry.originalSize;
			if (budget < 0) invalid();
			return true;
		}
	});
	function xml(path: string) {
		const data = files[path] ?? invalid();
		const source = strFromU8(data);
		if (source.includes('<!DOCTYPE')) invalid();
		const doc = new DOMParser().parseFromString(source, 'application/xml');
		if (doc.querySelector('parsererror')) invalid();
		return doc;
	}
	const book = xml('xl/workbook.xml');
	const mac = /^(1|true)$/.test(book.querySelector('workbookPr')?.getAttribute('date1904') ?? '');
	const links = new Map(
		Array.from(xml('xl/_rels/workbook.xml.rels').querySelectorAll('Relationship'), (rel) => [
			rel.getAttribute('Id'),
			rel.getAttribute('Target')
		])
	);
	const shared = files['xl/sharedStrings.xml']
		? Array.from(xml('xl/sharedStrings.xml').querySelectorAll('si'), strings)
		: [];
	const styles = formats(files['xl/styles.xml'] ? xml('xl/styles.xml') : undefined);
	function value(c: Element) {
		const type = c.getAttribute('t');
		if (type === 'inlineStr') return strings(c);
		const raw = c.querySelector('v')?.textContent ?? '';
		if (type === 'e' || (!raw && type !== 'str' && c.querySelector('f'))) return null;
		if (!raw) return '';
		if (type === 's') return shared[Number(raw)] ?? invalid();
		if (type === 'd') return raw.slice(0, 10);
		if (type && type !== 'n') return raw;
		const format = styles[Number(c.getAttribute('s'))];
		if (format === 'date') {
			const days = Math.floor(Number(raw));
			// Excel’s default calendar includes a fictitious 29 February 1900.
			if (!mac && days === 60) return null;
			const epoch = mac ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30);
			return new Date(epoch + days * 86400000).toISOString().slice(0, 10);
		}
		return format && /^\d+$/.test(raw) ? raw.padStart(format.length, '0') : raw;
	}
	const sheets: Worksheet[] = [];
	let remaining = workbookLimit;
	for (const sheet of book.querySelectorAll('sheets > sheet')) {
		if ((sheet.getAttribute('state') ?? 'visible') !== 'visible') continue;
		const id = Array.from(sheet.attributes).find((a) => a.localName === 'id')?.value ?? invalid();
		const target = links.get(id) ?? invalid();
		const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
		if (!path.startsWith('xl/worksheets/')) continue;
		const lines: string[] = [];
		let unusable = false;
		let width = 0;
		rows: for (const row of xml(path).querySelectorAll('sheetData > row')) {
			const cells: string[] = [];
			let col = 0;
			for (const cell of row.querySelectorAll('c')) {
				const letters = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
				col = letters
					? Array.from(letters).reduce((n, ch) => 26 * n + ch.charCodeAt(0) - 64, 0)
					: col + 1;
				// An error in a separate worksheet must not block a valid roster.
				const content = value(cell);
				if (content === null) {
					unusable = true;
					break rows;
				}
				const text = content.replace(/[\t\r\n]+/g, ' ').trim();
				if (!text) continue;
				if (col > 512 || col < 1) invalid();
				remaining -= text.length + 1;
				if (remaining < 0) invalid();
				cells[col - 1] = '"' + text.replaceAll('"', '""') + '"';
			}
			if (cells.length) {
				width = Math.max(width, cells.length);
				lines.push(cells.join(','));
				if (lines.length > 20000 || lines.length * width > 500000) invalid();
			}
		}
		if (unusable || lines.length)
			sheets.push({
				name: sheet.getAttribute('name') ?? invalid(),
				text: unusable ? null : lines.join('\n')
			});
	}
	if (!sheets.length) invalid();
	return sheets;
}
