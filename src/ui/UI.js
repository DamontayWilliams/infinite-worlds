import { checkVRSupport } from './VRSupport.js';

/**
 * UI — the small amount of HTML laid over the 3D view.
 *
 * Kept deliberately minimal: a title card, a crosshair, the name of the world
 * you're in, a hint when you look at a portal, and three small buttons.
 * (In VR none of this is visible — the headset only shows the 3D scene.)
 */
export class UI {
  constructor({ app, container }) {
    this.app = app;
    this.root = el('div', 'ui');
    container.appendChild(this.root);

    // ---- Title card
    this.intro = el('section', 'intro');
    this.intro.innerHTML = `
      <div class="intro__inner">
        <p class="intro__eyebrow">a walk through nested worlds</p>
        <h1 class="intro__title">Infinite Worlds</h1>
        <p class="intro__lede">Every small thing holds a world. Step inside.</p>
        <div class="intro__actions">
          <button class="btn btn--primary" data-action="begin">Begin</button>
          <button class="btn" data-action="vr" disabled>Checking VR…</button>
        </div>
        <p class="intro__vrnote" data-role="vrnote"></p>
        <dl class="intro__keys">
          <div><dt>W A S D</dt><dd>walk</dd></div>
          <div><dt>W W / Shift</dt><dd>run</dd></div>
          <div><dt>Space</dt><dd>jump</dd></div>
          <div><dt>Mouse</dt><dd>look</dd></div>
          <div><dt>Scroll</dt><dd>glide toward a door or light</dd></div>
          <div><dt>Click</dt><dd>step inside</dd></div>
          <div><dt>B</dt><dd>go back</dd></div>
          <div><dt>Esc</dt><dd>pause</dd></div>
        </dl>
      </div>`;
    this.root.appendChild(this.intro);

    // ---- In-world HUD
    this.hud = el('div', 'hud hud--hidden');
    this.hud.innerHTML = `
      <div class="hud__place">
        <span class="hud__depth" data-role="depth"></span>
        <span class="hud__name" data-role="name"></span>
      </div>
      <div class="hud__crosshair" data-role="crosshair"></div>
      <div class="hud__target" data-role="target"></div>
      <div class="hud__buttons">
        <button class="icon-btn" data-action="back" title="Go back (B)" disabled>&#8617;</button>
        <button class="icon-btn" data-action="mute" title="Sound on/off (M)">&#9835;</button>
        <button class="icon-btn" data-action="settings" title="Settings">&#9881;</button>
        <button class="icon-btn" data-action="vr" title="Enter VR" hidden>VR</button>
      </div>
      <div class="hud__paused" data-role="paused">Click to continue</div>
      <div class="hud__loading" data-role="loading"></div>
      <form class="settings" data-role="settings" hidden>
        <h2>Settings</h2>
        <fieldset>
          <legend>Graphics quality</legend>
          <div class="seg" data-role="gfx">
            <label><input type="radio" name="gfx" value="auto" />Auto</label>
            <label><input type="radio" name="gfx" value="low" />Low</label>
            <label><input type="radio" name="gfx" value="medium" />Medium</label>
            <label><input type="radio" name="gfx" value="high" />High</label>
          </div>
          <p class="hint">Auto = High on a computer, Medium in a VR headset.</p>
        </fieldset>
        <fieldset>
          <legend>VR comfort</legend>
          <label class="row"><input type="checkbox" name="smooth" /> Smooth thumbstick walking <span class="hint">(X)</span></label>
          <label class="row"><input type="checkbox" name="vignette" /> Narrow vision while moving <span class="hint">(click left stick)</span></label>
        </fieldset>
        <fieldset>
          <legend>Sound</legend>
          <label class="row">Effects <input type="range" name="sound" min="0" max="1" step="0.05" /></label>
          <label class="row">Music <input type="range" name="music" min="0" max="1" step="0.05" /></label>
        </fieldset>
        <button type="button" class="btn" data-action="close-settings">Done</button>
      </form>
      <div class="hud__toast" data-role="toast"></div>`;
    this.root.appendChild(this.hud);

    this.$ = (role) => this.root.querySelectorAll(`[data-role="${role}"]`);
    this.#wire();
    this.#checkVR();
  }

