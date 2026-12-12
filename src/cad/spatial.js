// Spatial reasoning for the CAD workspace.
//
// Every object stores the centre of its bottom face in `position`, so "resting on" a surface
// means position[2] === surface height exactly (0 cm gap). Objects that rest on something keep
// `support = { id, surface }`, forming a support tree: moving a table carries the book on it,
// resizing it re-seats the book, deleting it lets the book fall to the floor.

import { CAD_CATALOG, surfacesOf } from "./catalog.js";

export const EPS = 1e-9;
const round = (v) => Math.round(v * 1e6) / 1e6;

// ---------------------------------------------------------------------------------------
// Basic geometry

export function halfExtents(obj, yaw = obj.rotation || 0) {
  const [w, d] = obj.size;
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  return [(c * w + s * d) / 2, (s * w + c * d) / 2];
}

export function footprint(obj, pos = obj.position, yaw = obj.rotation || 0) {
  const [hx, hy] = halfExtents(obj, yaw);
  return { minX: pos[0] - hx, maxX: pos[0] + hx, minY: pos[1] - hy, maxY: pos[1] + hy };
}

export function top(obj) { return obj.position[2] + obj.size[2]; }

function rectsOverlap(a, b, margin = 0) {
  return a.minX < b.maxX + margin - EPS && a.maxX > b.minX - margin + EPS && a.minY < b.maxY + margin - EPS && a.maxY > b.minY - margin + EPS;
}

function rotate2(x, y, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x * c - y * s, x * s + y * c];
}

export function distanceBetween(a, b) {
  const fa = footprint(a), fb = footprint(b);
  const dx = Math.max(0, fb.minX - fa.maxX, fa.minX - fb.maxX);
  const dy = Math.max(0, fb.minY - fa.maxY, fa.minY - fb.maxY);
  const dz = Math.max(0, b.position[2] - top(a), a.position[2] - top(b));
  return { edge: Math.hypot(dx, dy, dz), center: Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1], a.position[2] - b.position[2]) };
}

// World-space surfaces (axis-aligned after rotation) of an object. Objects with no declared
// surface still offer their top face, so "put the apple on the cube" always works.
export function worldSurfaces(obj) {
  const list = surfacesOf(obj).map((s) => {
    const yaw = obj.rotation || 0;
    const [cx, cy] = rotate2(s.localCenter[0], s.localCenter[1], yaw);
    const c = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw));
    return {
      ...s,
      center: [obj.position[0] + cx, obj.position[1] + cy],
      halfX: c * s.halfW + sn * s.halfD,
      halfY: sn * s.halfW + c * s.halfD,
    };
  });
  if (!list.length) {
    const [hx, hy] = halfExtents(obj);
    list.push({ index: -1, name: "top", z: top(obj), cap: Infinity, center: [obj.position[0], obj.position[1]], halfX: hx * 0.9, halfY: hy * 0.9, improvised: true });
  }
  return list;
}

export function surfaceByIndex(obj, index) {
  return worldSurfaces(obj).find((s) => s.index === index) || worldSurfaces(obj)[0];
}

// ---------------------------------------------------------------------------------------
// Support tree helpers

export function childrenOf(objects, id) {
  return objects.filter((o) => o.support && o.support.id === id);
}

export function descendantsOf(objects, id) {
  const out = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop();
    for (const child of childrenOf(objects, cur)) { out.push(child); stack.push(child.id); }
  }
  return out;
}

// Rigidly move an object to a new position/yaw and carry everything resting on it.
export function transformWithChildren(objects, obj, newPos, newYaw = obj.rotation || 0) {
  const oldPos = obj.position;
  const dYaw = newYaw - (obj.rotation || 0);
  const kids = descendantsOf(objects, obj.id);
  for (const k of kids) {
    const rel = [k.position[0] - oldPos[0], k.position[1] - oldPos[1]];
    const [rx, ry] = rotate2(rel[0], rel[1], dYaw);
    k.position = [round(newPos[0] + rx), round(newPos[1] + ry), round(k.position[2] + (newPos[2] - oldPos[2]))];
    k.rotation = (k.rotation || 0) + dYaw;
  }
  obj.position = newPos.map(round);
  obj.rotation = newYaw;
}

