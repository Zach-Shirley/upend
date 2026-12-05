import * as THREE from 'three';

/**
 * Camera framing: find the closest camera that keeps every tile (with a margin, plus a standing
 * block's height) inside the safe part of the screen, leaving room for the HUD and, on phones,
 * the controls. Tries the normal view and a quarter turn, and picks the closer one.
 * cells are tile centres in stage space (x, z).
 */
export function fitCamera(cells: [number, number][], aspect: number, fovDeg = 38) {
  const tall = aspect < 0.8;
  const m = 0.3;
  const pts: THREE.Vector3[] = [];
  for (const [x, z] of cells) {
    for (const dx of [-0.5 - m, 0.5 + m]) for (const dz of [-0.5 - m, 0.5 + m]) pts.push(new THREE.Vector3(x + dx, 0, z + dz));
    pts.push(new THREE.Vector3(x, 2.05, z));
  }
  const top = tall ? 0.74 : 0.8, bottom = tall ? -0.6 : -0.82, side = 0.96;
  const cam = new THREE.PerspectiveCamera(fovDeg, aspect, 0.1, 200);
  const pitch = 0.92;
  const place = (yaw: number, dist: number, lift: number) => {
    const look = new THREE.Vector3(Math.sin(yaw) * lift, -0.2, Math.cos(yaw) * lift);
    const pos = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * dist + look.x, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist + look.z);
    return { look, pos };
  };
  const q = new THREE.Vector3();
  const extent = (yaw: number, dist: number, lift: number) => {
    const { look, pos } = place(yaw, dist, lift);
    cam.position.copy(pos); cam.lookAt(look); cam.updateMatrixWorld();
    let xmax = 0, ymin = 9, ymax = -9, behind = false;
    for (const p of pts) { q.copy(p).project(cam); xmax = Math.max(xmax, Math.abs(q.x)); ymin = Math.min(ymin, q.y); ymax = Math.max(ymax, q.y); if (q.z >= 1) behind = true; }
    return { xmax, ymin, ymax, behind };
  };
  // Slide the aim point along the ground so the board sits centred in the safe band.
  const centre = (yaw: number, dist: number) => {
    let lo = -8, hi = 8;
    for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; const e = extent(yaw, dist, mid); if ((e.ymin + e.ymax) / 2 < (top + bottom) / 2) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  const fits = (yaw: number, dist: number) => {
    const e = extent(yaw, dist, centre(yaw, dist));
    return !e.behind && e.xmax <= side && e.ymax <= top && e.ymin >= bottom;
  };
  const solveDist = (yaw: number) => {
    let lo = tall ? 6 : 8, hi = 80;
    if (fits(yaw, lo)) return lo;
    for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (fits(yaw, mid)) hi = mid; else lo = mid; }
    return hi;
  };
  const yawA = -0.16, yawB = -Math.PI / 2 - 0.16;
  const d0 = solveDist(yawA), d1 = solveDist(yawB);
  const turned = d1 < d0 * 0.85;
  const yaw = turned ? yawB : yawA, dist = turned ? d1 : d0;
  const lift = centre(yaw, dist);
  return { ...place(yaw, dist, lift), turned, dist, extent: extent(yaw, dist, lift) };
}
