import config from './config.js';

// The login buttons to offer. A provider only counts once its app credentials are configured;
// without them its button leads to an error page on the provider's own site.
const PROVIDERS = [
	{ id: 'twitch', name: 'Twitch', required: ['client_id', 'client_secret'] },
	{ id: 'discord', name: 'Discord', required: ['client_id', 'client_secret'] },
	{
		id: 'google',
		name: 'Google',
		required: ['client_id', 'client_secret', 'redirect_url'],
	},
];

export function getLoginProviders(get = key => config.get(key)) {
	return PROVIDERS.filter(({ id, required }) =>
		required.every(key => get(`auth.${id}.${key}`))
	).map(({ id, name }) => ({ id, name }));
}
