// Zero-dependency MQTT 3.1.1 over WebSockets client (`Sec-WebSocket-Protocol: mqtt`) for
// OpenPiste Level 2 and Level 3 browser displays, venue TVs, and Node ingesters (§4.3).
// Works in browsers and Node 22+ with zero external packages.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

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

function encodeUtf8(value: string): Uint8Array {
	const bytes = encoder.encode(value);
	const out = new Uint8Array(2 + bytes.length);
	out[0] = (bytes.length >> 8) & 0xff;
	out[1] = bytes.length & 0xff;
	out.set(bytes, 2);
	return out;
}

function encodeBytes(bytes: Uint8Array): Uint8Array {
	const out = new Uint8Array(2 + bytes.length);
	out[0] = (bytes.length >> 8) & 0xff;
	out[1] = bytes.length & 0xff;
	out.set(bytes, 2);
	return out;
}

function encodeRemainingLength(length: number): Uint8Array {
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
	let flags = clean ? 0x02 : 0x00;

	const payloadParts: Uint8Array[] = [encodeUtf8(options.clientId)];
	if (options.will) {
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
	const parts: Uint8Array[] = [new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])];
	for (const filter of filters) {
		parts.push(encodeUtf8(filter.topic), new Uint8Array([filter.qos ?? 1]));
	}
	return wrapPacket(0x82, concat(...parts));
}

export function encodeUnsubscribe(packetId: number, topics: string[]): Uint8Array<ArrayBuffer> {
	const parts: Uint8Array[] = [new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])];
	for (const topic of topics) parts.push(encodeUtf8(topic));
	return wrapPacket(0xa2, concat(...parts));
}

export function encodePublish(options: {
	topic: string;
	payload: string | Uint8Array;
	qos?: 0 | 1;
	retain?: boolean;
	packetId?: number;
}): Uint8Array<ArrayBuffer> {
	const qos = options.qos ?? 0;
	const header = 0x30 | (qos << 1) | (options.retain ? 0x01 : 0x00);
	const payloadBytes =
		typeof options.payload === 'string' ? encoder.encode(options.payload) : options.payload;
	const topicBytes = encodeUtf8(options.topic);
	const idBytes =
		qos > 0
			? new Uint8Array([((options.packetId ?? 1) >> 8) & 0xff, (options.packetId ?? 1) & 0xff])
			: new Uint8Array(0);
	return wrapPacket(header, concat(topicBytes, idBytes, payloadBytes));
}

