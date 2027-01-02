import UserDAO from '../daos/UserDAO.js';
import Room from './Room.js';
import { frameLogMessage } from './DrMarioProducer.js';
import { MAX_LEVEL } from '../public/producer/drmario/levelSet.js';

const VALID_BESTOF = [3, 5];
const DEFAULT_SYNC_WINDOW_SECONDS = 10; // matches StartSync.js's DEFAULT_SYNC_WINDOW_MS
const MAX_SYNC_WINDOW_SECONDS = 60;

// Dr Mario "Speed" mode: two players each play their own independent single-player game, racing
// to clear a configured set of consecutive levels. Unlike Tetris's MatchRoom (which this is *not*
// a clone of -- no WebRTC camera peer relay, no curtain logos, no camera mirroring, no flexible
// N-player reassignment), this is a small, fixed 2-slot room whose only real job is: relay two
// independently-connected players' existing, completely unmodified producer frames to a view,
// tagged by slot, and hold authoritative best-of-N match state (bestof/levelSet/victories/
// raceNumber) that survives a view reload.
//
// Key design point: a Dr Mario producer connection only ever emits JSON frames -- nothing
// server-side tracks game/score state the way Tetris's Game/Producer does. So attaching a player
// to a slot doesn't require *that player's own connection* to "join" anything via a special URL
// (unlike Tetris's u/<login>/producer1 convention) -- the room only needs to know which user to
// put in a slot, and subscribes to that user's existing producer connection going forward (see
// User.js's drmario_speed_attachment / _handleDrMarioProducerMessage).
//
// Two ways for the admin to pick that user:
// - The player joins by the host's login from producer.html (/ws/room/drmario/u/<login>/producer/
//   <their own secret>). That only puts them on the admin's list of joined players
//   (addJoinedPlayer); nothing of theirs is shown until the admin gives them a slot
//   (assignPlayer), since anyone with an account can join. No secret changes hands.
// - By the player's secret (setPlayer), for a local server where the organizer has them all.
//
// Race-winner detection is deliberately manual (recordRaceResult, admin-driven), never inferred
// from game state -- the server only ever relays frames here, same as everywhere else in this
// codebase, and the losing player may never finish their own run at all.
class DrMarioSpeedRoom extends Room {
	constructor(owner) {
		super(owner);

		this.admin = null;
		this.bestof = VALID_BESTOF[0];
		this.levelSet = [];
		this.raceNumber = 1;
		this.headerText = ''; // free text, admin-set -- replaces the view's own "BEST OF X --
		// RACE Y" computed default (see drmario_speed.html)
		this.victories = [0, 0];
		// How long the view waits for the second player's start before giving up on lining the
		// two starts up (see StartSync.js). 0 turns the start sync off.
		this.syncWindowSeconds = DEFAULT_SYNC_WINDOW_SECONDS;
		// Off = the view shows both live feeds as they arrive (e.g. the broadcaster wants
		// truly live boards). Kept separate from the window so switching it back on restores
		// the same window.
		this.syncEnabled = true;
		// On = players are warming up: the view shows their games but starts no race. Turning it
		// either way resets both runs (see drmario_speed.html).
		this.practiceMode = false;
		this.players = [{ user: null }, { user: null }];
		this._playerCloseListeners = [null, null];
		// Players connected with this room as their race: user -> their producer 'close' listener.
		this.joined = new Map();

		this.handleAdminMessage = this.handleAdminMessage.bind(this);
	}

	setAdmin(connection) {
		// Only the room owner may administer it.
		if (connection.user.id != this.owner.id) {
			connection.kick('forbidden');
			return;
		}

		if (this.admin) {
			this.admin.kick('concurrency_limit');
		}
		this.admin = connection;

		connection.on('message', this.handleAdminMessage);
		connection.once('close', () => {
			if (this.admin === connection) {
				this.admin = null;
			}
		});

		this.sendStateToAdmin();
	}

	assertValidSlot(slot) {
		if (slot !== 0 && slot !== 1) {
			throw new RangeError(`DrMarioSpeedRoom: invalid player slot (${slot})`);
		}
	}

	#detachSlot(slot) {
		const existing = this.players[slot].user;

		if (existing) {
			if (existing.drmario_speed_attachment?.room === this) {
				existing.drmario_speed_attachment = null;
			}

			const listener = this._playerCloseListeners[slot];
			if (listener) {
				existing.getDrMarioProducer().off('close', listener);
			}
		}