// After a resize/rotation, put every supported object back exactly onto its surface and keep it
// inside the surface rectangle. Parents are processed before children.
export function settle(objects) {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const depth = (o) => { let d = 0, cur = o; while (cur.support && byId.get(cur.support.id) && d < 50) { cur = byId.get(cur.support.id); d++; } return d; };
  const ordered = [...objects].sort((a, b) => depth(a) - depth(b));
  for (const o of ordered) {
    if (!o.support) continue;
    const parent = byId.get(o.support.id);
    if (!parent) { o.support = null; continue; }
    if (o.support.inside) {
      const entry = CAD_CATALOG[parent.type];
      const wall = parent.size[2] * (1 - (entry?.container ?? 0.9)) * 0.3;
      o.position[2] = round(parent.position[2] + Math.max(0.004, wall));
      continue;
    }
    const s = surfaceByIndex(parent, o.support.surface);
    const [hx, hy] = halfExtents(o);
    const minX = s.center[0] - s.halfX + hx, maxX = s.center[0] + s.halfX - hx;
    const minY = s.center[1] - s.halfY + hy, maxY = s.center[1] + s.halfY - hy;
    const nx = minX <= maxX ? clamp(o.position[0], minX, maxX) : s.center[0];
    const ny = minY <= maxY ? clamp(o.position[1], minY, maxY) : s.center[1];
    const dz = s.z - o.position[2];
    if (Math.abs(nx - o.position[0]) > EPS || Math.abs(ny - o.position[1]) > EPS || Math.abs(dz) > EPS) {
      transformWithChildren(objects, o, [nx, ny, s.z], o.rotation || 0);
    }
  }
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

// ---------------------------------------------------------------------------------------
// Free-space search

// Things that occupy the same "layer" as a candidate placement and must not overlap it.
function onFloorLevel(o, byId) {
  if (!o.support) return true;
  const parent = byId.get(o.support.id);
  return parent ? Boolean(CAD_CATALOG[parent.type]?.flat) : true;
}

function obstaclesFor(objects, obj, layer) {
  const skip = new Set([obj.id, ...descendantsOf(objects, obj.id).map((o) => o.id)]);
  const byId = new Map(objects.map((o) => [o.id, o]));
  return objects.filter((o) => {
    if (skip.has(o.id)) return false;
    if (layer.supportId === null) {
      if (!onFloorLevel(o, byId)) return false; // things on furniture don't block the floor
      if (CAD_CATALOG[o.type]?.flat) return false; // rugs don't block
      return true;
    }
    return o.support && o.support.id === layer.supportId && (o.support.surface === layer.surface || layer.surface === undefined);
  });
}

function collides(obj, pos, yaw, obstacles, margin) {
  const fp = footprint(obj, pos, yaw);
  return obstacles.some((o) => rectsOverlap(fp, footprint(o), margin));
}

// Search a surface for the free spot nearest to `preferred` (world xy). Returns [x,y] or null.
export function findSpotOnSurface(objects, obj, parent, surface, preferred, yaw = obj.rotation || 0, margin = 0.01) {
  const [hx, hy] = halfExtents(obj, yaw);
  const minX = surface.center[0] - surface.halfX + hx, maxX = surface.center[0] + surface.halfX - hx;
  const minY = surface.center[1] - surface.halfY + hy, maxY = surface.center[1] + surface.halfY - hy;
  const obstacles = obstaclesFor(objects, obj, { supportId: parent.id, surface: surface.index });
  const target = preferred || surface.center;
  const tol = 0.012;
  if (minX > maxX + tol || minY > maxY + tol) {
    // Object is larger than the surface: centre it (it overhangs) unless something is there.
    return { pos: [surface.center[0], surface.center[1]], overhang: true };
  }
  if (minX > maxX) { const m = (minX + maxX) / 2; return collides(obj, [m, clamp(target[1], Math.min(minY, maxY), Math.max(minY, maxY))], yaw, obstacles, margin) ? null : { pos: [m, minY > maxY ? (minY + maxY) / 2 : clamp(target[1], minY, maxY)] }; }
  if (minY > maxY) { const m = (minY + maxY) / 2; return collides(obj, [clamp(target[0], minX, maxX), m], yaw, obstacles, margin) ? null : { pos: [clamp(target[0], minX, maxX), m] }; }
  const tx = clamp(target[0], minX, maxX), ty = clamp(target[1], minY, maxY);
  if (!collides(obj, [tx, ty], yaw, obstacles, margin)) return { pos: [tx, ty] };
  const step = Math.max(0.01, Math.min(hx, hy) / 2);
  let best = null, bestD = Infinity;
  for (let x = minX; x <= maxX + EPS; x += step) {
    for (let y = minY; y <= maxY + EPS; y += step) {
      if (collides(obj, [x, y], yaw, obstacles, margin)) continue;
      const d = Math.hypot(x - target[0], y - target[1]);
      if (d < bestD) { bestD = d; best = [x, y]; }
    }
  }
  return best ? { pos: best } : null;
}

// Free floor spot nearest `preferred`, spiralling outwards.
export function findSpotOnFloor(objects, obj, preferred = [0, 0], yaw = obj.rotation || 0, margin = 0.08) {
  const obstacles = obstaclesFor(objects, obj, { supportId: null });
  if (!collides(obj, preferred, yaw, obstacles, margin)) return preferred;
  const step = 0.05;
  for (let r = step; r < 12; r += step) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / step));
    let best = null, bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p = [preferred[0] + Math.cos(a) * r, preferred[1] + Math.sin(a) * r];
      if (collides(obj, p, yaw, obstacles, margin)) continue;
      // prefer staying on the same side/axis as requested
      const score = Math.abs(Math.sin(a)) * 0.01 + i * 1e-6;
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (best) return best.map(round);
  }
  return preferred;
}