export function encodePuback(packetId: number): Uint8Array<ArrayBuffer> {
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
 * Returns decoded packets plus any trailing incomplete bytes for the next chunk.
 */
export function decodePackets(buffer: Uint8Array): {
	packets: MqttPacket[];
	remainder: Uint8Array<ArrayBuffer>;
} {
	const packets: MqttPacket[] = [];
	let offset = 0;

	while (offset < buffer.length) {
		if (offset + 2 > buffer.length) break;
		const header = buffer[offset] ?? 0;
		const packetType = header >> 4;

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
		if (!complete) break;

		const totalLen = 1 + lenBytes + remainingLength;
		if (offset + totalLen > buffer.length) break;

		const bodyStart = offset + 1 + lenBytes;
		const bodyEnd = offset + totalLen;
		const body = buffer.subarray(bodyStart, bodyEnd);
		offset = bodyEnd;

		if (packetType === 2 && body.length >= 2) {
			packets.push({
				type: 'connack',
				sessionPresent: ((body[0] ?? 0) & 0x01) !== 0,
				returnCode: body[1] ?? 0
			});
		} else if (packetType === 3 && body.length >= 2) {
			const dup = (header & 0x08) !== 0;
			const qosRaw = (header >> 1) & 0x03;
			const qos: MqttQos = qosRaw === 1 ? 1 : qosRaw === 2 ? 2 : 0;
			const retain = (header & 0x01) !== 0;
			const topicLen = ((body[0] ?? 0) << 8) | (body[1] ?? 0);
			let cursor = 2 + topicLen;
			if (cursor <= body.length) {
				const topic = decoder.decode(body.subarray(2, cursor));
				let packetId: number | undefined;
				if (qos > 0) {
					if (cursor + 2 > body.length) continue;
					packetId = ((body[cursor] ?? 0) << 8) | (body[cursor + 1] ?? 0);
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
			}
		} else if (packetType === 4 && body.length >= 2) {
			packets.push({
				type: 'puback',
				packetId: ((body[0] ?? 0) << 8) | (body[1] ?? 0)
			});
		} else if (packetType === 9 && body.length >= 2) {
			const packetId = ((body[0] ?? 0) << 8) | (body[1] ?? 0);
			packets.push({ type: 'suback', packetId, returnCodes: [...body.subarray(2)] });
		} else if (packetType === 11 && body.length >= 2) {
			packets.push({
				type: 'unsuback',
				packetId: ((body[0] ?? 0) << 8) | (body[1] ?? 0)
			});
		} else if (packetType === 13) {
			packets.push({ type: 'pingresp' });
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
	username?: string;
	password?: string;
	keepAliveSec?: number;
	reconnectDelayMs?: number;
	maxReconnectDelayMs?: number;
	createSocket?: (url: string, protocol: string) => WebSocketLike;
};

const defaultCreateSocket = (url: string, protocol: string): WebSocketLike => {
	if (typeof WebSocket === 'undefined') {
		throw new Error('WebSocket is not available in this runtime');
	}
	return new WebSocket(url, protocol);
};

export class MqttWsClient {
	private readonly url: string;
	private readonly clientId: string;
	private readonly username?: string;
	private readonly password?: string;
	private readonly keepAliveSec: number;
	private readonly reconnectDelayMs: number;
	private readonly maxReconnectDelayMs: number;
	private readonly createSocket: (url: string, protocol: string) => WebSocketLike;

	private socket: WebSocketLike | null = null;
	private state: MqttWsState = 'disconnected';
	private closed = false;
	private nextPacketId = 1;
	private rxBuffer = new Uint8Array(0);
	private reconnectAttempt = 0;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private pingTimer: ReturnType<typeof setInterval> | null = null;

	private readonly subscriptions = new Map<string, 0 | 1>();
	private readonly messageListeners = new Set<(msg: MqttPublishMessage) => void>();
	private readonly stateListeners = new Set<(state: MqttWsState, error?: string) => void>();

	constructor(options: MqttWsClientOptions) {
		this.url = options.url;
		this.clientId = options.clientId ?? `fency-ws-${Math.random().toString(36).slice(2, 10)}`;
		this.username = options.username;
		this.password = options.password;
		this.keepAliveSec = options.keepAliveSec ?? 30;
		this.reconnectDelayMs = options.reconnectDelayMs ?? 1000;
		this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? 15_000;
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
		for (const listener of this.stateListeners) listener(next, error);
	}

	private allocatePacketId(): number {
		const id = this.nextPacketId;
		this.nextPacketId = this.nextPacketId >= 65535 ? 1 : this.nextPacketId + 1;
		return id;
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
		this.subscriptions.set(topic, qos);
		if (this.state === 'connected' && this.socket) {
			this.socket.send(encodeSubscribe(this.allocatePacketId(), [{ topic, qos }]));
		}
	}

	unsubscribe(topic: string): void {
		if (!this.subscriptions.delete(topic)) return;
		if (this.state === 'connected' && this.socket) {
			this.socket.send(encodeUnsubscribe(this.allocatePacketId(), [topic]));
		}
	}

	publish(topic: string, payload: string | Uint8Array, qos: 0 | 1 = 0, retain = false): boolean {
		if (this.state !== 'connected' || !this.socket) return false;
		const packetId = qos > 0 ? this.allocatePacketId() : undefined;
		this.socket.send(encodePublish({ topic, payload, qos, retain, packetId }));
		return true;
	}

	close(): void {
		this.closed = true;
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		if (this.pingTimer) {
			clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
		if (this.socket) {
			try {
				if (this.state === 'connected') this.socket.send(encodeDisconnect());
				this.socket.close();
			} catch {
				// Ignore close errors.
			}
			this.socket = null;
		}
		this.rxBuffer = new Uint8Array(0);
		this.setState('disconnected');
	}

	private openSocket(): void {
		this.setState('connecting');
		this.rxBuffer = new Uint8Array(0);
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
			ws.send(
				encodeConnect({
					clientId: this.clientId,
					keepAliveSec: this.keepAliveSec,
					username: this.username,
					password: this.password
				})
			);
		});

		ws.addEventListener('message', (ev) => {
			if (this.socket !== ws) return;
			let chunk: Uint8Array<ArrayBuffer> | null = null;
			if (ev.data instanceof ArrayBuffer) {
				chunk = new Uint8Array(ev.data);
			} else if (ev.data instanceof Uint8Array) {
				chunk = new Uint8Array(ev.data);
			}
			if (!chunk || chunk.length === 0) return;

			this.rxBuffer = this.rxBuffer.length ? concat(this.rxBuffer, chunk) : chunk;
			const { packets, remainder } = decodePackets(this.rxBuffer);
			this.rxBuffer = remainder;

			for (const packet of packets) {
				if (packet.type === 'connack') {
					if (packet.returnCode !== 0) {
						this.setState(
							'disconnected',
							`MQTT broker rejected connection (code ${packet.returnCode})`
						);
						ws.close();
						return;
					}
					this.reconnectAttempt = 0;
					this.setState('connected');
					if (this.subscriptions.size > 0) {
						const filters = [...this.subscriptions.entries()].map(([topic, qos]) => ({
							topic,
							qos
						}));
						ws.send(encodeSubscribe(this.allocatePacketId(), filters));
					}
					if (this.pingTimer) clearInterval(this.pingTimer);
					if (this.keepAliveSec > 0) {
						this.pingTimer = setInterval(
							() => {
								if (this.socket === ws && this.state === 'connected') {
									ws.send(encodePingreq());
								}
							},
							Math.max(5, Math.floor(this.keepAliveSec * 0.75)) * 1000
						);
					}
				} else if (packet.type === 'publish') {
					if (packet.message.qos === 1 && packet.message.packetId !== undefined) {
						ws.send(encodePuback(packet.message.packetId));
					}
					for (const listener of this.messageListeners) listener(packet.message);
				}
			}
		});

		ws.addEventListener('error', () => {
			// close event follows and triggers reconnect.
		});

		ws.addEventListener('close', () => {
			if (this.socket !== ws) return;
			this.socket = null;
			if (this.pingTimer) {
				clearInterval(this.pingTimer);
				this.pingTimer = null;
			}
			this.setState('disconnected');
			if (!this.closed) this.scheduleReconnect();
		});
	}

	private scheduleReconnect(): void {
		if (this.closed || this.reconnectTimer) return;
		const delay = Math.min(
			this.maxReconnectDelayMs,
			this.reconnectDelayMs * Math.pow(2, this.reconnectAttempt)
		);
		this.reconnectAttempt += 1;
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			if (!this.closed && !this.socket) this.openSocket();
		}, delay);
	}
}