		this.players[slot].user = null;
		this._playerCloseListeners[slot] = null;
	}

	// Frees whichever slot the user holds here, if any.
	detachUser(user) {
		const slot = this.players.findIndex(player => player.user === user);
		if (slot < 0) return;

		this.#detachSlot(slot);
		this.sendStateToAdmin();
	}

	addJoinedPlayer(user) {
		if (!this.joined.has(user)) {
			// Only the list entry goes on a disconnect: a slot is kept, so a player whose
			// connection drops mid-race comes straight back into it.
			const onProducerClose = () => {
				this.#forgetJoined(user);
				this.sendStateToAdmin();
			};
			this.joined.set(user, onProducerClose);
			user.getDrMarioProducer().once('close', onProducerClose);
		}

		this.sendStateToAdmin();
	}

	// The player left for good (reconnected without joining this race), so their slot goes too.
	removeJoinedPlayer(user) {
		this.#forgetJoined(user);
		this.detachUser(user);
		this.sendStateToAdmin();
	}

	#forgetJoined(user) {
		const listener = this.joined.get(user);
		if (!listener) return;

		user.getDrMarioProducer().off('close', listener);
		this.joined.delete(user);
	}

	hasConnectedPlayers() {
		return (
			this.joined.size > 0 ||
			this.players.some(({ user }) =>
				user?.getDrMarioProducer().hasConnection()
			)
		);
	}

	async setPlayer(slot, secret) {
		this.assertValidSlot(slot);

		const user = await UserDAO.getUserBySecret(secret);
		if (!user) return;

		this.#attachSlot(slot, user);
	}

	// By user id, and only for players who joined this race themselves.
	assignPlayer(slot, userId) {
		this.assertValidSlot(slot);

		const user = [...this.joined.keys()].find(({ id }) => id === userId);
		if (!user) return;

		this.#attachSlot(slot, user);
	}

	clearPlayer(slot) {
		this.assertValidSlot(slot);
		this.#detachSlot(slot);
	}

	#attachSlot(slot, user) {
		// A user feeds one slot at a time, in this room or any other.
		user.drmario_speed_attachment?.room.detachUser(user);
		this.#detachSlot(slot);

		this.players[slot].user = user;
		user.drmario_speed_attachment = { room: this, slot };

		// Kept live (not just a one-off dump) so the admin sees a dropped feed without having to
		// take any action themselves.
		const onProducerClose = () => this.sendStateToAdmin();
		this._playerCloseListeners[slot] = onProducerClose;
		user.getDrMarioProducer().on('close', onProducerClose);
	}

	setBestOf(n) {
		const value = parseInt(n, 10);
		if (!VALID_BESTOF.includes(value)) return;

		this.bestof = value;
		this.sendToViews(['setBestOf', this.bestof]);
	}

	setLevelSet(levels) {
		if (!Array.isArray(levels)) return;

		const levelSet = levels
			.map(level => parseInt(level, 10))
			.filter(level => level >= 0 && level <= MAX_LEVEL);
		if (levelSet.length === 0) return;

		this.levelSet = levelSet;
		this.sendToViews(['setLevelSet', [...this.levelSet]]);
	}

	setHeaderText(text) {
		this.headerText = `${text ?? ''}`;
		this.sendToViews(['setHeaderText', this.headerText]);
	}

	setSyncWindow(seconds) {
		const value = Number(seconds);
		if (!Number.isFinite(value) || value < 0) return;

		this.syncWindowSeconds = Math.min(value, MAX_SYNC_WINDOW_SECONDS);
		this.sendToViews(['setSyncWindow', this.syncWindowSeconds * 1000]);
	}

	setSyncEnabled(enabled) {
		this.syncEnabled = Boolean(enabled);
		this.sendToViews(['setSyncEnabled', this.syncEnabled]);
	}

	setPracticeMode(enabled) {
		this.practiceMode = Boolean(enabled);
		this.sendToViews(['setPracticeMode', this.practiceMode]);
	}

	// Manual -- the admin watches the stream and calls it, since a losing player may never
	// finish their own run and the server never interprets frames to detect this itself.
	recordRaceResult(winnerSlot) {
		this.assertValidSlot(winnerSlot);

		this.victories[winnerSlot]++;
		this.raceNumber++;

		this.sendToViews(['setVictories', [...this.victories]]);
		this.sendToViews(['setRaceNumber', this.raceNumber]);
		this.sendToViews(['resetRace']); // both players' trackers reset for the next race
	}

	// Resets just one player's current run, for aborting a bad/invalid attempt without ending
	// the race -- distinct from recordRaceResult, which ends the race for both players.
	resetPlayerRun(slot) {
		this.assertValidSlot(slot);

		this.sendToViews(['resetPlayerRun', slot]);
	}

	resetMatch() {
		this.victories = [0, 0];
		this.raceNumber = 1;

		this.sendToViews(['setVictories', [...this.victories]]);
		this.sendToViews(['setRaceNumber', this.raceNumber]);
		this.sendToViews(['resetRace']);
	}

	async handleAdminMessage(message) {
		const [command, ...args] = message;

		try {
			switch (command) {
				case 'getState': {
					break;
				}

				case 'setPlayer': {
					await this.setPlayer(...args);
					break;
				}

				case 'assignPlayer': {
					this.assignPlayer(...args);
					break;
				}

				case 'clearPlayer': {
					this.clearPlayer(...args);
					break;
				}

				case 'setBestOf': {
					this.setBestOf(...args);
					break;
				}

				case 'setLevelSet': {
					this.setLevelSet(...args);
					break;
				}

				case 'setHeaderText': {
					this.setHeaderText(...args);
					break;
				}

				case 'setSyncEnabled': {
					this.setSyncEnabled(...args);
					break;
				}

				case 'setSyncWindow': {
					this.setSyncWindow(...args);
					break;
				}

				case 'setPracticeMode': {
					this.setPracticeMode(...args);
					break;
				}

				case 'recordRaceResult': {
					this.recordRaceResult(...args);
					break;
				}

				case 'resetPlayerRun': {
					this.resetPlayerRun(...args);
					break;
				}

				case 'resetMatch': {
					this.resetMatch();
					break;
				}

				case 'requestFrameLog': {
					const [slot] = args;
					this.assertValidSlot(slot);
					const user = this.players[slot].user;
					if (!user) return;
					this.admin?.send(frameLogMessage(user, slot));
					return;
				}

				default: {
					console.warn(`DrMarioSpeedRoom: received unknown command ${command}`);
					return;
				}
			}

			this.sendStateToAdmin();
		} catch (err) {
			console.error(err);
		}
	}

	// Parameterized version of Room's own generic fallback (this player's slot instead of a
	// hardcoded 0) -- the same "tag with an index" convention Tetris's MatchRoom.
	// handleProducerMessage and the base Room fallback both already use. Dr Mario producers only
	// ever emit JSON, never binary frames (see DrMarioProducer.js), so unlike the base Room class
	// there's no Uint8Array branch to handle here.
	handleProducerMessage(slot, user, message) {
		if (Array.isArray(message)) {
			this.sendToViews([message[0], slot, ...message.slice(1)]);
		} else {
			this.sendDrMarioFrameToViews(slot, message);
		}
	}

	addView(connection) {
		super.addView(connection);

		// State dump for the newly-connected view, mirroring MatchRoom.addView()'s own precedent.
		connection.send(['setBestOf', this.bestof]);
		// Before the level set, so no run can start in between.
		connection.send(['setPracticeMode', this.practiceMode]);
		connection.send(['setLevelSet', [...this.levelSet]]);
		connection.send(['setVictories', [...this.victories]]);
		connection.send(['setRaceNumber', this.raceNumber]);
		connection.send(['setHeaderText', this.headerText]);
		connection.send(['setSyncWindow', this.syncWindowSeconds * 1000]);
		connection.send(['setSyncEnabled', this.syncEnabled]);
	}

	getState() {
		return {
			bestof: this.bestof,
			levelSet: [...this.levelSet],
			raceNumber: this.raceNumber,
			headerText: this.headerText,
			syncWindowSeconds: this.syncWindowSeconds,
			syncEnabled: this.syncEnabled,
			practiceMode: this.practiceMode,
			victories: [...this.victories],
			hostLogin: this.owner.login,
			joined: [...this.joined.keys()].map(user => ({
				id: user.id,
				login: user.login,
				displayName: user.display_name,
			})),
			players: this.players.map(({ user }) =>
				user
					? {
							id: user.id,
							login: user.login,
							connected: user.getDrMarioProducer().hasConnection(),
						}
					: { id: null, login: null, connected: false }
			),
		};
	}

	sendStateToAdmin() {
		if (!this.admin) return;

		this.admin.send(['state', this.getState()]);
	}

	close(reason) {
		super.close(reason);

		[0, 1].forEach(slot => this.#detachSlot(slot));
		[...this.joined.keys()].forEach(user => {
			this.#forgetJoined(user);
			user.drmario_speed_joined = null;
		});

		if (this.admin) {
			this.admin.kick(reason);
			this.admin = null;
		}
	}
}

export default DrMarioSpeedRoom;
