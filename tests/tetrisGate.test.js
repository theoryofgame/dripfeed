import { jest } from '@jest/globals';
import {
	createTetrisGate,
	isTetrisPath,
	isTetrisSocketPath,
} from '../modules/tetrisGate.js';

describe('isTetrisPath', () => {
	it.each([
		'/room/admin',
		'/room/producer',
		'/room/emu',
		'/room/u/player1/producer',
		'/room/u/player1/view/ctwc',
		'/room/view/classic',
		'/view/classic/SECRET',
		'/view/profile_card/player1',
		'/replay/classic/1',
		'/stats/scores',
		'/stats/report_game/SECRET',
		'/STATS/scores',
		'/%73tats/scores',
		'//stats/scores',
		'/emu',
		'/emu/index.html',
		'/producer',
		'/producer/',
		'/producer/index.html',
		'/producer/remote_calibration.html',
		'/remote_calibration',
		'/views/1p/classic.html',
		'/views/mp/ctwc.html',
		'/docs/',
		'/api/games/1',
		'/api/user/scores',
		'/api/recommendation',
		'/settings/set_pb',
		'/system/qual/name/start',
		'/%E0%A4%A',
	])('blocks %s', path => {
		expect(isTetrisPath(path)).toBe(true);
	});

	it.each([
		'/',
		'/privacy',
		'/terms',
		'/renderers',
		'/settings',
		'/settings/update_profile',
		'/settings/clear_session',
		'/auth/login',
		'/auth/twitch/callback',
		'/api/is_public_server',
		'/system/import-local-users',
		'/room/drmario/producer',
		'/room/drmario/speed_admin',
		'/room/drmario/practice_admin',
		'/view/drmario_versus_drmc/SECRET',
		'/views/1p/drmario_speed.html',
		'/views/1p/drmario_speed.webp',
		'/producer/drmario/producer.html',
		'/producer/drmario/harness.html',
		'/producer/drmario/RoundTracker.js',
		'/producer/MediaUtils.js',
		'/js/connection.js',
		'/js/BinaryFrame.js',
		'/vendor/bulma.1.0.4.min.css',
		'/favicon.ico',
	])('leaves %s alone', path => {
		expect(isTetrisPath(path)).toBe(false);
	});
});

describe('isTetrisSocketPath', () => {
	it.each([
		'/ws/replay/classic/1',
		'/ws/view/classic/SECRET',
		'/ws/room/producer',
		'/ws/room/producer/SECRET',
		'/ws/room/u/player1/producer/SECRET',
		'/ws/room/admin',
		'/ws/room/emu',
		'/anything',
	])('refuses %s', path => {
		expect(isTetrisSocketPath(path)).toBe(true);
	});

	it.each([
		'/ws/view/drmario/drmario_speed/SECRET',
		'/ws/room/drmario/producer/SECRET',
		'/ws/room/drmario/producer',
		'/ws/room/drmario/u/player1/producer',
		'/ws/room/drmario/speed/admin',
		'/ws/room/drmario/practice/admin/SECRET',
	])('accepts %s', path => {
		expect(isTetrisSocketPath(path)).toBe(false);
	});
});

describe('createTetrisGate', () => {
	function run(enabled, path) {
		const next = jest.fn();
		const res = { status: jest.fn(() => res), send: jest.fn() };
		createTetrisGate(enabled)({ path }, res, next);
		return { next, res };
	}

	it('answers 404 for Tetris when off', () => {
		const { next, res } = run(false, '/room/producer');
		expect(res.status).toHaveBeenCalledWith(404);
		expect(next).not.toHaveBeenCalled();
	});

	it('lets Dr. Mario through when off, and everything when on', () => {
		expect(run(false, '/room/drmario/producer').next).toHaveBeenCalled();
		expect(run(true, '/room/producer').next).toHaveBeenCalled();
	});
});
