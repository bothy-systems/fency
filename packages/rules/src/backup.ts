// Portable .fency backup archive format, deterministic SHA-256 verification, and
// CRDT-convergent point-in-time rollback planning. Shared by desktop and web.
// Wire-format invariant: v1 archive JSON keys (`competitionId`, `meta.competition`, `meta.events`)
// are hashed into `sha256` and shared with Rust's vault backup reader; keep them stable for v1.
import { cleanEntry, Log, type Entry } from './log.ts';

export const FENCY_BACKUP_FORMAT = 'fency-backup';
export const FENCY_BACKUP_VERSION = 1;

export type FencyBackupMeta = {
	competition: Record<string, unknown>;
	events: Record<string, unknown>[];
	organisers?: Record<string, unknown>[];
	referees?: Record<string, unknown>[];
	screens?: Record<string, unknown>[];
};

export type FencyBackupMetaInput = {
	competition: object;
	events: object[];
	organisers?: object[];
	referees?: object[];
	screens?: object[];
};

const toRecord = (value: object): Record<string, unknown> =>
	Object.fromEntries(Object.entries(value));

export const normalizeBackupMeta = (meta: FencyBackupMetaInput): FencyBackupMeta => ({
	competition: toRecord(meta.competition),
	events: meta.events.map(toRecord),
	organisers: (meta.organisers ?? []).map(toRecord),
	referees: (meta.referees ?? []).map(toRecord),
	screens: (meta.screens ?? []).map(toRecord)
});

export type FencyBackupPayload = {
	format: typeof FENCY_BACKUP_FORMAT;
	version: typeof FENCY_BACKUP_VERSION;
	createdAt: string;
	reason: string;
	appVersion: string;
	competitionId: string;
	entryCount: number;
	meta: FencyBackupMeta;
	entries: Entry[];
};

export type FencyBackupArchive = FencyBackupPayload & {
	sha256: string;
};

/** Deterministic JSON serialization (lexicographically sorted object keys) matching Rust's vault checksum. */
export function canonicalJson(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
	const entries = Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	const parts: string[] = [];
	for (const [key, item] of entries) {
		if (item === undefined) continue;
		parts.push(`${JSON.stringify(key)}:${canonicalJson(item)}`);
	}
	return `{${parts.join(',')}}`;
}

// Pure TypeScript SHA-256 so integrity checks work identically in Node, Tauri, HTTPS, and plain HTTP LAN.
const SHA256_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

const rotr = (value: number, bits: number) => (value >>> bits) | (value << (32 - bits));

export function sha256Hex(input: string | Uint8Array): string {
	const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
	const bitLen = bytes.length * 8;
	const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
	const padded = new Uint8Array(paddedLen);
	padded.set(bytes);
	padded[bytes.length] = 0x80;
	const view = new DataView(padded.buffer);
	view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x1_0000_0000), false);
	view.setUint32(paddedLen - 4, bitLen >>> 0, false);

	let h0 = 0x6a09e667;
	let h1 = 0xbb67ae85;
	let h2 = 0x3c6ef372;
	let h3 = 0xa54ff53a;
	let h4 = 0x510e527f;
	let h5 = 0x9b05688c;
	let h6 = 0x1f83d9ab;
	let h7 = 0x5be0cd19;
	const w = new Uint32Array(64);

	for (let offset = 0; offset < paddedLen; offset += 64) {
		for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
		for (let i = 16; i < 64; i++) {
			const w15 = w[i - 15] ?? 0;
			const w2 = w[i - 2] ?? 0;
			const w16 = w[i - 16] ?? 0;
			const w7 = w[i - 7] ?? 0;
			const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
			const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
			w[i] = (w16 + s0 + w7 + s1) >>> 0;
		}
		let a = h0;
		let b = h1;
		let c = h2;
		let d = h3;
		let e = h4;
		let f = h5;
		let g = h6;
		let h = h7;
		for (let i = 0; i < 64; i++) {
			const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = (e & f) ^ (~e & g);
			const temp1 = (h + S1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
			const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const temp2 = (S0 + maj) >>> 0;
			h = g;
			g = f;
			f = e;
			e = (d + temp1) >>> 0;
			d = c;
			c = b;
			b = a;
			a = (temp1 + temp2) >>> 0;
		}
		h0 = (h0 + a) >>> 0;
		h1 = (h1 + b) >>> 0;
		h2 = (h2 + c) >>> 0;
		h3 = (h3 + d) >>> 0;
		h4 = (h4 + e) >>> 0;
		h5 = (h5 + f) >>> 0;
		h6 = (h6 + g) >>> 0;
		h7 = (h7 + h) >>> 0;
	}

	return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => n.toString(16).padStart(8, '0')).join('');
}