// ---------------------------------------------------------------------------------------
// Relations

export const DEFAULT_GAPS = { next: 0.05, near: 0.3, left: 0.1, right: 0.1, front: 0.1, behind: 0.1 };

export function facingYaw(from, to) {
  const fx = to[0] - from[0], fy = to[1] - from[1];
  if (Math.hypot(fx, fy) < 1e-6) return 0;
  return Math.atan2(fy, fx) + Math.PI / 2; // local -Y (the front) points at the target
}

// Choose which surface of `parent` to use: an explicit "second shelf"/"top shelf", else the
// first shelf where the object fits (books default to an eye-level shelf), else the main top.
export function chooseSurface(parent, obj, surfaceHint) {
  const surfaces = worldSurfaces(parent);
  if (surfaceHint?.top) {
    const t = surfaces.find((x) => x.name === "top") || surfaces[surfaces.length - 1];
    return t;
  }
  if (surfaceHint) {
    const adjs = surfaceHint.adjectives || [];
    const shelves = surfaces.filter((s) => /shelf/.test(s.name));
    if (surfaceHint.ordinal && shelves.length) return shelves[Math.min(shelves.length - 1, surfaceHint.ordinal === -1 ? shelves.length - 1 : surfaceHint.ordinal - 1)];
    if (adjs.includes("top")) return (shelves.length ? shelves[shelves.length - 1] : surfaces[surfaces.length - 1]);
    if (adjs.includes("bottom") || adjs.includes("lowest") || adjs.includes("lower")) return surfaces[0];
    if (adjs.includes("middle")) return (shelves.length ? shelves[Math.floor(shelves.length / 2)] : surfaces[0]);
  }
  const fitting = surfaces.filter((s) => s.cap >= obj.size[2] - EPS);
  if (surfaces.length > 2 && fitting.length) {
    // shelving: pick a middle shelf that fits
    return fitting[Math.min(fitting.length - 1, 2)];
  }
  return fitting[0] || surfaces[0];
}

