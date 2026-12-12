// Executes parsed frames against the CAD scene. Pure data in, data out — no Three.js here,
// so it runs in Node tests exactly as in the browser.

import { CAD_CATALOG, CONTEXTUAL_TYPES, MATERIAL_COLORS } from "./catalog.js";
import { COLORS } from "../nlp/lexicon.js";
import { resolveNP, rememberMention } from "../nlp/resolve.js";
import { parse } from "../nlp/parser.js";
import { ROOM, spotPlacement, arrange, applyArrangement, planNeed, planScene, answerYesNo } from "./smart.js";
import {
  placeRelative, arrangeAround, transformWithChildren, settle, descendantsOf, childrenOf, findSpotOnFloor,
  halfExtents, facingYaw, worldSurfaces, surfaceByIndex, distanceBetween, top, EPS,
} from "./spatial.js";

export function fmtLen(m) {
  const cm = m * 100;
  if (Math.abs(cm) >= 100) return `${Number((m).toFixed(2))} m`;
  if (Math.abs(cm) < 1 && cm !== 0) return `${Number((m * 1000).toFixed(1))} mm`;
  return `${Number(cm.toFixed(1))} cm`;
}
const fmtSize = (s) => `${Math.round(s[0] * 100)}×${Math.round(s[1] * 100)}×${Math.round(s[2] * 100)} cm`;
const lower = (o) => o.name.toLowerCase();
const article = (word) => (/^[aeiou]/i.test(word) ? "an" : "a");

export function createCadState() {
  return { objects: [], seq: 0, counters: {} };
}

function nextName(state, label) {
  state.counters = state.counters || {};
  state.counters[label] = (state.counters[label] || 0) + 1;
  return `${label} ${state.counters[label]}`;
}

function concreteType(np, landmark) {
  const t = np.noun?.type;
  if (!t || t === "*") return null;
  if (CONTEXTUAL_TYPES[t]) return CONTEXTUAL_TYPES[t].resolve(landmark && landmark.type !== "rug" ? landmark : null);
  return CAD_CATALOG[t] ? t : null;
}

function largestAxis(size) {
  return size[2] > size[0] && size[2] > size[1] ? 2 : 0;
}

export function makeObject(state, type, np = {}, attrs = {}) {
  const entry = CAD_CATALOG[type];
  let size = [...entry.size];
  const scale = np.sizeWord || attrs.sizeWord || 1;
  if (scale !== 1) size = size.map((v) => v * scale);
  const dims = { ...(np.dims || {}), ...(attrs.dims || {}) };
  if (dims.auto != null) { dims[largestAxis(entry.size)] = dims.auto; delete dims.auto; }
  for (const [axis, v] of Object.entries(dims)) {
    const a = Number(axis);
    if (a === 0 || a === 1 || a === 2) {
      const ratio = v / size[a];
      size[a] = v;
      // Keep proportions for primitives given one dimension ("a 50 cm cube")
      if (entry.primitive && Object.keys(dims).length === 1) size = size.map((x, i) => (i === a ? v : x * ratio));
    }
  }
  const colorName = np.colors?.[np.colors.length - 1] || attrs.color || null;
  const material = np.material || attrs.material || entry.material;
  let color = entry.color;
  if (np.material || attrs.material) color = MATERIAL_COLORS[material] || color;
  if (colorName) color = COLORS[colorName] || color;
  state.seq += 1;
  return {
    id: `c${state.seq}`, seq: state.seq, domain: "cad", type, label: entry.label,
    name: np.name || nextName(state, entry.label),
    size: size.map((v) => Math.round(v * 1e5) / 1e5), position: [0, 0, 0], rotation: 0,
    color, colorName, material, support: null, born: Date.now(),
  };
}

// ---------------------------------------------------------------------------------------

export function runCadFrame(state, frame, ctx) {
  const out = { messages: [], focus: [], created: [], changed: [], camera: null };
  const say = (text, kind = "ok") => out.messages.push({ kind, text });
  const objects = state.objects;
  const resolveCtx = (exclude) => ({
    discourse: ctx.discourse, selectedId: ctx.selectedId, exclude, sloppyGroup: frame.inherited || ctx.sloppyGroup,
    resolveFilter: (cands, filter, strict) => filterByRelation(state.objects, cands, filter, ctx, exclude, strict),
  });
  const resolveList = (nps, exclude = new Set()) => {
    const found = [];
    const missing = [];
    for (const np of nps) {
      const r = resolveNP(np, objects, resolveCtx(exclude));
      if (r.objects.length) found.push(...r.objects); else missing.push(np);
    }
    return { found: [...new Set(found)], missing };
  };

  switch (frame.intent) {
    case "create": return doCreate(state, frame, ctx, out, say, resolveList);
    case "move": return doMove(state, frame, ctx, out, say, resolveList);
    case "modify": return doModify(state, frame, ctx, out, say, resolveList);
    case "rename": return doModify(state, frame, ctx, out, say, resolveList);
    case "rotate": return doRotate(state, frame, ctx, out, say, resolveList);
    case "face": return doFace(state, frame, ctx, out, say, resolveList);
    case "delete": return doDelete(state, frame, ctx, out, say, resolveList);
    case "duplicate": return doDuplicate(state, frame, ctx, out, say, resolveList);
    case "query": return doQuery(state, frame, ctx, out, say, resolveList);
    case "arrange": return doArrange(state, frame, ctx, out, say, resolveList);
    case "swap": return doSwap(state, frame, ctx, out, say, resolveList);
    case "scene": return doScene(state, frame, ctx, out, say);
    case "select": {
      const { found } = resolveList(frame.targets);
      if (found.length) { out.select = found[0].id; out.focus = found.map((o) => o.id); rememberMention(ctx.discourse, found); say(`Selected ${found.map(lower).join(", ")}.`); }
      else say("I couldn't find that object.", "warn");
      return out;
    }
    case "view": {
      const { found } = resolveList(frame.targets);
      out.camera = { view: frame.view || "fit", ids: found.map((o) => o.id) };
      say(found.length ? `Focusing on ${found.map(lower).join(", ")}.` : `Camera: ${frame.view || "fit"} view.`, "info");
      return out;
    }
    default:
      say(`I understood "${frame.raw}" but it doesn't apply to the 3D room.`, "warn");
      return out;
  }
}

