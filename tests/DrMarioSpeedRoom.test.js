import EventEmitter from 'node:events';
import { jest } from '@jest/globals';
import User from '../domains/User.js';
import UserDAO from '../daos/UserDAO.js';

const EXPIRY_MS = 30 * 60 * 1000;

function makeUser(id) {
	return new User({ id, login: `player${id}`, secret: `PLAYER${id}` });
}

function makeConn(user) {
	const conn = new EventEmitter();
	conn.user = user;
	conn.meta = {};
	conn.sent = [];
	conn.send = message => conn.sent.push(message);
	conn.close = () => conn.emit('close');
	conn.kick = jest.fn(conn.close);
	return conn;
}

function lastState(admin) {
	return admin.sent.filter(([type]) => type === 'state').at(-1)[1];
}

function viewFrames(view) {
	return view.sent.filter(([type]) => type === 'frame');
}

describe('DrMarioSpeedRoom joining by host login', () => {
	let host, player, room, admin, view;

	beforeEach(() => {
		jest.useFakeTimers();
		jest.spyOn(console, 'log').mockImplementation(() => {});
		host = makeUser(1);
		player = makeUser(2);
		room = host.getDrMarioSpeedRoom();
		admin = makeConn(host);
		view = makeConn(host);
		host.addConnection(admin);
		host.addConnection(view);
		room.setAdmin(admin);
		room.addView(view);
	});

	afterEach(() => {
		jest.clearAllTimers();
		jest.useRealTimers();
		jest.restoreAllMocks();
	});

	function join(user, speed_host = host) {
		const conn = makeConn(user);
		user.setDrMarioProducerConnection(conn, { speed_host });
		return conn;
	}

	it('lists a joined player but relays nothing until they get a slot', () => {
		const conn = join(player);
		expect(lastState(admin).joined).toEqual([
			expect.objectContaining({ id: 2, login: 'player2' }),
		]);
		expect(lastState(admin).hostLogin).toBe('player1');

		conn.emit('message', { level: 1 });
		expect(viewFrames(view)).toEqual([]);

		admin.emit('message', ['assignPlayer', 1, 2]);
		conn.emit('message', { level: 2 });
		expect(viewFrames(view)).toEqual([['frame', 1, { level: 2 }]]);
		expect(lastState(admin).players[1]).toEqual({
			id: 2,
			login: 'player2',
			connected: true,
		});
	});

	it('passes practice mode to views, including one that connects later', () => {
		admin.emit('message', ['setPracticeMode', true]);
		expect(room.getState().practiceMode).toBe(true);

		const sent = [];
		const late = new EventEmitter();
		late.send = message => sent.push(message);
		late.close = late.kick = () => {};
		room.addView(late);
		const commands = sent.map(([command]) => command);
		expect(sent).toContainEqual(['setPracticeMode', true]);
		expect(commands.indexOf('setPracticeMode')).toBeLessThan(
			commands.indexOf('setLevelSet')
		);

		admin.emit('message', ['setPracticeMode', false]);
		expect(sent.at(-1)).toEqual(['setPracticeMode', false]);
	});

	it('drops levels past 24 from a level set, and ignores one with nothing left', () => {
		admin.emit('message', ['setLevelSet', [23, 24, 25, 26]]);
		expect(room.levelSet).toEqual([23, 24]);
		admin.emit('message', ['setLevelSet', [25]]);
		expect(room.levelSet).toEqual([23, 24]);
	});

	it('never exposes a secret to the admin', () => {
		join(player);
		admin.emit('message', ['assignPlayer', 0, 2]);
		expect(JSON.stringify(admin.sent)).not.toContain('PLAYER2');
	});

	it('only assigns players who joined', () => {
		admin.emit('message', ['assignPlayer', 0, 2]);
		expect(room.players[0].user).toBeNull();
	});

	it('keeps the slot through a disconnect and resumes on rejoining', () => {
		const conn = join(player);
		admin.emit('message', ['assignPlayer', 0, 2]);

		conn.close();
		expect(lastState(admin).joined).toEqual([]);
		expect(lastState(admin).players[0]).toMatchObject({
			id: 2,
			connected: false,
		});

		const again = join(player);
		expect(lastState(admin).players[0].connected).toBe(true);
		again.emit('message', { level: 3 });
		expect(viewFrames(view)).toEqual([['frame', 0, { level: 3 }]]);
	});

	it('keeps the slot when a second connection replaces the first', () => {
		join(player);
		admin.emit('message', ['assignPlayer', 0, 2]);
		join(player).emit('message', { level: 4 });

		expect(viewFrames(view)).toHaveLength(1);
		expect(lastState(admin).joined).toHaveLength(1);
	});

	it('leaves the race on reconnecting without the host', () => {
		join(player);
		admin.emit('message', ['assignPlayer', 0, 2]);

		join(player, null).emit('message', { level: 5 });
		expect(viewFrames(view)).toEqual([]);
		expect(lastState(admin).joined).toEqual([]);
		expect(lastState(admin).players[0].id).toBeNull();
	});

	it('moves a player between slots rather than putting them in both', () => {
		const conn = join(player);
		admin.emit('message', ['assignPlayer', 0, 2]);
		admin.emit('message', ['assignPlayer', 1, 2]);
		expect(lastState(admin).players.map(({ id }) => id)).toEqual([null, 2]);

		conn.emit('message', { level: 6 });
		expect(viewFrames(view)).toEqual([['frame', 1, { level: 6 }]]);
	});

	it('clears a slot, leaving the player joined', () => {
		const conn = join(player);
		admin.emit('message', ['assignPlayer', 0, 2]);
		admin.emit('message', ['clearPlayer', 0]);
		conn.emit('message', { level: 7 });

		expect(viewFrames(view)).toEqual([]);
		expect(lastState(admin).joined).toHaveLength(1);
	});

	it('does not expire a slotted player who has not connected, while the host is around', async () => {
		jest.spyOn(UserDAO, 'getUserBySecret').mockResolvedValue(player);
		const expired = jest.fn();
		player.on('expired', expired);

		await room.setPlayer(0, 'PLAYER2');
		jest.advanceTimersByTime(EXPIRY_MS * 2 + 1);
		expect(expired).not.toHaveBeenCalled();

		join(player, null).emit('message', { level: 8 });
		expect(viewFrames(view)).toHaveLength(1);
	});

	it('does not expire a host whose players are waiting, but does once they leave', () => {
		const expired = jest.fn();
		host.on('expired', expired);
		const conn = join(player);
		admin.close();
		view.close();

		jest.advanceTimersByTime(EXPIRY_MS + 1);
		expect(expired).not.toHaveBeenCalled();

		conn.close();
		jest.advanceTimersByTime(EXPIRY_MS + 1);
		expect(expired).toHaveBeenCalledTimes(1);
	});
});
