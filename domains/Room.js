import EventEmitter from 'events';
import DrMarioViewFrames from './DrMarioViewFrames.js';

class Room extends EventEmitter {
	constructor(owner) {
		super();

		this.owner = owner;
		this.views = new Set(); // connections
		this.drMarioViewFrames = []; // by player slot
	}

	getOwner() {
		return this.owner;
	}

	addView(connection) {
		if (
			!connection ||
			connection._closed ||
			(connection.socket &&
				connection.socket.readyState !== undefined &&
				connection.socket.readyState !== 1)
		) {
			return false;
		}
		this.views.add(connection);
		connection.once('close', () => this.removeView(connection));
		return true;
	}

	removeView(connection) {
		return this.views.delete(connection);
	}

	hasViews() {
		return this.views.size > 0;
	}

	sendToViews(message) {
		this.views.forEach(connection => connection.send(message));
	}

	sendGameFrameToViews(message) {
		this.views.forEach(connection => {
			if (!connection.meta._no_game_frames) {
				connection.send(message);
			}
		});
	}

	// Dr Mario frames, the only ones that arrive as plain objects.
	sendDrMarioFrameToViews(slot, frame) {
		this.drMarioViewFrames[slot] ??= new DrMarioViewFrames(slot);
		this.drMarioViewFrames[slot].send(this.views, frame);
	}

	close(reason) {
		this.views.forEach(connection => connection.kick(reason));
		this.views.clear();
	}

	handleProducerMessage(user, message) {
		if (message instanceof Uint8Array) {
			this.sendGameFrameToViews(message);
		} else if (Array.isArray(message)) {
			if (message[0] === 'setVdoNinjaURL') {
				user.vdo_ninja_url = message[1];
			}
			this.sendToViews([message[0], 0, ...message.slice(1)]);
		} else {
			this.sendDrMarioFrameToViews(0, message);
		}
	}
}

export default Room;
