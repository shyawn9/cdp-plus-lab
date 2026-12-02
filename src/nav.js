// Shared across the reading-model labs: the viewport (renderer, head-on camera, fly-to) and its navigation.
// Nothing in this file knows which model is being shown.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { col, setMaxAnisotropy } from './ui3d.js';

// Navigation added on top of OrbitControls:
//  * trackpad pinch zooms as readily as a two-finger scroll does (browsers report a pinch as tiny
//    ctrl+wheel deltas, Safari as gesture events, so both are scaled up and replayed as ordinary wheel input);
//  * a click-and-drag (one finger on a trackpad; the right button works too) grabs the diagram plane and pans it
//    exactly under the pointer, with no easing. Nothing rotates: the diagram is flat. A click without a drag still selects.
const PINCH_GAIN = 20;
export function installNavigation(host, canvas, camera, controls, stopFly) {
  const replay = (src, deltaY) => canvas.dispatchEvent(new WheelEvent('wheel', {
    deltaY: Math.max(-600, Math.min(600, deltaY)), deltaMode: 0, clientX: src.clientX, clientY: src.clientY, bubbles: true, cancelable: true,
  }));
  let lastPinchWheel = -1e9;
  host.addEventListener('wheel', e => {
    // a pinch arrives as ctrl+wheel with small pixel deltas; a mouse wheel with ctrl held sends whole notches
    if (!e.ctrlKey || e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50) return;
    e.preventDefault(); e.stopPropagation(); lastPinchWheel = performance.now();
    replay(e, e.deltaY * PINCH_GAIN);
  }, { capture: true, passive: false });
  // Safari: pinch comes as gesture events carrying a cumulative scale
  let gScale = 1;
  host.addEventListener('gesturestart', e => { e.preventDefault(); gScale = 1; });
  host.addEventListener('gesturechange', e => {
    e.preventDefault();
    const s = e.scale || 1, r = s / gScale; gScale = s;
    if (performance.now() - lastPinchWheel < 200 || !(r > 0) || r === 1) return;   // already handled as wheel input
    replay(e, -100 * Math.log(r) * PINCH_GAIN);
  });
  host.addEventListener('gestureend', e => e.preventDefault());

  // drag to pan: the world point under the pointer when the button went down stays under the pointer
  controls.mouseButtons.LEFT = -1; controls.mouseButtons.RIGHT = -1;   // OrbitControls does nothing on mouse drags
  const rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), grab = new THREE.Vector3(), hit = new THREE.Vector3();
  const zPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), viewPlane = new THREE.Plane(), dir = new THREE.Vector3();
  let plane = zPlane, panId = null, panMask = 2;
  function cast(x, y, pl, out) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    camera.updateMatrixWorld(); rc.setFromCamera(ndc, camera);
    const p = rc.ray.intersectPlane(pl, out);
    return p && p.distanceTo(camera.position) < 25 * camera.position.distanceTo(controls.target) ? p : null;
  }
  function end(e) {
    if (panId === null || (e && e.pointerId !== panId)) return;
    try { canvas.releasePointerCapture(panId); } catch (_) {}
    panId = null; host.classList.remove('grabbing');
  }
  host.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    if ((e.button !== 0 && e.button !== 2) || e.pointerType === 'touch') return;
    panMask = e.button === 0 ? 1 : 2;
    plane = zPlane;
    if (!cast(e.clientX, e.clientY, plane, grab)) {        // pointer off the diagram plane: use the plane facing the camera
      camera.getWorldDirection(dir); plane = viewPlane.setFromNormalAndCoplanarPoint(dir, controls.target);
      if (!cast(e.clientX, e.clientY, plane, grab)) return;
    }
    stopFly(); panId = e.pointerId; host.classList.add('grabbing');
    try { canvas.setPointerCapture(panId); } catch (_) {}
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== panId) return;
    if (!(e.buttons & panMask)) { end(e); return; }
    if (!cast(e.clientX, e.clientY, plane, hit)) return;
    grab.sub(hit); camera.position.add(grab); controls.target.add(grab);   // grab - hit: shift that brings the point back
    camera.updateMatrixWorld(); grab.add(hit);                              // restore the grabbed world point
  });
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
}

// Renderer + a camera that always faces the flat diagram head-on, with glide-to-rectangle and side-panel insets.
export function createViewport(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  renderer.setClearColor(col('bg'), 1);
  host.appendChild(renderer.domElement);
  setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 1200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.09; controls.minDistance = 6; controls.maxDistance = 400;
  controls.zoomSpeed = 3.2; controls.zoomToCursor = true; controls.screenSpacePanning = true;
  // The architecture is a flat diagram: rotating it shows nothing new, so the view always faces it head-on.
  controls.enableRotate = false; controls.touches.ONE = THREE.TOUCH.PAN;
  const fly = { on: false, T: new THREE.Vector3(), P: new THREE.Vector3() };
  controls.addEventListener('start', () => { fly.on = false; });
  installNavigation(host, renderer.domElement, camera, controls, () => { fly.on = false; });

  let insets = { left: 0, right: 0, top: 0, bottom: 0 }, size = { w: 1, h: 1 };
  function goal([x0, x1, y0, y1]) {
    const W = size.w, H = size.h;
    const fw = Math.max(200, W - insets.left - insets.right), fh = Math.max(200, H - insets.top - insets.bottom);
    const tan = Math.tan((camera.fov * Math.PI / 180) / 2);
    const d = Math.max(((y1 - y0) / 2) / tan * (H / fh), ((x1 - x0) / 2) / (tan * camera.aspect) * (W / fw)) * 1.03;
    const T = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, 0);
    return { T, P: T.clone().add(new THREE.Vector3(0, 0, d)) };
  }
  function frame(bounds, instant = false) {
    const g = goal(bounds);
    if (instant) { camera.position.copy(g.P); controls.target.copy(g.T); fly.on = false; } else { fly.T.copy(g.T); fly.P.copy(g.P); fly.on = true; }
  }
  function resize(w, h, ins) {
    size = { w, h }; insets = ins;
    renderer.setSize(w, h); camera.aspect = w / h;
    const cx = ins.left + (w - ins.left - ins.right) / 2, cy = ins.top + (h - ins.top - ins.bottom) / 2;
    camera.setViewOffset(w, h, Math.round(w / 2 - cx), Math.round(h / 2 - cy), w, h);
    camera.updateProjectionMatrix();
  }
  // pixels per world unit at the diagram plane: decides whether small captions are readable
  const pixelsPerUnit = () => size.h / (2 * camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI / 180) / 2));
  function tick(dt) {
    if (fly.on) {
      const k = 1 - Math.exp(-dt / 0.26);
      camera.position.lerp(fly.P, k); controls.target.lerp(fly.T, k);
      if (camera.position.distanceTo(fly.P) < 0.02) fly.on = false;
    }
    controls.update();
  }
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), zp = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), wp = new THREE.Vector3();
  function cast(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
  }
  // every hit-test mesh under the pointer whose whole parent chain is visible, nearest first
  function pick(clientX, clientY, objects) {
    cast(clientX, clientY);
    return ray.intersectObjects(objects, false).filter(h => { let o = h.object; while (o) { if (o.visible === false) return false; o = o.parent; } return true; });
  }
  // the point of the diagram plane under the pointer
  function worldAt(clientX, clientY) { cast(clientX, clientY); return ray.ray.intersectPlane(zp, wp) ? wp : null; }
  return { renderer, scene, camera, controls, frame, resize, tick, pick, worldAt, pixelsPerUnit, isFlying: () => fly.on, render: () => renderer.render(scene, camera) };
}
