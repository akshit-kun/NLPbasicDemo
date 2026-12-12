import * as THREE from "three";

/**
 * FreeFlyController provides an unrestricted first-person / free-fly 3D camera controller
 * for CADVoice, designed to work seamlessly with or alongside Three.js OrbitControls.
 *
 * Supported features:
 * 1. Independent position & orientation (no permanently fixed orbit center).
 * 2. RMB hold: free-look rotation (pitch clamped to ±88° to prevent gimbal singularities,
 *    yaw around global Z-up axis [0, 0, 1]).
 * 3. Keyboard movement:
 *    - W / S: forward / backward along horizontal viewing direction.
 *    - A / D: strafe left / right horizontally.
 *    - E / Q: vertical up / down (+Z / -Z).
 *    - Diagonal movement is normalized (same speed as straight).
 *    - Shift: fast fly / sprint multiplier.
 * 4. Double-click navigation:
 *    - Double-click empty workbench: smoothly navigate toward clicked point.
 *    - Double-click component: smoothly focus / frame component without moving or deleting it.
 * 5. Camera modes:
 *    - "free": OrbitControls disabled, pure free-fly flight.
 *    - "orbit": OrbitControls active for orbit inspection; RMB hold seamlessly enters free-look.
 * 6. Smooth animated transitions (lerp with cubic ease-out) for double-click and Fit View.
 * 7. Window blur / cancel cleanup to prevent stuck keys.
 */
export class FreeFlyController {
  constructor(camera, domElement, orbitControls = null, options = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.orbitControls = orbitControls;

    // Movement speeds
    this.speedEcad = options.speedEcad || 0.22; // m/s in electronics mode
    this.speedCad = options.speedCad || 1.8;    // m/s in room CAD mode
    this.fastMultiplier = options.fastMultiplier || 2.5;
    this.lookSensitivity = options.lookSensitivity || 0.0024;
    this.isEcad = options.isEcad !== undefined ? options.isEcad : true;
    this.maxDelta = options.maxDelta !== undefined ? options.maxDelta : 0.1;

    // Mode: "orbit" | "free"
    this.mode = options.initialMode || "orbit";

    // Interaction states
    this.isLooking = false;
    this.lastPointer = { x: 0, y: 0 };
    this.activePointerId = null;

    // Keys
    this.keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      up: false,
      down: false,
      fast: false
    };

    // Euler angles for Z-up: yaw around Z (0, 0, 1), pitch above/below XY plane
    this.yaw = 0;
    this.pitch = 0;

    // Smooth navigation animation
    this.animating = false;
    this.animStartPos = new THREE.Vector3();
    this.animEndPos = new THREE.Vector3();
    this.animStartTarget = new THREE.Vector3();
    this.animEndTarget = new THREE.Vector3();
    this.animProgress = 0;
    this.animDuration = 0.38;

    // Callbacks
    this.onModeChange = options.onModeChange || null;
    this.onStatus = options.onStatus || null;

    // Initialize angles
    this.syncFromCamera();

    // Event listener references
    this._listeners = [];
    this._attachEvents();

