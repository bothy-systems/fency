// Unit tests for zero-dependency MQTT 3.1.1 over WebSockets wire codec and MqttWsClient.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	MqttWsClient,
	decodePackets,
	encodeConnect,
	encodeDisconnect,
	encodePingreq,
	encodePuback,
	encodePublish,
	encodeSubscribe,
	encodeUnsubscribe,
	type MqttPublishMessage,
	type MqttWsState,
	type WebSocketLike
} from './mqtt-ws.ts';

class MockWebSocket implements WebSocketLike {
	binaryType = 'blob';
	readyState = 0;
	sent: Uint8Array[] = [];
	closed = false;
	private openListeners: ((ev: { data: unknown }) => void)[] = [];
	private messageListeners: ((ev: { data: unknown }) => void)[] = [];
	private errorListeners: ((ev: { data: unknown }) => void)[] = [];
	private closeListeners: ((ev: { data: unknown }) => void)[] = [];
	readonly url: string;
	readonly protocol: string;

	constructor(url: string, protocol: string) {
		this.url = url;
		this.protocol = protocol;
	}

	addEventListener(type: 'open' | 'error' | 'close', listener: () => void): void;
	addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
	addEventListener(
		type: 'open' | 'message' | 'error' | 'close',
		listener: (ev: { data: unknown }) => void
	): void {
		if (type === 'open') this.openListeners.push(listener);
		else if (type === 'message') this.messageListeners.push(listener);
		else if (type === 'error') this.errorListeners.push(listener);
		else this.closeListeners.push(listener);
	}

	send(data: Uint8Array | ArrayBuffer): void {
		this.sent.push(data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data));
	}

	close(): void {
		if (this.closed) return;
		this.closed = true;
		this.readyState = 3;
		for (const fn of this.closeListeners) fn({ data: undefined });
	}

	open(): void {
		this.readyState = 1;
		for (const fn of this.openListeners) fn({ data: undefined });
	}

	receive(bytes: Uint8Array): void {
		const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
		for (const fn of this.messageListeners) fn({ data });
	}
}

test('MQTT 3.1.1 encoders produce spec-compliant wire packets', () => {
	const connect = encodeConnect({
		clientId: 'fency-1',
		keepAliveSec: 45,
		username: 'alice',
		password: 'secret',
		will: { topic: 'openpiste/1/status', payload: 'offline', qos: 1, retain: true }
	});
	assert.equal(connect[0], 0x10);
	// Protocol name "MQTT" + level 4
	assert.equal(connect[2], 0x00);
	assert.equal(connect[3], 0x04);
	assert.equal(new TextDecoder().decode(connect.subarray(4, 8)), 'MQTT');
	assert.equal(connect[8], 0x04);
	// Flags: clean(0x02) | will(0x04) | willQos1(0x08) | willRetain(0x20) | pass(0x40) | user(0x80) = 0xee
	assert.equal(connect[9], 0xee);
	assert.equal((connect[10]! << 8) | connect[11]!, 45);

	const sub = encodeSubscribe(7, [{ topic: 'openpiste/#', qos: 1 }]);
	assert.equal(sub[0], 0x82);
	assert.equal((sub[2]! << 8) | sub[3]!, 7);

	const unsub = encodeUnsubscribe(9, ['openpiste/#']);
	assert.equal(unsub[0], 0xa2);
	assert.equal((unsub[2]! << 8) | unsub[3]!, 9);

	assert.deepEqual([...encodePuback(0x1234)], [0x40, 0x02, 0x12, 0x34]);
	assert.deepEqual([...encodePingreq()], [0xc0, 0x00]);
	assert.deepEqual([...encodeDisconnect()], [0xe0, 0x00]);
});

test('decodePackets handles multi-packet buffers, split chunks, and multi-byte VarInt payloads', () => {
	const largePayload = 'x'.repeat(300); // forces 2-byte Remaining Length VarInt (>127)
	const pub1 = encodePublish({
		topic: 'openpiste/paris2026/meta',
		payload: largePayload,
		qos: 1,
		retain: true,
		packetId: 42
	});
	const connack = new Uint8Array([0x20, 0x02, 0x01, 0x00]);
	const suback = new Uint8Array([0x90, 0x03, 0x00, 0x05, 0x01]);
	const unsuback = new Uint8Array([0xb0, 0x02, 0x00, 0x06]);
	const puback = encodePuback(42);
	const pingresp = new Uint8Array([0xd0, 0x00]);

	const combined = new Uint8Array(
		connack.length + pub1.length + puback.length + suback.length + unsuback.length + pingresp.length
	);
	let offset = 0;
	for (const p of [connack, pub1, puback, suback, unsuback, pingresp]) {
		combined.set(p, offset);
		offset += p.length;
	}

	// Feed in arbitrary 17-byte chunks to verify streaming reassembly
	let remainder = new Uint8Array(0);
	const decoded = [];
	for (let i = 0; i < combined.length; i += 17) {
		const chunk = combined.subarray(i, Math.min(combined.length, i + 17));
		const next = new Uint8Array(remainder.length + chunk.length);
		next.set(remainder);
		next.set(chunk, remainder.length);
		const res = decodePackets(next);
		decoded.push(...res.packets);
		remainder = new Uint8Array(res.remainder);
	}

	assert.equal(remainder.length, 0);
	assert.equal(decoded.length, 6);
	assert.deepEqual(decoded[0], { type: 'connack', sessionPresent: true, returnCode: 0 });
	const pub = decoded[1]!;
	assert.equal(pub.type, 'publish');
	assert.equal(pub.message.topic, 'openpiste/paris2026/meta');
	assert.equal(pub.message.qos, 1);
	assert.equal(pub.message.retain, true);
	assert.equal(pub.message.packetId, 42);
	assert.equal(new TextDecoder().decode(pub.message.payload), largePayload);
	assert.deepEqual(decoded[2], { type: 'puback', packetId: 42 });
	assert.deepEqual(decoded[3], { type: 'suback', packetId: 5, returnCodes: [1] });
	assert.deepEqual(decoded[4], { type: 'unsuback', packetId: 6 });
	assert.deepEqual(decoded[5], { type: 'pingresp' });
});

