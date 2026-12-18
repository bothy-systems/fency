// Zero-dependency MQTT 3.1.1 over WebSockets client (`Sec-WebSocket-Protocol: mqtt`) for
// OpenPiste Level 2 and Level 3 browser displays, venue TVs, and Node ingesters (§4.3).
// Works in browsers and Node 22+ with zero external packages.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Maximum Remaining Length permitted by MQTT 3.1.1 §2.2.3 (256 MiB - 1). */
export const MQTT_MAX_REMAINING_LENGTH = 268_435_455;

/** Default per-packet / receive-buffer cap for WebSocket clients (2 MiB). */
export const DEFAULT_MAX_PACKET_BYTES = 2 * 1024 * 1024;

export type MqttQos = 0 | 1 | 2;

export type MqttConnectOptions = {
	clientId: string;
	keepAliveSec?: number;
	cleanSession?: boolean;
	username?: string;
	password?: string;
	will?: {
		topic: string;
		payload: string | Uint8Array;
		qos?: 0 | 1;
		retain?: boolean;
	};
};

export type MqttPublishMessage = {
	topic: string;
	payload: Uint8Array;
	qos: MqttQos;
	retain: boolean;
	dup: boolean;
	packetId?: number;
};

export type MqttPacket =
	| { type: 'connack'; sessionPresent: boolean; returnCode: number }
	| { type: 'publish'; message: MqttPublishMessage }
	| { type: 'puback'; packetId: number }
	| { type: 'suback'; packetId: number; returnCodes: number[] }
	| { type: 'unsuback'; packetId: number }
	| { type: 'pingresp' };

// ---------------------------------------------------------------------------
// Low-level MQTT 3.1.1 wire codec
// ---------------------------------------------------------------------------

function validatePacketId(packetId: number): number {
	if (!Number.isInteger(packetId) || packetId < 1 || packetId > 65535) {
		throw new RangeError(`MQTT packetId must be an integer between 1 and 65535 (got ${packetId})`);
	}
	return packetId;
}

function validatePublishTopic(topic: string): void {
	if (topic.length === 0) {
		throw new RangeError('MQTT publish topic must not be empty');
	}
	if (topic.includes('+') || topic.includes('#') || topic.includes('\0')) {
		throw new RangeError(`MQTT publish topic must not contain wildcards or NUL: ${topic}`);
	}
}

function validateTopicFilter(topic: string): void {
	if (topic.length === 0) {
		throw new RangeError('MQTT topic filter must not be empty');
	}
	if (topic.includes('\0')) {
		throw new RangeError('MQTT topic filter must not contain NUL');
	}
}

function encodeUtf8(value: string): Uint8Array<ArrayBuffer> {
	if (value.includes('\0')) {
		throw new RangeError('MQTT UTF-8 string must not contain NUL');
	}
	const bytes = encoder.encode(value);
	if (bytes.length > 65535) {
		throw new RangeError(`MQTT UTF-8 string exceeds 65535 bytes (${bytes.length})`);
	}
	const out = new Uint8Array(2 + bytes.length);
	out[0] = (bytes.length >> 8) & 0xff;
	out[1] = bytes.length & 0xff;
	out.set(bytes, 2);
	return out;
}

function encodeBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
	if (bytes.length > 65535) {
		throw new RangeError(`MQTT binary field exceeds 65535 bytes (${bytes.length})`);
	}
	const out = new Uint8Array(2 + bytes.length);
	out[0] = (bytes.length >> 8) & 0xff;
	out[1] = bytes.length & 0xff;
	out.set(bytes, 2);
	return out;
}

function encodeRemainingLength(length: number): Uint8Array<ArrayBuffer> {
	if (!Number.isInteger(length) || length < 0 || length > MQTT_MAX_REMAINING_LENGTH) {
		throw new RangeError(
			`MQTT Remaining Length must be an integer in 0..${MQTT_MAX_REMAINING_LENGTH} (got ${length})`
		);
	}
	const bytes: number[] = [];
	let x = length;
	do {
		let digit = x % 128;
		x = Math.floor(x / 128);
		if (x > 0) digit |= 0x80;
		bytes.push(digit);
	} while (x > 0);
	return new Uint8Array(bytes);
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
	let total = 0;
	for (const p of parts) total += p.length;
	const out = new Uint8Array(total);
	let offset = 0;
	for (const p of parts) {
		out.set(p, offset);
		offset += p.length;
	}
	return out;
}

