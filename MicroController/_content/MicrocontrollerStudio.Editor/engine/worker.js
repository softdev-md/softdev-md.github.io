// The simulation away from the page, so a busy circuit never makes the editor slow.
import { Loop } from './loop.js';

const channel = new MessageChannel(), waiting = [];
channel.port1.onmessage = () => waiting.shift()();
const loop = new Loop(message => postMessage(message), run => { waiting.push(run); channel.port2.postMessage(null); });
addEventListener('message', event => loop.handle(event.data));
postMessage({ type: 'ready' });