test('MqttWsClient connects with mqtt subprotocol, flushes subscriptions, auto-PUBACKs QoS 1, and reconnects', async () => {
	const sockets: MockWebSocket[] = [];
	const states: { state: MqttWsState; error?: string }[] = [];
	const messages: MqttPublishMessage[] = [];

	const client = new MqttWsClient({
		url: 'ws://127.0.0.1:9001',
		clientId: 'scoreboard-1',
		keepAliveSec: 0,
		reconnectDelayMs: 10,
		maxReconnectDelayMs: 20,
		createSocket: (url, protocol) => {
			const ws = new MockWebSocket(url, protocol);
			sockets.push(ws);
			return ws;
		}
	});

	client.onState((state, error) => states.push({ state, ...(error ? { error } : {}) }));
	client.onMessage((msg) => messages.push(msg));

	// Queue subscription before connecting
	client.subscribe('openpiste/#', 1);
	client.connect();

	assert.equal(sockets.length, 1);
	const ws1 = sockets[0]!;
	assert.equal(ws1.protocol, 'mqtt');
	assert.equal(ws1.binaryType, 'arraybuffer');

	// Open -> sends CONNECT
	ws1.open();
	assert.equal(ws1.sent.length, 1);
	assert.equal(ws1.sent[0]![0], 0x10);

	// CONNACK -> marks connected and sends queued SUBSCRIBE
	ws1.receive(new Uint8Array([0x20, 0x02, 0x00, 0x00]));
	assert.equal(client.getState(), 'connected');
	assert.equal(ws1.sent.length, 2);
	assert.equal(ws1.sent[1]![0], 0x82);

	// Incoming QoS 1 PUBLISH -> emits message and auto-sends PUBACK
	ws1.receive(
		encodePublish({
			topic: 'openpiste/paris2026/meta',
			payload: '{"ok":true}',
			qos: 1,
			retain: true,
			packetId: 77
		})
	);
	assert.equal(messages.length, 1);
	assert.equal(messages[0]!.topic, 'openpiste/paris2026/meta');
	assert.deepEqual([...ws1.sent[2]!], [...encodePuback(77)]);

	// Client publish works while connected
	assert.equal(client.publish('openpiste/test', 'hi', 0, false), true);
	assert.equal(ws1.sent[3]![0], 0x30);

	// Unexpected drop schedules reconnect and re-subscribes automatically
	ws1.close();
	assert.equal(client.getState(), 'disconnected');
	await new Promise((resolve) => setTimeout(resolve, 35));
	assert.equal(sockets.length, 2);
	const ws2 = sockets[1]!;
	ws2.open();
	ws2.receive(new Uint8Array([0x20, 0x02, 0x00, 0x00]));
	assert.equal(client.getState(), 'connected');
	assert.equal(ws2.sent[1]![0], 0x82); // re-subscribed

	// Clean close sends DISCONNECT and stops reconnecting
	client.close();
	assert.deepEqual([...ws2.sent[2]!], [0xe0, 0x00]);
	assert.equal(client.getState(), 'disconnected');
});

test('MqttWsClient handles CONNACK rejection gracefully', () => {
	const sockets: MockWebSocket[] = [];
	const errors: string[] = [];

	const client = new MqttWsClient({
		url: 'ws://127.0.0.1:9001',
		keepAliveSec: 0,
		reconnectDelayMs: 1000,
		createSocket: (url, protocol) => {
			const ws = new MockWebSocket(url, protocol);
			sockets.push(ws);
			return ws;
		}
	});
	client.onState((_state, error) => {
		if (error) errors.push(error);
	});
	client.connect();
	sockets[0]!.open();
	sockets[0]!.receive(new Uint8Array([0x20, 0x02, 0x00, 0x05])); // 0x05 Not Authorized
	assert.ok(errors.some((e) => e.includes('code 5')));
	assert.equal(sockets[0]!.closed, true);
	client.close();
});
