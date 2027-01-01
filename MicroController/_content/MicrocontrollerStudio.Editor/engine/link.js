// A circuit inside a link: the project goes into the part after #, which a browser never sends to a server.
const MARK = '#project=';
/** Browsers and servers of messages do not take longer addresses. */
export const LONGEST = 400000;

const pass = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** Makes the link. @param json The project. @param page The address of the editor. */
export async function linkOf(json, page) {
    const bytes = await pass(new TextEncoder().encode(json), new CompressionStream('deflate-raw')); let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return page.split('#')[0] + MARK + btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The project of a link, or null when there is none in it. */
export async function projectOf(address) {
    const at = address.indexOf(MARK); if (at < 0) return null;
    const text = atob(address.slice(at + MARK.length).replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(await pass(Uint8Array.from(text, letter => letter.charCodeAt(0)), new DecompressionStream('deflate-raw')));
}

/** Puts a text into the clipboard, also on a page without a certificate, where the browser has no other way. */
export async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* the old way follows */ }
    const field = document.createElement('textarea'); field.value = text; field.style.cssText = 'position:fixed;opacity:0'; document.body.append(field); field.select();
    try { return document.execCommand('copy'); } finally { field.remove(); }
}
