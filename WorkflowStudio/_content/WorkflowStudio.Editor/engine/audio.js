// The sound: synthesized music and effects, recordings, and one graph for the playback and the export, so both sound the same.
import { valueOf } from './evaluate.js';
import { RATE } from './media.js';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const hertz = note => 440 * 2 ** ((note - 69) / 12);

let noiseBuffer;
function noise(context) {
    if (!noiseBuffer) { noiseBuffer = new AudioBuffer({ length: RATE * 2, sampleRate: RATE }); const data = noiseBuffer.getChannelData(0); let seed = 1; for (let i = 0; i < data.length; i++) { seed = seed * 16807 % 2147483647; data[i] = seed / 1073741823 - 1; } }
    const source = context.createBufferSource(); source.buffer = noiseBuffer; source.loop = true;
    return source;
}
function envelope(context, at, attack, peak, decay, output) { const gain = context.createGain(); gain.gain.setValueAtTime(.0001, at); gain.gain.linearRampToValueAtTime(peak, at + attack); gain.gain.exponentialRampToValueAtTime(.0001, at + attack + decay); gain.connect(output); return gain; }
function tone(context, type, frequency, at, length, output, slideTo) { const source = context.createOscillator(); source.type = type; source.frequency.setValueAtTime(frequency, at); if (slideTo) source.frequency.exponentialRampToValueAtTime(slideTo, at + length); source.connect(output); source.start(at); source.stop(at + length + .05); return source; }
function hiss(context, at, length, type, frequency, q, output, slideTo) { const source = noise(context), filter = context.createBiquadFilter(); filter.type = type; filter.frequency.setValueAtTime(frequency, at); if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, at + length); filter.Q.value = q; source.connect(filter); filter.connect(output); source.start(at, at * 7.3 % 1.5); source.stop(at + length + .05); }

const SOUND_LENGTH = 2.4;
const SOUNDS = {
    pop: (c, t, o) => tone(c, 'sine', 420, t, .09, envelope(c, t, .004, .5, .1, o), 900),
    click: (c, t, o) => { hiss(c, t, .03, 'highpass', 3200, 1, envelope(c, t, .001, .4, .03, o)); tone(c, 'square', 1800, t, .02, envelope(c, t, .001, .08, .02, o)); },
    whoosh: (c, t, o) => hiss(c, t, .42, 'bandpass', 350, 1.3, envelope(c, t, .16, .75, .26, o), 3600),
    hit: (c, t, o) => { tone(c, 'sine', 130, t, .5, envelope(c, t, .003, 1, .5, o), 34); hiss(c, t, .16, 'lowpass', 1800, .7, envelope(c, t, .002, .55, .16, o)); },
    riser: (c, t, o) => { const g = c.createGain(); g.gain.setValueAtTime(.001, t); g.gain.exponentialRampToValueAtTime(.45, t + 1.2); g.gain.linearRampToValueAtTime(0, t + 1.25); g.connect(o); hiss(c, t, 1.2, 'bandpass', 300, 2, g, 6000); tone(c, 'sawtooth', 110, t, 1.2, envelope(c, t, 1.08, .08, .1, o), 440); },
    spark: (c, t, o) => [0, 4, 7, 12].forEach((note, i) => tone(c, 'sine', hertz(88 + note), t + i * .045, .3, envelope(c, t + i * .045, .003, .14, .3, o))),
    type: (c, t, o) => { for (let i = 0; i < 7; i++) { const at = t + i * .08; hiss(c, at, .025, 'bandpass', 2400 + i * 733 % 900, 2, envelope(c, at, .001, .55, .028, o)); } },
    bell: (c, t, o) => [[1, .3], [2.76, .16], [5.4, .07]].forEach(([ratio, volume]) => tone(c, 'sine', 880 * ratio, t, 1.1, envelope(c, t, .002, volume, 1.1 / Math.sqrt(ratio), o))),
    thock: (c, t, o) => { tone(c, 'triangle', 240, t, .09, envelope(c, t, .001, .8, .1, o), 95); hiss(c, t, .03, 'bandpass', 1100, 1.5, envelope(c, t, .001, .5, .035, o)); },
};

