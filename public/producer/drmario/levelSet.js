// The game's level number never goes past 24 (lvCap in the ROM, see
// https://github.com/Nostaljipi/dr-mario-disassembly): clearing it starts 24 again. So a level set
// going beyond it could never be finished.
export const MAX_LEVEL = 24;

// The consecutive levels for a start level and count, cut off at MAX_LEVEL. Empty if there are none.
export function levelSetFrom(start, count) {
	if (!Number.isInteger(start) || !Number.isInteger(count) || start < 0) {
		return [];
	}
	const length = Math.max(0, Math.min(count, MAX_LEVEL - start + 1));
	return Array.from({ length }, (_, i) => start + i);
}
