// The hands and the eyes of the tour: the mouse, the fingers and the keys of the walker, his camera, his small map.
import { TAU, clamp, footprintOf } from './geometry.js';
import { drawWalker } from './paint.js';
import { colour } from './theme.js';
import { Tour } from './tour.js';

const MOUSE = .0032, FINGER = .0052, ARM = 6, MAP = 2;
/** Keys the tour leaves to the studio: the time goes on and stops as ever, and a search is a search. */
const LEFT = /^(Space|Comma|Period|F\d+|Shift\+T|Ctrl\+.*)$/;

export class TourView {
    #app; #stage; #canvas; #drag = null; #stick = null; #before = null; #picture = null; #touch; #leave; #last = 0; #isMoving = false; #sent = ''; #abort = null;

    /** @param touch tells what is seen at a place of the canvas, or in its middle; @param leave ends the tour. */
    constructor(app, { touch, leave }) {
        this.#app = app; this.#touch = touch; this.#leave = leave;
        this.tour = new Tour(app, app.space, () => this.tell());
    }

    get isCaptured() { return !!this.#canvas && document.pointerLockElement === this.#canvas; }

    attach(stage, canvas, signal) {
        this.#stage = stage; this.#canvas = canvas; this.#drag = this.#stick = null;
        this.#abort = new AbortController();
        const until = AbortSignal.any([signal, this.#abort.signal]), listen = (target, type, listener, more) => target.addEventListener(type, listener, { signal: until, ...more });
        listen(stage, 'pointerdown', event => this.#press(event));
        listen(stage, 'pointermove', event => this.#lean(event));
        for (const type of ['pointerup', 'pointercancel']) listen(stage, type, event => this.#letGo(event));
        listen(canvas, 'wheel', event => { event.preventDefault(); this.tour.push(-Math.sign(event.deltaY) * .7); this.#wake(); }, { passive: false });
        listen(document, 'keyup', event => { this.tour.key(event.code, false); });
        listen(document, 'pointerlockchange', () => this.tell());
        listen(window, 'blur', () => this.tour.release());
        canvas.focus({ preventScroll: true });
        this.tell();
    }

    detach() { if (this.isCaptured) document.exitPointerLock(); this.#abort?.abort(); }

    #wake() { this.#app.wake(); }

    /** Tells the page where the walker is; only what has changed is worth a word. */
    tell() {
        const { tour } = this;
        if (!tour) return;
        const { place } = tour, state = JSON.stringify({
            isOn: true, isGuided: tour.isGuided, isDone: tour.isDone, isCaptured: this.isCaptured, zoneId: place?.id ?? tour.space.id, place: place?.name ?? tour.space.name, within: place && place.name !== place.group ? place.group : '', seen: tour.seen,
            stops: tour.ground.stops.map(({ id, name, group }) => ({ id, name, group })),
        });
        if (state === this.#sent) return;
        this.#sent = state; this.#app.send('TourTold', state); this.#wake();
    }

    // ── The camera

    /** Goes on to a moment and puts the camera into the eyes; tells whether the next picture is another one. */
    pose(camera, target, now) {
        const { tour } = this, pause = (now - this.#last) / 1000, isMoving = tour.step(this.#isMoving ? clamp(pause, .001, .25) : .016);
        // After a rest the time begins anew, and on a slow device the walk stays as fast.
        this.#last = now; this.#isMoving = isMoving;
        const side = Math.cos(tour.pitch);
        camera.position.set(tour.x, tour.eye, tour.y);
        target.set(tour.x + Math.cos(tour.heading) * side, tour.eye + Math.sin(tour.pitch), tour.y + Math.sin(tour.heading) * side);
        camera.lookAt(target);
        this.#drawMap();
        return isMoving;
    }

    /** A wide look, also on a narrow phone. */
    static fieldOf(aspect) { return clamp(Math.max(58, 2 * Math.atan(Math.tan(28 * Math.PI / 180) / aspect) * 180 / Math.PI), 58, 82); }

    // ── The hands

    key(code, keys) {
        if (keys === 'Escape') { this.#leave(); return true; }
        if (/Ctrl|Alt/.test(keys)) return false;
        if (this.tour.key(code, true)) { this.#wake(); return true; }
        if (code === 'KeyE') { this.#use(this.#touch(null), 3); return true; }
        if (code === 'KeyG') { this.tour.guide(!this.tour.isGuided); this.#wake(); return true; }
        if (code === 'KeyM') { this.capture(); return true; }
        // The letters of the tools and the key that deletes wait for the end of the tour.
        return !LEFT.test(keys) && /^(Shift\+)?([A-Z]|\d|Delete|Backspace)$/.test(keys);
    }

    /** The mouse turns the head without a button, until Escape. */
    capture() {
        if (this.isCaptured) { document.exitPointerLock(); return; }
        this.#canvas.focus({ preventScroll: true });
        this.#canvas.requestPointerLock?.()?.catch?.(() => { });
    }

    down(event) {
        if (event.button !== 0) return;
        this.#drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, isMoved: false };
        if (!this.isCaptured) this.#canvas.setPointerCapture(event.pointerId);
    }
    move(event) {
        const drag = this.#drag;
        if (this.isCaptured) { this.tour.turn(event.movementX * MOUSE * .75, -event.movementY * MOUSE * .75); this.#wake(); return; }
        if (drag?.id !== event.pointerId) return;
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 5) drag.isMoved = true;
        // The mouse turns the head; a finger holds the picture and moves it.
        const way = event.pointerType === 'touch' ? -FINGER : MOUSE;
        if (drag.isMoved) this.tour.turn((event.clientX - drag.x) * way, -(event.clientY - drag.y) * way);
        drag.x = event.clientX; drag.y = event.clientY; this.#wake();
    }
    up(event) {
        const drag = this.#drag;
        if (drag?.id !== event.pointerId) return;
        this.#drag = null;
        if (!drag.isMoved && event.type === 'pointerup') this.#use(this.#touch(this.isCaptured ? null : event), ARM, true);
    }

    /** Presses the device that is within reach, or walks to the point. */
    #use(hit, reach, isWalking = false) {
        if (!hit) return;
        const { tour } = this, thing = tour.ground.things.get(hit.id), isOwn = this.#app.isRunning || !this.#app.frame?.isLive;
        if (thing && hit.distance < reach && isOwn && this.#app.itemOf(thing.type)?.isDevice && !tour.ground.gates.some(gate => gate.id === thing.id)) this.#app.send('Pressed', thing.id);
        else if (isWalking) tour.walkTo({ x: hit.point.x, y: hit.point.z });
        this.#wake();
    }

    // ── The stick and the map

    #press(event) {
        const stick = event.target.closest?.('.tour-stick'), map = event.target.closest?.('.tour-map');
        if (stick) { this.#stick = { id: event.pointerId, element: stick }; stick.setPointerCapture(event.pointerId); this.#lean(event); }
        else if (map) this.#jump(event, map);
    }
    #lean(event) {
        if (this.#stick?.id !== event.pointerId) return;
        const { element } = this.#stick, box = element.getBoundingClientRect(), half = box.width / 2, x = (event.clientX - box.left - half) / half, y = (event.clientY - box.top - half) / half, size = Math.max(1, Math.hypot(x, y));
        this.tour.stick = { x: x / size, y: -y / size };
        element.style.setProperty('--x', `${x / size * half * .6}px`); element.style.setProperty('--y', `${y / size * half * .6}px`);
        this.#wake();
    }
    #letGo(event) {
        if (this.#stick?.id !== event.pointerId) return;
        this.#stick.element.style.removeProperty('--x'); this.#stick.element.style.removeProperty('--y');
        this.#stick = null; this.tour.stick = { x: 0, y: 0 };
    }

    /** The map shows the building one is in, else the open space. */
    #mapped() {
        const { ground, place } = this.tour, id = place?.spaceId ?? ground.space.id, space = this.#app.spaceOf(id), stage = ground.places.find(place => place.id === id)?.stage;
        return { space, into: stage?.into ?? (point => point), out: stage?.out ?? (point => point), turn: stage?.turn ?? 0 };
    }
    #drawMap() {
        const canvas = this.#stage?.querySelector('.tour-map');
        if (!canvas?.clientWidth) return;
        const { space, into, turn } = this.#mapped(), { tour } = this, width = canvas.clientWidth, height = canvas.clientHeight, context = canvas.getContext('2d'), mark = `${width}|${height}|${colour('plan-paper')}`;
        if (!space) return;
        if (this.#picture?.space !== space || this.#picture.mark !== mark) {
            const box = space.kind === 'site' ? { left: 0, top: 0, right: space.width, bottom: space.depth } : footprintOf(space), scale = Math.min((width - 16) / (box.right - box.left), (height - 16) / (box.bottom - box.top));
            this.#picture = { space, mark, image: this.#app.plan.picture(space, width, height, MAP, false), scale, left: width / 2 - (box.left + box.right) / 2 * scale, top: height / 2 - (box.top + box.bottom) / 2 * scale };
            canvas.width = width * MAP; canvas.height = height * MAP; this.#before = null;
        }
        const { image, scale, left, top } = this.#picture, at = into(tour), heading = tour.heading - turn * Math.PI / 180, now = `${at.x.toFixed(2)}|${at.y.toFixed(2)}|${(heading % TAU).toFixed(2)}`;
        if (now === this.#before) return;
        this.#before = now;
        context.setTransform(1, 0, 0, 1, 0, 0); context.drawImage(image, 0, 0); context.setTransform(MAP, 0, 0, MAP, 0, 0);
        drawWalker(context, left + at.x * scale, top + at.y * scale, heading, 1);
    }
    #jump(event, canvas) {
        if (!this.#picture) return;
        const box = canvas.getBoundingClientRect(), { scale, left, top } = this.#picture, { tour } = this;
        tour.guide(false);
        tour.stand(tour.ground.settle(this.#mapped().out({ x: (event.clientX - box.left - left) / scale, y: (event.clientY - box.top - top) / scale })));
        this.#wake();
    }
}