function wrapPacket(headerByte: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
	return concat(new Uint8Array([headerByte]), encodeRemainingLength(body.length), body);
}

export function encodeConnect(options: MqttConnectOptions): Uint8Array<ArrayBuffer> {
	const keepAlive = Math.max(0, Math.min(65535, Math.trunc(options.keepAliveSec ?? 30)));
	const clean = options.cleanSession ?? true;
	if (!clean && options.clientId.length === 0) {
		throw new RangeError('MQTT CONNECT with cleanSession=false requires a non-empty clientId');
	}
	if (options.password !== undefined && options.username === undefined) {
		throw new RangeError('MQTT CONNECT cannot set password without username (§3.1.2.9)');
	}
	let flags = clean ? 0x02 : 0x00;

	const payloadParts: Uint8Array[] = [encodeUtf8(options.clientId)];
	if (options.will) {
		validatePublishTopic(options.will.topic);
		flags |= 0x04;
		if (options.will.qos === 1) flags |= 0x08;
		if (options.will.retain) flags |= 0x20;
		payloadParts.push(encodeUtf8(options.will.topic));
		const willBytes =
			typeof options.will.payload === 'string'
				? encoder.encode(options.will.payload)
				: options.will.payload;
		payloadParts.push(encodeBytes(willBytes));
	}
	if (options.username !== undefined) {
		flags |= 0x80;
		payloadParts.push(encodeUtf8(options.username));
		if (options.password !== undefined) {
			flags |= 0x40;
			payloadParts.push(encodeUtf8(options.password));
		}
	}

	const variableHeader = concat(
		encodeUtf8('MQTT'),
		new Uint8Array([4, flags, (keepAlive >> 8) & 0xff, keepAlive & 0xff])
	);
	return wrapPacket(0x10, concat(variableHeader, ...payloadParts));
}

export function encodeSubscribe(
	packetId: number,
	filters: { topic: string; qos?: 0 | 1 }[]
): Uint8Array<ArrayBuffer> {
	validatePacketId(packetId);
	if (filters.length === 0) {
		throw new RangeError('MQTT SUBSCRIBE requires at least one topic filter (§3.8.3)');
	}
	const parts: Uint8Array[] = [new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])];
	for (const filter of filters) {
		validateTopicFilter(filter.topic);
		parts.push(encodeUtf8(filter.topic), new Uint8Array([filter.qos ?? 1]));
	}
	return wrapPacket(0x82, concat(...parts));
}

export function encodeUnsubscribe(packetId: number, topics: string[]): Uint8Array<ArrayBuffer> {
	validatePacketId(packetId);
	if (topics.length === 0) {
		throw new RangeError('MQTT UNSUBSCRIBE requires at least one topic filter (§3.10.3)');
	}
	const parts: Uint8Array[] = [new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])];
	for (const topic of topics) {
		validateTopicFilter(topic);
		parts.push(encodeUtf8(topic));
	}
	return wrapPacket(0xa2, concat(...parts));
}

export function encodePublish(options: {
	topic: string;
	payload: string | Uint8Array;
	qos?: 0 | 1;
	retain?: boolean;
	packetId?: number;
}): Uint8Array<ArrayBuffer> {
	validatePublishTopic(options.topic);
	const qos = options.qos ?? 0;
	const header = 0x30 | (qos << 1) | (options.retain ? 0x01 : 0x00);
	const payloadBytes =
		typeof options.payload === 'string' ? encoder.encode(options.payload) : options.payload;
	const topicBytes = encodeUtf8(options.topic);
	let idBytes: Uint8Array<ArrayBuffer>;
	if (qos > 0) {
		const id = validatePacketId(options.packetId ?? 1);
		idBytes = new Uint8Array([(id >> 8) & 0xff, id & 0xff]);
	} else {
		idBytes = new Uint8Array(0);
	}
	return wrapPacket(header, concat(topicBytes, idBytes, payloadBytes));
}

export function encodePuback(packetId: number): Uint8Array<ArrayBuffer> {
	validatePacketId(packetId);
	return new Uint8Array([0x40, 0x02, (packetId >> 8) & 0xff, packetId & 0xff]);
}

export function encodePingreq(): Uint8Array<ArrayBuffer> {
	return new Uint8Array([0xc0, 0x00]);
}

export function encodeDisconnect(): Uint8Array<ArrayBuffer> {
	return new Uint8Array([0xe0, 0x00]);
}

