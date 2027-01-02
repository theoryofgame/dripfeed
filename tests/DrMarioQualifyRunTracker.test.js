import {
	describe,
	it,
	expect,
	beforeEach,
	afterEach,
	jest,
} from '@jest/globals';
import RoundTracker from '../public/producer/drmario/RoundTracker.js';
import QualifyRunTracker from '../public/producer/drmario/QualifyRunTracker.js';
import { COLS, ROWS } from '../public/producer/drmario/constants.js';

// Same hand-built-frame-sequence approach as DrMarioSpeedRunTracker.test.js -- QualifyRunTracker
// only ever reacts to RoundTracker's own events, never raw pixels.

function emptyBoard() {
	return Array.from({ length: ROWS }, () =>
		Array.from({ length: COLS }, () => ({ type: 'empty' }))
	);
}

function boardWith(cells) {
	const board = emptyBoard();
	cells.forEach(({ col, row, ...cell }) => {
		board[row][col] = cell;
	});
	return board;
}

// Viruses only count as cleared once there are pills in the bottle (see RoundTracker's
// #isStillFilling), so frames have a landed one unless a test says otherwise.
const LANDED_PILL = {
	col: 0,
	row: 15,
	type: 'pill',
	shape: 'single',
	color: 'red',
};

function frame({
	result = 'playing',
	level = 0,
	virus = null,
	cells = [LANDED_PILL],
	hasBottle = true,
	nextPill = null,
} = {}) {
	return { result, level, virus, board: boardWith(cells), hasBottle, nextPill };
}

function populateAndClear(
	roundTracker,
	level,
	virusTarget,
	advanceMsBeforeClear = 0
) {
	roundTracker.processFrame(frame({ level, virus: 0 })); // round_start
	roundTracker.processFrame(frame({ level, virus: virusTarget })); // round_ready
	if (advanceMsBeforeClear) {
		jest.setSystemTime(new Date(Date.now() + advanceMsBeforeClear));
	}
	roundTracker.processFrame(frame({ level, virus: 0 })); // virus_cleared, full delta at once
}

