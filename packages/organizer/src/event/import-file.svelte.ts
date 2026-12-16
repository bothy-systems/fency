import { worksheets, workbookLimit, type Worksheet } from './xlsx.ts';

/** A replacement immediately retires the previous preview, even if reading the new file fails. */
export class ImportFile {
	name = $state('');
	private source = $state('');
	sheets = $state.raw<Worksheet[]>([]);
	selected = $state(0);
	get text() {
		return this.sheets[this.selected]?.text ?? this.source;
	}
	private readFailed = $state(false);
	get isWorkbook() {
		return /\.xlsx$/i.test(this.name);
	}
	get failed() {
		return this.readFailed || this.sheets[this.selected]?.text === null;
	}
	loading = $state(false);
	private version = 0;

	clear() {
		this.version++;
		this.name = '';
		this.source = '';
		this.sheets = [];
		this.selected = 0;
		this.readFailed = false;
		this.loading = false;
	}

	async read(picked: File) {
		this.clear();
		this.loading = true;
		const version = this.version;
		try {
			const excel = /\.xlsx$/i.test(picked.name);
			if (excel && picked.size > workbookLimit) throw new Error('Workbook too large');
			const bytes = await picked.arrayBuffer();
			if (version !== this.version) return;
			if (excel) this.sheets = worksheets(bytes);
			else {
				const start = new TextDecoder('ascii').decode(bytes.slice(0, 200));
				const encoding = /encoding=["']([\w-]+)["']/i.exec(start)?.[1] ?? 'utf-8';
				this.source = new TextDecoder(encoding).decode(bytes);
			}
		} catch {
			if (version !== this.version) return;
			this.readFailed = true;
		}
		this.name = picked.name;
		this.loading = false;
	}
}