/**
 * Decode zero or more complete MQTT 3.1.1 packets from a streaming byte buffer.
 * Throws an `Error` on malformed MQTT framing or packets exceeding `maxPacketBytes`.
 * Returns decoded packets plus any trailing incomplete bytes for the next chunk.
 */
export function decodePackets(
	buffer: Uint8Array,
	maxPacketBytes = DEFAULT_MAX_PACKET_BYTES
): {
	packets: MqttPacket[];
	remainder: Uint8Array<ArrayBuffer>;
} {
	const packets: MqttPacket[] = [];
	let offset = 0;

	while (offset < buffer.length) {
		if (offset + 2 > buffer.length) break;
		const header = buffer[offset] ?? 0;
		const packetType = header >> 4;
		const flags = header & 0x0f;
		if (packetType === 0 || packetType === 15) {
			throw new Error(`Invalid MQTT packet type ${packetType}`);
		}

		let multiplier = 1;
		let remainingLength = 0;
		let lenBytes = 0;
		let complete = false;
		while (offset + 1 + lenBytes < buffer.length && lenBytes < 4) {
			const encoded = buffer[offset + 1 + lenBytes] ?? 0;
			remainingLength += (encoded & 0x7f) * multiplier;
			lenBytes += 1;
			if ((encoded & 0x80) === 0) {
				complete = true;
				break;
			}
			multiplier *= 128;
		}
		if (!complete) {
			if (lenBytes === 4) {
				throw new Error('Malformed MQTT Remaining Length (exceeds 4 bytes)');
			}
			break;
		}

		const totalLen = 1 + lenBytes + remainingLength;
		if (totalLen > maxPacketBytes) {
			throw new Error(`MQTT packet length ${totalLen} exceeds maxPacketBytes (${maxPacketBytes})`);
		}
		if (offset + totalLen > buffer.length) break;

		const bodyStart = offset + 1 + lenBytes;
		const bodyEnd = offset + totalLen;
		const body = buffer.subarray(bodyStart, bodyEnd);
		offset = bodyEnd;

		if (packetType === 2) {
			if (flags !== 0 || body.length !== 2) {
				throw new Error('Malformed MQTT CONNACK packet');
			}
			packets.push({
				type: 'connack',
				sessionPresent: ((body[0] ?? 0) & 0x01) !== 0,
				returnCode: body[1] ?? 0
			});
		} else if (packetType === 3) {
			const dup = (header & 0x08) !== 0;
			const qosRaw = (header >> 1) & 0x03;
			if (qosRaw === 3) {
				throw new Error('Malformed MQTT PUBLISH with reserved QoS 3');
			}
			const qos: MqttQos = qosRaw === 1 ? 1 : qosRaw === 2 ? 2 : 0;
			const retain = (header & 0x01) !== 0;
			if (body.length < 2) {
				throw new Error('Malformed MQTT PUBLISH missing topic length');
			}
			const topicLen = ((body[0] ?? 0) << 8) | (body[1] ?? 0);
			let cursor = 2 + topicLen;
			if (topicLen === 0 || cursor > body.length) {
				throw new Error('Malformed MQTT PUBLISH topic');
			}
			const topic = decoder.decode(body.subarray(2, cursor));
			if (topic.includes('\0')) {
				throw new Error('Malformed MQTT PUBLISH topic containing NUL');
			}
			let packetId: number | undefined;
			if (qos > 0) {
				if (cursor + 2 > body.length) {
					throw new Error('Malformed MQTT PUBLISH missing packetId');
				}
				packetId = ((body[cursor] ?? 0) << 8) | (body[cursor + 1] ?? 0);
				if (packetId === 0) {
					throw new Error('Malformed MQTT PUBLISH with packetId 0');
				}
				cursor += 2;
			}
			const payload = body.slice(cursor);
			packets.push({
				type: 'publish',
				message: {
					topic,
					payload,
					qos,
					retain,
					dup,
					...(packetId !== undefined ? { packetId } : {})
				}
			});
		} else if (packetType === 4) {
			if (flags !== 0 || body.length !== 2) {
				throw new Error('Malformed MQTT PUBACK packet');
			}
			const packetId = ((body[0] ?? 0) << 8) | (body[1] ?? 0);
			if (packetId === 0) throw new Error('Malformed MQTT PUBACK with packetId 0');
			packets.push({ type: 'puback', packetId });
		} else if (packetType === 9) {
			if (flags !== 0 || body.length < 3) {
				throw new Error('Malformed MQTT SUBACK packet');
			}
			const packetId = ((body[0] ?? 0) << 8) | (body[1] ?? 0);
			if (packetId === 0) throw new Error('Malformed MQTT SUBACK with packetId 0');
			packets.push({ type: 'suback', packetId, returnCodes: [...body.subarray(2)] });
		} else if (packetType === 11) {
			if (flags !== 0 || body.length !== 2) {
				throw new Error('Malformed MQTT UNSUBACK packet');
			}
			const packetId = ((body[0] ?? 0) << 8) | (body[1] ?? 0);
			if (packetId === 0) throw new Error('Malformed MQTT UNSUBACK with packetId 0');
			packets.push({ type: 'unsuback', packetId });
		} else if (packetType === 13) {
			if (flags !== 0 || body.length !== 0) {
				throw new Error('Malformed MQTT PINGRESP packet');
			}
			packets.push({ type: 'pingresp' });
		} else {
			throw new Error(`Unsupported server-to-client MQTT packet type ${packetType}`);
		}
	}

	return {
		packets,
		remainder: offset < buffer.length ? new Uint8Array(buffer.subarray(offset)) : new Uint8Array(0)
	};
}

