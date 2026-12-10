import * as THREE from 'three';

/**
 * AudioManager — environmental sound (positional, 3D) + a slot for music.
 *
 * Sound effects are synthesised with the Web Audio API from filtered noise
 * (wind, steam, traffic, café murmur), so nothing needs downloading.
 *
 * MUSIC: there is deliberately no generated music. Each world can name a
 * music file (e.g. `this.music = 'audio/music/new-york.mp3'`); drop your own
 * tracks into public/audio/music/ — see the README there. If a file is
 * missing, the world is simply quiet apart from its ambience.
 *
 * "Spatial audio": a THREE.PositionalAudio attached to an object gets louder
 * as you approach and pans as you turn your head, heard through the
 * AudioListener attached to the camera (your ears).
 *
 * Browsers block audio until the user clicks, so nothing plays until start().
 */
export class AudioManager {
  constructor(camera, settings) {
    this.settings = settings;
    this.listener = new THREE.AudioListener();
    camera.add(this.listener);
    this.ctx = this.listener.context;
    this.started = false;
    this.muted = false;
    this.worldSounds = [];
    this.timers = [];
    this.ambience = null;
    this.pending = []; // sounds requested before the first click
    this.noiseBuffer = this.#makeNoiseBuffer(3);

    // Music goes straight to the speakers (not positional) through its own volume knob.
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = settings?.get('musicVolume') ?? 0.6;
    this.musicGain.connect(this.ctx.destination);
    this.music = null; // { url, element, source, gain }

    settings?.onChange((key, value) => {
      if (key === 'soundVolume') this.#applyVolume();
      if (key === 'musicVolume') this.musicGain.gain.setTargetAtTime(value, this.ctx.currentTime, 0.2);
    });
  }

  get volume() {
    return this.muted ? 0 : (this.settings?.get('soundVolume') ?? 0.9);
  }

