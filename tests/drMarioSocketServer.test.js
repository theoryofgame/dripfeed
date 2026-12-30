import { createServer } from 'http';
import WebSocket from 'ws';
import { createDrMarioSocketServer } from '../modules/drMarioSocketServer.js';

const FRAMES = 60;

function makeFrame(i) {
	return {
		layout: 'versus',
		i,
		board: Array.from({ length: 256 }, (_, cell) => ({
			type: 'virus',
			color: ['red', 'blue', 'yellow'][(cell * 7) % 3],
			frame: i % 2,
		})),
	};
}

describe('createDrMarioSocketServer', () => {
	let server, wss, port;

	beforeEach(async () => {
		server = createServer();
		wss = createDrMarioSocketServer();
		server.on('upgrade', (request, socket, head) => {
			wss.handleUpgrade(request, socket, head, ws =>
				wss.emit('connection', ws, request)
			);
		});
		await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
		port = server.address().port;
	});

	afterEach(() => new Promise(resolve => server.close(resolve)));

	it('relays every frame in order, in a small fraction of the bytes', async () => {
		const sent = Array.from({ length: FRAMES }, (_, i) =>
			JSON.stringify(makeFrame(i))
		);
		let bytesUp = 0;

		// Echoes each frame, so both the producer and the view direction are covered.
		wss.on('connection', (ws, request) => {
			ws.on('message', message => {
				bytesUp = request.socket.bytesRead;
				ws.send(message.toString());
			});
		});

		const client = new WebSocket(`ws://127.0.0.1:${port}`);
		const received = [];
		await new Promise((resolve, reject) => {
			client.on('error', reject);
			client.on('open', () => sent.forEach(frame => client.send(frame)));
			client.on('message', message => {
				received.push(message.toString());
				if (received.length === FRAMES) resolve();
			});
		});

		const rawBytes = sent.reduce((total, frame) => total + frame.length, 0);
		const bytesDown = client._socket.bytesRead;
		client.terminate();

		expect(received).toEqual(sent);
		expect(bytesUp).toBeLessThan(rawBytes / 10);
		expect(bytesDown).toBeLessThan(rawBytes / 10);
	});

	it('still serves a client that does not support compression', async () => {
		wss.on('connection', ws => ws.send('hello'));

		const client = new WebSocket(`ws://127.0.0.1:${port}`, {
			perMessageDeflate: false,
		});
		const message = await new Promise((resolve, reject) => {
			client.on('error', reject);
			client.on('message', data => resolve(data.toString()));
		});
		client.terminate();

		expect(message).toBe('hello');
	});
});