export function createBackupArchive(input: {
	competitionId: string;
	meta: FencyBackupMetaInput;
	entries: Entry[];
	reason?: string;
	appVersion?: string;
	createdAt?: string;
}): FencyBackupArchive {
	const cleaned = input.entries.map((entry) => cleanEntry(entry));
	const payload: FencyBackupPayload = {
		format: FENCY_BACKUP_FORMAT,
		version: FENCY_BACKUP_VERSION,
		createdAt: input.createdAt ?? new Date().toISOString(),
		reason: input.reason ?? 'manual',
		appVersion: input.appVersion ?? 'web',
		competitionId: input.competitionId,
		entryCount: cleaned.length,
		meta: normalizeBackupMeta(input.meta),
		entries: cleaned
	};
	return { ...payload, sha256: sha256Hex(canonicalJson(payload)) };
}

function isValidEntryShape(value: unknown): value is Entry {
	if (!value || typeof value !== 'object') return false;
	const item = value as Partial<Entry>;
	return (
		typeof item.id === 'string' &&
		item.id.length > 0 &&
		typeof item.key === 'string' &&
		item.key.length > 0 &&
		Array.isArray(item.replaces) &&
		item.replaces.every((r) => typeof r === 'string') &&
		typeof item.at === 'string'
	);
}

export function parseAndVerifyBackupArchive(raw: string): FencyBackupArchive {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new Error('Backup file is not valid JSON');
	}
	if (!parsed || typeof parsed !== 'object') throw new Error('Backup file is invalid');
	const archive = parsed as Partial<FencyBackupArchive>;
	if (archive.format !== FENCY_BACKUP_FORMAT) {
		throw new Error('Not a fency.events backup file');
	}
	if (archive.version !== FENCY_BACKUP_VERSION) {
		throw new Error(`Unsupported backup version: ${String(archive.version)}`);
	}
	if (
		typeof archive.competitionId !== 'string' ||
		!archive.competitionId ||
		typeof archive.createdAt !== 'string' ||
		typeof archive.reason !== 'string' ||
		typeof archive.appVersion !== 'string' ||
		typeof archive.sha256 !== 'string' ||
		!archive.meta ||
		typeof archive.meta !== 'object' ||
		!Array.isArray(archive.entries)
	) {
		throw new Error('Backup file is missing required fields');
	}
	if (archive.entryCount !== archive.entries.length) {
		throw new Error('Backup entry count does not match contents');
	}
	if (!archive.entries.every(isValidEntryShape)) {
		throw new Error('Backup contains malformed log entries');
	}
	const payload: FencyBackupPayload = {
		format: archive.format,
		version: archive.version,
		createdAt: archive.createdAt,
		reason: archive.reason,
		appVersion: archive.appVersion,
		competitionId: archive.competitionId,
		entryCount: archive.entryCount,
		meta: archive.meta,
		entries: archive.entries
	};
	const expected = sha256Hex(canonicalJson(payload));
	if (expected !== archive.sha256) {
		throw new Error('Backup checksum mismatch (file may be corrupted or modified)');
	}
	return { ...payload, sha256: archive.sha256 };
}

/**
 * Plans the minimal set of superseding CRDT entries to roll `currentEntries` back to the exact
 * resolved state of `targetEntries`. Writing these entries into the live log makes all devices
 * (cloud + LAN laptops) converge cleanly to the snapshot state while preserving full audit history.
 */
export function planRollbackEntries(
	currentEntries: Entry[],
	targetEntries: Entry[],
	device: string,
	at = new Date().toISOString()
): Entry[] {
	const live = new Log(device, currentEntries);
	const current = live.read();
	const target = new Log('snapshot', targetEntries).read();
	const keys = new Set<string>([...current.keys(), ...target.keys()]);
	const planned: Entry[] = [];

	for (const key of [...keys].toSorted()) {
		const curHeads = current.get(key) ?? [];
		const tgtHeads = target.get(key) ?? [];
		const desired = tgtHeads.length ? (tgtHeads[0]?.value ?? null) : null;

		if (
			curHeads.length === 1 &&
			canonicalJson(curHeads[0]?.value ?? null) === canonicalJson(desired)
		) {
			continue;
		}
		if (curHeads.length === 0 && desired === null) continue;

		planned.push(live.write(key, desired, at));
	}

	return planned;
}