function filterByRelation(objects, candidates, filter, ctx, exclude, strict = false) {
  const landmarks = [];
  for (const np of filter.landmarks || []) landmarks.push(...resolveNP(np, objects, { discourse: ctx.discourse, selectedId: ctx.selectedId, exclude }).objects);
  if (!landmarks.length) return candidates;
  const ids = new Set(landmarks.map((l) => l.id));
  if (filter.type === "on" || filter.type === "in") {
    const under = new Set([...ids].flatMap((id) => descendantsOf(objects, id).map((d) => d.id)));
    const on = candidates.filter((c) => c.support && (ids.has(c.support.id) || (strict && under.has(c.id))));
    return on.length || strict ? on : candidates;
  }
  if (filter.type === "under") return candidates.filter((c) => landmarks.some((l) => c.position[2] < l.position[2] + 0.01 && distanceBetween(c, l).edge < 0.01)) || candidates;
  // next to / near: nearest first
  return [...candidates].sort((a, b) => distanceBetween(a, landmarks[0]).edge - distanceBetween(b, landmarks[0]).edge).slice(0, 1);
}

function resolveLandmarks(state, rel, ctx, exclude, out, say, resolveList, autoCreate = true) {
  const landmarks = [];
  for (const np of rel.landmarks) {
    const r = resolveNP(np, state.objects, { discourse: ctx.discourse, selectedId: ctx.selectedId, exclude, sloppyGroup: false });
    if (r.objects.length) { landmarks.push(...(np.plural || np.det === "all" ? r.objects : [r.objects[0]])); continue; }
    // Landmark doesn't exist yet ("put a book on the table" in an empty room): create it.
    const type = concreteType(np, null);
    if (autoCreate && type && !np.pronoun) {
      const obj = makeObject(state, type, np);
      const p = findSpotOnFloor(state.objects, obj, [0, 0]);
      obj.position = [p[0], p[1], 0];
      state.objects.push(obj);
      out.created.push(obj.id);
      landmarks.push(obj);
      say(`There was no ${CAD_CATALOG[type].label.toLowerCase()} yet, so I added ${obj.name}.`, "info");
    }
  }
  return landmarks;
}

function placementMessage(obj, rel, landmarks, result, objects) {
  if (!rel) return null;
  const L = landmarks[0];
  if (result.support && !result.support.inside) {
    const parent = objects.find((o) => o.id === result.support.id);
    const s = surfaceByIndex(parent, result.support.surface);
    const where = s.name && s.name !== "top" ? `the ${s.name} of ${parent.name}` : parent.name;
    if (rel.type === "on" || rel.type.endsWith("_on")) return `${obj.name} is resting on ${where} at ${fmtLen(s.z)} — contact gap 0.0 cm.`;
    const d = distanceBetween(obj, L).edge;
    return `${obj.name} is ${sideWord(result.side || rel.type)} ${L.name} on ${where}, ${fmtLen(d)} apart.`;
  }
  if (result.support?.inside) return `${obj.name} is inside ${L.name}.`;
  if (rel.type === "under") return `${obj.name} is under ${L.name}.`;
  if (rel.type === "above") return `${obj.name} hangs ${fmtLen(obj.position[2] - top(L))} above ${L.name}.`;
  if (rel.type === "between") return `${obj.name} is between ${landmarks.map((l) => l.name).join(" and ")}.`;
  if (rel.type === "facing") return `${obj.name} faces ${L.name} from ${fmtLen(distanceBetween(obj, L).edge)} away.`;
  if (L) return `${obj.name} is ${sideWord(result.side || rel.type)} ${L.name}, ${fmtLen(distanceBetween(obj, L).edge)} gap.`;
  return null;
}

function sideWord(side) {
  return { left: "left of", right: "right of", front: "in front of", behind: "behind", next: "next to", near: "near", away: "away from" }[side] || "next to";
}

function applyPlacement(state, obj, result) {
  obj.support = null;
  transformWithChildren(state.objects, obj, result.position, result.rotation ?? obj.rotation);
  obj.support = result.support ? { ...result.support } : null;
}

// ---------------------------------------------------------------------------------------

// Run plain-English sub-commands through the same engine (used by needs, scenes, companions).
function runText(state, text, ctx, out) {
  const parsed = parse(text);
  for (const f of parsed.frames) {
    const r = runCadFrame(state, f, { ...ctx, sloppyGroup: false });
    out.messages.push(...r.messages);
    out.created.push(...(r.created || []));
    if (r.focus?.length) out.focus = [...new Set([...(out.focus || []), ...r.focus])];
    if (r.select) out.select = r.select;
  }
}

function runPlan(state, plan, ctx, out, say, frame) {
  if (!plan) { say("I'm not sure what would fit there yet.", "warn"); return out; }
  if (plan.scene) return doScene(state, { ...frame, scene: plan.scene }, ctx, out, say);
  say(`Thinking: ${plan.why} → “${plan.commands.join("”, then “")}”.`, "info");
  for (const c of plan.commands) runText(state, c, ctx, out);
  return out;
}

function doScene(state, frame, ctx, out, say) {
  const plan = planScene(state, frame.scene, { count: frame.forCount });
  if (!plan) { say("I don't know that kind of setup yet.", "warn"); return out; }
  if (!plan.commands.length) { say(`${plan.title}: everything's already here.`, "info"); return out; }
  say(`${plan.title} — ${plan.commands.length} steps:`, "info");
  for (const c of plan.commands) runText(state, c, ctx, out);
  return out;
}

