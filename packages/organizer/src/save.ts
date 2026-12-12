/** Hands the browser (or Tauri desktop app) a file made here, so it works with no connection too. */
export function save(name: string, type: string, text: string) {
	void saveWithReceipt(name, type, text);
}

/** A browser only acknowledges the request. The desktop dialog also reports cancellation. */
export async function saveWithReceipt(name: string, type: string, text: string) {
	const core = globalThis.window?.__TAURI__?.core;
	if (core) {
		try {
			return (await core.invoke<boolean>('desktop_save_file', { name, content: text }))
				? 'saved'
				: null;
		} catch {
			// Fall back to the browser download path when the desktop bridge fails.
		}
	}
	saveInBrowser(name, type, text);
	return 'requested';
}

function saveInBrowser(name: string, type: string, text: string) {
	const url = URL.createObjectURL(new Blob([text], { type }));
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	// Defer revocation so Safari / WKWebView finish reading the Blob before it is freed.
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