  #wire() {
    this.root.addEventListener('click', (e) => {
      const action = e.target.closest('[data-action]')?.dataset.action;
      if (!action) return;
      e.stopPropagation();
      if (action === 'begin') this.app.begin();
      if (action === 'vr') this.app.toggleVR();
      if (action === 'back') this.app.worlds.back();
      if (action === 'settings') this.#toggleSettings(true);
      if (action === 'close-settings') this.#toggleSettings(false);
      if (action === 'mute') {
        const muted = this.app.audio.toggleMute();
        e.target.classList.toggle('is-off', muted);
      }
    });

    this.#wireSettings();

    // Clicking the paused message re-captures the mouse.
    this.$('paused')[0].addEventListener('click', () => this.app.desktop.lock());

    this.app.worlds.onChange(({ name, depth, canGoBack }) => {
      this.$('name')[0].textContent = name || '';
      this.$('depth')[0].textContent = depth > 0 ? `depth ${depth}` : '';
      this.root.querySelector('[data-action="back"]').disabled = !canGoBack;
    });

    this.app.portals.onChange((portal) => {
      const target = this.$('target')[0];
      if (portal?.label) {
        target.textContent = portal.hint ? `${portal.label}  ·  ${portal.hint}` : portal.label;
        target.classList.add('is-visible');
      } else {
        target.classList.remove('is-visible');
      }
      this.$('crosshair')[0].classList.toggle('is-active', !!portal);
    });
  }

  #wireSettings() {
    const form = this.$('settings')[0];
    const settings = this.app.settings;
    const sync = () => {
      form.querySelector(`input[name="gfx"][value="${settings.get('graphics')}"]`).checked = true;
      form.smooth.checked = settings.get('smoothLocomotion');
      form.vignette.checked = settings.get('vignette');
      form.sound.value = settings.get('soundVolume');
      form.music.value = settings.get('musicVolume');
    };
    sync();
    settings.onChange(sync);
    form.addEventListener('change', (e) => {
      const t = e.target;
      if (t.name === 'gfx') this.app.setGraphics(t.value);
      if (t.name === 'smooth') {
        settings.set('smoothLocomotion', t.checked);
        this.app.vr.smoothLocomotion = t.checked;
      }
      if (t.name === 'vignette') settings.set('vignette', t.checked);
    });
    form.addEventListener('input', (e) => {
      const t = e.target;
      if (t.name === 'sound') settings.set('soundVolume', +t.value);
      if (t.name === 'music') settings.set('musicVolume', +t.value);
    });
    form.addEventListener('click', (e) => e.stopPropagation());
  }

  #toggleSettings(open) {
    const form = this.$('settings')[0];
    form.hidden = !open;
    if (open) this.app.desktop.unlock();
  }

  /** Show "Loading …" while a world builds (models and textures can take a moment). */
  setLoading(name) {
    const el = this.$('loading')[0];
    el.textContent = name ? `Loading ${name}…` : '';
    el.classList.toggle('is-visible', !!name);
  }

  async #checkVR() {
    const { supported, reason } = await checkVRSupport();
    this.vrSupported = supported;
    for (const btn of this.root.querySelectorAll('[data-action="vr"]')) {
      btn.disabled = !supported;
      btn.hidden = btn.classList.contains('icon-btn') ? !supported : false;
      if (!btn.classList.contains('icon-btn')) btn.textContent = supported ? 'Enter VR' : 'VR unavailable';
    }
    this.$('vrnote')[0].textContent = reason;
  }

  showHUD() {
    this.intro.classList.add('intro--gone');
    this.hud.classList.remove('hud--hidden');
  }

  setLocked(locked) {
    this.hud.classList.toggle('is-locked', locked);
  }

  setVRActive(active) {
    this.root.classList.toggle('is-vr', active);
    for (const btn of this.root.querySelectorAll('[data-action="vr"]')) {
      if (btn.classList.contains('icon-btn')) btn.textContent = active ? 'Exit' : 'VR';
      else btn.textContent = active ? 'Exit VR' : 'Enter VR';
    }
  }

  toast(message, ms = 2200) {
    const t = this.$('toast')[0];
    t.textContent = message;
    t.classList.add('is-visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('is-visible'), ms);
  }
}

function el(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}