function companionCommand(main, c) {
  const entry = CAD_CATALOG[main.type];
  const type = c.np.noun?.type;
  const seat = CAD_CATALOG[type]?.seat;
  let rel = c.rel;
  if (!rel) rel = seat && entry?.under ? "around" : entry?.surfaces?.length && !seat ? "on" : "next";
  const text = c.np.text || `a ${type}`;
  if (rel === "around") return `add ${text} around ${main.name}`;
  if (rel === "on" || rel === "in") return `put ${text} ${rel} ${main.name}`;
  if (rel === "under") return `put ${text} under ${main.name}`;
  return `add ${text} next to ${main.name}`;
}

function doCreate(state, frame, ctx, out, say, resolveList) {
  if (!frame.targets.length && frame.need) return runPlan(state, planNeed(state, frame.need), ctx, out, say, frame);
  if (!frame.targets.length) { say("What should I add? Try “add a table” or “put a lamp on the desk”.", "warn"); return out; }
  const createdThisClause = new Set();
  const rel = frame.relation;
  const isStack = frame.verbText === "stack" || /stack|pile/.test(frame.raw);
  const allNew = [];
  for (const np of frame.targets) {
    // Pronoun/definite targets in a create verb ("add it to the table") are moves.
    if (!np.repeat && (np.pronoun || (np.det === "def" && !np.count))) {
      const r = resolveList([np]);
      if (r.found.length) { doMove(state, { ...frame, intent: "move", targets: [np] }, ctx, out, say, resolveList); continue; }
    }
    // "another", "one more", "2 more": same kind as last time, laid out the same way
    if (np.repeat) {
      // With no noun, "another" means the group the person is looking at — a recent arrangement
      // (chairs around a table) beats a one-off item added since.
      const d = ctx.discourse;
      const group = d.groupCreate && (d.createSeq || 0) - d.groupCreate.seq <= 6 && state.objects.some((o) => d.groupCreate.ids.includes(o.id)) ? d.groupCreate : null;
      const useGroup = !np.noun && group && d.lastCreate?.type !== group.type;
      const last = useGroup ? group : d.lastCreate;
      if (useGroup) say(`(Meant another ${CAD_CATALOG[d.lastCreate.type]?.label.toLowerCase()}? Say “add another ${CAD_CATALOG[d.lastCreate.type]?.label.toLowerCase()}”.)`, "info");
      const wantType = np.noun && np.noun.type !== "*" ? concreteType(np, null) : last?.type;
      if (!wantType) { say("Another what? Try “add another chair”.", "warn"); continue; }
      const n = Math.max(1, Math.min(20, Math.round(np.count ?? 1)));
      const made = [];
      for (let i = 0; i < n; i++) made.push(makeObject(state, wantType, np.noun ? np : {}, frame.attrs));
      const L = last?.rel?.landmarkIds?.length ? state.objects.find((o) => o.id === last.rel.landmarkIds[0]) : null;
      if (!rel && last && last.type === wantType && last.rel?.type === "around" && L) {
        const group = state.objects.filter((o) => last.ids.includes(o.id));
        const placed = arrangeAround(state.objects, [...group, ...made], L, last.rel.distance);
        for (const pl of placed) {
          if (made.includes(pl.obj)) { pl.obj.position = pl.position; pl.obj.rotation = pl.rotation; state.objects.push(pl.obj); }
          else { transformWithChildren(state.objects, pl.obj, pl.position, pl.rotation); }
        }
        ctx.discourse.lastCreate = { ...last, ids: [...group, ...made].map((o) => o.id) };
        ctx.discourse.createSeq = (ctx.discourse.createSeq || 0) + 1;
        ctx.discourse.groupCreate = { ...ctx.discourse.lastCreate, seq: ctx.discourse.createSeq };
        say(`Added ${made.map((o) => o.name).join(", ")} — now ${group.length + made.length} ${CAD_CATALOG[wantType].label.toLowerCase()}s around ${L.name}, re-spaced evenly.`);
      } else {
        const lastObj = [...state.objects].reverse().find((o) => o.type === wantType);
        const relUse = !rel && last?.type === wantType && last.rel && L ? { type: last.rel.type, landmarks: [] } : { type: "next", landmarks: [] };
        let prevObj = lastObj;
        for (const obj of made) {
          const target = relUse.type === "next" ? (prevObj ? [prevObj] : null) : [L];
          if (!target) { const pp = findSpotOnFloor(state.objects, obj, [0, 0]); obj.position = [pp[0], pp[1], 0]; state.objects.push(obj); prevObj = obj; continue; }
          const r = placeRelative(state.objects, obj, relUse, target);
          obj.position = r.position || obj.position; obj.rotation = r.rotation ?? obj.rotation; obj.support = r.support || null;
          state.objects.push(obj);
          prevObj = obj;
        }
        say(`Added ${made.map((o) => o.name).join(", ")} ${relUse.type === "next" ? `next to ${lastObj ? lastObj.name : "the others"}` : `(${relUse.type.replace("_on", "")} ${L.name}, like before)`}.`);
        ctx.discourse.lastCreate = { type: wantType, ids: made.map((o) => o.id), rel: last?.rel || null };
      }
      for (const o of made) { createdThisClause.add(o.id); out.created.push(o.id); }
      allNew.push(...made);
      continue;
    }
    let landmarks = [];
    if (rel) landmarks = resolveLandmarks(state, rel, ctx, createdThisClause, out, say, resolveList);
    const type = concreteType(np, landmarks[0]);
    if (!type) { say(`I don't have a model for “${np.text || "that"}” yet.`, "warn"); continue; }
    let count = np.count ?? (np.plural ? (rel?.type === "around" ? 4 : 2) : 1);
    count = Math.max(1, Math.min(40, Math.round(count)));
    const made = [];
    for (let i = 0; i < count; i++) made.push(makeObject(state, type, np, frame.attrs));

    if (rel && rel.type === "around" && landmarks.length) {
      const placed = arrangeAround(state.objects, made, landmarks[0], rel.distance);
      for (const p of placed) { p.obj.position = p.position; p.obj.rotation = p.rotation; p.obj.support = null; state.objects.push(p.obj); }
      say(`Arranged ${count} ${CAD_CATALOG[type].label.toLowerCase()}${count > 1 ? "s" : ""} around ${landmarks[0].name}, all facing it.`);
    } else if (rel && landmarks.length) {
      let prev = null;
      for (const obj of made) {
        const target = isStack && prev ? [prev] : landmarks;
        const r = placeRelative(state.objects, obj, isStack && prev ? { type: "on" } : rel, target);
        if (r.error) { say(`Couldn't place ${obj.name}: ${r.error}.`, "warn"); obj.position = findSpotOnFloor(state.objects, obj, [0, 0]).concat(0); state.objects.push(obj); continue; }
        obj.position = r.position; obj.rotation = r.rotation ?? obj.rotation; obj.support = r.support;
        state.objects.push(obj);
        if (r.liftLandmark) liftOnto(state, landmarks[0], obj);
        const msg = placementMessage(obj, isStack && prev ? { type: "on" } : rel, target, r, state.objects);
        if (msg) say(msg);
        for (const n of r.notes || []) say(`Note: ${n}.`, "info");
        prev = obj;
      }
    } else if (frame.spot) {
      for (const obj of made) {
        const sp = spotPlacement(state, obj, frame.spot);
        obj.position = sp.position; obj.rotation = sp.rotation;
        state.objects.push(obj);
      }
      say(`Added ${made.map((o) => o.name).join(", ")} ${spotWords(frame.spot)}.`);
    } else {
      // Free placement on the floor, near the last thing added.
      const anchor = [...state.objects].reverse().find((o) => !o.support);
      for (const obj of made) {
        let pref = [0, 0];
        if (anchor && state.objects.length) {
          const [ahx] = halfExtents(anchor);
          const [ohx] = halfExtents(obj);
          pref = [anchor.position[0] + ahx + ohx + 0.4, anchor.position[1]];
        }
        const p = findSpotOnFloor(state.objects, obj, state.objects.length ? pref : [0, 0]);
        obj.position = [p[0], p[1], 0];
        state.objects.push(obj);
      }
      say(`Added ${count > 1 ? count + " " : article(CAD_CATALOG[type].label) + " "}${CAD_CATALOG[type].label.toLowerCase()}${count > 1 ? "s" : ""} (${fmtSize(made[0].size)})${made[0].colorName ? " in " + made[0].colorName : ""}.`);
    }
    // "add a chair in front of the desk facing it"
    if (frame.facing) {
      const pron = frame.facing.landmarks.length === 1 && frame.facing.landmarks[0].pronoun && !frame.facing.landmarks[0].noun;
      const f = pron && landmarks.length ? [landmarks[0]] : resolveLandmarks(state, frame.facing, ctx, new Set(made.map((o) => o.id)), out, say, resolveList, false);
      if (f.length) { for (const obj of made) obj.rotation = facingYaw(obj.position, f[0].position); say(`${made.map((o) => o.name).join(", ")} now face${made.length === 1 ? "s" : ""} ${f[0].name}.`); }
    }
    for (const o of made) { createdThisClause.add(o.id); out.created.push(o.id); }
    allNew.push(...made);
    ctx.discourse.lastCreate = { type, ids: made.map((o) => o.id), rel: rel && landmarks.length ? { type: rel.type, landmarkIds: landmarks.map((l) => l.id), distance: rel.distance } : null };
    ctx.discourse.createSeq = (ctx.discourse.createSeq || 0) + 1;
    if (rel?.type === "around" && landmarks.length) ctx.discourse.groupCreate = { ...ctx.discourse.lastCreate, seq: ctx.discourse.createSeq };
    // "a table for 6" / "a desk with a laptop on it"
    if (frame.forCount && ["table", "coffee_table", "desk"].includes(type)) runText(state, `add ${frame.forCount} chairs around ${made[0].name}`, ctx, out);
    for (const c of frame.companions || []) if (c.np.noun && c.np.noun.domain !== "ecad") runText(state, companionCommand(made[0], c), ctx, out);
  }
  settle(state.objects);
  if (allNew.length) { rememberMention(ctx.discourse, allNew); out.focus = allNew.map((o) => o.id); out.select = allNew[allNew.length - 1].id; }
  return out;
}

