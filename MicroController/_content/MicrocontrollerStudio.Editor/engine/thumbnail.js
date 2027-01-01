// <part-picture part="arduino-uno">: the picture of a part in the library. It draws itself when it comes into view.
import { drawPart } from './parts.js';

/** The free place around a part in its own units: sockets and lamps go beyond its edge. */
const AROUND = 12, LARGEST = 1.5;
let catalog = null;
const waiting = new Set();

class PartPicture extends HTMLElement {
    static observedAttributes = ['part'];
    #canvas = null; #seen = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { this.#seen.disconnect(); this.#paint(); } }, { rootMargin: '200px' });

    connectedCallback() { waiting.add(this); this.repaint(); }
    disconnectedCallback() { waiting.delete(this); this.#seen.disconnect(); }
    attributeChangedCallback() { if (this.isConnected) this.repaint(); }
    repaint() { this.#seen.disconnect(); if (catalog) this.#seen.observe(this); }

    #paint() {
        const descriptor = catalog.get(this.getAttribute('part')), { clientWidth: width, clientHeight: height } = this; if (!descriptor || !width || !height) return;
        if (!this.#canvas) this.append(this.#canvas = document.createElement('canvas'));
        // A large part is drawn larger than it is shown: made small by the browser, it keeps its details.
        const scale = Math.min(LARGEST, width / (descriptor.width + AROUND * 2), height / (descriptor.height + AROUND * 2)) * devicePixelRatio, more = Math.max(1, Math.ceil(1 / scale)), large = document.createElement('canvas'), context = this.#canvas.getContext('2d');
        this.#canvas.width = Math.round(width * devicePixelRatio); this.#canvas.height = Math.round(height * devicePixelRatio); large.width = this.#canvas.width * more; large.height = this.#canvas.height * more;
        const pen = large.getContext('2d'); pen.translate(large.width / 2, large.height / 2); pen.scale(scale * more, scale * more); pen.translate(-descriptor.width / 2, -descriptor.height / 2);
        drawPart(pen, { type: descriptor.type, properties: Object.fromEntries((descriptor.properties ?? []).map(property => [property.name, property.default])) }, descriptor);
        context.imageSmoothingQuality = 'high'; context.drawImage(large, 0, 0, this.#canvas.width, this.#canvas.height);
    }
}
customElements.define('part-picture', PartPicture);

/** Gives the pictures the list of the parts; after a change of the theme or of the fonts they are drawn anew. */
export function showPictures(parts = catalog) { catalog = parts; for (const picture of waiting) picture.repaint(); }
