// Dr Mario frames are ~10-20KB of JSON sent on every screen refresh, nearly all of it the same as
// the frame before. So after a first full frame, only what changed is sent (websocket compression
// would do much the same, but a hosting proxy may not pass it through). Shared by the server and
// the browser, in both directions: producer -> server and server -> view.
//
// A patch mirrors the value's own structure: {key: patch} descends into an object or array,
// [value] replaces what's there, 0 removes the key, and undefined means nothing changed.
//   {"player1":{"board":{"3":{"4":{"type":["pill"],"color":["red"]}}}}}

export const FRAME_PATCH = 'framePatch';

// Own and enumerable, so not an array's length.
const has = (value, key) =>
	Object.prototype.propertyIsEnumerable.call(value, key);
const isObject = value => value !== null && typeof value === 'object';

// The message carrying `patch`, for a player slot when there is one. JSON has no undefined, so an
// unchanged frame's patch is left off.
export function patchMessage(patch, ...slot) {
	return patch === undefined
		? [FRAME_PATCH, ...slot]
		: [FRAME_PATCH, ...slot, patch];
}

export function diff(before, after) {
	if (before === after) return undefined;

	if (
		!isObject(before) ||
		!isObject(after) ||
		Array.isArray(before) !== Array.isArray(after) ||
		(Array.isArray(before) && before.length !== after.length)
	) {
		return [after];
	}

	let patch;

	for (const key of Object.keys(after)) {
		// An undefined value isn't sent in JSON at all, so it counts as a missing key.
		if (after[key] === undefined) continue;
		const sub =
			has(before, key) && before[key] !== undefined
				? diff(before[key], after[key])
				: [after[key]];
		if (sub !== undefined) (patch ??= {})[key] = sub;
	}

	for (const key of Object.keys(before)) {
		if (before[key] !== undefined && after[key] === undefined) {
			(patch ??= {})[key] = 0;
		}
	}

	return patch;
}

// Returns a new value and never modifies `before`: the views keep earlier frames around (e.g. for
// their freeze lookback). Unchanged parts are shared between the two.
//
// The server runs this on what a producer sends, so a patch can't reach a prototype or grow an
// array.
export function applyPatch(before, patch) {
	if (patch === undefined) return before;
	if (Array.isArray(patch)) return patch[0];
	if (!isObject(patch) || !isObject(before)) {
		throw new TypeError('Frame patch does not match the frame');
	}

	const isArray = Array.isArray(before);
	const after = isArray ? [...before] : { ...before };

	for (const key of Object.keys(patch)) {
		const known = has(before, key);

		if (key === '__proto__' || (isArray && (!known || patch[key] === 0))) {
			throw new TypeError('Frame patch does not match the frame');
		}

		if (patch[key] === 0) {
			delete after[key];
		} else {
			after[key] = applyPatch(known ? before[key] : undefined, patch[key]);
		}
	}

	return after;
}
