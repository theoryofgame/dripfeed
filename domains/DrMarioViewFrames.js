import { diff, patchMessage } from '../public/js/framePatch.js';

// Per-cell OCR details no view reads. They change constantly (capture noise, every virus's blink),
// so they would be most of what's sent. The producer still sends them, for the frame log.
const OCR_ONLY_KEYS = new Set(['distance', 'bestGuess', 'frame']);

function withoutOcrDetails(value) {
	if (Array.isArray(value)) return value.map(withoutOcrDetails);
	if (value === null || typeof value !== 'object') return value;

	const out = {};
	for (const key of Object.keys(value)) {
		if (!OCR_ONLY_KEYS.has(key)) out[key] = withoutOcrDetails(value[key]);
	}
	return out;
}

// Sends one player slot's Dr Mario frames to a room's views: a full frame the first time a view
// gets one, then only the changes (see public/js/framePatch.js). An unchanged frame still sends a
// message, as the views count frames. A view page loaded before patches existed doesn't ask for
// them (meta._patches, set by public/js/connection.js) and keeps getting full frames.
export default class DrMarioViewFrames {
	#slot;
	#last = null;
	#upToDate = new WeakSet(); // the views that have #last

	constructor(slot) {
		this.#slot = slot;
	}

	send(views, frame) {
		if (views.size === 0) return;

		const next = withoutOcrDetails(frame);
		const changes = patchMessage(diff(this.#last, next), this.#slot);
		this.#last = next;

		views.forEach(connection => {
			if (connection.meta._no_game_frames) return;

			if (this.#upToDate.has(connection)) {
				connection.send(changes);
				return;
			}

			connection.send(['frame', this.#slot, next]);
			if (connection.meta._patches) this.#upToDate.add(connection);
		});
	}
}