    this._applyModeSettings();
  }

  /**
   * Set ECAD or CAD mode for appropriate speed scaling
   */
  setIsEcad(isEcad) {
    this.isEcad = Boolean(isEcad);
  }

  /**
   * Switch camera mode: "free" or "orbit"
   */
  setMode(nextMode) {
    if (nextMode !== "free" && nextMode !== "orbit") return;
    this.mode = nextMode;
    this.syncFromCamera();
    this._applyModeSettings();
    if (this.onModeChange) this.onModeChange(this.mode);
  }

  toggleMode() {
    this.setMode(this.mode === "free" ? "orbit" : "free");
  }

  _applyModeSettings() {
    if (!this.orbitControls) return;
    if (this.mode === "free") {
      this.orbitControls.enabled = false;
    } else {
      // In orbit mode, only enabled when not holding RMB to look
      this.orbitControls.enabled = !this.isLooking;
    }
  }

  /**
   * Synchronize internal yaw and pitch from current camera orientation
   */
  syncFromCamera() {
    if (!this.camera) return;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);

    // Clamp Z component to prevent NaN in asin
    const clampedZ = Math.max(-0.999, Math.min(0.999, dir.z));
    this.pitch = Math.asin(clampedZ);

    // Yaw in Z-up coordinate system
    this.yaw = Math.atan2(dir.x, dir.y);
  }

  /**
   * Compute horizontal forward vector (parallel to XY ground plane)
   */
  getHorizontalForward() {
    const fwd = new THREE.Vector3(Math.sin(this.yaw), Math.cos(this.yaw), 0);
    if (fwd.lengthSq() < 0.0001) {
      return new THREE.Vector3(0, 1, 0);
    }
    return fwd.normalize();
  }

  /**
   * Compute horizontal right vector (perpendicular to forward on XY plane)
   */
  getHorizontalRight() {
    const right = new THREE.Vector3(Math.cos(this.yaw), -Math.sin(this.yaw), 0);
    if (right.lengthSq() < 0.0001) {
      return new THREE.Vector3(1, 0, 0);
    }
    return right.normalize();
  }

  /**
   * Apply mouse look deltas (RMB drag)
   */
  applyLookDelta(deltaX, deltaY) {
    this.yaw += deltaX * this.lookSensitivity;
    this.pitch -= deltaY * this.lookSensitivity;

    // Clamp pitch to ±88.5° to avoid flipping or pole singularities
    const maxPitch = (Math.PI / 2) - 0.025;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));

    const dir = new THREE.Vector3(
      Math.cos(this.pitch) * Math.sin(this.yaw),
      Math.cos(this.pitch) * Math.cos(this.yaw),
      Math.sin(this.pitch)
    );

    const target = this.camera.position.clone().add(dir);
    this.camera.lookAt(target);

    // Update orbitControls target along view vector so releasing RMB leaves orbit target centered
    if (this.orbitControls) {
      const currentDist = Math.max(0.1, this.camera.position.distanceTo(this.orbitControls.target || target));
      this.orbitControls.target.copy(this.camera.position).addScaledVector(dir, currentDist);
    }
  }

  /**
   * Smoothly animate camera position and target
   */
  animateTo(targetPos, targetLookAt, duration = 0.38) {
    if (!this.camera) return;
    this.animStartPos.copy(this.camera.position);
    this.animEndPos.copy(targetPos);

    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const dist = this.camera.position.distanceTo(targetLookAt) || 0.2;
    const currentTarget = this.orbitControls?.target
      ? this.orbitControls.target.clone()
      : this.camera.position.clone().addScaledVector(dir, dist);

    this.animStartTarget.copy(currentTarget);
    this.animEndTarget.copy(targetLookAt);

    this.animProgress = 0;
    this.animDuration = Math.max(0.1, duration);
    this.animating = true;
  }

  /**
   * Frame/fit entire scene or specific bounds
   */
  fitView(bounds, isEcadMode = this.isEcad) {
    const isEcad = isEcadMode;
    const defaultCenter = isEcad ? new THREE.Vector3(0, 0, 0.005) : new THREE.Vector3(0, 0, 0);
    const defaultSize = isEcad ? new THREE.Vector3(0.12, 0.08, 0.03) : new THREE.Vector3(2, 2, 2);

    const center = (!bounds || bounds.isEmpty()) ? defaultCenter : bounds.getCenter(new THREE.Vector3());
    const size = (!bounds || bounds.isEmpty()) ? defaultSize : bounds.getSize(new THREE.Vector3());

    const minDistance = isEcad ? 0.16 : 0.8;
    const maxDistance = isEcad ? 0.65 : 25.0;
    const distance = Math.min(maxDistance, Math.max(minDistance, Math.max(size.length(), 0.05) * 1.65));

    const destPos = new THREE.Vector3(
      center.x + distance * 0.65,
      center.y - distance * 0.65,
      center.z + distance * 0.55
    );

    this.animateTo(destPos, center, 0.4);
  }

  /**
   * Reset all key states (e.g. on blur, release)
   */
  resetKeys() {
    this.keys.forward = false;
    this.keys.backward = false;
    this.keys.left = false;
    this.keys.right = false;
    this.keys.up = false;
    this.keys.down = false;
    this.keys.fast = false;
  }

  /**
   * Update called on every animation frame (render loop)
   */
  update(deltaSeconds) {
    const delta = this.maxDelta
      ? Math.min(this.maxDelta, Math.max(0.0001, deltaSeconds || 0.016))
      : Math.max(0.0001, deltaSeconds || 0.016);

    // 1. Process smooth animation if active
    if (this.animating) {
      this.animProgress += delta / this.animDuration;
      if (this.animProgress >= 1.0) {
        this.animProgress = 1.0;
        this.animating = false;
        this.camera.position.copy(this.animEndPos);
        this.camera.lookAt(this.animEndTarget);
        if (this.orbitControls) this.orbitControls.target.copy(this.animEndTarget);
        this.syncFromCamera();
      } else {
        // Cubic ease-out: 1 - (1 - t)^3
        const t = 1 - Math.pow(1 - this.animProgress, 3);
        this.camera.position.lerpVectors(this.animStartPos, this.animEndPos, t);
        const currentLook = new THREE.Vector3().lerpVectors(this.animStartTarget, this.animEndTarget, t);
        this.camera.lookAt(currentLook);
        if (this.orbitControls) this.orbitControls.target.copy(currentLook);
      }
      return;
    }

    // 2. Keyboard flight movement (active when in free mode or when RMB look is held)
    const isFlightActive = this.mode === "free" || this.isLooking;
    if (isFlightActive) {
      const fwd = this.getHorizontalForward();
      const right = this.getHorizontalRight();
      const up = new THREE.Vector3(0, 0, 1);

      const moveDir = new THREE.Vector3();
      if (this.keys.forward) moveDir.add(fwd);
      if (this.keys.backward) moveDir.sub(fwd);
      if (this.keys.right) moveDir.add(right);
      if (this.keys.left) moveDir.sub(right);
      if (this.keys.up) moveDir.add(up);
      if (this.keys.down) moveDir.sub(up);

      if (moveDir.lengthSq() > 0.0001) {
        // Normalize direction so diagonal flight is never faster than straight
        moveDir.normalize();

        const baseSpeed = this.isEcad ? this.speedEcad : this.speedCad;
        const currentSpeed = baseSpeed * (this.keys.fast ? this.fastMultiplier : 1.0);
        const displacement = moveDir.multiplyScalar(currentSpeed * delta);

        this.camera.position.add(displacement);
        if (this.orbitControls && this.orbitControls.target) {
          this.orbitControls.target.add(displacement);
        }
      }
    }
  }

  _attachEvents() {
    const el = this.domElement;
    if (!el) return;
    const win = typeof window !== "undefined" ? window : null;

    // Suppress context menu on canvas so RMB can be used freely
    const onContextMenu = (e) => {
      e.preventDefault();
    };
    el.addEventListener("contextmenu", onContextMenu);
    this._listeners.push(() => el.removeEventListener("contextmenu", onContextMenu));

    // Pointer Down (RMB initiates free-look)
    const onPointerDown = (e) => {
      if (e.button === 2) {
        // Right click
        e.preventDefault();
        this.isLooking = true;
        this.activePointerId = e.pointerId;
        this.lastPointer = { x: e.clientX, y: e.clientY };

        try {
          el.setPointerCapture(e.pointerId);
        } catch (_) {}

        // Ensure OrbitControls doesn't fight free-look
        if (this.orbitControls) {
          this.orbitControls.enabled = false;
        }

        // Interrupt any ongoing animation
        this.animating = false;
        this.syncFromCamera();
      }
    };
    el.addEventListener("pointerdown", onPointerDown);
    this._listeners.push(() => el.removeEventListener("pointerdown", onPointerDown));

    // Pointer Move
    const onPointerMove = (e) => {
      if (this.isLooking) {
        let dx = e.movementX;
        let dy = e.movementY;

        // Fallback for browsers or virtual environments where movementX is 0 or absent
        if (dx === undefined || (dx === 0 && dy === 0 && (e.clientX !== this.lastPointer.x || e.clientY !== this.lastPointer.y))) {
          dx = e.clientX - this.lastPointer.x;
          dy = e.clientY - this.lastPointer.y;
        }

        // Cap extreme delta jumps
        if (Math.abs(dx) > 250) dx = Math.sign(dx) * 20;
        if (Math.abs(dy) > 250) dy = Math.sign(dy) * 20;

        this.lastPointer = { x: e.clientX, y: e.clientY };
        this.applyLookDelta(dx, dy);
      }
    };
    if (win) {
      win.addEventListener("pointermove", onPointerMove);
      this._listeners.push(() => win.removeEventListener("pointermove", onPointerMove));
    }

    // Pointer Up
    const onPointerUp = (e) => {
      if (e.button === 2 || this.isLooking) {
        this.isLooking = false;
        if (this.activePointerId !== null) {
          try {
            el.releasePointerCapture(this.activePointerId);
          } catch (_) {}
          this.activePointerId = null;
        }

        this._applyModeSettings();
      }
    };
    if (win) {
      win.addEventListener("pointerup", onPointerUp);
      this._listeners.push(() => win.removeEventListener("pointerup", onPointerUp));

      // Pointer Cancel
      const onPointerCancel = () => {
        this.isLooking = false;
        this.resetKeys();
        this._applyModeSettings();
      };
      win.addEventListener("pointercancel", onPointerCancel);
      this._listeners.push(() => win.removeEventListener("pointercancel", onPointerCancel));

      // Window Blur (prevents stuck keys when switching tabs or windows)
      const onBlur = () => {
        this.isLooking = false;
        this.resetKeys();
        this._applyModeSettings();
      };
      win.addEventListener("blur", onBlur);
      this._listeners.push(() => win.removeEventListener("blur", onBlur));
    }

    // Keyboard controls
    const isNavigationKey = (code) => {
      return [
        "KeyW", "KeyS", "KeyA", "KeyD", "KeyE", "KeyQ",
        "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
        "ShiftLeft", "ShiftRight"
      ].includes(code);
    };

    const onKeyDown = (e) => {
      const activeEl = typeof document !== "undefined" ? document.activeElement : null;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(activeEl?.tagName)) return;

      const flightActive = this.mode === "free" || this.isLooking;
      if (!flightActive) return;

      if (isNavigationKey(e.code)) {
        if (typeof e.preventDefault === "function") e.preventDefault(); // Stop browser scrolling or page shortcuts

        switch (e.code) {
          case "KeyW":
          case "ArrowUp":
            this.keys.forward = true;
            break;
          case "KeyS":
          case "ArrowDown":
            this.keys.backward = true;
            break;
          case "KeyA":
          case "ArrowLeft":
            this.keys.left = true;
            break;
          case "KeyD":
          case "ArrowRight":
            this.keys.right = true;
            break;
          case "KeyE":
            this.keys.up = true;
            break;
          case "KeyQ":
            this.keys.down = true;
            break;
          case "ShiftLeft":
          case "ShiftRight":
            this.keys.fast = true;
            break;
        }
      }
    };
    if (win) {
      win.addEventListener("keydown", onKeyDown);
      this._listeners.push(() => win.removeEventListener("keydown", onKeyDown));

      const onKeyUp = (e) => {
        switch (e.code) {
          case "KeyW":
          case "ArrowUp":
            this.keys.forward = false;
            break;
          case "KeyS":
          case "ArrowDown":
            this.keys.backward = false;
            break;
          case "KeyA":
          case "ArrowLeft":
            this.keys.left = false;
            break;
          case "KeyD":
          case "ArrowRight":
            this.keys.right = false;
            break;
          case "KeyE":
            this.keys.up = false;
            break;
          case "KeyQ":
            this.keys.down = false;
            break;
          case "ShiftLeft":
          case "ShiftRight":
            this.keys.fast = false;
            break;
        }
      };
      win.addEventListener("keyup", onKeyUp);
      this._listeners.push(() => win.removeEventListener("keyup", onKeyUp));
    }
  }

  dispose() {
    this._listeners.forEach(remove => remove());
    this._listeners = [];
    this.resetKeys();
    this.isLooking = false;
  }
}