// A rug slid under an object: the object now stands on the rug.
function liftOnto(state, L, rug) {
  const surface = worldSurfaces(rug)[0];
  transformWithChildren(state.objects, L, [L.position[0], L.position[1], surface.z], L.rotation || 0);
  L.support = { id: rug.id, surface: surface.index };
}

function decideDestination(obj, L) {
  const entry = CAD_CATALOG[L.type];
  const surfaces = entry?.surfaces || [];
  if (!surfaces.length) return "next";
  if (CAD_CATALOG[obj.type]?.seat || obj.size[2] > 0.7) return "next";
  const s = worldSurfaces(L)[0];
  const [hx, hy] = halfExtents(obj);
  return hx * hy <= s.halfX * s.halfY * 0.7 ? "on" : "next";
}

// Gravity: let an object fall onto the highest surface below it (a rug, the floor...).
export function dropToBelow(objects, obj) {
  const skip = new Set([obj.id, ...descendantsOf(objects, obj.id).map((d) => d.id)]);
  let best = null;
  for (const o of objects) {
    if (skip.has(o.id)) continue;
    for (const s of worldSurfaces(o)) {
      if (s.z > obj.position[2] + EPS) continue;
      if (Math.abs(obj.position[0] - s.center[0]) > s.halfX || Math.abs(obj.position[1] - s.center[1]) > s.halfY) continue;
      if (!best || s.z > best.s.z) best = { o, s };
    }
  }
  transformWithChildren(objects, obj, [obj.position[0], obj.position[1], best ? best.s.z : 0], obj.rotation);
  obj.support = best ? { id: best.o.id, surface: best.s.index } : null;
}

