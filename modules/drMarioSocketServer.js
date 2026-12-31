import { WebSocketServer } from 'ws';

// Dr Mario connections get their own WebSocketServer (sharing the app's one HTTP server) only so
// they can negotiate compression: a frame is ~10KB of JSON sent on every screen refresh, about
// 5 Mbps uncompressed. Each frame is nearly identical to the one before it, and permessage-deflate
// keeps its window across messages, so that drops to well under 0.2 Mbps with every frame still
// delivered -- the views count frames (e.g. their freeze lookback), so none are skipped.
//
// A hosting proxy may not pass compression through, so frames are also sent as only their changes
// (see public/js/framePatch.js), and don't depend on it.
//
// Tetris connections stay on the main, uncompressed server: their frames are 74 packed bytes,
// where compression would only cost CPU and a few hundred KB of memory per connection.

// Far above any real frame; bounds what one (compressed) message can expand to.
const MAX_PAYLOAD_BYTES = 1024 * 1024;

export function createDrMarioSocketServer() {
	return new WebSocketServer({
		clientTracking: false,
		noServer: true,
		maxPayload: MAX_PAYLOAD_BYTES,
		perMessageDeflate: true,
	});
}
