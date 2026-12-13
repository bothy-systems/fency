/** A replacement immediately retires the previous preview, even if reading the new file fails. */
export class ImportFile {
	name = $state('');
	text = $state('');
	failed = $state(false);
	private version = 0;

	clear() {
		this.version++;
		this.name = '';
		this.text = '';
		this.failed = false;
	}

	async read(picked: File) {
		this.clear();
		const version = this.version;
		try {
			const bytes = await picked.arrayBuffer();
			if (version !== this.version) return;
			const start = new TextDecoder('ascii').decode(bytes.slice(0, 200));
			const encoding = /encoding=["']([\w-]+)["']/i.exec(start)?.[1] ?? 'utf-8';
			this.text = new TextDecoder(encoding).decode(bytes);
		} catch {
			if (version !== this.version) return;
			this.failed = true;
		}
		this.name = picked.name;
	}
}