const CHORDS = {
    electro: [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 9]], lofi: [[0, 3, 7, 10, 14], [5, 8, 12, 15], [-2, 2, 5, 9, 12], [3, 7, 10, 14]],
    cinema: [[0, 7, 12, 15], [-4, 3, 8, 12], [3, 10, 15, 19], [-2, 5, 10, 14]], ambient: [[0, 7, 10, 14], [-4, 3, 7, 12]], pulse: [[0, 7, 12], [0, 7, 12], [-4, 3, 8], [-2, 5, 10]],
};

// One bar of the music. A small graph is rendered quickly, and the finished bars are laid one after another.
function playBar(context, { style, beat, key }, index, isFull, output) {
    const chords = CHORDS[style], root = 48 + key, bar = beat * 4, chord = chords[index % chords.length], isWide = style === 'electro' || style === 'cinema';
    const filter = context.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = style === 'lofi' ? 1900 : style === 'ambient' ? 1500 : 5200; filter.connect(output);
    const pad = context.createGain(); pad.connect(filter);
    const kick = (t, volume = 1) => { tone(context, 'sine', 150, t, .22, envelope(context, t, .002, .95 * volume, .24, output), 44); if (style === 'electro') { pad.gain.setValueAtTime(.35, t); pad.gain.linearRampToValueAtTime(1, t + beat * .7); } };
    const hat = (t, volume) => hiss(context, t, .04, 'highpass', 8000, 1, envelope(context, t, .001, .16 * volume, .045, output)), clap = (t, volume = 1) => hiss(context, t, .13, 'bandpass', 1600, .9, envelope(context, t, .002, .5 * volume, .14, output));
    for (const note of chord) for (const detune of isWide ? [-6, 6] : [0]) {
        const gain = context.createGain(), peak = { electro: .045, lofi: .07, cinema: .06, ambient: .09, pulse: .03 }[style];
        gain.gain.setValueAtTime(0, 0); gain.gain.linearRampToValueAtTime(peak, Math.min(bar * .4, style === 'electro' ? .05 : style === 'lofi' ? .03 : bar * .4)); gain.gain.linearRampToValueAtTime(style === 'lofi' ? peak * .3 : peak * .8, bar * .9); gain.gain.linearRampToValueAtTime(0, bar + .02); gain.connect(pad);
        tone(context, isWide ? 'sawtooth' : 'triangle', hertz(root + 12 + note), 0, bar, gain).detune.value = detune;
    }
    const bass = chord[0] + root - 12, at = (place, play) => play(place * beat);
    if (style === 'electro' || style === 'pulse') {
        const isHouse = style === 'electro';
        for (let q = 0; q < 4; q++) { if (isFull) at(q, t => kick(t)); at(q + .5, t => hat(t, isFull ? 1 : .5)); if (isFull && q % 2) at(q, t => clap(t, isHouse ? .8 : .4)); if (isHouse && isFull) at(q + .75, t => hat(t, .4)); }
        for (let q = 0; q < 8; q++) at(q / 2 + (isHouse ? .25 : 0), t => tone(context, isHouse ? 'sawtooth' : 'sine', hertz(bass + (q === 7 ? 12 : 0)), t, beat * .3, envelope(context, t, .005, isFull ? .2 : .1, beat * .32, filter)));
        const order = [0, 2, 1, 3, 2, 1, 3, 2]; for (let q = 0; q < 16; q++) if (index > 1 || q % 2 === 0) at(q / 4, t => tone(context, 'square', hertz(root + 24 + chord[order[q % 8] % chord.length]), t, .1, envelope(context, t, .003, isHouse ? .03 : .05, .13, filter)));
    } else if (style === 'lofi') {
        if (isFull) { at(0, t => kick(t, .7)); at(2.5, t => kick(t, .55)); at(1, t => clap(t, .45)); at(3, t => clap(t, .45)); }
        for (let q = 0; q < 8; q++) at(q / 2 + (q % 2 ? .08 : 0), t => hat(t, q % 2 ? .35 : .6));
        at(0, t => tone(context, 'sine', hertz(bass), t, beat * 1.6, envelope(context, t, .01, .4, beat * 1.7, output))); at(2.5, t => tone(context, 'sine', hertz(bass + 7), t, beat, envelope(context, t, .01, .3, beat, output)));
        [1.5, 2.25, 3.5].forEach((q, j) => at(q, t => tone(context, 'sine', hertz(root + 24 + chord[(j + index) % chord.length]), t, .5, envelope(context, t, .005, .09, .6, output))));
    } else {
        tone(context, 'sine', hertz(bass), 0, bar, envelope(context, 0, .3, style === 'cinema' ? .3 : .18, bar, output));
        if (style === 'cinema') { tone(context, 'sine', 70, 0, 1.1, envelope(context, 0, .004, isFull ? .8 : .4, 1.2, output), 34); hiss(context, 0, .3, 'lowpass', 500, 1, envelope(context, 0, .004, .35, .35, output)); for (let q = 0; q < 8; q++) at(q / 2, t => tone(context, 'sawtooth', hertz(root + chord[q % 2 ? 1 : 0]), t, .14, envelope(context, t, .006, isFull ? .1 : .05, .17, filter))); }
        else for (let q = 0; q < 4; q++) at(q + index % 2 * .5, t => tone(context, 'sine', hertz(root + 24 + chord[(q * 2 + index) % chord.length]), t, 1.4, envelope(context, t, .02, .06, 1.6, output)));
    }
}

