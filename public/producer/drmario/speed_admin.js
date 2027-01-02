// Wiring for speed_admin.html: the private control surface for a Dr Mario "Speed" race,
// completely separate from what's on stream (drmario_speed.html). Puts two independently-connected
// players (each running the ordinary producer.html) in the race's slots, normally picked from the
// players who joined by this account's login, configures the level set/best-of format, and calls race results manually --
// see DrMarioSpeedRoom.js for why race-winner detection can't be automatic.

import Connection from '/js/connection.js';
import { saveFrameLog } from './frameLogDownload.js';
import { levelSetFrom } from './levelSet.js';
import { setUpPageLogin, socketUrl } from './pageLogin.js';

const SECRET_STORAGE_KEY = 'drmario_speed_admin_secret';

function loadFromStorage(key) {
	try {
		return localStorage.getItem(key);
	} catch (_err) {
		return null;
	}
}

function saveToStorage(key, value) {
	try {
		localStorage.setItem(key, value);
	} catch (_err) {
		// ignore -- just won't persist across reloads
	}
}

const adminSecretInput = document.getElementById('admin-secret');
const adminStatusEl = document.getElementById('admin-status');
adminSecretInput.value = loadFromStorage(SECRET_STORAGE_KEY) || '';
const loggedIn = setUpPageLogin();

let connection = null;

function setAdminStatus(text, connected) {
	adminStatusEl.textContent = text;
	adminStatusEl.className = connected ? 'connected' : 'disconnected';
}

function send(message) {
	connection?.send(message);
}

const connectButton = document.getElementById('admin-connect');
connectButton.addEventListener('click', () => {
	const secret = loggedIn ? null : adminSecretInput.value.trim();
	if (!loggedIn) {
		if (!secret) return;
		saveToStorage(SECRET_STORAGE_KEY, secret);
	}

	if (connection) {
		connection.close();
	}

	connection = new Connection(socketUrl(location, 'speed/admin', secret));
	connection.onOpen = () => setAdminStatus('Connected', true);
	connection.onBreak = () =>
		setAdminStatus('Connection lost, retrying...', false);
	connection.onResume = () => setAdminStatus('Connected', true);
	connection.onKicked = reason => setAdminStatus(`Kicked: ${reason}`, false);
	connection.onMessage = message => {
		const [type, payload] = message;
		if (type === 'state') renderState(payload);
		if (type === 'frameLog') saveFrameLog(message[2], message[3]);
	};

	setAdminStatus('Connecting...', false);
});

document.getElementById('admin-disconnect').addEventListener('click', () => {
	if (connection) {
		connection.close();
		connection = null;
	}
	setAdminStatus('Disconnected', false);
});

[0, 1].forEach(slot => {
	document
		.getElementById(`player${slot + 1}-frame-log`)
		.addEventListener('click', () => send(['requestFrameLog', slot]));
});

['player1', 'player2'].forEach((key, slot) => {
	document
		.getElementById(`${key}-clear`)
		.addEventListener('click', () => send(['clearPlayer', slot]));
});

const joinLinkInput = document.getElementById('join-link');
document
	.getElementById('join-link-copy')
	.addEventListener('click', async () => {
		if (!joinLinkInput.value) return;
		joinLinkInput.select();
		try {
			await navigator.clipboard.writeText(joinLinkInput.value);
		} catch (_err) {
			// no clipboard access (e.g. plain http) -- it's selected, ready for Ctrl+C
		}
	});

// Everyone who joined and has no slot yet. Names come from other users: textContent only.
function renderJoinedPlayers(state) {
	const slotted = new Set(state.players.map(({ id }) => id));
	const waiting = state.joined.filter(({ id }) => !slotted.has(id));

	const rows = waiting.map(player => {
		const row = document.createElement('div');
		row.className = 'player-row';

		const name = document.createElement('span');
		name.className = 'player-login';
		name.textContent =
			player.displayName && player.displayName !== player.login
				? `${player.displayName} (${player.login})`
				: player.login;
		row.append(name);

		[0, 1].forEach(slot => {
			const button = document.createElement('button');
			button.textContent = `Make Player ${slot + 1}`;
			button.addEventListener('click', () =>
				send(['assignPlayer', slot, player.id])
			);
			row.append(button);
		});

		return row;
	});

	const list = document.getElementById('joined-players');
	list.replaceChildren(...rows);
	if (!rows.length) list.textContent = 'Nobody waiting';
}