/** Connection lifecycle state for MqttWsClient. */
export type MqttWsState = 'disconnected' | 'connecting' | 'connected';

export type WebSocketLike = {
	binaryType: string;
	readonly readyState: number;
	send(data: Uint8Array<ArrayBuffer> | ArrayBuffer): void;
	close(code?: number, reason?: string): void;
	addEventListener(type: 'open' | 'error' | 'close', listener: () => void): void;
	addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
};

export type MqttWsClientOptions = {
	url: string;
	clientId?: string;
	cleanSession?: boolean;
	username?: string;
	password?: string;
	will?: MqttConnectOptions['will'];
	keepAliveSec?: number;
	reconnectDelayMs?: number;
	maxReconnectDelayMs?: number;
	maxPacketBytes?: number;
	createSocket?: (url: string, protocol: string) => WebSocketLike;
};

const defaultCreateSocket = (url: string, protocol: string): WebSocketLike => {
	if (typeof WebSocket === 'undefined') {
		throw new Error('WebSocket is not available in this runtime');
	}
	return new WebSocket(url, protocol);
};

function defaultClientId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return `fency-ws-${crypto.randomUUID().slice(0, 12)}`;
	}
	return `fency-ws-${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`;
}

/**
 * Reconnecting MQTT 3.1.1 over WebSockets client.
 * Note: outbound `publish()` with `qos: 1` writes a QoS 1 frame on the wire without client-side
 * retransmission queues; callers that require guaranteed delivery across disconnects should
 * re-publish from their state snapshot upon transitioning back to `'connected'`.
 */
export class MqttWsClient {
	private readonly url: string;
	private readonly clientId: string;
	private readonly cleanSession: boolean;
	private readonly username?: string;
	private readonly password?: string;
	private readonly will?: MqttConnectOptions['will'];
	private readonly keepAliveSec: number;
	private readonly reconnectDelayMs: number;
	private readonly maxReconnectDelayMs: number;
	private readonly maxPacketBytes: number;
	private readonly createSocket: (url: string, protocol: string) => WebSocketLike;

	private socket: WebSocketLike | null = null;
	private state: MqttWsState = 'disconnected';
	private closed = false;
	private nextPacketId = 1;
	private rxBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(0);
	private reconnectAttempt = 0;
	private awaitingPingresp = false;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private pingTimer: ReturnType<typeof setInterval> | null = null;

	private readonly subscriptions = new Map<string, 0 | 1>();
	private readonly messageListeners = new Set<(msg: MqttPublishMessage) => void>();
	private readonly stateListeners = new Set<(state: MqttWsState, error?: string) => void>();

	constructor(options: MqttWsClientOptions) {
		this.url = options.url;
		this.clientId = options.clientId ?? defaultClientId();
		this.cleanSession = options.cleanSession ?? true;
		this.username = options.username;
		this.password = options.password;
		this.will = options.will;
		this.keepAliveSec = Math.max(0, Math.trunc(options.keepAliveSec ?? 30));
		this.reconnectDelayMs = Math.max(0, options.reconnectDelayMs ?? 1000);
		this.maxReconnectDelayMs = Math.max(
			this.reconnectDelayMs,
			options.maxReconnectDelayMs ?? 15_000
		);
		this.maxPacketBytes = Math.max(
			1024,
			Math.trunc(options.maxPacketBytes ?? DEFAULT_MAX_PACKET_BYTES)
		);
		this.createSocket = options.createSocket ?? defaultCreateSocket;
	}