function spotWords(spot) {
  if (spot === "center") return "in the middle of the room";
  if (spot.startsWith("wall")) return `against the ${spot.split("-")[1] || "back"} wall`;
  return `in the ${spot === "corner" ? "" : spot.replace("corner-", "").replace("-", " ") + " "}corner`;
}

function doMove(state, frame, ctx, out, say, resolveList) {
  const probe = resolveList(frame.targets);
  if (!probe.found.length && probe.missing.length && probe.missing.every((np) => concreteType(np, null) && !np.pronoun)) {
    // "put the vase on the shelf" when there is no vase yet: create it there.
    return doCreate(state, { ...frame, intent: "create", relation: frame.relation || (frame.destination ? { type: "on", landmarks: frame.destination.landmarks } : null), targets: probe.missing.map((np) => ({ ...np, det: "indef" })) }, ctx, out, say, resolveList);
  }
  const { missing } = probe;
  // moving a group: only move the roots, what rests on them comes along
  const found = probe.found.filter((o) => { let cur = o; for (let i = 0; i < 20 && cur.support; i++) { if (probe.found.some((f) => f.id === cur.support.id)) return false; cur = state.objects.find((x) => x.id === cur.support.id) || {}; } return true; });
  if (frame.spot && found.length) {
    for (const obj of found) {
      obj.support = null;
      const sp = spotPlacement(state, obj, frame.spot);
      transformWithChildren(state.objects, obj, sp.position, sp.rotation);
    }
    settle(state.objects);
    say(`Moved ${found.map((o) => o.name).join(", ")} ${spotWords(frame.spot)}.`);
    rememberMention(ctx.discourse, found);
    out.focus = found.map((o) => o.id);
    return out;
  }
  if (!found.length) { say(missing.length ? `I couldn't find ${missing.map((m) => m.text || "that").join(", ")}.` : "Move what?", "warn"); return out; }
  const exclude = new Set(found.flatMap((o) => [o.id, ...descendantsOf(state.objects, o.id).map((d) => d.id)]));
  let rel = frame.relation;
  if (!rel && frame.destination) {
    const ls = resolveLandmarks(state, frame.destination, ctx, exclude, out, say, resolveList);
    if (ls.length) rel = { type: decideDestination(found[0], ls[0]), landmarks: frame.destination.landmarks, resolved: ls };
  }
  // "move the chair closer to the table" / "further from the tv"
  if ((frame.destination || frame.source) && (frame.direction || /toward/.test(frame.raw)) && /closer|nearer|toward|further|farther|away/.test(frame.raw)) {
    const ls = resolveLandmarks(state, frame.destination || frame.source, ctx, exclude, out, say, resolveList, false);
    if (ls.length) {
      const L = ls[0];
      const closer = /closer|nearer|toward/.test(frame.raw);
      for (const obj of found) {
        const d = distanceBetween(obj, L).edge;
        const vx = L.position[0] - obj.position[0], vy = L.position[1] - obj.position[1];
        const len = Math.hypot(vx, vy) || 1;
        const step = frame.amount ?? (closer ? Math.max(0, d - Math.max(0.05, Math.min(0.3, d / 2))) : 0.5);
        const sign = closer ? 1 : -1;
        transformWithChildren(state.objects, obj, [obj.position[0] + (vx / len) * step * sign, obj.position[1] + (vy / len) * step * sign, obj.position[2]], obj.rotation);
        say(`Moved ${obj.name} ${fmtLen(step)} ${closer ? "closer to" : "away from"} ${L.name} (now ${fmtLen(distanceBetween(obj, L).edge)} apart).`);
      }
      settle(state.objects);
      rememberMention(ctx.discourse, found);
      out.focus = found.map((o) => o.id);
      return out;
    }
  }
  if (rel) {
    const landmarks = rel.resolved || resolveLandmarks(state, rel, ctx, exclude, out, say, resolveList);
    if (!landmarks.length) { say("I couldn't find the reference object.", "warn"); return out; }
    if (rel.type === "around") {
      const placed = arrangeAround(state.objects, found, landmarks[0], rel.distance);
      for (const p of placed) applyPlacement(state, p.obj, { position: p.position, rotation: p.rotation, support: null });
      say(`Arranged ${found.map(lower).join(", ")} around ${landmarks[0].name}.`);
    } else {
      for (const obj of found) {
        obj.support = null;
        const r = placeRelative(state.objects, obj, rel, landmarks);
        if (r.error) { say(`Couldn't move ${obj.name}: ${r.error}.`, "warn"); continue; }
        applyPlacement(state, obj, r);
        if (r.liftLandmark) liftOnto(state, landmarks[0], obj);
        const msg = placementMessage(obj, rel, landmarks, r, state.objects);
        if (msg) say(msg);
        for (const n of r.notes || []) say(`Note: ${n}.`, "info");
      }
    }
  } else if (frame.direction || frame.amount) {
    const dir = frame.direction || [1, 0, 0];
    const amt = frame.amount ?? (frame.amountWord === "small" ? (dir[2] ? 0.05 : 0.1) : frame.amountWord === "large" ? 1 : dir[2] ? 0.1 : 0.3);
    for (const obj of found) {
      const np = [obj.position[0] + dir[0] * amt, obj.position[1] + dir[1] * amt, obj.position[2] + dir[2] * amt];
      if (np[2] < 0) np[2] = 0;
      const wasOn = obj.support ? state.objects.find((o) => o.id === obj.support.id) : null;
      transformWithChildren(state.objects, obj, np, obj.rotation);
      if (dir[2] !== 0) {
        obj.support = null;
        say(`${obj.name} is now ${fmtLen(obj.position[2])} above the floor${dir[2] > 0 ? " (floating)" : ""}.`);
      } else if (wasOn) {
        const s = surfaceByIndex(wasOn, obj.support.surface);
        const inside = Math.abs(obj.position[0] - s.center[0]) <= s.halfX + EPS && Math.abs(obj.position[1] - s.center[1]) <= s.halfY + EPS;
        if (!inside) {
          obj.support = null;
          dropToBelow(state.objects, obj);
          const landed = obj.support ? state.objects.find((o) => o.id === obj.support.id) : null;
          say(`${obj.name} slid off ${wasOn.name} and ${landed ? `landed on ${landed.name}` : "dropped to the floor"}.`, "info");
        } else say(`Moved ${obj.name} ${fmtLen(amt)} ${dirWord(dir)} on ${wasOn.name}.`);
      } else say(`Moved ${obj.name} ${fmtLen(amt)} ${dirWord(dir)}.`);
    }
  } else if (frame.source) {
    // "take the book off the table"
    for (const obj of found) {
      obj.support = null;
      const p = findSpotOnFloor(state.objects, obj, [obj.position[0] + 0.5, obj.position[1]]);
      transformWithChildren(state.objects, obj, [p[0], p[1], 0], obj.rotation);
      say(`Took ${obj.name} off and put it on the floor.`);
    }
  } else {
    say(`Where should ${found.map(lower).join(", ")} go? Try “move it next to the sofa” or “move it 30 cm left”.`, "warn");
    return out;
  }
  settle(state.objects);
  rememberMention(ctx.discourse, found);
  out.focus = found.map((o) => o.id);
  out.changed = found.map((o) => o.id);
  return out;
}

