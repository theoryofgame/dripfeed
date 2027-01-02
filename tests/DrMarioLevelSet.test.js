import { describe, it, expect } from '@jest/globals';
import { levelSetFrom } from '../public/producer/drmario/levelSet.js';

describe('levelSetFrom', () => {
	it('lists consecutive levels', () => {
		expect(levelSetFrom(4, 4)).toEqual([4, 5, 6, 7]);
		expect(levelSetFrom(0, 1)).toEqual([0]);
	});

	it('stops at level 24, the last one in the game', () => {
		expect(levelSetFrom(22, 5)).toEqual([22, 23, 24]);
		expect(levelSetFrom(24, 1000000000)).toEqual([24]);
		expect(levelSetFrom(25, 1)).toEqual([]);
	});

	it('is empty for input that makes no level set', () => {
		expect(levelSetFrom(NaN, 4)).toEqual([]);
		expect(levelSetFrom(4, NaN)).toEqual([]);
		expect(levelSetFrom(4, 0)).toEqual([]);
		expect(levelSetFrom(-1, 3)).toEqual([]);
	});
});
