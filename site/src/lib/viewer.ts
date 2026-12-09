import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { SparkRenderer, SplatFileType, SplatMesh } from "@sparkjsdev/spark";
import gsap from "gsap";

export type ViewerOpts = {
  canvas: HTMLCanvasElement;
  splatUrl: string;
  pinEl: HTMLElement | null;
  onProgress?: (frac: number) => void;
  reducedMotion: boolean;
};

// The PLY is in COLMAP-style axes (y down). One shared object transform flips it upright for splat AND pins.
// Quaternion (1,0,0,0) is a 180 degree turn about X (y -> -y, z -> -z).
const REST_TARGET = new THREE.Vector3(0, -0.45, 0);
const REST_POS = new THREE.Vector3(1.5, 0.8, 3.2);
const AUTO_ROTATE_MS = 20000; // the slow idle orbit runs this long after the intro, then the loop sleeps
const PULSE_MS = 6000; // the pin core pulses this long after a search lands
const SETTLE_MS = 450; // keep rendering a moment after motion stops so Spark's async sort can catch up

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly world = new THREE.Group(); // shared transform: splat + pins live under it
  private pin = new THREE.Group();
  private sphere: THREE.Mesh;
  private core: THREE.Mesh;
  private pinVisible = false;
  private tween: gsap.core.Tween | gsap.core.Timeline | null = null;
  private raf = 0;
  private renderUntil = 0;
  private pulseUntil = 0;
  private autoRotateUntil = 0;
  private lastFrame = 0;
  private w = 1;
  private h = 1;
  private labelOp = "";
  private disposed = false;
  private baseDpr = 1;
  private scale = 1; // dynamic resolution while moving: the splat pass is fill-rate bound
  private ema = 16;
  private nFrames = 0;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private spark: SparkRenderer;
  private splat: SplatMesh;
  private tmp = new THREE.Vector3();
  private onVis = () => this.invalidate();
  private inView = true;
  ready: Promise<void>;
  interactive = true;

  constructor(private o: ViewerOpts) {
    const { canvas } = o;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
    const coarse = matchMedia("(pointer: coarse)").matches;
    this.baseDpr = Math.min(devicePixelRatio, coarse ? 1.25 : 1.5);
    this.renderer.setPixelRatio(this.baseDpr);
    this.renderer.setClearColor(0x0b0b0a, 1);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.02, 100);
    this.camera.position.copy(REST_POS);

    // onDirty: Spark says when a sort or LoD update finished, so an idle scene can sleep and still wake correctly.
    this.spark = new SparkRenderer({ renderer: this.renderer, onDirty: () => this.invalidate() });
    this.scene.add(this.spark);

    this.world.quaternion.set(1, 0, 0, 0);
    this.scene.add(this.world);

    this.splat = new SplatMesh({ url: o.splatUrl, fileType: SplatFileType.SPZ, onProgress: (e) => e.total && o.onProgress?.(e.loaded / e.total) });
    this.world.add(this.splat);

    // Pin: translucent sphere at the region radius + a bright core; label is a DOM element projected each frame.
    this.sphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 40, 24),
      new THREE.MeshBasicMaterial({ color: 0xdfff00, transparent: true, opacity: 0.16, depthWrite: false }),
    );
    const wire = new THREE.Mesh(
      new THREE.SphereGeometry(1.002, 24, 14),
      new THREE.MeshBasicMaterial({ color: 0xdfff00, wireframe: true, transparent: true, opacity: 0.08, depthWrite: false }),
    );
    this.sphere.add(wire);
    this.core = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xdfff00, depthTest: false }));
    this.core.renderOrder = 10;
    this.pin.add(this.sphere, this.core);
    this.pin.visible = false;
    this.world.add(this.pin);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(REST_TARGET);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enableZoom = false; // wheel never traps page scroll; ctrl/pinch zoom handled below
    this.controls.enablePan = false;
    this.controls.minDistance = 0.25;
    this.controls.maxDistance = 6;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.controls.autoRotate = false; // starts with the intro, so the idle orbit never runs behind the preloader
    this.controls.autoRotateSpeed = 0.45;
    this.controls.addEventListener("start", () => {
      this.controls.autoRotate = false;
      this.killTween();
    });
    this.controls.addEventListener("change", () => this.invalidate());
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.setInteractive(!coarse);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement ?? canvas);
    this.io = new IntersectionObserver((es) => {
      this.inView = es[0]?.isIntersecting ?? true;
      this.invalidate();
    });
    this.io.observe(canvas);
    document.addEventListener("visibilitychange", this.onVis);
    this.resize();
    this.ready = this.splat.initialized.then(() => {
      this.invalidate(1500);
    });
    this.invalidate(SETTLE_MS);
  }

  /** Touch devices: single-finger drag only orbits once the user opts in, so the page can still scroll. */
  setInteractive(on: boolean) {
    this.interactive = on;
    this.controls.enableRotate = on;
    this.o.canvas.style.touchAction = on ? "none" : "pan-y";
  }

  private onWheel = (e: WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return; // plain wheel scrolls the page
    e.preventDefault();
    this.killTween();
    this.controls.autoRotate = false;
    this.invalidate(SETTLE_MS);
    const off = this.tmp.copy(this.camera.position).sub(this.controls.target);
    const d = THREE.MathUtils.clamp(off.length() * Math.exp(e.deltaY * 0.0025), this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(off.setLength(d));
  };

  private killTween() {
    this.tween?.kill();
    this.tween = null;
  }

  private resize() {
    const p = this.o.canvas.parentElement ?? this.o.canvas;
    const w = Math.max(1, p.clientWidth), h = Math.max(1, p.clientHeight);
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the subject framed on portrait screens by widening the vertical FOV.
    const portrait = w / h < 0.9;
    this.camera.fov = portrait ? 68 : 48;
    // On phones the UI covers the lower half: shift the subject (and pin) into the upper part of the frame.
    if (portrait) this.camera.setViewOffset(w, h, 0, h * 0.32, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.invalidate(SETTLE_MS);
  }

  private canRun() {
    return !this.disposed && this.inView && !document.hidden;
  }

  /** Ask for a frame. The loop only runs while something moves (tween, orbit, damping, pin pulse) or for `extraMs` more. */
  invalidate(extraMs = 0) {
    if (extraMs) this.renderUntil = Math.max(this.renderUntil, performance.now() + extraMs);
    if (!this.raf && this.canRun()) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (t: number) => {
    this.raf = 0;
    if (!this.canRun()) return; // hidden or off screen: sleep; the observers wake us
    const dt = this.lastFrame ? Math.min(0.1, (t - this.lastFrame) / 1000) : 1 / 60;
    if (this.lastFrame) this.adapt((t - this.lastFrame));
    this.lastFrame = t;
    if (this.controls.autoRotate && t > this.autoRotateUntil) this.controls.autoRotate = false;
    // frame-rate independent auto-rotate (same speed as before at 60 fps)
    const moved = this.controls.update(dt);
    const pulsing = this.pinVisible && t < this.pulseUntil;
    if (pulsing) this.core.scale.setScalar(this.coreSize * (1 + 0.12 * Math.sin(t / 380)));
    this.renderer.render(this.scene, this.camera);
    this.updatePinLabel();
    // 'change' and Spark's onDirty may already have queued the next frame during render(): never queue twice
    if (moved || pulsing || this.tween?.isActive() || t < this.renderUntil) {
      if (!this.raf) this.raf = requestAnimationFrame(this.frame);
    } else if (!this.raf) {
      this.lastFrame = 0;
      this.nFrames = 0;
      if (this.scale < 1) { // motion stopped: one crisp full-resolution frame
        this.scale = 1;
        this.applyScale();
        this.renderer.render(this.scene, this.camera);
      }
    }
  };

  /** Drop the pixel ratio while frames run long during motion, climb back when they are fast. */
  private adapt(ms: number) {
    if (ms > 100) return;
    this.ema += (ms - this.ema) * 0.15;
    if (++this.nFrames % 20) return;
    const next = this.ema > 22 ? Math.max(0.5, this.scale * 0.85) : this.ema < 14 ? Math.min(1, this.scale * 1.1) : this.scale;
    if (Math.abs(next - this.scale) > 0.01) {
      this.scale = next;
      this.applyScale();
    }
  }

  private applyScale() {
    this.renderer.setPixelRatio(this.baseDpr * this.scale);
    this.renderer.setSize(this.w, this.h, false);
  }

  private coreSize = 0.02;
  private updatePinLabel() {
    const el = this.o.pinEl;
    if (!el) return;
    if (!this.pinVisible) {
      if (this.labelOp !== "0") el.style.opacity = this.labelOp = "0";
      return;
    }
    const v = this.tmp.copy(this.pin.position);
    this.world.localToWorld(v);
    v.project(this.camera);
    const x = (v.x * 0.5 + 0.5) * this.w, y = (-v.y * 0.5 + 0.5) * this.h;
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    const op = v.z < 1 ? "1" : "0";
    if (op !== this.labelOp) el.style.opacity = this.labelOp = op;
  }

  /** Place the pin (PLY coordinates) and fly the camera to it with a GSAP tween on camera + orbit target. */
  showPin(center: [number, number, number], radius: number) {
    this.pin.position.set(...center);
    this.sphere.scale.setScalar(radius);
    this.coreSize = Math.max(0.012, radius * 0.07);
    this.core.scale.setScalar(this.coreSize);
    this.pin.visible = true;
    this.pinVisible = true;
    this.pulseUntil = performance.now() + PULSE_MS;
    this.controls.autoRotate = false;
    this.invalidate(SETTLE_MS);

    const targetW = this.world.localToWorld(new THREE.Vector3(...center));
    const dir = this.camera.position.clone().sub(this.controls.target);
    dir.y = Math.max(dir.y, 0.2 * dir.length()); // look slightly downward onto the table
    dir.normalize();
    const dist = THREE.MathUtils.clamp(radius * 6 + 0.55, 1.1, 3.2);
    const toPos = targetW.clone().addScaledVector(dir, dist);
    this.flyTo(targetW, toPos);
  }

  hidePin() {
    this.pinVisible = false;
    this.pin.visible = false;
    this.invalidate(SETTLE_MS);
  }

  resetView() {
    this.hidePin();
    this.flyTo(REST_TARGET.clone(), REST_POS.clone());
  }

  private flyTo(target: THREE.Vector3, pos: THREE.Vector3) {
    this.killTween();
    if (this.o.reducedMotion) {
      this.controls.target.copy(target);
      this.camera.position.copy(pos);
      this.invalidate(SETTLE_MS);
      return;
    }
    const tgt = this.controls.target, cam = this.camera.position;
    this.tween = gsap
      .timeline({ defaults: { duration: 1.5, ease: "power3.inOut" } })
      .to(tgt, { x: target.x, y: target.y, z: target.z }, 0)
      .to(cam, { x: pos.x, y: pos.y, z: pos.z }, 0);
    this.invalidate(SETTLE_MS);
  }

  /** Intro: pull in from a wide, high orbit to the resting view. */
  intro() {
    if (this.o.reducedMotion || this.pinVisible) return; // a search that landed first keeps its own camera
    const end = REST_POS.clone();
    const sph = new THREE.Spherical().setFromVector3(end.clone().sub(REST_TARGET));
    const from = new THREE.Vector3().setFromSpherical(new THREE.Spherical(sph.radius * 1.9, sph.phi * 0.7, sph.theta - 1.1)).add(REST_TARGET);
    this.camera.position.copy(from);
    this.tween = gsap.to(this.camera.position, { x: end.x, y: end.y, z: end.z, duration: 2.8, ease: "power3.out" });
    this.controls.autoRotate = true;
    this.autoRotateUntil = performance.now() + 2800 + AUTO_ROTATE_MS;
    this.invalidate(SETTLE_MS);
  }

  dispose() {
    this.disposed = true;
    this.killTween();
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    this.o.canvas.removeEventListener("wheel", this.onWheel);
    this.controls.dispose();
    this.splat.dispose();
    this.renderer.dispose();
  }
}
