// Wiring for practice_admin.html: a small control surface for the two solo practice views
// (drmario_speed_practice.html/drmario_qualify_practice.html), moved off the broadcast page itself
// -- their on-page config panels were reported live as awkward to reach in OBS (only reachable via
// Interact mode on the source itself). Unlike speed_admin.js there's no server-side room state to
// track (see routes/websocket.js's practice-admin route: a dumb sendToViews() relay, not a
// DrMarioSpeedRoom-style domain object), so this is just secret-persistence + a handful of buttons
// that send commands straight through -- no state pushed back from the server to render here.

import Connection from '/js/connection.js';
import { saveFrameLog } from './frameLogDownload.js';
import { levelSetFrom } from './levelSet.js';
import { setUpPageLogin, socketUrl } from './pageLogin.js';

const SECRET_STORAGE_KEY = 'drmario_practice_admin_secret';
const LEVEL_START_KEY = 'drmario_practice_admin_level_start';
const LEVEL_COUNT_KEY = 'drmario_practice_admin_level_count';
const SHOW_CLOCK_KEY = 'drmario_practice_admin_show_clock';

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

const levelStartInput = document.getElementById('level-start');
const levelCountInput = document.getElementById('level-count');
const savedLevelStart = loadFromStorage(LEVEL_START_KEY);
const savedLevelCount = loadFromStorage(LEVEL_COUNT_KEY);
if (savedLevelStart !== null) levelStartInput.value = savedLevelStart;
if (savedLevelCount !== null) levelCountInput.value = savedLevelCount;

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

	connection = new Connection(socketUrl(location, 'practice/admin', secret));
	connection.onOpen = () => setAdminStatus('Connected', true);
	connection.onBreak = () =>
		setAdminStatus('Connection lost, retrying...', false);
	connection.onResume = () => setAdminStatus('Connected', true);
	connection.onKicked = reason => setAdminStatus(`Kicked: ${reason}`, false);
	connection.onMessage = message => {
		if (message[0] === 'frameLog') saveFrameLog(message[2], message[3]);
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

document.getElementById('levelset-set').addEventListener('click', () => {
	const start = parseInt(levelStartInput.value, 10);
	const levels = levelSetFrom(start, parseInt(levelCountInput.value, 10));
	if (!levels.length) return;

	levelCountInput.value = levels.length;

	saveToStorage(LEVEL_START_KEY, start);
	saveToStorage(LEVEL_COUNT_KEY, levels.length);

	send(['speedPracticeSetLevelSet', levels]);
});

document.getElementById('speed-reset-run').addEventListener('click', () => {
	send(['speedPracticeResetRun']);
});

document.getElementById('frame-log').addEventListener('click', () => {
	send(['requestFrameLog']);
});

document.getElementById('qualify-reset-run').addEventListener('click', () => {
	send(['qualifyPracticeResetRun']);
});

// drmario_qualify_stats.html only. The layout keeps its own copy of this; the one saved here just
// restores the checkbox.
const showClockInput = document.getElementById('qualify-show-clock');
showClockInput.checked = loadFromStorage(SHOW_CLOCK_KEY) === '1';
showClockInput.addEventListener('change', () => {
	saveToStorage(SHOW_CLOCK_KEY, showClockInput.checked ? '1' : '0');
	send(['qualifyStatsShowClock', showClockInput.checked]);
});

// Nothing to type in when logged in, so connect right away.
if (loggedIn) connectButton.click();