const rendered = new Map();
function render(key, seconds, draw) {
    if (!rendered.has(key)) { if (rendered.size > 160) rendered.clear(); const context = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE); draw(context); rendered.set(key, context.startRendering()); }
    return rendered.get(key);
}
function addTo(target, source, at) {
    const offset = Math.round(at * RATE), count = Math.min(source.length, target.length - offset);
    for (let channel = 0; channel < 2; channel++) { const a = target.getChannelData(channel), b = source.getChannelData(Math.min(channel, source.numberOfChannels - 1)); for (let i = Math.max(0, -offset); i < count; i++) a[offset + i] += b[i]; }
}

const musicOf = layer => ({ style: valueOf(layer, 'music.style', 0), beat: 60 / valueOf(layer, 'music.tempo', 0), key: Math.round(valueOf(layer, 'music.key', 0)) });

/** The whole music of a layer as a sound of a given length. */
async function music(options, length) {
    const key = `music|${JSON.stringify(options)}|${length.toFixed(2)}`;
    if (!rendered.has(key)) rendered.set(key, (async () => {
        const bar = options.beat * 4, output = new AudioBuffer({ length: Math.ceil(length * RATE), numberOfChannels: 2, sampleRate: RATE }), chords = CHORDS[options.style].length, bars = [];
        for (let i = 0; i * bar < length; i++) { const variant = i > 1 ? i % chords + chords * 2 : i, isFull = i > 0; bars.push([i * bar, render(`bar|${JSON.stringify(options)}|${variant}|${isFull}`, bar + 1.6, c => playBar(c, options, variant, isFull, c.destination))]); }
        for (const [at, sound] of bars) addTo(output, await sound, at);
        return output;
    })());
    return rendered.get(key);
}

const isHeard = (composition, layer) => layer.audible && (!composition.layers.some(other => other.solo) || layer.solo);

/** The sounds of a composition: [{ layer, buffer, start, offset, length, rate, … }] in its time; the nested compositions are opened. */
export async function collect(project, media, composition, depth = 0) {
    const clips = [];
    for (const layer of composition.layers) {
        if (!isHeard(composition, layer)) continue;
        if (layer.kind === 'composition') {
            const nested = project.compositions.get(layer.compositionId);
            if (!nested || depth > 8) continue;
            for (const clip of await collect(project, media, nested, depth + 1)) clips.push({ ...clip, parents: [...clip.parents, layer] });
            continue;
        }
        const length = layer.out - layer.in;
        if (length <= 0) continue;
        if (layer.kind === 'music') clips.push({ layer, buffer: await music(musicOf(layer), layer.out), rate: 1, isMusic: true, parents: [] });
        else if (layer.kind === 'sound') { const effect = valueOf(layer, 'sound.effect', 0); clips.push({ layer, buffer: await render('sound|' + effect, SOUND_LENGTH, c => SOUNDS[effect](c, 0, c.destination)), rate: 1, parents: [] }); }
        else if ((layer.kind === 'audio' || layer.kind === 'video') && layer.assetId) { const buffer = await media.sound(layer.assetId); if (buffer) clips.push({ layer, buffer, rate: layer.speed / 100, isVoice: true, parents: [] }); }
    }
    return clips;
}

