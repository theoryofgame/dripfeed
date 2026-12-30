import { parseDrMarioSessionPath } from '../modules/drMarioSocketPath.js';
import {
	isLoggedInPage,
	socketUrl,
} from '../public/producer/drmario/pageLogin.js';

const HTTPS = { protocol: 'https:', host: 'example.com' };

function parsedPage(path, secret) {
	return parseDrMarioSessionPath(
		new URL(socketUrl(HTTPS, path, secret)).pathname
	);
}

describe('Dr Mario page login', () => {
	it('tells the logged-in pages from the by-secret ones', () => {
		expect(isLoggedInPage('/room/drmario/producer')).toBe(true);
		expect(isLoggedInPage('/producer/drmario/producer.html')).toBe(false);
	});

	it('builds socket urls with or without a secret', () => {
		expect(socketUrl(HTTPS, 'speed/admin')).toBe(
			'wss://example.com/ws/room/drmario/speed/admin'
		);
		expect(
			socketUrl({ protocol: 'http:', host: 'localhost:5000' }, 'producer', 'S1')
		).toBe('ws://localhost:5000/ws/room/drmario/producer/S1');
	});

	it.each([
		['producer', 'is_drmario_producer', undefined],
		['u/some.host/producer', 'is_drmario_producer', 'some.host'],
		['speed/admin', 'is_drmario_speed_admin', undefined],
		['practice/admin', 'is_drmario_practice_admin', undefined],
	])('the server recognizes %s', (path, flag, host) => {
		const { speed_host_login, ...flags } = parsedPage(path);
		expect(speed_host_login).toBe(host);
		expect(Object.keys(flags).filter(key => flags[key])).toEqual([flag]);
	});

	it.each(['producer', 'speed/admin', 'practice/admin'])(
		'a secret in the path is not a session connection (%s)',
		path => expect(parsedPage(path, 'SECRET')).toBeNull()
	);

	it('leaves Tetris paths alone', () => {
		expect(parseDrMarioSessionPath('/ws/room/producer')).toBeNull();
		expect(parseDrMarioSessionPath('/ws/room/u/someone/producer')).toBeNull();
	});
});