/**
 * Compute a placement for `obj` relative to landmarks.
 * Returns { position, rotation, support, notes[] } or { error }.
 */
export function placeRelative(objects, obj, relation, landmarks, opts = {}) {
  const notes = [];
  const yaw0 = obj.rotation || 0;
  const L = landmarks[0];
  const type = relation.type;
  const gapOverride = relation.distance;

  if (type === "on" || type === "in" || type === "left_on" || type === "right_on" || type === "center_on" || type === "corner_on" || type === "edge_on") {
    const entry = CAD_CATALOG[L.type];
    if (type === "in" && entry?.container) {
      const wall = L.size[2] * (1 - entry.container) * 0.3;
      const inner = { center: [L.position[0], L.position[1]], halfX: halfExtents(L)[0] * 0.85, halfY: halfExtents(L)[1] * 0.85, index: "inside" };
      const spot = findSpotOnSurface(objects, obj, L, inner, null, yaw0);
      const z = L.position[2] + Math.max(0.004, wall);
      if (obj.size[2] > L.size[2] * 1.2) notes.push(`it sticks out of ${L.name}`);
      return { position: [spot?.pos[0] ?? L.position[0], spot?.pos[1] ?? L.position[1], z], rotation: yaw0, support: { id: L.id, surface: "inside", inside: true }, notes };
    }
    if (entry?.flat === undefined && L.size[2] < 0.02 && type === "in") notes.push("treated 'in' as 'on'");
    const surface = chooseSurface(L, obj, relation.surface);
    if (surface.improvised) notes.push(`${L.name} has no proper surface, so I balanced it on top`);
    if (surface.cap < obj.size[2] - EPS) notes.push(`it is ${(obj.size[2] * 100).toFixed(0)} cm tall but the ${surface.name} of ${L.name} only has ${(surface.cap * 100).toFixed(0)} cm of clearance`);
    let preferred = surface.center;
    const [hx, hy] = halfExtents(obj, yaw0);
    if (type === "left_on") preferred = [surface.center[0] - surface.halfX + hx, surface.center[1]];
    if (type === "right_on") preferred = [surface.center[0] + surface.halfX - hx, surface.center[1]];
    if (type === "corner_on") preferred = [surface.center[0] - surface.halfX + hx, surface.center[1] + surface.halfY - hy];
    if (type === "edge_on") preferred = [surface.center[0], surface.center[1] - surface.halfY + hy];
    if (opts.preferred) preferred = opts.preferred;
    const spot = findSpotOnSurface(objects, obj, L, surface, preferred, yaw0);
    if (!spot) return { error: `there's no free space left on the ${surface.name} of ${L.name}` };
    if (spot.overhang) notes.push(`${obj.name} is bigger than the ${surface.name} of ${L.name}, so it overhangs`);
    // things set down on furniture face the same way as the furniture unless already turned
    return { position: [spot.pos[0], spot.pos[1], surface.z].map(round), rotation: Math.abs(yaw0) < 1e-9 ? (L.rotation || 0) : yaw0, support: { id: L.id, surface: surface.index }, surfaceName: surface.name, notes };
  }

  if (type === "above") {
    const gap = gapOverride ?? (obj.type === "floor_lamp" || obj.type === "desk_lamp" ? 0.6 : 0.3);
    return { position: [L.position[0], L.position[1], round(top(L) + gap)], rotation: yaw0, support: null, notes: [`floating ${(gap * 100).toFixed(0)} cm above the ${L.name.toLowerCase()}`] };
  }

  if (type === "under") {
    const entry = CAD_CATALOG[L.type];
    const level = levelOf(objects, L);
    if (CAD_CATALOG[obj.type]?.flat) {
      // A rug goes under the object and the object then stands on the rug.
      const pos = [L.position[0], L.position[1], level.z];
      return { position: pos, rotation: L.rotation || 0, support: level.support, liftLandmark: true, notes };
    }
    const clearance = (entry?.under || 0) * L.size[2] - 0.05;
    if (clearance < obj.size[2]) {
      notes.push(`there's no room under ${L.name} (${Math.max(0, clearance * 100).toFixed(0)} cm clearance), so I put it beside it`);
      return placeRelative(objects, obj, { type: "next" }, landmarks, opts);
    }
    const pos = [L.position[0], L.position[1]];
    const [lhx, lhy] = halfExtents(L);
    // stay inside the footprint, avoid other things underneath
    const under = objects.filter((o) => o.id !== obj.id && !o.support && o.id !== L.id && rectsOverlap(footprint(o), footprint(L)) && o.size[2] < clearance + 0.05);
    let best = pos;
    if (collides(obj, pos, yaw0, under, 0.02)) {
      let bestD = Infinity;
      for (let x = -lhx; x <= lhx; x += 0.05) for (let y = -lhy; y <= lhy; y += 0.05) {
        const p = [L.position[0] + x, L.position[1] + y];
        if (collides(obj, p, yaw0, under, 0.02)) continue;
        const d = Math.hypot(x, y);
        if (d < bestD) { bestD = d; best = p; }
      }
    }
    return { position: [best[0], best[1], level.z].map(round), rotation: yaw0, support: level.support, notes, ignoreCollision: true };
  }

  if (type === "between" && landmarks.length >= 2) {
    const [A, B] = landmarks;
    const mid = [(A.position[0] + B.position[0]) / 2, (A.position[1] + B.position[1]) / 2];
    const la = levelOf(objects, A), lb = levelOf(objects, B);
    if (la.support && lb.support && la.support.id === lb.support.id) {
      const parent = objects.find((o) => o.id === la.support.id);
      const surface = surfaceByIndex(parent, la.support.surface);
      const spot = findSpotOnSurface(objects, obj, parent, surface, mid, yaw0);
      if (spot) return { position: [spot.pos[0], spot.pos[1], surface.z].map(round), rotation: yaw0, support: la.support, notes };
    }
    const p = findSpotOnFloor(objects, obj, mid, yaw0, 0.02);
    const span = distanceBetween(A, B).edge;
    if (span < Math.min(obj.size[0], obj.size[1])) notes.push(`the gap between them is only ${(span * 100).toFixed(0)} cm`);
    return { position: [p[0], p[1], 0], rotation: yaw0, support: null, notes };
  }

  if (type === "around") {
    return { error: "around needs a group" };
  }

  if (type === "facing") {
    const dist = gapOverride ?? (L.type === "tv" ? 2.4 : 1.2);
    const front = rotate2(0, -1, L.rotation || 0);
    const pref = [L.position[0] + front[0] * (dist + halfExtents(L)[1]), L.position[1] + front[1] * (dist + halfExtents(L)[1])];
    const yaw = facingYaw(pref, L.position);
    const p = findSpotOnFloor(objects, obj, pref, yaw);
    return { position: [p[0], p[1], 0], rotation: yaw, support: null, notes };
  }

  // Side relations: next/near/left/right/front/behind/away — viewer-centric axes.
  const sides = { left: [-1, 0], right: [1, 0], front: [0, -1], behind: [0, 1] };
  const order = type in sides ? [type] : ["right", "left", "front", "behind"];
  const level = levelOf(objects, L);
  const gap = gapOverride ?? DEFAULT_GAPS[type] ?? (type === "away" ? 1 : 0.1);
  const [lhx, lhy] = halfExtents(L);
  const [ohx, ohy] = halfExtents(obj, yaw0);
  const tries = [];
  for (const side of order) {
    const [sx, sy] = sides[side];
    const pref = [L.position[0] + sx * (lhx + ohx + gap), L.position[1] + sy * (lhy + ohy + gap)];
    tries.push({ side, pref });
  }
  for (const { side, pref } of tries) {
    if (level.support) {
      const parent = objects.find((o) => o.id === level.support.id);
      const surface = surfaceByIndex(parent, level.support.surface);
      const spot = findSpotOnSurface(objects, obj, parent, surface, pref, yaw0);
      if (spot && !spot.overhang && Math.hypot(spot.pos[0] - pref[0], spot.pos[1] - pref[1]) < 0.15 + gap) {
        return { position: [spot.pos[0], spot.pos[1], surface.z].map(round), rotation: yaw0, support: level.support, side, notes };
      }
      continue;
    }
    const obstacles = obstaclesFor(objects, obj, { supportId: null });
    if (!collides(obj, pref, yaw0, obstacles, 0.01)) return { position: [pref[0], pref[1], 0].map(round), rotation: yaw0, support: null, side, notes };
  }
  // Nothing free exactly there: nearest free spot to the first preference.
  if (level.support) {
    const parent = objects.find((o) => o.id === level.support.id);
    notes.push(`there was no room on ${parent.name}, so it went on the floor`);
  }
  const p = findSpotOnFloor(objects, obj, [tries[0].pref[0], tries[0].pref[1]], yaw0, 0.01);
  return { position: [p[0], p[1], 0].map(round), rotation: yaw0, support: null, side: tries[0].side, notes };
}