/** The part of a clip that is heard, in the time of the main composition. */
function placeOf(clip) {
    let from = clip.layer.start + clip.layer.in, to = clip.layer.start + clip.layer.out, start = clip.layer.start, rate = 1;
    for (const parent of clip.parents) {
        const k = parent.speed / 100, map = time => parent.start + time / k;
        from = Math.max(map(from), parent.start + parent.in); to = Math.min(map(to), parent.start + parent.out); start = map(start); rate *= k;
    }
    return { from, to, start, rate };
}

/** The volume of a clip at a moment of the main composition. */
function gainAt(clip, place, time) {
    const levelOf = (layer, local) => {
        const age = local - layer.in, rest = layer.out - local, fadeIn = valueOf(layer, 'audio.fadeIn', local), fadeOut = valueOf(layer, 'audio.fadeOut', local);
        return valueOf(layer, 'audio.volume', local) / 100 * (fadeIn > 0 ? clamp(age / fadeIn, 0, 1) : 1) * (fadeOut > 0 ? clamp(rest / fadeOut, 0, 1) : 1);
    };
    let at = time;
    let level = 1;
    for (const parent of [...clip.parents].reverse()) { const local = at - parent.start; level *= levelOf(parent, local); at = local * parent.speed / 100; }
    return level * levelOf(clip.layer, at - clip.layer.start);
}

/** Connects the clips to an output, from a moment of the composition on. Gives the sources to stop them. */
export function connect(context, clips, output, from, to, when = 0) {
    const sources = [], places = new Map(clips.map(clip => [clip, placeOf(clip)])), voices = clips.filter(clip => clip.isVoice).map(clip => places.get(clip)).sort((a, b) => a.from - b.from);
    for (const clip of clips) {
        const place = places.get(clip), start = Math.max(place.from, from), end = Math.min(place.to, to);
        if (end - start < .005) continue;
        const source = context.createBufferSource(), gain = context.createGain(), pan = context.createStereoPanner(), rate = clip.rate * place.rate;
        source.buffer = clip.buffer; source.playbackRate.value = rate;
        source.connect(gain); gain.connect(pan); pan.connect(output);
        pan.pan.value = clamp(valueOf(clip.layer, 'audio.pan', clip.layer.in) / 100, -1, 1);
        const steps = Math.max(2, Math.min(4096, Math.ceil((end - start) * 50))), curve = new Float32Array(steps), duck = clip.isMusic ? valueOf(clip.layer, 'music.duck', 0) / 100 : 0;
        for (let i = 0; i < steps; i++) {
            const time = start + (end - start) * i / (steps - 1);
            let level = gainAt(clip, place, Math.min(time, place.to - 1e-6));
            if (duck > 0) level *= 1 - duck * voices.reduce((most, voice) => Math.max(most, clamp((time - voice.from + .15) / .2, 0, 1) * clamp((voice.to - time + .25) / .3, 0, 1)), 0);
            curve[i] = level;
        }
        const at = when + start - from;
        gain.gain.setValueCurveAtTime(curve, at, end - start);
        source.start(at, Math.max(0, (start - place.start) * rate), (end - start) * rate);
        source.stop(at + end - start);
        sources.push(source);
    }
    return sources;
}

/** The last stage: a limiter keeps a loud mix from clipping. */
export function master(context, output) {
    const limiter = context.createDynamicsCompressor(), gain = context.createGain();
    limiter.threshold.value = -4; limiter.ratio.value = 14; limiter.attack.value = .002; limiter.release.value = .12; gain.gain.value = .9;
    limiter.connect(gain); gain.connect(output);
    return { input: limiter, output: gain };
}

