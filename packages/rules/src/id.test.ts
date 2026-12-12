import assert from 'node:assert/strict';
import test from 'node:test';
import { randomId } from './id.ts';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('randomId returns valid v4 UUIDs', () => {
	const a = randomId();
	const b = randomId();
	assert.match(a, UUID_V4);
	assert.match(b, UUID_V4);
	assert.notEqual(a, b);
});

test('randomId falls back cleanly when crypto.randomUUID is unavailable', () => {
	const descriptor = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID');
	const original: unknown = Reflect.get(globalThis.crypto, 'randomUUID');
	try {
		Object.defineProperty(globalThis.crypto, 'randomUUID', {
			value: undefined,
			configurable: true,
			writable: true
		});
		const a = randomId();
		const b = randomId();
		assert.match(a, UUID_V4);
		assert.match(b, UUID_V4);
		assert.notEqual(a, b);
	} finally {
		if (descriptor) Object.defineProperty(globalThis.crypto, 'randomUUID', descriptor);
		else Object.defineProperty(globalThis.crypto, 'randomUUID', { value: original });
	}
});
