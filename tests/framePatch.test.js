import { jest } from '@jest/globals';
import { createServer } from 'http';
import WebSocket, { WebSocketServer } from 'ws';
import ServerConnection from '../modules/Connection.js';
import { parseFrameLog } from '../modules/DrMarioFrameLog.js';
import User from '../domains/User.js';
import BrowserConnection from '../public/js/connection.js';
import { applyPatch, diff } from '../public/js/framePatch.js';

const overTheWire = value =>
	value === undefined ? undefined : JSON.parse(JSON.stringify(value));

describe('diff / applyPatch', () => {
	it.each([
		['nothing', { a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }],
		['a nested value', { a: [1, { b: 2 }] }, { a: [1, { b: 3 }] }],
		['a value to null', { a: { b: 1 } }, { a: null }],
		['null to a value', { a: null }, { a: [[1], [2]] }],
		['to false, 0 and empty', { a: 1, b: 1, c: 1 }, { a: false, b: 0, c: '' }],
		['added and removed keys', { a: 1, b: 2 }, { b: 2, c: { d: 1 } }],
		['an array that changed length', { a: [1, 2] }, { a: [1] }],
		['an array to an object', { a: [1] }, { a: { 0: 1 } }],
		['a value to undefined', { a: 1, b: 1 }, { a: undefined, b: 1 }],
		['undefined to a value', { a: undefined }, { a: 1 }],
		['a whole frame', null, { a: 1 }],
	])('carries over %s', (_name, before, after) => {
		const start = overTheWire(before);
		const patched = applyPatch(start, overTheWire(diff(before, after)));
		expect(patched).toEqual(overTheWire(after));
		expect(start).toEqual(overTheWire(before)); // never modified
	});

	it('is undefined when nothing changed', () => {
		expect(diff({ a: [{ b: null }] }, { a: [{ b: null }] })).toBeUndefined();
	});

	it.each([
		['a prototype', { a: 1 }, '{"__proto__":{"polluted":[1]}}'],
		['an array index out of range', [1], '{"999999999":[1]}'],
		['an array length', [1], '{"length":[999999999]}'],
		['a missing key', { a: 1 }, '{"b":{"c":[1]}}'],
		['an inherited key', { a: 1 }, '{"constructor":{"polluted":[1]}}'],
	])('refuses a patch into %s', (_name, before, patch) => {
		expect(() => applyPatch(before, JSON.parse(patch))).toThrow(TypeError);
		expect({}.polluted).toBeUndefined();
	});
});

function cell(col, row, distance = 0) {
	return {
		type: 'virus',
		color: 'red',
		frame: distance % 2,
		col,
		row,
		distance,
	};
}

function makeFrame(i, player = 'one') {
	return {
		layout: 'versus',
		playerNames: { player1: player },
		player1: {
			virus: 80 - Math.floor(i / 10),
			// Only the OCR details change from frame to frame, apart from the falling piece.
			board: Array.from({ length: 16 }, (_, row) =>
				Array.from({ length: 8 }, (_, col) =>
					row === i % 16 && col === 3
						? { type: 'pill', shape: 'left', color: 'blue', col, row }
						: cell(col, row, (i + col) % 5)
				)
			),
		},
		player2: { board: null },
	};
}

function asViewed(frame) {
	return JSON.parse(
		JSON.stringify(frame, (key, value) =>
			['distance', 'frame'].includes(key) ? undefined : value
		)
	);
}

