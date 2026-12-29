// The level of the sound, as in the Audio panel: two bars in decibels with the peaks that stay for a moment.
import { colour } from './theme.js';

const LOWEST = -48;
const toHeight = level => { const decibels = 20 * Math.log10(Math.max(level, 1e-5)); return Math.max(0, Math.min(1, 1 - decibels / LOWEST)); };

export class Meters {
    #values = [0, 0]; #holds = [0, 0];

    constructor(canvas) { this.canvas = canvas; this.resizing = new ResizeObserver(() => this.draw([0, 0])); this.resizing.observe(canvas); }
    dispose() { this.resizing.disconnect(); }
    get isQuiet() { return this.#values.every(value => value < .002) && this.#holds.every(value => value < .002); }

    draw(levels) {
        const { canvas } = this, ratio = devicePixelRatio || 1, width = canvas.clientWidth, height = canvas.clientHeight, c = canvas.getContext('2d');
        if (!width || !height) return;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); }
        c.setTransform(ratio, 0, 0, ratio, 0, 0); c.clearRect(0, 0, width, height);
        const top = 8, tall = height - 16, scale = 24, bar = Math.min(16, (width - scale - 6) / 2), fill = c.createLinearGradient(0, top + tall, 0, top);
        fill.addColorStop(0, '#2f9e5b'); fill.addColorStop(.62, '#48c774'); fill.addColorStop(.82, '#f0c25a'); fill.addColorStop(.96, '#ff5a4f');
        c.font = '9.5px Inter, "Segoe UI", sans-serif'; c.fillStyle = colour('text-3'); c.textAlign = 'right'; c.textBaseline = 'middle';
        for (let decibels = 0; decibels >= LOWEST; decibels -= height < 160 ? 12 : 6) { const y = top + tall * decibels / LOWEST; c.fillText(String(decibels), scale - 5, y); c.fillRect(scale - 2, y, 2, 1); }
        levels.forEach((level, i) => {
            const value = this.#values[i] = Math.max(toHeight(level), this.#values[i] - .035), hold = this.#holds[i] = Math.max(value, this.#holds[i] - .006), x = scale + 3 + i * (bar + 3);
            c.fillStyle = colour('meter'); c.fillRect(x, top, bar, tall); c.fillStyle = fill; c.fillRect(x, top + tall * (1 - value), bar, tall * value); c.fillStyle = hold > .97 ? '#ff5a4f' : colour('meter-peak'); if (hold > .004) c.fillRect(x, top + tall * (1 - hold), bar, 1.5);
        });
    }
}
