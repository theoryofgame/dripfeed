// Drip Feed is a Dr. Mario site, but the Tetris side of NestrisChamps is all still in the code (it
// keeps upstream merges simple). Unless ENABLE_TETRIS is set, these keep it unreachable: no pages,
// no game or score APIs, no WebSocket connections.

// Pages and endpoints that only serve Tetris. Scripts and images aren't listed: without the pages
// and the connections they do nothing, and the Dr. Mario pages share some of them.
const TETRIS_PATHS = [
	/^\/room(\/(?!drmario\/)|$)/,
	/^\/view\/(?!drmario_)/,
	/^\/(replay|stats|emu|docs|tools|fun|remote_calibration)(\/|$)/,
	/^\/producer(\/([^/]+\.html)?)?$/,
	/^\/views\/(?!1p\/drmario_).*\.html$/,
	/^\/api\/(recommendation|files|games|user)(\/|$)/,
	/^\/settings\/set_pb\/?$/,
	/^\/system\/qual\//,
];

export function isTetrisPath(pathname) {
	let path;
	try {
		path = decodeURIComponent(pathname);
	} catch (_err) {
		return true; // malformed, so not one of ours
	}

	// Express matches some routes case-insensitively, and so does the disk on Windows
	path = path.replace(/[\\/]+/g, '/').toLowerCase();

	return TETRIS_PATHS.some(re => re.test(path));
}

// The other way around for sockets: everything Dr. Mario is in its own namespace, so anything
// outside it is refused.
export function isTetrisSocketPath(pathname) {
	return !/^\/ws\/(view|room)\/drmario\//.test(pathname);
}

export function createTetrisGate(enabled) {
	return (req, res, next) => {
		if (enabled || !isTetrisPath(req.path)) {
			next();
			return;
		}

		res.status(404).send('Not Found');
	};
}
