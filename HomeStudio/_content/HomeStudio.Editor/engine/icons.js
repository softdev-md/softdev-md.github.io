// The Lucide icons of the interface as paths for a canvas.
const shapes = new Map();
let loading;

const number = (node, name) => Number(node.getAttribute(name) ?? 0);

function add(path, node) {
    switch (node.localName) {
        case 'path': path.addPath(new Path2D(node.getAttribute('d'))); break;
        case 'line': path.moveTo(number(node, 'x1'), number(node, 'y1')); path.lineTo(number(node, 'x2'), number(node, 'y2')); break;
        case 'circle': path.moveTo(number(node, 'cx') + number(node, 'r'), number(node, 'cy')); path.arc(number(node, 'cx'), number(node, 'cy'), number(node, 'r'), 0, Math.PI * 2); break;
        case 'ellipse': path.moveTo(number(node, 'cx') + number(node, 'rx'), number(node, 'cy')); path.ellipse(number(node, 'cx'), number(node, 'cy'), number(node, 'rx'), number(node, 'ry'), 0, 0, Math.PI * 2); break;
        case 'rect': path.roundRect(number(node, 'x'), number(node, 'y'), number(node, 'width'), number(node, 'height'), number(node, 'rx')); break;
        case 'polyline': case 'polygon': {
            const values = node.getAttribute('points').trim().split(/[\s,]+/).map(Number);
            for (let i = 0; i < values.length; i += 2) i ? path.lineTo(values[i], values[i + 1]) : path.moveTo(values[i], values[i + 1]);
            if (node.localName === 'polygon') path.closePath();
        }
    }
}

export const load = () => loading ??= (async () => {
    const text = await (await fetch(new URL('../../HomeStudio.Framework/icons/lucide.svg', import.meta.url))).text();
    for (const symbol of new DOMParser().parseFromString(text, 'image/svg+xml').querySelectorAll('symbol')) {
        const path = new Path2D();
        for (const node of symbol.querySelectorAll('*')) add(path, node);
        shapes.set(symbol.id, path);
    }
})();

/** Draws an icon around a point. */
export function drawIcon(context, name, x, y, size, color, turn = 0) {
    const path = shapes.get(name);
    if (!path) return;
    context.save();
    context.translate(x, y);
    if (turn) context.rotate(turn);
    context.scale(size / 24, size / 24);
    context.translate(-12, -12);
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.lineCap = context.lineJoin = 'round';
    context.setLineDash([]);
    context.stroke(path);
    context.restore();
}