describe('QualifyRunTracker', () => {
	let roundTracker, tracker;

	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(new Date('2024-01-01T00:00:00Z'));
		roundTracker = new RoundTracker();
		tracker = new QualifyRunTracker(roundTracker);
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('starts idle', () => {
		const snapshot = tracker.getSnapshot();
		expect(snapshot.status).toBe('idle');
		expect(snapshot.elapsedMs).toBe(0);
		expect(snapshot.currentLevelElapsedMs).toBeNull();
		expect(snapshot.qualifySnapshot).toBeNull();
	});

	it('starts a run on the first level observed, regardless of which level it is', () => {
		roundTracker.processFrame(frame({ level: 0, virus: 0 })); // round_start

		const snapshot = tracker.getSnapshot();
		expect(snapshot.status).toBe('in_progress');
		expect(snapshot.currentLevel).toBe(0);
		expect(snapshot.runStartTime).toBe(Date.parse('2024-01-01T00:00:00Z'));
	});

	it("tracks the current level's own elapsed time from run start", () => {
		roundTracker.processFrame(frame({ level: 0, virus: 0 })); // round_start
		jest.setSystemTime(new Date('2024-01-01T00:01:30Z'));

		expect(tracker.getSnapshot().currentLevelElapsedMs).toBe(90000);
	});

	it('records this-level/last-level durations across a level clear', () => {
		populateAndClear(roundTracker, 0, 4, 60000); // level 0 clears at t=60s
		roundTracker.processFrame(frame({ result: 'stage_clear' }));
		roundTracker.processFrame(frame({ level: 1, virus: 0 })); // round_start for level 1

		let snapshot = tracker.getSnapshot();
		expect(snapshot.previousLevelElapsedMs).toBe(60000);
		expect(snapshot.currentLevelElapsedMs).toBe(0); // just started level 1

		jest.setSystemTime(new Date('2024-01-01T00:01:30Z')); // 30s into level 1
		snapshot = tracker.getSnapshot();
		expect(snapshot.currentLevelElapsedMs).toBe(30000);
		expect(snapshot.previousLevelElapsedMs).toBe(60000); // unchanged
	});

	it('records the split at the virus-zero-crossing time, not at round_end time', () => {
		roundTracker.processFrame(frame({ level: 0, virus: 0 })); // round_start
		roundTracker.processFrame(frame({ level: 0, virus: 4 })); // round_ready

		jest.setSystemTime(new Date('2024-01-01T00:00:10Z')); // virus hits 0 at t=10s
		roundTracker.processFrame(frame({ level: 0, virus: 0 }));

		jest.setSystemTime(new Date('2024-01-01T00:00:14Z')); // round_end confirms 4s later
		roundTracker.processFrame(frame({ result: 'stage_clear' }));
		roundTracker.processFrame(frame({ level: 1, virus: 0 }));

		expect(tracker.getSnapshot().previousLevelElapsedMs).toBe(10000);
	});

	// Reproduces a live report: a level cleared (real, wall-clock time) in 27s, but the recorded
	// split read 10s, with the missing 17s showing up as already-elapsed time on the *next*
	// level's own live timer. Root cause: pendingClearTimestamp froze at the virus-zero-crossing
	// moment (t=10s) while something (a pause, here) stalled play for 17s before round_end
	// actually confirmed stage_clear at t=27s -- see #onRoundEnd's own comment.
	it('falls back to round_end time when pendingClearTimestamp lags implausibly far behind it', () => {
		roundTracker.processFrame(frame({ level: 0, virus: 0 })); // round_start
		roundTracker.processFrame(frame({ level: 0, virus: 4 })); // round_ready

		jest.setSystemTime(new Date('2024-01-01T00:00:10Z')); // virus hits 0 at t=10s
		roundTracker.processFrame(frame({ level: 0, virus: 0 }));

		// something stalls play for 17s -- e.g. a pause -- before round_end actually confirms the
		// clear at t=27s, well past MAX_CLEAR_TIMESTAMP_LAG_MS
		jest.setSystemTime(new Date('2024-01-01T00:00:27Z'));
		roundTracker.processFrame(frame({ result: 'stage_clear' }));
		roundTracker.processFrame(frame({ level: 1, virus: 0 }));

		// the split reflects the real 27s, not the stale 10s
		expect(tracker.getSnapshot().previousLevelElapsedMs).toBe(27000);
		// and the next level's own live timer starts fresh at 0, not with 17s already on it
		expect(tracker.getSnapshot().currentLevelElapsedMs).toBe(0);
	});

	it('keeps the run and its clock going through a topout, retrying the same level', () => {
		populateAndClear(roundTracker, 0, 4, 60000); // level 0 clears at t=60s
		roundTracker.processFrame(frame({ result: 'stage_clear' }));
		roundTracker.processFrame(frame({ level: 1, virus: 0 }));
		roundTracker.processFrame(frame({ level: 1, virus: 8 }));

		jest.setSystemTime(new Date('2024-01-01T00:02:00Z'));
		roundTracker.processFrame(frame({ result: 'game_over' }));
		expect(tracker.getSnapshot().status).toBe('in_progress');

		// the clock runs through the game over screen too
		jest.setSystemTime(new Date('2024-01-01T00:02:30Z'));
		expect(tracker.getSnapshot().elapsedMs).toBe(150000);

		roundTracker.processFrame(frame({ level: 1, virus: 0 })); // the retry
		roundTracker.processFrame(frame({ level: 1, virus: 8 }));
		roundTracker.processFrame(frame({ level: 1, virus: 5 }));

		const snapshot = tracker.getSnapshot();
		expect(snapshot.status).toBe('in_progress');
		expect(snapshot.runStartTime).toBe(Date.parse('2024-01-01T00:00:00Z'));
		expect(snapshot.currentLevel).toBe(1);
		expect(snapshot.remainingViruses).toBe(5);
		expect(snapshot.currentLevelElapsedMs).toBe(90000); // both attempts at level 1
		expect(snapshot.previousLevelElapsedMs).toBe(60000);
	});

	it('ends the run on a topout once the score is captured, until reset()', () => {
		roundTracker.processFrame(frame({ level: 0, virus: 0 }));
		jest.setSystemTime(new Date('2024-01-01T00:30:00Z'));
		tracker.checkQualifySnapshot();
		jest.setSystemTime(new Date('2024-01-01T00:32:00Z'));
		roundTracker.processFrame(frame({ result: 'game_over' }));

		expect(tracker.getSnapshot().status).toBe('ended');
		jest.setSystemTime(new Date('2024-01-01T00:35:00Z'));
		roundTracker.processFrame(frame({ level: 0, virus: 0 })); // the game carries on
		expect(tracker.getSnapshot().status).toBe('ended');
		expect(tracker.getSnapshot().elapsedMs).toBe(32 * 60000); // frozen

		tracker.reset();
		expect(tracker.getSnapshot().status).toBe('idle');

		// reset() doesn't attach to the round already in flight, only to the next one
		roundTracker.processFrame(frame({ result: 'topout' }));
		roundTracker.processFrame(frame({ level: 0, virus: 0 }));
		expect(tracker.getSnapshot().status).toBe('in_progress');
	});

	describe('checkQualifySnapshot', () => {
		it('does nothing before 30 minutes have elapsed', () => {
			roundTracker.processFrame(frame({ level: 5, virus: 0 }));
			jest.setSystemTime(new Date('2024-01-01T00:29:59Z'));

			tracker.checkQualifySnapshot();

			expect(tracker.getSnapshot().qualifySnapshot).toBeNull();
		});

		it('captures level + remaining viruses exactly once elapsed time reaches 30 minutes', () => {
			roundTracker.processFrame(frame({ level: 13, virus: 0 })); // round_start
			roundTracker.processFrame(frame({ level: 13, virus: 56 })); // round_ready
			roundTracker.processFrame(frame({ level: 13, virus: 32 })); // 24 cleared

			jest.setSystemTime(new Date('2024-01-01T00:30:00Z'));
			tracker.checkQualifySnapshot();

			expect(tracker.getSnapshot().qualifySnapshot).toEqual({
				level: 13,
				remainingViruses: 32,
			});
		});

		it('never overwrites the snapshot even as level/viruses keep changing afterward', () => {
			roundTracker.processFrame(frame({ level: 13, virus: 0 }));
			roundTracker.processFrame(frame({ level: 13, virus: 56 }));

			jest.setSystemTime(new Date('2024-01-01T00:30:00Z'));
			tracker.checkQualifySnapshot();
			expect(tracker.getSnapshot().qualifySnapshot).toEqual({
				level: 13,
				remainingViruses: 56,
			});

			// keeps playing well past the mark -- clears level 13, starts level 14
			roundTracker.processFrame(frame({ level: 13, virus: 0 }));
			roundTracker.processFrame(frame({ result: 'stage_clear' }));
			roundTracker.processFrame(frame({ level: 14, virus: 0 }));
			jest.setSystemTime(new Date('2024-01-01T00:45:00Z'));
			tracker.checkQualifySnapshot();

			expect(tracker.getSnapshot().qualifySnapshot).toEqual({
				level: 13,
				remainingViruses: 56,
			});
		});

		it('still captures the score after an earlier topout', () => {
			roundTracker.processFrame(frame({ level: 5, virus: 0 }));
			roundTracker.processFrame(frame({ level: 5, virus: 24 }));
			jest.setSystemTime(new Date('2024-01-01T00:10:00Z'));
			roundTracker.processFrame(frame({ result: 'game_over' }));
			roundTracker.processFrame(frame({ level: 5, virus: 0 }));
			roundTracker.processFrame(frame({ level: 5, virus: 24 }));
			roundTracker.processFrame(frame({ level: 5, virus: 20 }));

			jest.setSystemTime(new Date('2024-01-01T00:30:00Z'));
			tracker.checkQualifySnapshot();

			expect(tracker.getSnapshot().qualifySnapshot).toEqual({
				level: 5,
				remainingViruses: 20,
			});
		});

		// 30:00 landing between rounds scores whatever is on screen at that moment.
		it.each([
			['a cleared level still showing', 'stage_clear', null, 5, 0],
			['the next level filling', 'stage_clear', 6, 6, 28],
			['a game over screen', 'game_over', null, 5, 3],
			['the retry filling', 'game_over', 5, 5, 24],
		])('scores %s', (_label, result, nextLevel, level, remainingViruses) => {
			roundTracker.processFrame(frame({ level: 5, virus: 0 }));
			roundTracker.processFrame(frame({ level: 5, virus: 24 }));
			roundTracker.processFrame(frame({ level: 5, virus: 3 }));
			jest.setSystemTime(new Date('2024-01-01T00:29:58Z'));
			roundTracker.processFrame(frame({ level: 5, result }));
			if (nextLevel !== null) {
				roundTracker.processFrame(frame({ level: nextLevel, virus: 0 }));
				roundTracker.processFrame(frame({ level: nextLevel, virus: 7 }));
			}

			jest.setSystemTime(new Date('2024-01-01T00:30:00Z'));
			tracker.checkQualifySnapshot();

			expect(tracker.getSnapshot().qualifySnapshot).toEqual({
				level,
				remainingViruses,
			});
		});

		it('captures the score from a round that ends just past 30:00, before the next poll', () => {
			roundTracker.processFrame(frame({ level: 5, virus: 0 }));
			roundTracker.processFrame(frame({ level: 5, virus: 24 }));
			roundTracker.processFrame(frame({ level: 5, virus: 3 }));
			jest.setSystemTime(new Date('2024-01-01T00:30:00.100Z'));
			roundTracker.processFrame(frame({ result: 'game_over' }));

			expect(tracker.getSnapshot().qualifySnapshot).toEqual({
				level: 5,
				remainingViruses: 3,
			});
			expect(tracker.getSnapshot().status).toBe('ended');
		});
	});

	it('times level 24 separately each time it repeats, the last level in the game', () => {
		const clearLevel24 = seconds => {
			roundTracker.processFrame(frame({ level: 24, virus: 0 }));
			roundTracker.processFrame(frame({ level: 24, virus: 84 }));
			jest.setSystemTime(Date.now() + seconds * 1000);
			roundTracker.processFrame(frame({ level: 24, virus: 0 }));
			roundTracker.processFrame(frame({ result: 'stage_clear' }));
		};

		clearLevel24(90);
		expect(tracker.getSnapshot().previousLevelElapsedMs).toBe(90000);
		clearLevel24(80);
		expect(tracker.getSnapshot().previousLevelElapsedMs).toBe(80000);
		expect(tracker.getSnapshot().currentLevelElapsedMs).toBe(0);
	});

	describe('run_updated event', () => {
		it('fires with a snapshot on every change', () => {
			const events = [];
			tracker.addEventListener('run_updated', e => events.push(e.detail));

			roundTracker.processFrame(frame({ level: 0, virus: 0 }));

			expect(events.length).toBeGreaterThan(0);
			expect(events[events.length - 1].status).toBe('in_progress');
		});
	});
});
