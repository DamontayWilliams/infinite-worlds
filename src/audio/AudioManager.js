import * as THREE from 'three';

/**
 * AudioManager — ambient soundscape + spatial (3D) sounds.
 *
 * Every sound is *synthesised* with the Web Audio API (oscillators and
 * filtered noise), so there are no audio files to download yet.
 *
 * "Spatial audio" means a sound has a position in the world: it gets louder
 * as you approach and pans left/right as you turn your head. Three.js does
 * this with THREE.PositionalAudio, which listens through an AudioListener
 * attached to the camera (your ears).
 *
 * Browsers block audio until the user clicks something, so nothing plays
 * until start() is called from the "Begin" button or Enter VR.
 */
export class AudioManager {
  constructor(camera) {
    this.listener = new THREE.AudioListener();
    camera.add(this.listener);
    this.ctx = this.listener.context;
    this.started = false;
    this.muted = false;
    this.masterVolume = 0.9;
    this.worldSounds = [];
    this.ambience = null;
    // Sounds requested before the user clicked "Begin" wait here.
    this.pendingAmbience = null;
    this.pendingHums = [];
    this.noiseBuffer = this.#makeNoiseBuffer(2);
  }

  async start() {
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* some browsers need a second gesture; harmless */
      }
    }
    if (!this.started) {
      this.started = true;
      this.listener.setMasterVolume(this.muted ? 0 : this.masterVolume);
      if (this.pendingAmbience) this.setAmbience(this.pendingAmbience);
      for (const { object, options, kind } of this.pendingHums) {
        if (!object.parent) continue;
        if (kind === 'chord') this.addChord(object, options);
        else if (kind === 'noise') this.addNoise(object, options);
        else this.addHum(object, options);
      }
      this.pendingAmbience = null;
      this.pendingHums = [];
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this.listener.setMasterVolume(this.muted ? 0 : this.masterVolume);
    return this.muted;
  }

  /**
   * A soft drone for the current world: two detuned tones and a breath of
   * filtered "air". `root` is the base pitch in Hz — each world picks its own.
   */
  setAmbience(options = {}) {
    if (!this.started) {
      this.pendingAmbience = options;
      return;
    }
    const { root = 110, airiness = 0.5, volume = 0.05 } = options;
    const now = this.ctx.currentTime;
    const out = this.listener.getInput();

    // Fade the previous ambience out instead of cutting it.
    if (this.ambience) {
      const old = this.ambience;
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setTargetAtTime(0, now, 0.6);
      setTimeout(() => old.nodes.forEach((n) => n.stop?.()), 4000);
    }

    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(volume, now, 1.5);
    gain.connect(out);

    const nodes = [];
    for (const [ratio, detune, type] of [
      [1, -4, 'sine'],
      [1.5, 5, 'sine'],
      [2, 2, 'triangle'],
    ]) {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = root * ratio;
      osc.detune.value = detune;
      const g = this.ctx.createGain();
      g.gain.value = ratio === 1 ? 0.5 : 0.18;
      osc.connect(g).connect(gain);
      osc.start();
      nodes.push(osc);
    }

    // Filtered noise = wind / room tone.
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 400 + airiness * 900;
    filter.Q.value = 0.7;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.35 * airiness;
    // A very slow LFO makes the air "breathe".
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 250;
    lfo.connect(lfoGain).connect(filter.frequency);
    noise.connect(filter).connect(ng).connect(gain);
    noise.start();
    lfo.start();
    nodes.push(noise, lfo);

    this.ambience = { gain, nodes };
  }

  /** Attach a quiet humming tone to an object — you'll hear it in 3D. */
  addHum(object, options = {}) {
    if (!this.started) {
      this.pendingHums.push({ object, options });
      return null;
    }
    const { frequency = 220, volume = 0.25, refDistance = 0.8 } = options;
    const sound = new THREE.PositionalAudio(this.listener);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = frequency;
    const shimmer = this.ctx.createOscillator();
    shimmer.frequency.value = 0.3 + Math.random() * 0.3;
    const shimmerGain = this.ctx.createGain();
    shimmerGain.gain.value = 6;
    shimmer.connect(shimmerGain).connect(osc.detune);
    osc.start();
    shimmer.start();

    sound.setNodeSource(osc);
    sound.setRefDistance(refDistance);
    sound.setRolloffFactor(1.6);
    sound.setDistanceModel('exponential');
    sound.setVolume(volume);
    sound.userData.extraNodes = [shimmer];
    object.add(sound);
    this.worldSounds.push({ sound, nodes: [osc, shimmer] });
    return sound;
  }

  /**
   * A soft sustained chord coming from an object, e.g. warm music drifting out
   * of the café door. Same idea as addHum, with several notes.
   */
  addChord(object, { frequencies = [220, 277.2, 329.6], volume = 0.2, refDistance = 1.5 } = {}) {
    if (!this.started) {
      this.pendingHums.push({ object, options: { frequencies, volume, refDistance }, kind: 'chord' });
      return null;
    }
    const sound = new THREE.PositionalAudio(this.listener);
    const mix = this.ctx.createGain();
    mix.gain.value = 1 / frequencies.length;
    const nodes = [];
    frequencies.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      // Each note swells gently in and out at its own slow pace.
      const g = this.ctx.createGain();
      g.gain.value = 0.6;
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 0.05 + i * 0.03;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 0.35;
      lfo.connect(lfoGain).connect(g.gain);
      osc.connect(g).connect(mix);
      osc.start();
      lfo.start();
      nodes.push(osc, lfo);
    });
    sound.setNodeSource(mix);
    sound.setRefDistance(refDistance);
    sound.setRolloffFactor(1.4);
    sound.setVolume(volume);
    object.add(sound);
    this.worldSounds.push({ sound, nodes });
    return sound;
  }

  /** Filtered noise from an object: steam, a fountain, wind through a gap. */
  addNoise(object, { frequency = 1200, q = 0.8, volume = 0.2, refDistance = 1 } = {}) {
    if (!this.started) {
      this.pendingHums.push({ object, options: { frequency, q, volume, refDistance }, kind: 'noise' });
      return null;
    }
    const sound = new THREE.PositionalAudio(this.listener);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    src.connect(filter);
    src.start();
    sound.setNodeSource(filter);
    sound.setRefDistance(refDistance);
    sound.setRolloffFactor(1.8);
    sound.setVolume(volume);
    object.add(sound);
    this.worldSounds.push({ sound, nodes: [src] });
    return sound;
  }

  /** A short soft "whoosh" when travelling between worlds. */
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
    this.pendingHums = [];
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