function dirWord(d) {
  if (d[0] < 0) return "to the left"; if (d[0] > 0) return "to the right";
  if (d[1] < 0) return "forward"; if (d[1] > 0) return "back";
  if (d[2] > 0) return "up"; return "down";
}

function doModify(state, frame, ctx, out, say, resolveList) {
  const targets = frame.targets.length ? frame.targets : [{ pronoun: "single", colors: [], dims: {} }];
  const { found } = resolveList(targets);
  if (!found.length) { say("I couldn't find what to change.", "warn"); return out; }
  const a = frame.attrs;
  const changes = [];
  for (const obj of found) {
    if (a.color) { obj.color = COLORS[a.color] || obj.color; obj.colorName = a.color; }
    if (a.material) { obj.material = a.material; if (!a.color) obj.color = MATERIAL_COLORS[a.material] || obj.color; }
    if (a.dims) {
      for (const [axis, v] of Object.entries(a.dims)) {
        const ax = axis === "auto" ? largestAxis(CAD_CATALOG[obj.type].size) : Number(axis);
        obj.size[ax] = v;
      }
    }
    const scale = a.scale ?? (a.sizeWord && a.sizeWord !== 1 ? a.sizeWord : null);
    if (scale) {
      if (a.scaleAxis != null) obj.size[a.scaleAxis] *= scale;
      else obj.size = obj.size.map((v) => v * scale);
    }
    obj.size = obj.size.map((v) => Math.round(v * 1e5) / 1e5);
    if (frame.rename) obj.name = titleCase(frame.rename);
  }
  if (a.color) changes.push(`colour → ${a.color}`);
  if (a.material) changes.push(`material → ${a.material}`);
  if (a.dims || a.scale || a.sizeWord) changes.push(`size → ${fmtSize(found[0].size)}`);
  if (frame.rename) changes.push(`name → ${titleCase(frame.rename)}`);
  settle(state.objects);
  const carried = found.flatMap((o) => childrenOf(state.objects, o.id));
  if (!changes.length) { say("What should I change? Try a colour, material or size.", "warn"); return out; }
  say(`Updated ${found.map((o) => o.name).join(", ")}: ${changes.join(", ")}.${carried.length && (a.dims || a.scale) ? ` ${carried.map((c) => c.name).join(", ")} stayed resting on top.` : ""}`);
  rememberMention(ctx.discourse, found);
  out.focus = found.map((o) => o.id);
  out.changed = found.map((o) => o.id);
  return out;
}

function titleCase(s) { return s.replace(/\b\w/g, (c) => c.toUpperCase()); }

function doRotate(state, frame, ctx, out, say, resolveList) {
  const { found } = resolveList(frame.targets.length ? frame.targets : [{ pronoun: "single" }]);
  if (!found.length) { say(frame.targets[0]?.noun ? `There's no ${frame.targets[0].text.replace(/^the /, "")} to rotate yet.` : "Rotate what?", "warn"); return out; }
  let deg = frame.angle ?? (/around/.test(frame.raw) ? 180 : 90);
  if (frame.spin === -1) deg = -Math.abs(deg);
  if (frame.direction && frame.direction[0] > 0 && frame.angle == null) deg = -90;
  for (const obj of found) transformWithChildren(state.objects, obj, obj.position, (obj.rotation || 0) + (deg * Math.PI) / 180);
  settle(state.objects);
  say(`Rotated ${found.map((o) => o.name).join(", ")} by ${Math.abs(deg)}° ${deg < 0 ? "clockwise" : "counter-clockwise"}.`);
  rememberMention(ctx.discourse, found);
  out.focus = found.map((o) => o.id);
  return out;
}

function doFace(state, frame, ctx, out, say, resolveList) {
  const { found } = resolveList(frame.targets.length ? frame.targets : [{ pronoun: "single" }]);
  if (!found.length || !frame.relation) { say("Turn what to face what?", "warn"); return out; }
  const exclude = new Set(found.map((o) => o.id));
  const landmarks = resolveLandmarks(state, frame.relation, ctx, exclude, out, say, resolveList, false);
  if (!landmarks.length) { say("I couldn't find what it should face.", "warn"); return out; }
  for (const obj of found) transformWithChildren(state.objects, obj, obj.position, facingYaw(obj.position, landmarks[0].position));
  settle(state.objects);
  say(`${found.map((o) => o.name).join(", ")} now face${found.length === 1 ? "s" : ""} ${landmarks[0].name}.`);
  rememberMention(ctx.discourse, found);
  out.focus = found.map((o) => o.id);
  return out;
}

