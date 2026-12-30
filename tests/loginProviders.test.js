import { getLoginProviders } from '../modules/loginProviders.js';

const idsFor = values =>
	getLoginProviders(key => values[key] || '').map(({ id }) => id);

describe('getLoginProviders', () => {
	it('offers nothing when nothing is configured', () => {
		expect(idsFor({})).toEqual([]);
	});

	it('offers only the configured provider', () => {
		expect(
			idsFor({
				'auth.twitch.client_id': 'id',
				'auth.twitch.client_secret': 'secret',
			})
		).toEqual(['twitch']);
	});

	it('leaves out a provider missing part of its settings', () => {
		expect(
			idsFor({
				'auth.discord.client_id': 'id',
				'auth.google.client_id': 'id',
				'auth.google.client_secret': 'secret',
			})
		).toEqual([]);
	});

	it('offers all three once each is fully configured', () => {
		expect(getLoginProviders(() => 'value')).toEqual([
			{ id: 'twitch', name: 'Twitch' },
			{ id: 'discord', name: 'Discord' },
			{ id: 'google', name: 'Google' },
		]);
	});
});
