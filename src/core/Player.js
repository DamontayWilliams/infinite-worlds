import * as THREE from 'three';

/**
 * Player — the "camera rig".
 *
 * The camera sits inside a Group called the rig:
 *
 *     rig  (where you stand in the world + which way your body faces)
 *      └── camera  (your head)
 *
 * On desktop we move the rig with WASD and tilt the camera with the mouse.
 * In VR the headset controls the camera *inside* the rig (you physically walk
 * around your room), and we move the rig to teleport or turn. Keeping these
 * two layers separate is the standard way to support both at once.
 */
export class Player {
  constructor(camera, renderer) {
    this.camera = camera;
    this.renderer = renderer;
    this.rig = new THREE.Group();
    this.rig.name = 'PlayerRig';
    this.rig.add(camera);

    this.eyeHeight = 1.6;
    this.yaw = 0;
    this.pitch = 0;
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, this.eyeHeight, 0);

    this._v = new THREE.Vector3();
    this._head = new THREE.Vector3();
  }

  get inVR() {
    return this.renderer.xr.isPresenting;
  }

  /** Desktop look: yaw turns the body, pitch tilts the head. */
  setLook(yaw, pitch) {
    this.yaw = yaw;
    this.pitch = THREE.MathUtils.clamp(pitch, -1.45, 1.45);
    this.rig.rotation.y = this.yaw;
    if (!this.inVR) this.camera.rotation.set(this.pitch, 0, 0);
  }

  /** World-space position of the eyes (works in both desktop and VR). */
  // In VR, three.js copies the headset pose into `camera.position` (relative
  // to the rig) every frame, so the same code works for both modes.
  getHeadPosition(target = new THREE.Vector3()) {
    this.rig.updateMatrixWorld(true);
    return this.camera.getWorldPosition(target);
  }

  /** Direction the eyes look, flattened onto the ground (for walking). */
  getForward(target = new THREE.Vector3()) {
    this.camera.getWorldDirection(target);
    target.y = 0;
    if (target.lengthSq() < 1e-6) target.set(0, 0, -1);
    return target.normalize();
  }

  getPose() {
    return { position: this.rig.position.clone(), yaw: this.yaw };
  }

  /** Place the player so their *head* ends up above `position`, facing `yaw`. */
  setPose(position, yaw = 0) {
    this.justTeleported = true;
    this.setLook(yaw, 0);
    this.rig.position.set(position.x, position.y ?? 0, position.z);
    if (this.inVR) this.#centerHeadOver(position);
  }

  /** VR teleport: move the rig so the head (not the rig origin) lands on the point. */
  teleportTo(point) {
    this.justTeleported = true; // lets the network layer know this jump is legitimate
    this.rig.position.y = point.y;
    this.#centerHeadOver(point);
  }

  /** VR snap turn: rotate the rig around the head, so you don't swing sideways. */
  snapTurn(angle) {
    const head = this.getHeadPosition(this._head);
    this.rig.position.sub(head);
    this.rig.position.applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle);
    this.rig.position.add(head);
    this.yaw += angle;
    this.rig.rotation.y = this.yaw;
  }

  /** Called when a VR session starts / ends. */
  onEnterVR() {
    // The headset now provides the head height and rotation.
    this.camera.position.set(0, 0, 0);
    this.camera.rotation.set(0, 0, 0);
  }

  onExitVR() {
    this.camera.position.set(0, this.eyeHeight, 0);
    this.camera.rotation.set(this.pitch, 0, 0);
  }

  #centerHeadOver(point) {
    const head = this.getHeadPosition(this._head);
    this.rig.position.x += point.x - head.x;
    this.rig.position.z += point.z - head.z;
  }
}
