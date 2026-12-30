// Which Dr Mario page a logged-in (session, no secret in the URL) websocket comes from, as the
// same request flags the secret-based routes in routes/websocket.js set. null: not one of ours.
export function parseDrMarioSessionPath(pathname) {
	const m = pathname.match(
		/^\/ws\/room\/drmario\/(?:(?:u\/([^/]+)\/)?(producer)|(speed|practice)\/admin)\/?$/
	);

	if (!m) return null;

	const [, speed_host_login, producer, admin] = m;

	return {
		is_drmario_producer: !!producer,
		is_drmario_speed_admin: admin === 'speed',
		is_drmario_practice_admin: admin === 'practice',
		speed_host_login,
	};
}