	getState(): MqttWsState {
		return this.state;
	}

	onMessage(listener: (msg: MqttPublishMessage) => void): () => void {
		this.messageListeners.add(listener);
		return () => this.messageListeners.delete(listener);
	}

	onState(listener: (state: MqttWsState, error?: string) => void): () => void {
		this.stateListeners.add(listener);
		return () => this.stateListeners.delete(listener);
	}

	private setState(next: MqttWsState, error?: string): void {
		if (this.state === next && !error) return;
		this.state = next;
		for (const listener of this.stateListeners) {
			try {
				listener(next, error);
			} catch {
				// Isolate listener failures so protocol state remains consistent.
			}
		}
	}

	private allocatePacketId(): number {
		const id = this.nextPacketId;
		this.nextPacketId = this.nextPacketId >= 65535 ? 1 : this.nextPacketId + 1;
		return id;
	}

	private clearPingTimer(): void {
		if (this.pingTimer) {
			clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
		this.awaitingPingresp = false;
	}

	private abortSocket(ws: WebSocketLike, error: string): void {
		if (this.socket !== ws) return;
		this.rxBuffer = new Uint8Array(0);
		this.clearPingTimer();
		this.setState('disconnected', error);
		try {
			ws.close(1002, error.slice(0, 120));
		} catch {
			// Ignore close errors.
		}
		if (this.socket === ws) {
			this.socket = null;
			if (!this.closed) this.scheduleReconnect();
		}
	}

	private safeSend(ws: WebSocketLike, data: Uint8Array<ArrayBuffer>): boolean {
		if (this.socket !== ws || ws.readyState !== 1) return false;
		try {
			ws.send(data);
			return true;
		} catch (err) {
			this.abortSocket(ws, err instanceof Error ? err.message : 'WebSocket send failed');
			return false;
		}
	}

	connect(): void {
		this.closed = false;
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		if (this.socket) return;
		this.openSocket();
	}

	subscribe(topic: string, qos: 0 | 1 = 1): void {
		validateTopicFilter(topic);
		this.subscriptions.set(topic, qos);
		if (this.state === 'connected' && this.socket) {
			this.safeSend(this.socket, encodeSubscribe(this.allocatePacketId(), [{ topic, qos }]));
		}
	}

	unsubscribe(topic: string): void {
		if (!this.subscriptions.delete(topic)) return;
		if (this.state === 'connected' && this.socket) {
			this.safeSend(this.socket, encodeUnsubscribe(this.allocatePacketId(), [topic]));
		}
	}

	publish(topic: string, payload: string | Uint8Array, qos: 0 | 1 = 0, retain = false): boolean {
		if (this.state !== 'connected' || !this.socket) return false;
		const packetId = qos > 0 ? this.allocatePacketId() : undefined;
		return this.safeSend(this.socket, encodePublish({ topic, payload, qos, retain, packetId }));
	}

	close(): void {
		this.closed = true;
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		this.clearPingTimer();
		if (this.socket) {
			const ws = this.socket;
			this.socket = null;
			try {
				if (this.state === 'connected' && ws.readyState === 1) ws.send(encodeDisconnect());
				ws.close();
			} catch {
				// Ignore close errors.
			}
		}
		this.rxBuffer = new Uint8Array(0);
		this.setState('disconnected');
	}

	private processChunk(ws: WebSocketLike, chunk: Uint8Array<ArrayBuffer>): void {
		if (this.socket !== ws || chunk.length === 0) return;

		if (this.rxBuffer.length + chunk.length > this.maxPacketBytes) {
			this.abortSocket(ws, `MQTT receive buffer exceeded ${this.maxPacketBytes} bytes`);
			return;
		}
		this.rxBuffer = this.rxBuffer.length ? concat(this.rxBuffer, chunk) : chunk;

		let packets: MqttPacket[];
		let remainder: Uint8Array<ArrayBuffer>;
		try {
			({ packets, remainder } = decodePackets(this.rxBuffer, this.maxPacketBytes));
		} catch (err) {
			this.abortSocket(ws, err instanceof Error ? err.message : 'Malformed MQTT packet');
			return;
		}
		this.rxBuffer = remainder;

		for (const packet of packets) {
			if (this.socket !== ws) return;
			this.awaitingPingresp = false;

			if (packet.type === 'connack') {
				if (this.state === 'connected') {
					this.abortSocket(ws, 'Received duplicate MQTT CONNACK');
					return;
				}
				if (packet.returnCode !== 0) {
					this.abortSocket(ws, `MQTT broker rejected connection (code ${packet.returnCode})`);
					return;
				}
				this.reconnectAttempt = 0;

				// Flush queued subscriptions and arm keepalive BEFORE notifying state listeners,
				// so re-entrant subscribe() or close() calls inside onState() behave cleanly.
				if (this.subscriptions.size > 0) {
					const filters = [...this.subscriptions.entries()].map(([topic, qos]) => ({
						topic,
						qos
					}));
					if (!this.safeSend(ws, encodeSubscribe(this.allocatePacketId(), filters))) return;
				}
				this.clearPingTimer();
				if (this.keepAliveSec > 0) {
					const intervalMs = Math.max(1, Math.floor(this.keepAliveSec * 0.75)) * 1000;
					this.pingTimer = setInterval(() => {
						if (this.socket !== ws || this.state !== 'connected') return;
						if (this.awaitingPingresp) {
							this.abortSocket(ws, 'MQTT keepalive timeout (missing PINGRESP)');
							return;
						}
						this.awaitingPingresp = true;
						this.safeSend(ws, encodePingreq());
					}, intervalMs);
				}

				this.setState('connected');
			} else if (packet.type === 'publish') {
				if (packet.message.qos === 1 && packet.message.packetId !== undefined) {
					if (!this.safeSend(ws, encodePuback(packet.message.packetId))) return;
				}
				for (const listener of this.messageListeners) {
					try {
						listener(packet.message);
					} catch {
						// Isolate consumer errors so remaining packets and listeners still run.
					}
				}
			} else if (packet.type === 'suback') {
				if (packet.returnCodes.includes(0x80)) {
					this.setState(this.state, 'MQTT broker rejected one or more subscriptions (SUBACK 0x80)');
				}
			}
		}
	}

	private openSocket(): void {
		this.setState('connecting');
		this.rxBuffer = new Uint8Array(0);
		this.clearPingTimer();
		let ws: WebSocketLike;
		try {
			ws = this.createSocket(this.url, 'mqtt');
		} catch (err) {
			this.setState(
				'disconnected',
				err instanceof Error ? err.message : 'Failed to open WebSocket'
			);
			this.scheduleReconnect();
			return;
		}
		ws.binaryType = 'arraybuffer';
		this.socket = ws;

		ws.addEventListener('open', () => {
			if (this.socket !== ws) return;
			try {
				const connectPkt = encodeConnect({
					clientId: this.clientId,
					cleanSession: this.cleanSession,
					keepAliveSec: this.keepAliveSec,
					username: this.username,
					password: this.password,
					will: this.will
				});
				this.safeSend(ws, connectPkt);
			} catch (err) {
				this.abortSocket(ws, err instanceof Error ? err.message : 'Invalid MQTT CONNECT options');
			}
		});

		ws.addEventListener('message', (ev) => {
			if (this.socket !== ws) return;
			if (ev.data instanceof ArrayBuffer) {
				this.processChunk(ws, new Uint8Array(ev.data));
			} else if (ArrayBuffer.isView(ev.data)) {
				this.processChunk(
					ws,
					new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice()
				);
			} else if (typeof Blob !== 'undefined' && ev.data instanceof Blob) {
				void ev.data
					.arrayBuffer()
					.then((buf) => {
						if (this.socket === ws) this.processChunk(ws, new Uint8Array(buf));
					})
					.catch(() => {
						if (this.socket === ws) this.abortSocket(ws, 'Failed to read WebSocket Blob frame');
					});
			}
		});

		ws.addEventListener('error', () => {
			// close event follows and triggers reconnect.
		});

		ws.addEventListener('close', () => {
			if (this.socket !== ws) return;
			this.socket = null;
			this.clearPingTimer();
			this.rxBuffer = new Uint8Array(0);
			this.setState('disconnected');
			if (!this.closed) this.scheduleReconnect();
		});
	}

	private scheduleReconnect(): void {
		if (this.closed || this.reconnectTimer) return;
		const exponent = Math.min(this.reconnectAttempt, 20);
		const delay =
			this.reconnectDelayMs <= 0
				? 0
				: Math.min(this.maxReconnectDelayMs, this.reconnectDelayMs * Math.pow(2, exponent));
		this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 20);
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			if (!this.closed && !this.socket) this.openSocket();
		}, delay);
	}
}
