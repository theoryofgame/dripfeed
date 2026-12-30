// Creates the tables in an empty database, and does nothing to one that already has them, so it's
// safe to run before every deploy (render.yaml does). It does not apply the dated update files in
// setup/: those are for databases created before each change, and still have to be run by hand.
//
// setup/db.sql also adds 32 local players with well-known secrets (PLAYER1, PLAYER2, ...). They're
// how you log in on a local server, but on a public one anybody could use them, so there they're
// removed before anything is committed.

import { readFileSync } from 'fs';
import pool from '../modules/db.js';
import config from '../modules/config.js';

const schema = readFileSync(
	new URL('../setup/db.sql', import.meta.url),
	'utf8'
);

const client = await pool.connect();

try {
	await client.query('BEGIN');

	const { rows } = await client.query(
		`SELECT to_regclass('users') IS NOT NULL AS ready`
	);

	if (rows[0].ready) {
		console.log('Database already set up, nothing to do.');
	} else {
		await client.query(schema);

		if (config.get('server.is_public')) {
			// real accounts are numbered from 1000
			await client.query('DELETE FROM users WHERE id < 1000');
		}

		console.log('Database set up.');
	}

	await client.query('COMMIT');
} catch (err) {
	await client.query('ROLLBACK');
	console.error('Database setup failed:', err);
	process.exitCode = 1;
} finally {
	client.release();
	await pool.end();
}
