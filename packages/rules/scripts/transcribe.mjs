// Local PDF text extraction only. See docs/fie for permissions and prerequisites.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const files = process.argv.slice(2);
if (!files.length || files.some((file) => !/\.pdf$/i.test(file))) {
	throw new Error('Usage: node scripts/transcribe.mjs book.pdf [another.pdf ...]');
}
for (const file of files) {
	const pdf = readFileSync(file);
	const text = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', '-', '-'], {
		input: pdf,
		encoding: 'utf8',
		maxBuffer: 32 * 1024 * 1024
	});
	const pages = text.replace(/\f$/, '').split('\f');
	const refs = new Map();
	const sections = pages.map((page, i) => {
		const number = i + 1;
		for (const [, book, article] of page.matchAll(
			/\b([otm])\.[ \t]*(\d+(?:\.\d+)*(?:\.[a-z])?)\b/gi
		)) {
			const key = book.toLowerCase() + '.' + article;
			if (!refs.has(key)) refs.set(key, new Set());
			refs.get(key).add(number);
		}
		const body = page.trim()
			? page.trimEnd().replace(/^/gm, '    ')
			: '**No text extracted. Check the PDF.**';
		return '## Page ' + number + '\n\n' + body;
	});
	const index = [...refs.keys()]
		.toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true }))
		.map(
			(key) =>
				'- ' +
				key +
				' · ' +
				[...refs.get(key)].map((n) => '[' + n + '](#page-' + n + ')').join(', ')
		);
	const output = [
		'# ' + basename(file),
		'SHA-256: ' + createHash('sha256').update(pdf).digest('hex'),
		...(index.length ? ['## Article references', index.join('\n')] : []),
		...sections
	];
	writeFileSync(file.replace(/\.pdf$/i, '.md'), output.join('\n\n') + '\n', {
		flag: 'wx',
		mode: 0o600
	});
}
