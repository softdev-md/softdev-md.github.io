// The connection to Home Assistant: its WebSocket API tells the state of every entity and takes the actions.
const WAIT = 30000, BATCH = 200;

/** The address of the socket for what the user has typed: `homeassistant.local`, `192.168.1.5:8123` or a whole address. */
export function socketOf(address) {
    const text = address.trim(), typed = /^[a-z]+:\/\//i.test(text), url = new URL(typed ? text : `http://${text}`);
    if (!typed && !url.port) url.port = '8123';
    const isSafe = url.protocol === 'https:' || url.protocol === 'wss:';
    return `${isSafe ? 'wss' : 'ws'}://${url.host}${url.pathname.replace(/\/(api\/websocket)?\/?$/, '')}/api/websocket`;
}

/** What the program needs of an entity: its state, its name and its numbers. */
export function readState({ entity_id: entity, state, attributes = {} }) {
    const numbers = {};
    for (const [key, value] of Object.entries(attributes)) if (typeof value === 'number' && Number.isFinite(value)) numbers[key] = value;
    const isWeather = entity.startsWith('weather.');
    if (isWeather && attributes.temperature_unit === '°F' && 'temperature' in numbers) numbers.temperature = (numbers.temperature - 32) / 1.8;
    return { entity, state: String(state), name: attributes.friendly_name, unit: isWeather ? attributes.wind_speed_unit : attributes.unit_of_measurement, deviceClass: attributes.device_class, attributes: numbers };
}

export class HomeLink {
    #tell; #socket = null; #address = ''; #token = ''; #next = 1; #answers = new Map(); #changed = new Map(); #timer = 0; #beat = 0; #again = 0; #tries = 0; #isWanted = false;

    /** `tell(status, message)` says how the connection is, `told(states, isAll)` brings the states. */
    constructor(tell, told) { this.#tell = tell; this.told = told; }

    open(address, token) {
        this.close();
        [this.#address, this.#token, this.#isWanted, this.#tries] = [address, token, true, 0];
        this.#dial();
    }

    close() {
        this.#isWanted = false;
        this.#token = '';
        clearTimeout(this.#again);
        this.#drop();
    }

    /** Asks for something and waits for the answer. */
    ask(message) {
        return new Promise((resolve, reject) => {
            if (this.#socket?.readyState !== WebSocket.OPEN) { reject(new Error('closed')); return; }
            const id = this.#next++, late = setTimeout(() => { this.#answers.delete(id); reject(new Error('timeout')); }, WAIT);
            this.#answers.set(id, { resolve: value => { clearTimeout(late); resolve(value); }, reject: error => { clearTimeout(late); reject(error); } });
            this.#socket.send(JSON.stringify({ id, ...message }));
        });
    }

    call({ domain, action, entity, key, value }) {
        const number = Number(value);
        return this.ask({ type: 'call_service', domain, service: action, service_data: key ? { [key]: value !== '' && Number.isFinite(number) ? number : value } : {}, target: { entity_id: entity } });
    }

    #dial() {
        let url;
        try { url = socketOf(this.#address); } catch { this.#isWanted = false; this.#tell('failed', 'address'); return; }
        // A page of https may open only a safe socket, except on this same computer.
        if (location.protocol === 'https:' && url.startsWith('ws:') && !/^ws:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url)) { this.#isWanted = false; this.#tell('failed', 'secure'); return; }
        this.#tell('connecting', '');
        const socket = this.#socket = new WebSocket(url);
        socket.addEventListener('message', event => { if (socket === this.#socket) this.#hear(JSON.parse(event.data)); });
        socket.addEventListener('close', () => { if (socket === this.#socket) this.#lost(); });
    }

    async #hear(message) {
        switch (message.type) {
            case 'auth_required': this.#socket.send(JSON.stringify({ type: 'auth', access_token: this.#token })); break;
            case 'auth_invalid': this.#isWanted = false; this.#drop(); this.#tell('failed', 'token'); break;
            case 'auth_ok': await this.#start(); break;
            case 'result': { const answer = this.#answers.get(message.id); this.#answers.delete(message.id); message.success ? answer?.resolve(message.result) : answer?.reject(new Error(message.error?.message ?? 'error')); break; }
            case 'pong': this.#answers.get(message.id)?.resolve(); this.#answers.delete(message.id); break;
            case 'event': this.#change(message.event?.data); break;
        }
    }

    async #start() {
        const socket = this.#socket;
        try {
            // The changes first, then the whole: nothing is missed between the two.
            await this.ask({ type: 'subscribe_events', event_type: 'state_changed' });
            const states = await this.ask({ type: 'get_states' });
            if (socket !== this.#socket) return;
            this.#tries = 0;
            await this.told(states.map(readState), true);
            this.#tell('connected', '');
            this.#beat = setInterval(() => this.ask({ type: 'ping' }).catch(() => { if (socket === this.#socket) this.#lost(); }), WAIT);
        } catch (error) { if (socket === this.#socket) { this.#lost(error.message); } }
    }

    #change(data) {
        if (!data?.entity_id) return;
        this.#changed.set(data.entity_id, data.new_state ? readState(data.new_state) : { entity: data.entity_id, state: '' });
        this.#timer ||= setTimeout(() => { this.#timer = 0; const states = [...this.#changed.values()]; this.#changed.clear(); this.told(states, false); }, BATCH);
    }

    #drop() {
        const socket = this.#socket;
        this.#socket = null;
        clearInterval(this.#beat); clearTimeout(this.#timer); this.#timer = 0; this.#changed.clear();
        for (const answer of this.#answers.values()) answer.reject(new Error('closed'));
        this.#answers.clear();
        socket?.close();
    }

    #lost() {
        this.#drop();
        if (!this.#isWanted) return;
        // Home Assistant starts again after an update, and a laptop wakes up: we try again, less and less often.
        const wait = Math.min(60, 2 ** this.#tries++ * 2);
        this.#tell('lost', String(wait));
        this.#again = setTimeout(() => this.#dial(), wait * 1000);
    }
}