// Both ends for real, except that nothing compresses the messages.
describe('Dr Mario frames from producer page to view', () => {
	let server, wss, base, user, clients, originalWebSocket;

	beforeEach(async () => {
		jest.spyOn(console, 'log').mockImplementation(() => {});
		originalWebSocket = globalThis.WebSocket;
		globalThis.WebSocket = WebSocket;
		clients = [];
		user = new User({ id: 1, login: 'one', secret: 'ONE' });
		server = createServer();
		wss = new WebSocketServer({ server, perMessageDeflate: false });
		wss.on('connection', (ws, request) => {
			const url = new URL(request.url, 'ws://localhost');
			const connection = new ServerConnection(user, ws, url.searchParams);
			if (url.pathname.startsWith('/ws/view/')) {
				user.getDrMarioPrivateRoom().addView(connection);
			} else {
				user.setDrMarioProducerConnection(connection);
			}
		});
		await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
		base = `ws://127.0.0.1:${server.address().port}/ws`;
	});

	afterEach(async () => {
		clients.forEach(client => client.close());
		wss.clients.forEach(ws => ws.terminate());
		await new Promise(resolve => server.close(resolve));
		user._onExpired(); // stops its expiry timer
		globalThis.WebSocket = originalWebSocket;
		jest.restoreAllMocks();
	});

	async function until(condition) {
		for (let i = 0; i < 400 && !condition(); i++) {
			await new Promise(resolve => setTimeout(resolve, 5));
		}
		expect(condition()).toBe(true);
	}

	async function connect(path) {
		const client = new BrowserConnection(`${base}${path}`);
		clients.push(client);
		client.frames = [];
		client.bytes = 0;
		client.onMessage = ([type, slot, frame]) => {
			if (type === 'frame') client.frames.push([slot, frame]);
		};
		let ready = false;
		client.onInit = () => (ready = true);
		client.socket.addEventListener('message', event => {
			client.bytes += event.data.length;
		});
		await until(() => ready);
		return client;
	}

	it('delivers every frame, in a small fraction of the bytes', async () => {
		const view = await connect('/view/drmario/drmario_versus/ONE');
		const producer = await connect('/room/drmario/producer');
		const frames = Array.from({ length: 120 }, (_, i) => makeFrame(i));
		frames.push(frames.at(-1)); // unchanged, but still delivered

		frames.forEach(frame => producer.sendFrame(frame));
		await until(() => view.frames.length === frames.length);

		expect(view.frames).toEqual(frames.map(f => [0, asViewed(f)]));
		expect(view.bytes).toBeLessThan(JSON.stringify(frames).length / 25);

		// The frame log keeps the OCR details the views don't get.
		const logged = parseFrameLog(user.getDrMarioProducer().frameLog.export());
		expect(logged.map(({ f }) => f)).toEqual(
			frames.slice(0, -1).map(overTheWire)
		);
	});

	it('starts a view that joins midway with a full frame', async () => {
		const early = await connect('/view/drmario/drmario_versus/ONE');
		const producer = await connect('/room/drmario/producer');
		producer.sendFrame(makeFrame(0));
		producer.sendFrame(makeFrame(1));
		await until(() => early.frames.length === 2);

		const late = await connect('/view/drmario/drmario_versus/ONE');
		producer.sendFrame(makeFrame(2));
		await until(() => early.frames.length === 3 && late.frames.length === 1);

		expect(late.frames[0]).toEqual([0, asViewed(makeFrame(2))]);
		expect(early.frames[2]).toEqual([0, asViewed(makeFrame(2))]);
	});

	it('recovers when either side reconnects', async () => {
		const view = await connect('/view/drmario/drmario_versus/ONE');
		const producer = await connect('/room/drmario/producer');
		producer.sendFrame(makeFrame(0));
		await until(() => view.frames.length === 1);

		for (const client of [producer, view]) {
			let ready = false;
			client.onInit = () => (ready = true);
			client.connect();
			await until(() => ready);
			await until(() => user.getDrMarioPrivateRoom().views.size === 1);

			view.frames.length = 0;
			producer.sendFrame(makeFrame(5));
			producer.sendFrame(makeFrame(6));
			await until(() => view.frames.length === 2);
			expect(view.frames[1]).toEqual([0, asViewed(makeFrame(6))]);
		}
	});

	it('keeps sending full frames to a page loaded before patches', async () => {
		const old = new WebSocket(`${base}/view/drmario/drmario_versus/ONE`);
		const types = [];
		old.on('message', data => types.push(JSON.parse(data)[0]));
		await until(() => types.includes('setLogin'));

		const producer = await connect('/room/drmario/producer');
		producer.sendFrame(makeFrame(0));
		producer.sendFrame(makeFrame(1));
		await until(() => types.filter(type => type === 'frame').length === 2);
		expect(types).not.toContain('framePatch');
	});

	it('kicks a producer whose frame keeps growing', async () => {
		const producer = await connect('/room/drmario/producer');
		let reason;
		producer.onKicked = r => (reason = r);
		producer.sendFrame({ a: 'x'.repeat(60_000) });
		producer.sendFrame({ a: 'x'.repeat(60_000), b: 'x'.repeat(60_000) });
		await until(() => reason === 'frame_too_large');
	});
});
