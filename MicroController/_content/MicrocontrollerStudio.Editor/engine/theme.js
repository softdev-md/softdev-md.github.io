// The colours of everything that is drawn on a canvas. The page has its own list in editor.css; the theme itself is chosen by framework.js.
const isPageLight = () => globalThis.document?.documentElement.dataset.theme === 'light';
let isLight = isPageLight();
const DARK = {
    stage: '#1b1c20', grid: '#33353c', label: '#c3c7d0', edge: '#0d0e10', hose: '#6b717d', chosen: '#4d90ff', chosenWire: '#ffffff', hoverWire: '#a9c9ff', ring: '#ffffff', net: '#ffd34d', free: '#4cf08a', taken: '#ff4b3e', flow: '#fff3b0', draft: '#8ab8ff',
    screen: '#151517', line: '#27272b', head: '#1c1c1f', text: '#ececee', faint: '#85858d', veil: '#ffffff0d', bar: '#ffffff30', cursor: '#ffffff55', marks: '#b9b9c2',
    onSeries: '#0d0e10', series: ['#62a0ff', '#4cc38a', '#f5a524', '#ff7b74', '#b07cff', '#35c5d8', '#ff8fc7', '#f2e24b'],
};
const LIGHT = {
    stage: '#f1f2f5', grid: '#c6c9d2', label: '#3b3f4a', edge: '#4a4e5a', hose: '#4a4e5a', chosen: '#2b70e4', chosenWire: '#2b70e4', hoverWire: '#7fb0ff', ring: '#1b1b1f', net: '#d08700', free: '#0f9a4c', taken: '#d63a2e', flow: '#fff7c9', draft: '#2b70e4',
    screen: '#ffffff', line: '#e4e4ea', head: '#f4f4f7', text: '#1b1b1f', faint: '#676771', veil: '#2b70e414', bar: '#00000038', cursor: '#00000055', marks: '#5b5b65',
    onSeries: '#ffffff', series: ['#1a5fd0', '#14804a', '#b06a00', '#d23c36', '#7c3fe0', '#0b8296', '#c7378a', '#857400'],
};

/** The colours of the theme that is shown now. */
export const colors = { ...DARK };

/** Takes the colours of the theme of the page. */
export function readTheme() { use(isPageLight()); }
function use(light) { isLight = light; Object.assign(colors, light ? LIGHT : DARK); }

/** Draws something in the colours for a light ground or for a dark one, whatever the page looks like. */
export function paintFor(light, draw) { use(light); try { return draw(); } finally { readTheme(); } }

/** The colour of words that stand beside a part, not on it: they are made for a dark ground, so a light ground needs them darker. */
export const beside = color => isLight ? '#' + color.slice(1).match(/../g).map(channel => Math.round(parseInt(channel, 16) * .5).toString(16).padStart(2, '0')).join('') : color;

readTheme();