// What a landmark stands on: the floor (z=0) or a surface.
export function levelOf(objects, L) {
  if (L.support) {
    const parent = objects.find((o) => o.id === L.support.id);
    if (parent && CAD_CATALOG[parent.type]?.flat) return { z: 0, support: null, onRug: parent };
    if (parent) return { z: L.position[2], support: { ...L.support } };
  }
  return { z: L.position[2] > 0.001 ? L.position[2] : 0, support: null };
}

// Distribute `objs` around landmark L, all facing its centre. Seats tuck under tables.
export function arrangeAround(objects, objs, L, distance) {
  const [lhx, lhy] = halfExtents(L);
  const sides = [
    { name: "front", len: 2 * lhx, n: 0, normal: [0, -1], axis: [1, 0], half: lhy },
    { name: "behind", len: 2 * lhx, n: 0, normal: [0, 1], axis: [1, 0], half: lhy },
    { name: "left", len: 2 * lhy, n: 0, normal: [-1, 0], axis: [0, 1], half: lhx },
    { name: "right", len: 2 * lhy, n: 0, normal: [1, 0], axis: [0, 1], half: lhx },
  ];
  for (let i = 0; i < objs.length; i++) {
    const side = sides.reduce((best, s) => (s.len / (s.n + 1) > best.len / (best.n + 1) + 1e-9 ? s : best), sides[0]);
    side.n++;
  }
  const entry = CAD_CATALOG[L.type];
  const results = [];
  let k = 0;
  for (const side of sides) {
    for (let j = 0; j < side.n; j++) {
      const obj = objs[k++];
      const seat = CAD_CATALOG[obj.type]?.seat;
      const tuck = seat && entry?.under ? -Math.min(0.12, obj.size[1] * 0.3) : 0.05;
      const gap = distance ?? tuck;
      const along = side.len * ((j + 1) / (side.n + 1) - 0.5);
      const depth = obj.size[1] / 2;
      const pos = [
        L.position[0] + side.axis[0] * along + side.normal[0] * (side.half + depth + gap),
        L.position[1] + side.axis[1] * along + side.normal[1] * (side.half + depth + gap),
        levelOf(objects, L).z,
      ];
      const yaw = facingYaw(pos, L.position);
      results.push({ obj, position: pos.map(round), rotation: yaw, side: side.name });
    }
  }
  return results;
}
