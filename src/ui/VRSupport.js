/**
 * VRSupport — checks whether this browser can do immersive VR, and starts /
 * ends VR sessions.
 *
 * WebXR is the browser standard for VR. It only exists on "secure" pages
 * (https:// or http://localhost), so if you open the site on your Quest via
 * plain http://192.168.x.x it will report "not supported" — see the README.
 */
export async function checkVRSupport() {
  if (!window.isSecureContext) {
    return { supported: false, reason: 'VR needs a secure (HTTPS) connection' };
  }
  if (!('xr' in navigator)) {
    return { supported: false, reason: 'This browser has no WebXR — desktop mode' };
  }
  try {
    const ok = await navigator.xr.isSessionSupported('immersive-vr');
    return ok ? { supported: true, reason: '' } : { supported: false, reason: 'No VR headset found — desktop mode' };
  } catch {
    return { supported: false, reason: 'VR check failed — desktop mode' };
  }
}

export class VRSession {
  constructor(renderer, { onStart, onEnd } = {}) {
    this.renderer = renderer;
    this.session = null;
    this.onStart = onStart;
    this.onEnd = onEnd;
  }

  get active() {
    return !!this.session;
  }

  async toggle() {
    if (this.session) {
      await this.session.end();
      return;
    }
    // 'local-floor' puts the world floor at your real floor height.
    const session = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    });
    session.addEventListener('end', () => {
      this.session = null;
      this.onEnd?.();
    });
    await this.renderer.xr.setSession(session);
    this.session = session;
    this.onStart?.();
  }
}
