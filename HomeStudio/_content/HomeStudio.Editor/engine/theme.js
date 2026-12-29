// The colours of the theme for what is drawn on a canvas; the names are those of editor.css without "--ws-".
const known = new Map();
window.addEventListener('ws-theme', () => known.clear());

export const colour = name => {
    if (!known.has(name)) known.set(name, getComputedStyle(document.documentElement).getPropertyValue('--ws-' + name).trim().replace(/^#(\w{3,4})$/, (_, short) => '#' + [...short].map(digit => digit + digit).join('')));
    return known.get(name);
};