// Player secret inputs are deliberately not persisted -- they belong to whoever is racing this
// particular round, not to this admin page's own setup.
['player1', 'player2'].forEach((key, slot) => {
	document.getElementById(`${key}-attach`).addEventListener('click', () => {
		const secret = document.getElementById(`${key}-secret`).value.trim();
		if (!secret) return;
		send(['setPlayer', slot, secret]);
	});
});

document.getElementById('bestof-set').addEventListener('click', () => {
	const n = parseInt(document.getElementById('bestof-select').value, 10);
	send(['setBestOf', n]);
});

document.getElementById('levelset-set').addEventListener('click', () => {
	const start = parseInt(document.getElementById('level-start').value, 10);
	const countInput = document.getElementById('level-count');
	const levels = levelSetFrom(start, parseInt(countInput.value, 10));
	if (!levels.length) return;

	countInput.value = levels.length;
	send(['setLevelSet', levels]);
});

document.getElementById('sync-enabled').addEventListener('change', e => {
	send(['setSyncEnabled', e.target.checked]);
});

document.getElementById('sync-window-set').addEventListener('click', () => {
	const seconds = Number(document.getElementById('sync-window').value);
	if (!Number.isFinite(seconds) || seconds < 0) return;
	send(['setSyncWindow', seconds]);
});

document.getElementById('header-set').addEventListener('click', () => {
	send(['setHeaderText', document.getElementById('header-text').value]);
});

document.getElementById('practice-mode').addEventListener('change', e => {
	send(['setPracticeMode', e.target.checked]);
});

document.getElementById('player1-wins').addEventListener('click', () => {
	send(['recordRaceResult', 0]);
});
document.getElementById('player2-wins').addEventListener('click', () => {
	send(['recordRaceResult', 1]);
});

document.getElementById('player1-reset-run').addEventListener('click', () => {
	send(['resetPlayerRun', 0]);
});
document.getElementById('player2-reset-run').addEventListener('click', () => {
	send(['resetPlayerRun', 1]);
});

document.getElementById('reset-match').addEventListener('click', () => {
	send(['resetMatch']);
});

function renderState(state) {
	const [wins1, wins2] = state.victories;
	const levels = state.levelSet.length
		? state.levelSet.join(', ')
		: '(not set)';
	document.getElementById('match-state').textContent =
		`${state.practiceMode ? 'PRACTICE -- ' : ''}Best of ${state.bestof} -- Race ${state.raceNumber} -- Victories: ${wins1}-${wins2} -- Levels: ${levels} -- Start sync: ${state.syncEnabled && state.syncWindowSeconds ? `${state.syncWindowSeconds}s` : 'off'}`;

	// Reflects the room's own authoritative value (e.g. on reopening this page mid-race) --
	// skipped while the field is focused so an in-progress edit here isn't clobbered by a state
	// push triggered by some other action (e.g. setting best-of).
	const headerInput = document.getElementById('header-text');
	if (document.activeElement !== headerInput) {
		headerInput.value = state.headerText ?? '';
	}

	if (state.syncEnabled != null) {
		document.getElementById('sync-enabled').checked = state.syncEnabled;
	}

	document.getElementById('practice-mode').checked = Boolean(
		state.practiceMode
	);

	const syncInput = document.getElementById('sync-window');
	if (document.activeElement !== syncInput && state.syncWindowSeconds != null) {
		syncInput.value = state.syncWindowSeconds;
	}

	joinLinkInput.value = `${location.origin}/room/drmario/producer?race=${encodeURIComponent(state.hostLogin)}`;
	renderJoinedPlayers(state);

	state.players.forEach((player, slot) => {
		const key = `player${slot + 1}`;
		const statusEl = document.getElementById(`${key}-status`);
		const loginEl = document.getElementById(`${key}-login`);

		statusEl.className = player.id
			? `status-dot ${player.connected ? 'connected' : 'disconnected'}`
			: 'status-dot';
		loginEl.textContent = player.login || '(empty)';
		document.getElementById(`${key}-clear`).disabled = !player.id;
	});
}

// Nothing to type in when logged in, so connect right away.
if (loggedIn) connectButton.click();
