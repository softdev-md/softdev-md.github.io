// The circuit as a file: PNG, SVG, or a PDF page of A4 with the list of the parts.
import { Scene } from './scene.js';
import { SvgContext } from './svg.js';
import { colors, paintFor } from './theme.js';

/** The longest side of a picture in pixels, and the free place around the circuit in the units of the canvas. */
const MOST = 12000, AROUND = 25;
/** A page of A4 in points and how many pixels a point gets: 216 dots an inch. */
const PAGE = [842, 595], DENSE = 3;

const grounds = { theme: () => colors.stage, white: () => '#ffffff', none: () => null };

/**
 * Makes the file.
 * @param source { catalog, circuit, states }
 * @param options { format: 'png', 'svg' or 'pdf', ground: 'theme', 'white' or 'none', scale, labels, title, parts: [[name, details], …], heading }
 * @returns The file, or null when the circuit is empty.
 */
export async function exportPicture({ catalog, circuit, states }, options) {
    const isLight = options.ground === 'white' || options.format === 'pdf' || options.ground === 'none' || document.documentElement.dataset.theme === 'light';
    return await paintFor(isLight, () => {
        const scene = new Scene(catalog); scene.use(circuit); scene.states = states; const box = scene.bounds(); if (!box) return null;
        const area = { x: box.left - AROUND, y: box.top - AROUND, width: box.right - box.left + AROUND * 2, height: box.bottom - box.top + AROUND * 2 }, ground = (grounds[options.ground] ?? grounds.theme)();
        const paint = context => scene.draw(context, { labels: options.labels });
        if (options.format === 'svg') {
            const context = new SvgContext(document.createElement('canvas').getContext('2d')); if (ground) { context.fillStyle = ground; context.fillRect(area.x, area.y, area.width, area.height); }
            paint(context); return new Blob([context.write(area, options.title)], { type: 'image/svg+xml' });
        }
        if (options.format === 'pdf') return pagesOf(paint, area, options);
        const scale = Math.min(options.scale, MOST / area.width, MOST / area.height), { canvas, context } = sheet(area.width * scale, area.height * scale);
        if (ground) { context.fillStyle = ground; context.fillRect(0, 0, canvas.width, canvas.height); }
        context.scale(scale, scale); context.translate(-area.x, -area.y); paint(context);
        return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    });
}

function sheet(width, height) { const canvas = document.createElement('canvas'); canvas.width = Math.ceil(width); canvas.height = Math.ceil(height); return { canvas, context: canvas.getContext('2d') }; }

/** Draws the pages. The letters of any language are on the picture, so the file needs no fonts. */
function pagesOf(paint, area, { title, parts = [], heading = '' }) {
    const [long, short] = PAGE, isWide = area.width >= area.height, [width, height] = isWide ? [long, short] : [short, long], edge = 36, pages = [];
    const page = draw => { const { canvas, context } = sheet(width * DENSE, height * DENSE); context.scale(DENSE, DENSE); context.fillStyle = '#fff'; context.fillRect(0, 0, width, height); context.fillStyle = '#1b1b1f'; context.textBaseline = 'top'; draw(context); pages.push(canvas.toDataURL('image/jpeg', .93)); };
    page(c => {
        c.font = '600 15px Inter, sans-serif'; c.fillText(title, edge, edge - 8, width - edge * 2);
        const top = edge + 20, scale = Math.min((width - edge * 2) / area.width, (height - top - edge) / area.height, 1.6);
        c.translate(width / 2, top + (height - top - edge) / 2); c.scale(scale, scale); c.translate(-area.x - area.width / 2, -area.y - area.height / 2); paint(c);
    });
    const lines = Math.floor((height - edge * 2 - 30) / 16);
    for (let from = 0; from < parts.length; from += lines) page(c => {
        c.font = '600 15px Inter, sans-serif'; c.fillText(heading, edge, edge - 8);
        parts.slice(from, from + lines).forEach(([name, details], i) => { const y = edge + 24 + i * 16; c.fillStyle = '#1b1b1f'; c.font = '500 9.5px Inter, sans-serif'; c.fillText(name, edge, y, width * .42 - edge); c.fillStyle = '#4a4e5a'; c.font = '400 9.5px Inter, sans-serif'; c.fillText(details, width * .42, y, width * .58 - edge); c.fillStyle = '#e4e4ea'; c.fillRect(edge, y + 12.5, width - edge * 2, .5); });
    });
    return pdfOf(pages.map(address => Uint8Array.from(atob(address.slice(address.indexOf(',') + 1)), letter => letter.charCodeAt(0))), width, height);
}

/** Writes a PDF of pages that are pictures in JPEG. */
export function pdfOf(pictures, width, height) {
    const pieces = [], places = []; let size = 0; const text = new TextEncoder(), put = piece => { const bytes = typeof piece === 'string' ? text.encode(piece) : piece; pieces.push(bytes); size += bytes.length; };
    const object = (body, stream) => { places.push(size); put(`${places.length} 0 obj\n${body}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
    put('%PDF-1.4\n%\u00e2\u00e3\n'); object('<</Type/Catalog/Pages 2 0 R>>'); object(`<</Type/Pages/Count ${pictures.length}/Kids[${pictures.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
    pictures.forEach((picture, i) => {
        const first = 3 + i * 3, draw = text.encode(`q ${width} 0 0 ${height} 0 0 cm /P Do Q`), [w, h] = sizeOf(picture);
        object(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]/Contents ${first + 1} 0 R/Resources<</XObject<</P ${first + 2} 0 R>>>>>>`); object(`<</Length ${draw.length}>>`, draw);
        object(`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${picture.length}>>`, picture);
    });
    const start = size; put(`xref\n0 ${places.length + 1}\n0000000000 65535 f \n${places.map(place => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${places.length + 1}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(pieces, { type: 'application/pdf' });
}

/** The width and the height that a JPEG tells about itself. */
function sizeOf(bytes) { for (let at = 2; at < bytes.length;) { const kind = bytes[at + 1]; if (kind >= 0xc0 && kind <= 0xc3) return [bytes[at + 7] << 8 | bytes[at + 8], bytes[at + 5] << 8 | bytes[at + 6]]; at += 2 + (bytes[at + 2] << 8 | bytes[at + 3]); } throw new Error('This is not a JPEG.'); }