  async start() {
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* some browsers need a second gesture; harmless */
      }
    }
    if (this.started) return;
    this.started = true;
    this.#applyVolume();
    const queued = this.pending;
    this.pending = [];
    for (const job of queued) job();
    if (this.wantedMusic) this.setMusic(this.wantedMusic);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.#applyVolume();
    this.musicGain.gain.setTargetAtTime(this.muted ? 0 : (this.settings?.get('musicVolume') ?? 0.6), this.ctx.currentTime, 0.2);
    return this.muted;
  }

  #applyVolume() {
    this.listener.setMasterVolume(this.volume);
  }

  /** Run now if audio is unlocked, otherwise as soon as it is. */
  #whenStarted(job) {
    if (this.started) job();
    else this.pending.push(job);
  }

  // ------------------------------------------------------------------ music

  /**
   * Play a music file (path relative to the site, e.g. 'audio/music/cafe.mp3'),
   * crossfading from whatever was playing. Pass null for silence.
   */
  setMusic(url) {
    this.wantedMusic = url;
    if (!this.started) return;
    if (this.music?.url === url) return;
    const now = this.ctx.currentTime;
    if (this.music) {
      const old = this.music;
      old.gain.gain.setTargetAtTime(0, now, 0.8);
      setTimeout(() => old.element.pause(), 4000);
      this.music = null;
    }
    if (!url) return;
    const element = new Audio();
    element.src = new URL(url, document.baseURI).href;
    element.loop = true;
    element.crossOrigin = 'anonymous';
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const source = this.ctx.createMediaElementSource(element);
    source.connect(gain).connect(this.musicGain);
    element.addEventListener('error', () => {
      // No file there yet — that's fine, the world just has no music.
      console.info(`[audio] No music file at ${url} (add one to public/${url} to hear it).`);
    });
    element.play().then(
      () => gain.gain.setTargetAtTime(1, this.ctx.currentTime, 1.2),
      () => {}
    );
    this.music = { url, element, source, gain };
  }

  // ---------------------------------------------------------- environment

  /**
   * Background air for the current world: filtered noise that slowly
   * "breathes". `tone` shapes it: low = distant traffic rumble / room tone,
   * higher = wind. No pitched notes — music is left to real tracks.
   */
  setAmbience({ tone = 500, width = 0.8, volume = 0.05, rumble = 0 } = {}) {
    this.#whenStarted(() => {
      const now = this.ctx.currentTime;
      if (this.ambience) {
        const old = this.ambience;
        old.gain.gain.setTargetAtTime(0, now, 0.6);
        setTimeout(() => old.nodes.forEach((n) => n.stop?.()), 4000);
      }
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(volume, now, 1.5);
      gain.connect(this.listener.getInput());
      const nodes = [];
      const layer = (freq, q, level, lfoRate) => {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        src.loop = true;
        src.playbackRate.value = 0.9 + Math.random() * 0.2;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = freq;
        filter.Q.value = q;
        const g = this.ctx.createGain();
        g.gain.value = level;
        const lfo = this.ctx.createOscillator();
        lfo.frequency.value = lfoRate;
        const lfoGain = this.ctx.createGain();
        lfoGain.gain.value = freq * 0.4;
        lfo.connect(lfoGain).connect(filter.frequency);
        src.connect(filter).connect(g).connect(gain);
        src.start();
        lfo.start();
        nodes.push(src, lfo);
      };
      layer(tone, 1 / width, 1, 0.06);
      if (rumble > 0) layer(90, 0.6, rumble, 0.03); // low city rumble
      this.ambience = { gain, nodes };
    });
  }

  /** Filtered noise coming from an object: steam, a passing car, wind in a gap. */
  addNoise(object, { frequency = 1200, q = 0.8, volume = 0.2, refDistance = 1, rolloff = 1.8 } = {}) {
    this.#whenStarted(() => {
      if (!object.parent) return;
      const sound = new THREE.PositionalAudio(this.listener);
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      src.playbackRate.value = 0.85 + Math.random() * 0.3;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = frequency;
      filter.Q.value = q;
      src.connect(filter);
      src.start(this.ctx.currentTime, Math.random() * 2);
      sound.setNodeSource(filter);
      sound.setRefDistance(refDistance);
      sound.setRolloffFactor(rolloff);
      sound.setVolume(volume);
      object.add(sound);
      this.worldSounds.push({ sound, nodes: [src] });
    });
  }

  /**
   * Café murmur: several bands of noise whose loudness wobbles at
   * speech-like rates, so it reads as many quiet, distant conversations.
   */
  addMurmur(object, { volume = 0.35, refDistance = 3 } = {}) {
    this.#whenStarted(() => {
      if (!object.parent) return;
      const sound = new THREE.PositionalAudio(this.listener);
      const mix = this.ctx.createGain();
      mix.gain.value = 0.5;
      const nodes = [];
      for (const [freq, rate] of [[320, 3.1], [520, 4.3], [780, 2.6], [1100, 5.2]]) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        src.loop = true;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = freq;
        filter.Q.value = 2.5;
        const amp = this.ctx.createGain();
        amp.gain.value = 0.35;
        const lfo = this.ctx.createOscillator();
        lfo.frequency.value = rate * (0.8 + Math.random() * 0.4);
        const depth = this.ctx.createGain();
        depth.gain.value = 0.3;
        lfo.connect(depth).connect(amp.gain);
        src.connect(filter).connect(amp).connect(mix);
        src.start(this.ctx.currentTime, Math.random() * 2);
        lfo.start();
        nodes.push(src, lfo);
      }
      sound.setNodeSource(mix);
      sound.setRefDistance(refDistance);
      sound.setRolloffFactor(1.2);
      sound.setVolume(volume);
      object.add(sound);
      this.worldSounds.push({ sound, nodes });
    });
  }

  /**
   * Occasional short "tink" sounds — a spoon against a cup, a saucer set
   * down. Random intervals so it never sounds like a loop.
   */
  addClinks(object, { volume = 0.15, every = [3, 9] } = {}) {
    this.#whenStarted(() => {
      if (!object.parent) return;
      const sound = new THREE.PositionalAudio(this.listener);
      const out = this.ctx.createGain();
      sound.setNodeSource(out);
      sound.setRefDistance(2);
      sound.setVolume(volume);
      object.add(sound);
      const tink = () => {
        if (!sound.parent) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = 2400 + Math.random() * 1800;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25 + Math.random() * 0.2);
        osc.connect(g).connect(out);
        osc.start(t);
        osc.stop(t + 0.5);
        const id = setTimeout(tink, (every[0] + Math.random() * (every[1] - every[0])) * 1000);
        this.timers.push(id);
      };
      this.timers.push(setTimeout(tink, Math.random() * every[1] * 1000));
      this.worldSounds.push({ sound, nodes: [] });
    });
  }

  /**
   * Birdsong: little chirps (quick sine-wave sweeps, 2–4 notes) at random
   * intervals. Returns a handle whose flutter() plays a burst of wing-beats
   * (filtered noise) from the same spot — for pigeons taking off.
   */
  addChirps(object, { volume = 0.12, every = [2, 7] } = {}) {
    const handle = { flutter: () => {} };
    this.#whenStarted(() => {
      if (!object.parent) return;
      const sound = new THREE.PositionalAudio(this.listener);
      const out = this.ctx.createGain();
      sound.setNodeSource(out);
      sound.setRefDistance(3);
      sound.setRolloffFactor(1.4);
      sound.setVolume(volume);
      object.add(sound);
      let timer = null;
      const chirp = () => {
        if (!sound.parent) return;
        const t0 = this.ctx.currentTime;
        const notes = 2 + Math.floor(Math.random() * 3);
        const base = 2600 + Math.random() * 1600;
        for (let k = 0; k < notes; k++) {
          const t = t0 + k * (0.09 + Math.random() * 0.05);
          const osc = this.ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(base * (1 + Math.random() * 0.2), t);
          osc.frequency.exponentialRampToValueAtTime(base * (Math.random() < 0.5 ? 0.7 : 1.35), t + 0.07);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.35, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
          osc.connect(g).connect(out);
          osc.start(t);
          osc.stop(t + 0.1);
        }
        const i = this.timers.indexOf(timer);
        if (i >= 0) this.timers.splice(i, 1);
        timer = setTimeout(chirp, (every[0] + Math.random() * (every[1] - every[0])) * 1000);
        this.timers.push(timer);
      };
      timer = setTimeout(chirp, Math.random() * every[1] * 1000);
      this.timers.push(timer);
      handle.flutter = () => {
        if (!sound.parent) return;
        const t = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 700;
        filter.Q.value = 0.9;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        // wing-beats: a quick tremolo that fades out over ~0.9 s
        for (let k = 0; k < 9; k++) {
          g.gain.linearRampToValueAtTime(0.9 * (1 - k / 9), t + k * 0.1 + 0.03);
          g.gain.linearRampToValueAtTime(0.05, t + k * 0.1 + 0.08);
        }
        g.gain.linearRampToValueAtTime(0.0001, t + 1.0);
        src.connect(filter).connect(g).connect(out);
        src.start(t, Math.random());
        src.stop(t + 1.05);
      };
      this.worldSounds.push({ sound, nodes: [] });
    });
    return handle;
  }

  /** A soft "whoosh" when travelling between worlds. */
  playWhoosh() {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(300, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.7);
    filter.frequency.exponentialRampToValueAtTime(500, now + 1.5);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.5);
    g.gain.linearRampToValueAtTime(0, now + 1.6);
    src.connect(filter).connect(g).connect(this.listener.getInput());
    src.start(now);
    src.stop(now + 1.7);
  }

  /** Stop every sound that belonged to the world being unloaded. */
  clearWorldSounds() {
    this.pending = this.pending.filter((job) => job.keep);
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
    for (const { sound, nodes } of this.worldSounds) {
      for (const n of nodes) {
        try {
          n.stop();
        } catch {
          /* already stopped */
        }
      }
      try {
        sound.disconnect();
      } catch {
        /* not connected */
      }
      sound.removeFromParent();
    }
    this.worldSounds = [];
  }

  #makeNoiseBuffer(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // "Brown" noise: smoother and warmer than harsh white noise.
    let last = 0;
    for (let i = 0; i < length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }
    return buffer;
  }
}
