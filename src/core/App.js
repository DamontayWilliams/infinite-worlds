import * as THREE from 'three';
import { Player } from './Player.js';
import { WorldManager } from './WorldManager.js';
import { TransitionManager } from './TransitionManager.js';
import { ComfortVignette } from './ComfortVignette.js';
import { Settings } from './Settings.js';
import { Graphics } from '../graphics/Graphics.js';
import { AssetManager } from '../assets/AssetManager.js';
import { VRToast } from '../ui/VRToast.js';
import { PortalSystem } from '../interaction/PortalSystem.js';
import { DesktopControls } from '../controls/DesktopControls.js';
import { VRControls } from '../controls/VRControls.js';
import { AudioManager } from '../audio/AudioManager.js';
import { UI } from '../ui/UI.js';
import { VRSession } from '../ui/VRSupport.js';
import { registerWorlds, startWorldFromURL } from '../worlds/index.js';
import { NetSession } from '../net/NetSession.js';

/**
 * App — creates every system and runs the frame loop.
 *
 * Think of it as the conductor: it owns the renderer, scene and camera, wires
 * the systems together, and each frame tells everyone to update, then draws.
 */
export class App {
  constructor(container) {
    this.container = container;
    this.settings = new Settings();

    // ---- Renderer: the thing that draws the 3D scene onto a <canvas>.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    // Cap pixel ratio at 2: a 4K laptop screen at 3x would be needlessly slow.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // "Colour grading": AgX tone mapping gives soft, filmic highlights (lamps and
    // windows roll off gently instead of clipping to flat white).
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    // Foveation renders the edges of each eye at lower resolution — free speed on Quest.
    container.appendChild(this.renderer.domElement);

    // ---- Scene + camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 1000);
    this.player = new Player(this.camera, this.renderer);
    this.scene.add(this.player.rig);
    this.graphics = new Graphics(this);
    this.assets = new AssetManager();

    // ---- Systems
    this.audio = new AudioManager(this.camera, this.settings);
    this.vrToast = new VRToast(this.camera);
    this.transitions = new TransitionManager(this.camera);
    this.vignette = new ComfortVignette(this.camera);
    this.vignette.enabled = this.settings.get('vignette');
    this.settings.onChange((key, value) => {
      if (key === 'vignette') this.vignette.enabled = value;
    });
    this.portals = new PortalSystem();
    this.worlds = new WorldManager({
      app: this,
      scene: this.scene,
      player: this.player,
      portals: this.portals,
      transitions: this.transitions,
    });
    registerWorlds(this.worlds);

    this.desktop = new DesktopControls({ app: this, domElement: this.renderer.domElement });
    this.vr = new VRControls({ app: this });
    this.vr.smoothLocomotion = this.settings.get('smoothLocomotion');
    this.vrSession = new VRSession(this.renderer, {
      onStart: () => this.#onEnterVR(),
      onEnd: () => this.#onExitVR(),
    });
    this.ui = new UI({ app: this, container });
    // MMO foundations (offline for now — see docs/ARCHITECTURE-MMO.md).
    // ?bots=3 in the address bar adds pretend remote players to test with.
    const bots = Math.min(8, parseInt(new URLSearchParams(location.search).get('bots') || '0', 10) || 0);
    this.net = new NetSession(this, { bots });

    this.lastTime = 0;
    this.elapsed = 0;
    window.addEventListener('resize', () => this.#onResize());
  }

  async start() {
    await this.net.start();
    // setAnimationLoop (not requestAnimationFrame) is required for WebXR:
    // the headset drives the frame rate (72–120 Hz on Quest).
    this.renderer.setAnimationLoop((time) => this.#frame(time));
    await this.worlds.start(startWorldFromURL());
  }

  /** "Begin" button: unlock audio, capture the mouse, show the HUD. */
  async begin() {
    await this.audio.start();
    this.ui.showHUD();
    this.desktop.enabled = true;
    this.desktop.lock();
  }

  async toggleVR() {
    try {
      await this.audio.start();
      await this.vrSession.toggle();
    } catch (err) {
      console.error(err);
      this.ui.toast('Could not start VR: ' + (err?.message || err));
    }
  }

  /** Step through a portal, remembering where to put you if you come back. */
  enterPortal(portal) {
    if (this.transitions.busy) return;
    this.net?.interact(portal); // tell the (local) server; it records discoveries
    // An exit door (e.g. the café door from inside) returns you to where you
    // came from, if that's the world it leads to — rather than stacking a
    // fresh copy of the street on top of your history.
    if (portal.exit) {
      const previous = this.worlds.history[this.worlds.history.length - 1];
      if (previous && previous.descriptor.type === portal.target.type) {
        this.audio.playWhoosh();
        this.desktop.resetMotion();
        this.worlds.back();
        return;
      }
    }
    const portalPos = portal.getWorldPosition(new THREE.Vector3());
    const head = this.player.getHeadPosition(new THREE.Vector3());
    const away = new THREE.Vector3(head.x - portalPos.x, 0, head.z - portalPos.z);
    if (away.lengthSq() < 1e-4) away.set(0, 0, 1);
    away.normalize();
    const returnPose = {
      position: new THREE.Vector3(portalPos.x + away.x * 2.6, this.player.rig.position.y, portalPos.z + away.z * 2.6),
      yaw: Math.atan2(away.x, away.z), // face back toward the portal
    };
    this.desktop.resetMotion();
    if (portal.zoom) {
      // Shrink into it, scaling the world around this point (e.g. the coffee's surface).
      const point = portal.zoomPoint ? portal.object.localToWorld(portal.zoomPoint.clone()) : portalPos;
      this.worlds.go(portal.target, { returnPose, zoom: { point } });
      return;
    }
    this.audio.playWhoosh();
    this.worlds.go(portal.target, { returnPose });
  }

  #frame(time) {
    const now = time / 1000;
    const dt = Math.min(now - (this.lastTime || now), 0.1); // clamp after tab switches
    this.lastTime = now;
    this.elapsed += dt;

    this.desktop.update(dt);
    this.vr.update(dt);
    this.player.updateJump(dt);
    this.worlds.update(dt, this.elapsed);
    this.net.update(dt);
    this.transitions.update(dt);
    this.vrToast.update(dt);

    this.graphics.render(this.scene, this.camera);
  }

  /** A short message: on screen on desktop, floating in front of you in VR. */
  notify(text) {
    if (this.renderer.xr.isPresenting) this.vrToast.show(text);
    else this.ui.toast(text);
  }

  /** Change graphics quality; reloads the current place so crowd sizes etc. update. */
  setGraphics(name) {
    this.settings.set('graphics', name);
    this.worlds.reload();
  }

  #onEnterVR() {
    // 'auto' quality means medium in VR: re-apply now we're presenting.
    this.graphics.apply();
    this.player.onEnterVR();
    this.desktop.enabled = false;
    this.desktop.unlock();
    this.desktop.resetMotion();
    this.ui.showHUD();
    this.ui.setVRActive(true);
  }

  #onExitVR() {
    this.graphics.apply();
    this.player.onExitVR();
    this.desktop.enabled = true;
    this.ui.setVRActive(false);
    this.vignette.update(1, 0);
    this.vignette.strength = 0;
    this.vignette.mesh.visible = false;
    this.#onResize();
    for (const id of ['left', 'right', 'c0', 'c1']) this.portals.setHover(id, null);
  }

  #onResize() {
    // While in VR the headset decides the size; resizing then is not allowed.
    if (this.renderer.xr.isPresenting) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.graphics.setSize(window.innerWidth, window.innerHeight);
  }
}