function doDelete(state, frame, ctx, out, say, resolveList) {
  const nps = frame.targets.length ? frame.targets : [{ pronoun: "single" }];
  let { found } = resolveList(nps);
  // "remove everything on the table": filter applied to the "all" pronoun
  if (!found.length) { say("I couldn't find that to delete.", "warn"); return out; }
  const ids = new Set(found.map((o) => o.id));
  const fell = [];
  for (const obj of found) {
    for (const child of childrenOf(state.objects, obj.id)) {
      if (ids.has(child.id)) continue;
      child.support = null;
      dropToBelow(state.objects.filter((o) => !ids.has(o.id)), child);
      fell.push(child);
    }
  }
  state.objects = state.objects.filter((o) => !ids.has(o.id));
  say(`Deleted ${found.map((o) => o.name).join(", ")}.${fell.length ? ` ${fell.map((o) => o.name).join(", ")} dropped to the floor.` : ""}`);
  ctx.discourse.lastMentioned = ctx.discourse.lastMentioned.filter((id) => !ids.has(id));
  out.removed = [...ids];
  return out;
}

function doDuplicate(state, frame, ctx, out, say, resolveList) {
  const { found } = resolveList(frame.targets.length ? frame.targets : [{ pronoun: "single" }]);
  if (!found.length) { say("Duplicate what?", "warn"); return out; }
  const copies = [];
  const times = frame.targets[0]?.count && frame.targets[0].count > 1 && found.length === 1 ? frame.targets[0].count : 1;
  for (const obj of found) {
    for (let i = 0; i < times; i++) {
      state.seq += 1;
      const copy = { ...structuredClone(obj), id: `c${state.seq}`, seq: state.seq, name: nextName(state, obj.label), support: null };
      const r = placeRelative(state.objects, copy, { type: frame.relation?.type || "next" }, [copies[copies.length - 1] || obj]);
      copy.position = r.position; copy.support = r.support;
      state.objects.push(copy);
      copies.push(copy);
    }
  }
  settle(state.objects);
  say(`Duplicated: ${copies.map((c) => c.name).join(", ")}.`);
  rememberMention(ctx.discourse, copies);
  out.created = copies.map((c) => c.id);
  out.focus = out.created;
  return out;
}

const ARRANGE_WORDS = { row: "in a row", circle: "in a circle", grid: "in a grid", spread: "further apart", gather: "closer together", stack: "into a stack" };

function doArrange(state, frame, ctx, out, say, resolveList) {
  const nps = frame.targets.length ? frame.targets : [{ pronoun: "group", colors: [], dims: {}, text: "them" }];
  let group = [];
  for (const np of nps) {
    const r = resolveList([np]);
    let got = r.found;
    const want = np.count ?? (np.noun && !np.pronoun && np.det !== "def" && !r.found.length ? (np.plural ? 3 : 1) : 0);
    if (np.noun && !np.pronoun && want > got.length) {
      const sub = { messages: [], created: [], focus: [] };
      doCreate(state, { ...frame, intent: "create", arrange: null, relation: null, spot: null, targets: [{ ...np, count: want - got.length, det: "indef", repeat: false }] }, ctx, sub, () => {}, resolveList);
      got = [...got, ...sub.created.map((id) => state.objects.find((o) => o.id === id)).filter(Boolean)];
    }
    group.push(...got);
  }
  group = [...new Set(group)];
  if (group.length < 2) { say(group.length ? "I need at least two things to arrange." : "Arrange what? Try “put the chairs in a row”.", "warn"); return out; }
  const placed = arrange(state, group, frame.arrange);
  applyArrangement(state, placed);
  settle(state.objects);
  say(`Arranged ${group.map((o) => o.name).join(", ")} ${ARRANGE_WORDS[frame.arrange] || ""}.`);
  rememberMention(ctx.discourse, group);
  out.focus = group.map((o) => o.id);
  return out;
}

function doSwap(state, frame, ctx, out, say, resolveList) {
  let found = [];
  for (const np of frame.targets) found.push(...resolveList([np]).found.slice(0, 1));
  if (found.length < 2 && frame.with?.length) found.push(...resolveList(frame.with).found.slice(0, 1));
  if (found.length < 2 && frame.destination) found.push(...resolveList(frame.destination.landmarks).found.slice(0, 1));
  found = [...new Set(found)];
  if (found.length < 2) { say("Swap which two things? Try “swap the chair and the lamp”.", "warn"); return out; }
  const [a, b] = found;
  const A = { pos: [...a.position], yaw: a.rotation || 0, sup: a.support }, B = { pos: [...b.position], yaw: b.rotation || 0, sup: b.support };
  a.support = null; b.support = null;
  transformWithChildren(state.objects, a, [B.pos[0], B.pos[1], B.sup ? B.pos[2] : 0], B.yaw);
  transformWithChildren(state.objects, b, [A.pos[0], A.pos[1], A.sup ? A.pos[2] : 0], A.yaw);
  a.support = B.sup; b.support = A.sup;
  settle(state.objects);
  say(`Swapped ${a.name} and ${b.name}.`);
  rememberMention(ctx.discourse, [a, b]);
  out.focus = [a.id, b.id];
  return out;
}

