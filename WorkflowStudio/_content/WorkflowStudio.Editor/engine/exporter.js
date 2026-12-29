// Renders a composition into a file, frame by frame, with a compositor of its own: the preview keeps working.
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, WebMOutputFormat, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec } from '../lib/mediabunny/mediabunny.min.js';
import { mixdown } from './audio.js';
import { Compositor, isActive } from './compositor.js';
import { pack } from './zip.js';

const VIDEO_CODECS = { mp4: ['avc', 'hevc', 'av1', 'vp9'], webm: ['vp9', 'av1', 'vp8'] }, AUDIO_CODECS = { mp4: ['aac', 'opus', 'mp3'], webm: ['opus', 'vorbis'] };

/** The video layers that are on at a moment, also in the nested compositions, with the time of each. */
export function activeVideos(project, composition, time, depth = 0) {
    const found = [];
    for (const layer of composition.layers) {
        if (!isActive(layer, time)) continue;
        const local = time - layer.start;
        if (layer.kind === 'video' && layer.assetId) found.push({ layer, time: local });
        const nested = layer.kind === 'composition' && depth < 8 ? project.compositions.get(layer.compositionId) : null;
        if (nested) found.push(...activeVideos(project, nested, local * layer.speed / 100, depth + 1));
    }
    return found;
}

const even = value => Math.max(2, Math.round(value / 2) * 2);

/** What this browser can write: the interface offers only that. */
export async function exportFormats() {
    const formats = { png: true, sequence: true, wav: true, mp4: false, webm: false };
    if (typeof VideoEncoder === 'undefined') return formats;
    for (const kind of ['mp4', 'webm']) formats[kind] = !!await getFirstEncodableVideoCodec(VIDEO_CODECS[kind], { width: 1280, height: 720 }).catch(() => null);
    return formats;
}

/**
 * @param options { format, scale, frameRate, from, to, quality }
 * @param report called with the part that is done, 0 to 1, and the number of frames in a second
 * @param signal stops the export
 */
export async function exportComposition(project, composition, media, options, report, signal) {
    const { format, from = 0, to = composition.duration } = options, frameRate = options.frameRate || composition.frameRate;
    if (format === 'wav') { const { buffer } = await mixdown(project, media, composition, from, to); return new Blob([wave(buffer)], { type: 'audio/wav' }); }

    const canvas = document.createElement('canvas'), compositor = new Compositor(canvas, media), isVideo = format === 'mp4' || format === 'webm';
    let scale = options.scale || 1;
    if (isVideo) scale = even(composition.width * scale) / composition.width;
    try {
        await media.ready(project);
        const draw = async time => {
            await media.prepareFrames(activeVideos(project, composition, time));
            compositor.render(project, composition, time, { scale, exact: true, transparent: !isVideo && options.transparent });
        };
        // The files that load at the first drawing are there at the second one.
        await draw(from);
        await media.ready(project);
        if (format === 'png') { await draw(from); return await toBlob(canvas); }

        const count = Math.max(1, Math.round((to - from) * frameRate)), started = performance.now();
        const progress = index => report(index / count, (index + 1) / Math.max(.001, (performance.now() - started) / 1000));
        if (format === 'sequence') {
            const files = [];
            for (let i = 0; i < count; i++) { signal.throwIfAborted(); await draw(from + i / frameRate); files.push({ name: `frame_${String(i).padStart(5, '0')}.png`, blob: await toBlob(canvas) }); progress(i); }
            return await pack(files);
        }

        const { width, height } = canvas, quality = new Quality(options.quality || 'high');
        const picture = document.createElement('canvas'); picture.width = even(width); picture.height = even(height);
        const context = picture.getContext('2d', { alpha: false }), size = { width: picture.width, height: picture.height, quality, frameRate };
        const codec = await getFirstEncodableVideoCodec(VIDEO_CODECS[format], size);
        if (!codec) throw new Error('codec');
        const output = new Output({ format: format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() });
        const video = new CanvasSource(picture, { codec, quality, keyFrameInterval: 2 });
        output.addVideoTrack(video, { frameRate });
        const sound = await mixdown(project, media, composition, from, to);
        let audio = null;
        if (!sound.isSilent) {
            const audioCodec = await getFirstEncodableAudioCodec(AUDIO_CODECS[format], { numberOfChannels: 2, sampleRate: sound.buffer.sampleRate });
            if (audioCodec) { audio = new AudioBufferSource({ codec: audioCodec, quality: new Quality('high') }); output.addAudioTrack(audio); }
        }
        try {
            await output.start();
            if (audio) { await audio.add(sound.buffer); audio.close(); }
            for (let i = 0; i < count; i++) {
                signal.throwIfAborted();
                await draw(from + i / frameRate);
                context.drawImage(canvas, 0, 0, picture.width, picture.height);
                await video.add(i / frameRate, 1 / frameRate);
                if (i % 5 === 0) { progress(i); await new Promise(resolve => setTimeout(resolve)); }
            }
            video.close();
            await output.finalize();
        } catch (error) { await output.cancel().catch(() => { }); throw error; }
        report(1, 0);
        return new Blob([output.target.buffer], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' });
    } finally {
        media.releaseFrames();
        compositor.dispose();
    }
}

export const toBlob = (canvas, type = 'image/png', quality) => new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('picture')), type, quality));

function wave(buffer) {
    const channels = [0, 1].map(channel => buffer.getChannelData(channel)), length = buffer.length * 4, view = new DataView(new ArrayBuffer(44 + length)), text = (at, value) => [...value].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
    text(0, 'RIFF'); view.setUint32(4, 36 + length, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
    view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, length, true);
    for (let i = 0, at = 44; i < buffer.length; i++) for (const data of channels) { view.setInt16(at, Math.max(-1, Math.min(1, data[i])) * 32767, true); at += 2; }
    return view;
}
