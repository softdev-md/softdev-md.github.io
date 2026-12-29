// The tour: one walks through the scene at the height of the eyes, by oneself or led past everything there is.
import { TAU, clamp, distance } from './geometry.js';
import { Ground } from './walk.js';

export const EYE = 1.65;
const WALK = 1.7, RUN = 4.2, STROLL = 1.5, TURN = 1.7, PAUSE = 2.4, LOOK = 1.05, STEP = .04;
const KEYS = { KeyW: 'ahead', ArrowUp: 'ahead', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', KeyD: 'right', ArrowLeft: 'turnLeft', ArrowRight: 'turnRight', ShiftLeft: 'fast', ShiftRight: 'fast' };

/** The shortest turn from one angle to another. */
const turnTo = (from, to) => { const turn = (to - from) % TAU; return turn > Math.PI ? turn - TAU : turn < -Math.PI ? turn + TAU : turn; };

export class Tour {
    x = 0; y = 0; heading = 0; pitch = 0; isGuided = false; isDone = false; place = null; goal = null;
    /** The stick of a touch screen: to the right and ahead, -1 to 1. */
    stick = { x: 0, y: 0 };
    #held = new Set(); #way = []; #seen = new Set(); #stop = null; #rest = 0; #spin = 0; #glide = 0; #speed = 0; #ownLook = 0; #sway = 0;

    /** @param told is called when something changes that the page shows. */
    constructor(app, space, told) {
        this.app = app; this.told = told; this.ground = new Ground(app, space);
        this.stand(this.ground.entrance());
    }

    get space() { return this.ground.space; }
    get seen() { return this.#seen.size; }
    /** The eyes go up and down a little with the steps. */
    get eye() { return EYE + Math.sin(this.#sway) * .014 * clamp(this.#speed / WALK, 0, 1); }

    /** Goes on in a project that has changed meanwhile. */
    follow(space) {
        if (this.ground.isOf(space)) return;
        const isOther = this.space.id !== space.id, levels = new Map(this.ground.gates.map(gate => [gate.id, gate.level]));
        this.ground = new Ground(this.app, space);
        for (const gate of this.ground.gates) gate.level = levels.get(gate.id) ?? 0;
        this.#way = []; this.goal = null; this.#stop = null; this.#rest = 0; this.#spin = 0;
        if (isOther) { this.#seen.clear(); this.isGuided = this.isDone = false; this.stand(this.ground.entrance()); } else this.stand(this.ground.settle(this));
    }

    /** Puts the walker somewhere at once. */
    stand({ x, y, heading = this.heading }) { Object.assign(this, { x, y, heading }); this.pitch = 0; this.#way = []; this.goal = null; this.#speed = 0; this.#look(); }

    /** Puts the walker into a room, a building or before a thing. */
    visit(id) {
        const { ground } = this, stop = ground.stops.find(stop => stop.id === id);
        if (stop) { const stand = ground.standAt(stop) ?? stop.at; this.stand({ x: stand.x, y: stand.y, heading: ground.facing(stop, stand) }); }
        else if (ground.places.some(place => place.id === id && place.isWhole)) this.stand(ground.entrance(id));
        else return false;
        this.#rest = this.#spin = 0; this.#stop = null;
        return true;
    }

    walkTo(point) { this.#lead(false); this.#way = this.ground.wayTo(this, point).slice(1); this.goal = this.#way.at(-1) ?? null; }

    /** Leads past everything, or stops leading. */
    guide(isOn) {
        if (isOn && this.isDone) { this.#seen.clear(); this.isDone = false; }
        this.#lead(isOn);
        this.told();
    }
    #lead(isOn) {
        if (!isOn && !this.isGuided) return;
        this.isGuided = isOn; this.#way = []; this.goal = null; this.#stop = null; this.#rest = this.#spin = 0;
        this.told();
    }

    // ── What the user does

    key(code, isDown) {
        const name = KEYS[code];
        if (!name) return false;
        if (isDown) this.#held.add(name); else this.#held.delete(name);
        return true;
    }
    release() { this.#held.clear(); this.stick = { x: 0, y: 0 }; }

    turn(right, up) {
        this.heading = (this.heading + right) % TAU; this.pitch = clamp(this.pitch + up, -1.35, 1.35);
        this.#ownLook = 2.5;
    }
    /** A step ahead with the wheel. */
    push(way) { this.#lead(false); this.#way = []; this.goal = null; this.#glide = clamp(this.#glide + way, -3, 3); }

    /** How far a gate has opened before the walker; nothing for what does not open by itself. */
    opened(id) { return this.#levels.get(id); }
    #levels = new Map();

    // ── Time

    /** Goes on by some seconds; tells whether anything still moves. */
    step(seconds) {
        let isMoving = false;
        for (let left = seconds; left > 1e-4; left -= STEP) isMoving = this.#step(Math.min(left, STEP)) || isMoving;
        this.#look();
        return isMoving;
    }

    #step(dt) {
        const held = name => this.#held.has(name) ? 1 : 0, ahead = clamp(held('ahead') - held('back') + this.stick.y, -1, 1), aside = clamp(held('right') - held('left') + this.stick.x, -1, 1), spin = held('turnRight') - held('turnLeft');
        this.#ownLook = Math.max(0, this.#ownLook - dt);
        if (spin) { this.heading = (this.heading + spin * TURN * dt) % TAU; this.#ownLook = 1; }
        let isMoving = !!spin;
        if (ahead || aside) {
            // Who walks by himself is not led any more.
            this.#lead(false); this.#way = []; this.goal = null; this.#glide = 0;
            const size = Math.hypot(ahead, aside), wanted = (held('fast') ? RUN : WALK) * Math.min(1, size);
            this.#speed += (wanted - this.#speed) * Math.min(1, dt * 9);
            const cos = Math.cos(this.heading), sin = Math.sin(this.heading), way = this.#speed * dt / size;
            this.#move((cos * ahead - sin * aside) * way, (sin * ahead + cos * aside) * way);
            isMoving = true;
        } else if (Math.abs(this.#glide) > .01) {
            const way = this.#glide * Math.min(1, dt * 7); this.#glide -= way;
            this.#move(Math.cos(this.heading) * way, Math.sin(this.heading) * way); isMoving = true;
        } else if (this.#way.length) { this.#follow(dt); isMoving = true; }
        else {
            this.#speed = Math.max(0, this.#speed - dt * 8);
            if (this.isGuided) { this.#rove(dt); isMoving = true; }
        }
        if (this.#speed > .2) this.#sway += this.#speed * dt * 4.2;
        for (const gate of this.ground.gates) {
            const wish = distance(gate, this) < gate.reach ? 1 : 0;
            if (gate.level === wish) continue;
            gate.level = wish ? Math.min(1, gate.level + dt * 1.1) : Math.max(0, gate.level - dt * .7); this.#levels.set(gate.id, gate.level); isMoving = true;
        }
        return isMoving || this.#speed > 0;
    }

    #move(x, y) { const place = this.ground.settle({ x: this.x + x, y: this.y + y }); this.x = place.x; this.y = place.y; }

    /** Walks along the way and looks where it leads. */
    #follow(dt) {
        const next = this.#way[0], away = distance(this, next), left = away + this.#way.slice(1).reduce((sum, point, i) => sum + distance(this.#way[i], point), 0), course = Math.atan2(next.y - this.y, next.x - this.x);
        let aim = next, ahead = 1.3 - away;
        for (let i = 1; i < this.#way.length && ahead > 0; i++) { const a = this.#way[i - 1], b = this.#way[i], length = distance(a, b), share = Math.min(1, ahead / (length || 1)); aim = { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share }; ahead -= length; }
        const view = distance(this, aim) > .25 ? turnTo(this.heading, Math.atan2(aim.y - this.y, aim.x - this.x)) : 0;
        if (!this.#ownLook) { this.heading = (this.heading + view * Math.min(1, dt * 3.4)) % TAU; this.pitch += (-.05 - this.pitch) * Math.min(1, dt * 2); }
        const slow = this.#ownLook ? 1 : clamp(Math.cos(view) * 1.15, .12, 1), wanted = (this.isGuided ? left > 9 ? STROLL * 1.7 : STROLL : left > 6 ? RUN * .75 : WALK * 1.15) * slow * clamp(left / .7, .25, 1);
        this.#speed += (wanted - this.#speed) * Math.min(1, dt * 5);
        const way = Math.min(away, this.#speed * dt);
        this.#move(Math.cos(course) * way, Math.sin(course) * way);
        if (distance(this, next) < (this.#way.length > 1 ? .12 : .05) || way >= away) this.#way.shift();
        if (!this.#way.length) this.goal = null;
    }

    /** Between two walks of the led tour: looks around, then chooses where to go. */
    #rove(dt) {
        if (this.#stop) {
            const { stop } = this.#stop;
            if (this.#stop.isNew) {
                this.#stop.isNew = false; this.#seen.add(stop.id); this.told();
                [this.#spin, this.#rest] = stop.isRoom ? [TAU, .5] : [0, PAUSE];
            }
            if (this.#spin > 0) { const turn = Math.min(this.#spin, LOOK * dt * clamp(this.#spin * 2, .2, 1)); this.#spin = this.#spin - turn < .01 ? 0 : this.#spin - turn; if (!this.#ownLook) this.heading = (this.heading + turn) % TAU; return; }
            if (this.#rest > 0) { this.#rest -= dt; if (!stop.isRoom && !this.#ownLook) this.heading += turnTo(this.heading, this.ground.facing({ at: stop.at }, this)) * Math.min(1, dt * 2.5); return; }
        }
        const next = this.ground.nextStop(this, this.#seen, this.ground.placeAt(this)?.spaceId);
        if (!next) { this.isDone = true; this.#lead(false); return; }
        this.#stop = { stop: next.stop, isNew: true };
        if (next.way) this.#way = next.way.slice(1);
        else { const stop = this.#stop, { stand } = next; this.stand({ x: stand.x, y: stand.y, heading: this.ground.facing(next.stop, stand) }); this.#stop = stop; }
    }

    #look() { const place = this.ground.placeAt(this); if (place?.id !== this.place?.id) { this.place = place; this.told(); } }
}