function doQuery(state, frame, ctx, out, say, resolveList) {
  const objs = state.objects;
  const q = frame.query;
  if (q === "exists") {
    const np = frame.targets[0];
    const t = np?.noun?.type;
    const list = objs.filter((o) => !t || t === "*" || o.type === t || (t === "lamp" && /lamp/.test(o.type)));
    say(list.length ? `Yes — ${list.length === 1 ? list[0].name : `${list.length}: ${list.map((o) => o.name).join(", ")}`}.` : `No, there ${np?.plural ? "aren't any" : "isn't one"} yet.`, "info");
    out.focus = list.map((o) => o.id);
    return out;
  }
  if (q === "yesno") {
    const r = resolveList(frame.targets.length ? frame.targets : [{ pronoun: "single" }]);
    const obj = r.found[0];
    if (!obj) { say(`No — there's no ${frame.targets[0]?.text?.replace(/^the /, "") || "such object"} in the room.`, "info"); return out; }
    const L = frame.relation ? resolveLandmarks(state, frame.relation, ctx, new Set([obj.id]), out, say, resolveList, false)[0] : null;
    if (frame.relation && !L) { say(`No — I can't find ${frame.relation.landmarks[0]?.text || "that"}.`, "info"); return out; }
    say(answerYesNo(state, obj, frame.relation, L).text, "info");
    out.focus = [obj.id, ...(L ? [L.id] : [])];
    return out;
  }
  if (!objs.length) { say("The room is empty. Try “put a table and keep a book on it”.", "info"); return out; }
  if (q === "relation" && frame.relation) {
    const ls = resolveLandmarks(state, frame.relation, ctx, new Set(), out, say, resolveList, false);
    if (!ls.length) { say("I couldn't find that object.", "warn"); return out; }
    const L = ls[0];
    let items = [];
    if (frame.relation.type === "on" || frame.relation.type === "in") items = childrenOf(objs, L.id);
    else if (frame.relation.type === "under") items = objs.filter((o) => o.id !== L.id && !o.support && o.position[2] < L.position[2] + 0.001 && distanceBetween(o, L).edge < 0.001 && o.size[2] < L.size[2]);
    else items = objs.filter((o) => o.id !== L.id && distanceBetween(o, L).edge < 0.5);
    say(items.length ? `${frame.relation.type === "on" ? "On" : frame.relation.type === "under" ? "Under" : "Near"} ${L.name}: ${items.map((o) => o.name).join(", ")}.` : `Nothing is ${frame.relation.type === "on" ? "on" : frame.relation.type} ${L.name}.`, "info");
    out.focus = items.map((o) => o.id);
    return out;
  }
  if (q === "count") {
    const np = frame.targets[0];
    const n = np ? objs.filter((o) => !np.noun || np.noun.type === "*" || o.type === np.noun.type || (np.noun.type === "lamp" && /lamp/.test(o.type))).length : objs.length;
    say(`There ${n === 1 ? "is" : "are"} ${n} ${np?.noun ? (np.noun.type === "*" ? "objects" : (CAD_CATALOG[np.noun.type]?.label || np.noun.type).toLowerCase() + (n === 1 ? "" : "s")) : "objects"}.`, "info");
    return out;
  }
  const { found } = resolveList(frame.targets.length ? frame.targets : []);
  if (q === "distance" && frame.source?.landmarks?.length && found.length) {
    const other = resolveList(frame.source.landmarks, new Set([found[0].id])).found[0];
    if (other) { const d = distanceBetween(found[0], other); say(`${found[0].name} is ${fmtLen(d.edge)} from ${other.name} (edge to edge), ${fmtLen(d.center)} centre to centre.`, "info"); return out; }
  }
  if (q === "distance" && found.length >= 2) { const d = distanceBetween(found[0], found[1]); say(`${found[0].name} ↔ ${found[1].name}: ${fmtLen(d.edge)} edge to edge.`, "info"); return out; }
  if ((q === "where" || q === "size") && found.length) {
    for (const o of found) {
      const parent = o.support ? objs.find((p) => p.id === o.support.id) : null;
      if (q === "size") say(`${o.name} is ${fmtSize(o.size)} (W×D×H).`, "info");
      else say(`${o.name} is ${parent ? `on ${parent.name}${o.support.inside ? " (inside)" : ""}` : o.position[2] > 0.001 ? `floating ${fmtLen(o.position[2])} up` : "on the floor"} at x ${fmtLen(o.position[0])}, y ${fmtLen(o.position[1])}, z ${fmtLen(o.position[2])}.`, "info");
    }
    out.focus = found.map((o) => o.id);
    return out;
  }
  const roots = objs.filter((o) => !o.support);
  const describe = (o, depth) => `${"  ".repeat(depth)}${o.name}${childrenOf(objs, o.id).map((c) => "\n" + describe(c, depth + 1)).join("")}`;
  say(`Scene (${objs.length} objects):\n${roots.map((r) => describe(r, 0)).join("\n")}`, "info");
  return out;
}

// Drag-and-drop from the library: drop `type` at world point [x, y]. If the drop lands on
// an object with a usable surface, the new object rests on that surface at the drop point.
export function dropObject(state, type, point, hitId) {
  const resolved = CONTEXTUAL_TYPES[type] ? CONTEXTUAL_TYPES[type].resolve(hitId ? state.objects.find((o) => o.id === hitId) : null) : type;
  const obj = makeObject(state, resolved);
  const target = hitId ? state.objects.find((o) => o.id === hitId) : null;
  if (target && decideDestination(obj, target) === "on") {
    const r = placeRelative(state.objects, obj, { type: "on" }, [target], { preferred: point });
    if (!r.error) {
      obj.position = r.position;
      obj.support = r.support;
      state.objects.push(obj);
      settle(state.objects);
      return { obj, message: placementMessage(obj, { type: "on" }, [target], r, state.objects) };
    }
  }
  const p = findSpotOnFloor(state.objects, obj, point);
  obj.position = [p[0], p[1], 0];
  state.objects.push(obj);
  return { obj, message: `Placed ${obj.name} on the floor${target ? ` next to ${target.name}` : ""}.` };
}
