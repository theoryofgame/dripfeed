// How the producer and admin pages identify their user to the server. Each page is served at two
// addresses:
// - /room/drmario/<page>: needs a login, and the login is all the websocket needs too.
// - /producer/drmario/<page>.html: no login; the user pastes their secret, which goes in the
//   websocket URL. (A public server redirects these to the first kind, see modules/app.js.)

export function isLoggedInPage(pathname) {
	return pathname.startsWith('/room/drmario/');
}

// path: what to connect to under /ws/room/drmario/, e.g. 'speed/admin'. No secret = by login.
export function socketUrl({ protocol, host }, path, secret = null) {
	const wsProtocol = /^https/i.test(protocol) ? 'wss:' : 'ws:';
	const suffix = secret ? `/${secret}` : '';
	return `${wsProtocol}//${host}/ws/room/drmario/${path}${suffix}`;
}

// Shows the page's [data-login-only] parts instead of its [data-secret-only] ones, with the
// user's login in [data-login]. Returns whether this is a logged-in page.
export function setUpPageLogin() {
	if (!isLoggedInPage(location.pathname)) return false;

	document
		.querySelectorAll('[data-secret-only]')
		.forEach(el => (el.hidden = true));
	document
		.querySelectorAll('[data-login-only]')
		.forEach(el => (el.hidden = false));

	fetch('/api/is_public_server')
		.then(res => res.json())
		.then(({ login }) => {
			document
				.querySelectorAll('[data-login]')
				.forEach(el => (el.textContent = login ?? '(logged out)'));
		})
		.catch(() => {}); // only a label

	return true;
}