/** Mixes a part of a composition into one sound. */
export async function mixdown(project, media, composition, from, to) {
    const clips = await collect(project, media, composition), context = new OfflineAudioContext(2, Math.max(1, Math.ceil((to - from) * RATE)), RATE);
    connect(context, clips, master(context, context.destination).input, from, to);
    return { buffer: await context.startRendering(), isSilent: clips.length === 0 };
}

/** The live playback: its clock is the clock of the sound, so the picture follows what is heard. */
export class Player {
    #context; #master; #meters; #sources = []; #clips = []; #origin = 0; #from = 0;
    isPlaying = false;
    volume = 1;

    constructor(media) { this.media = media; }

    #start() {
        if (this.#context) return;
        const context = this.#context = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }), splitter = context.createChannelSplitter(2);
        this.#master = master(context, context.destination);
        this.#master.output.connect(splitter);
        this.#meters = [0, 1].map(channel => { const meter = context.createAnalyser(); meter.fftSize = 1024; meter.smoothingTimeConstant = 0; splitter.connect(meter, channel); return meter; });
    }

    async play(project, composition, from, to) {
        this.#start();
        const turn = this.turn = (this.turn ?? 0) + 1;
        if (this.#context.state !== 'running') await Promise.race([this.#context.resume(), new Promise(resolve => setTimeout(resolve, 300))]);
        const clips = await collect(project, this.media, composition);
        if (turn !== this.turn) return false;
        this.stop();
        this.turn = turn;
        this.#clips = clips;
        this.#master.output.gain.value = .9 * this.volume;
        const lead = .04;
        this.hasClock = this.#context.state === 'running';
        this.#origin = this.hasClock ? this.#context.currentTime + lead : performance.now() / 1000 + lead;
        this.#from = from;
        if (this.hasClock) this.#sources = connect(this.#context, clips, this.#master.input, from, to, this.#origin);
        this.isPlaying = true;
        return true;
    }

    /** The moment of the composition that is heard now. */
    get time() {
        const now = this.hasClock ? this.#context.currentTime - (this.#context.outputLatency || 0) : performance.now() / 1000;
        return Math.max(this.#from, this.#from + now - this.#origin);
    }

    stop() {
        this.turn = (this.turn ?? 0) + 1;
        for (const source of this.#sources) try { source.stop(); source.disconnect(); } catch { /* it has ended already */ }
        this.#sources = [];
        this.isPlaying = false;
    }

    /** A short piece of the sound under the playhead while it is dragged. */
    async scrub(project, composition, time) {
        this.#start();
        if (this.isPlaying || this.#context.state !== 'running') return;
        const clips = await collect(project, this.media, composition);
        if (!this.isPlaying) connect(this.#context, clips, this.#master.input, time, time + .06, this.#context.currentTime);
    }

    setVolume(volume) { this.volume = volume; if (this.#master) this.#master.output.gain.value = .9 * volume; }

    /** The loudest sample of each channel now, from 0 to 1. */
    levels() {
        if (!this.isPlaying || !this.#meters) return [0, 0];
        return this.#meters.map(meter => { const data = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(data); let peak = 0; for (const value of data) peak = Math.max(peak, Math.abs(value)); return peak; });
    }
}

// ───────── Analysis

/** The loudest samples of `count` equal parts of a sound. */
export function peaks(buffer, count, from = 0, length = buffer.duration) {
    const data = buffer.getChannelData(0), first = Math.floor(from * buffer.sampleRate), step = Math.max(1, length * buffer.sampleRate / count), values = new Float32Array(count);
    for (let i = 0; i < count; i++) { let peak = 0; const end = first + Math.floor((i + 1) * step); for (let j = first + Math.floor(i * step); j < end; j += Math.max(1, Math.floor(step / 60))) peak = Math.max(peak, Math.abs(data[j] || 0)); values[i] = peak; }
    return values;
}

/** The parts of a recording where somebody speaks: [[from, to], …]. */
export function speechRegions(buffer, gap = .28) {
    const step = .02, count = Math.floor(buffer.duration / step), values = peaks(buffer, count, 0, count * step), limit = Math.max(.012, [...values].sort((a, b) => a - b)[Math.floor(count * .95)] * .14), regions = [];
    let current = null;
    values.forEach((value, i) => { if (value <= limit) return; const time = i * step; if (current && time - current[1] < gap) current[1] = time + step; else regions.push(current = [time, time + step]); });
    return regions.filter(([from, to]) => to - from > .07).map(region => region.map(value => +value.toFixed(3)));
}

/** Finds the tempo and the beats of a music: { tempo, beats }. */
export async function findBeats(buffer) {
    const rate = 11025, seconds = Math.min(buffer.duration, 240), context = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate), source = context.createBufferSource(), filter = context.createBiquadFilter();
    source.buffer = buffer; filter.type = 'lowpass'; filter.frequency.value = 170; source.connect(filter); filter.connect(context.destination); source.start();
    const data = (await context.startRendering()).getChannelData(0), hop = 128, frames = Math.floor(data.length / hop), energy = new Float32Array(frames), onset = new Float32Array(frames), perSecond = rate / hop;
    for (let i = 0; i < frames; i++) { let sum = 0; for (let j = 0; j < hop; j++) sum += data[i * hop + j] ** 2; energy[i] = Math.log(1e-6 + sum); }
    for (let i = 1; i < frames; i++) onset[i] = Math.max(0, energy[i] - energy[i - 1]);
    let best = { score: -1, tempo: 120 };
    for (let tempo = 70; tempo <= 180; tempo += .5) {
        const lag = 60 / tempo * perSecond; let score = 0;
        for (const multiple of [1, 2, 4]) { let sum = 0; for (let i = 0; i + lag * multiple < frames; i++) { const at = i + lag * multiple, low = Math.floor(at); sum += onset[i] * (onset[low] * (1 - at + low) + (onset[low + 1] || 0) * (at - low)); } score += sum / multiple / Math.max(1, frames - lag * multiple); }
        score *= Math.exp(-.5 * (Math.log2(tempo / 120) / .9) ** 2);
        if (score > best.score) best = { score, tempo };
    }
    const lag = 60 / best.tempo * perSecond; let phase = 0, most = -1;
    for (let shift = 0; shift < lag; shift++) { let sum = 0; for (let at = shift; at < frames; at += lag) sum += onset[Math.round(at)] || 0; if (sum > most) { most = sum; phase = shift; } }
    const beats = []; for (let at = phase; at < frames; at += lag) beats.push(+(at / perSecond).toFixed(3));
    return { tempo: best.tempo, beats };
}

/** What the assistant and the smart tools know of the sound of a layer; the times are moments of the composition. */
export async function analyse(media, layer) {
    const inside = time => time >= layer.start + layer.in - 1e-3 && time <= layer.start + layer.out + 1e-3, round = value => +value.toFixed(3);
    if (layer.kind === 'music') { const { beat } = musicOf(layer), beats = []; for (let i = 0; i * beat < layer.out; i++) beats.push(round(layer.start + i * beat)); return { tempo: round(60 / beat), beats: beats.filter(inside), speech: [] }; }
    const buffer = layer.assetId ? await media.sound(layer.assetId) : null;
    if (!buffer) return { tempo: 0, beats: [], speech: [] };
    const rate = layer.speed / 100, { tempo, beats } = await findBeats(buffer), toTime = value => round(layer.start + value / rate);
    return { tempo: round(tempo * rate), beats: beats.map(toTime).filter(inside), speech: speechRegions(buffer).map(region => region.map(toTime)).filter(([from, to]) => to > layer.start + layer.in && from < layer.start + layer.out) };
}

export const soundPreview = async (kind, value) => {
    const context = new AudioContext({ sampleRate: RATE }), source = context.createBufferSource();
    source.buffer = kind === 'sound' ? await render('sound|' + value, SOUND_LENGTH, c => SOUNDS[value](c, 0, c.destination)) : await music({ style: value, beat: .5, key: 9 }, 6);
    source.connect(context.destination); source.onended = () => context.close(); source.start();
};
