// The sound of the buzzers.
export class Sound {
    #context = null; #voices = new Map(); isMuted = false;

    /** The browser allows sound only after a press, so it is called when the circuit is started. */
    start() { this.#context ??= new (window.AudioContext ?? window.webkitAudioContext)(); this.#context.resume?.(); }

    /** @param states The states of the parts of a frame. */
    play(states) {
        const context = this.#context;
        if (!context) return;
        for (const [id, state] of Object.entries(states)) {
            // An oscilloscope also gives a frequency, and only what has a volume sounds.
            if (state.frequency === undefined || state.volume === undefined) continue;
            let voice = this.#voices.get(id);
            if (!voice) { if (!state.frequency) continue; const tone = context.createOscillator(), gain = context.createGain(); tone.type = 'square'; gain.gain.value = 0; tone.connect(gain).connect(context.destination); tone.start(); this.#voices.set(id, voice = { tone, gain }); }
            const level = this.isMuted || !state.frequency ? 0 : state.volume * .12;
            if (state.frequency) voice.tone.frequency.setTargetAtTime(state.frequency, context.currentTime, .002);
            voice.gain.gain.setTargetAtTime(level, context.currentTime, .004);
        }
    }

    stop() { for (const { tone, gain } of this.#voices.values()) { gain.gain.setTargetAtTime(0, this.#context.currentTime, .01); tone.stop(this.#context.currentTime + .08); } this.#voices.clear(); }
    dispose() { this.stop(); this.#context?.close(); this.#context = null; }
}
