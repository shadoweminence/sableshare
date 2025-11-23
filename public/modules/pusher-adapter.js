// pusher-adapter.js
class PusherAdapter {
    constructor(appKey, cluster = 'mt1') {
        this.pusher = new Pusher(appKey, { cluster, encrypted: true });
        this.channels = new Map();
    }

    // Adapt Pusher to work with your existing socket interface
    on(event, callback) {
        if (!this.channels.has('main')) {
            this.channels.set('main', this.pusher.subscribe('main-channel'));
        }
        this.channels.get('main').bind(event, callback);
    }

    emit(event, data) {
        // Pusher requires server-side triggering for client events
        // You'd need to implement this via your server
        fetch('/trigger-pusher-event', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ event, data })
        });
    }
}