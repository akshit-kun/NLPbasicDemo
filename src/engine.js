// Top-level command engine: text -> parse -> per-clause routing to the CAD room or the
// electronics bench -> new app state + a reply. Pure and synchronous, so the whole language
// pipeline is unit-tested in Node.

import { parse } from "./nlp/parser.js";
import { suggest } from "./nlp/suggest.js";
import { createDiscourse, resolveNP, rememberMention } from "./nlp/resolve.js";
import { createCadState, runCadFrame, dropObject } from "./cad/engine.js";
import { transformWithChildren, settle, placeRelative, descendantsOf } from "./cad/spatial.js";
import { createEcadState, runEcadFrame } from "./ecad/engine.js";

export function createApp() {
  return {
    mode: "cad",
    cad: createCadState(),
    ecad: createEcadState(),
    selection: null,
    discourse: { cad: createDiscourse(), ecad: createDiscourse() },
    past: [],
    future: [],
  };
}

const snapshot = (app) => structuredClone({ mode: app.mode, cad: app.cad, ecad: app.ecad, selection: app.selection });

function nounsOf(frame) {
  const nps = [...frame.targets, ...(frame.relation?.landmarks || []), ...(frame.destination?.landmarks || []), ...(frame.behaviour?.objects || []), ...(frame.with || []), ...(frame.without || []), ...(frame.source?.landmarks || [])];
  return nps.map((np) => np.noun).filter(Boolean);
}

export function domainOf(frame, currentMode) {
  if (frame.intent === "connect" || frame.intent === "disconnect" || frame.intent === "behaviour") return "ecad";
  if (frame.intent === "query" && ["freepins", "explain", "electrical"].includes(frame.query)) return "ecad";
  if (frame.intent === "query" && frame.query === "why" && currentMode === "ecad") return "ecad";
  if (frame.pins.length) return "ecad";
  const nouns = nounsOf(frame);
  const hard = nouns.filter((n) => !n.alt && n.domain !== "*");
  if (hard.some((n) => n.domain === "ecad")) return "ecad";
  if (hard.some((n) => n.domain === "cad")) return "cad";
  // ambiguous ("lamp", "light"): stay in the current workspace
  if (nouns.some((n) => n.alt)) return currentMode;
  return currentMode;
}

const HELP = {
  cad: [
    "put a table and keep a book on it",
    "add 4 chairs around the table",
    "place a laptop on the desk and a mug next to it",
    "put a lamp 50 cm to the left of the sofa",
    "stack 3 books on the second shelf of the bookshelf",
    "make the table 1.5 m wide and blue",
    "turn the chair to face the TV",
    "what is on the table?",
  ],
  ecad: [
    "add 2 resistors and connect it to arduino and make them blink alternatively",
    "add 4 LEDs and make them chase",
    "add a traffic light",
    "add a button on pin 2 and make it toggle the LED",
    "add a potentiometer to control the LED brightness",
    "make the buzzer beep when the button is pressed",
    "make it faster",
    "move the LED to pin 9 · set the resistor to 1k · make LED2 blue",
  ],
};

/**
 * Run one user utterance.
 * @returns { app, reply: { text, messages[], parse }, effects: { camera, simulate, showCode, export, focus, select } }
 */
export function runCommand(appIn, text, extra = {}) {
  const app = { ...appIn };
  // Object names the person gave ("Bob") are part of the vocabulary.
  const names = [...appIn.cad.objects.map((o) => ({ id: o.id, name: o.name, domain: "cad" })), ...appIn.ecad.parts.map((o) => ({ id: o.id, name: o.name, domain: "ecad" }))];
  const parsed = parse(text, { names });
  const messages = [];
  const effects = { camera: null, simulate: null, showCode: false, export: null, focus: [], select: undefined, modeChanged: false };
  const say = (t, kind = "ok") => messages.push({ kind, text: t });
  if (parsed.corrections.length) say(`(Read “${parsed.corrections.map((c) => c.from).join(", ")}” as “${parsed.corrections.map((c) => c.to).join(", ")}”.)`, "info");

  if (!parsed.frames.length) {
    say("I couldn't work out what to do with that.", "warn");
    messages.push({ kind: "suggest", text: "Did you mean", items: suggest(text, appIn.mode) });
    return { app: appIn, reply: { messages, parse: parsed }, effects };
  }

  const before = snapshot(appIn);
  let changed = false;
  let corrected = false;
  // Work on deep copies so the previous state stays intact for undo.
  app.cad = structuredClone(appIn.cad);
  app.ecad = structuredClone(appIn.ecad);

  parsed.frames.forEach((frameIn, i) => {
    let frame = frameIn;
    switch (frame.intent) {
      case "correct": {
        // "no, I meant the blue one": undo the last command and redo it with the new object
        const last = appIn.lastCommand;
        if (!last || !app.past.length) { say("Meant what instead? Try the full sentence again.", "info"); return; }
        const oldText = last.targetText;
        const redone = oldText ? last.text.toLowerCase().replace(oldText, frame.replacement) : null;
        if (!redone || redone === last.text.toLowerCase()) { say(`I'm not sure which part to change — try “${last.text}” with the right object.`, "info"); return; }
        const prev = app.past[app.past.length - 1];
        const base = { ...app, ...structuredClone(prev), past: app.past.slice(0, -1), future: [] };
        const r = runCommand(base, redone, extra);
        Object.assign(app, r.app);
        say(`Got it — “${redone}”.`, "info");
        messages.push(...r.reply.messages);
        Object.assign(effects, r.effects);
        corrected = true;
        return;
      }
      case "restore": {
        // "put it back": return the object to where it was before it last moved
        const objs = app.cad.objects;
        const np = frame.targets[0] || { pronoun: "single", colors: [], dims: {} };
        const obj = resolveNP(np, objs, { discourse: app.discourse.cad, selectedId: app.selection }).objects[0];
        if (!obj) { say("Put what back?", "warn"); return; }
        const here = JSON.stringify([obj.position, obj.rotation || 0]);
        const snap = [...app.past].reverse().map((sn) => sn.cad.objects.find((o) => o.id === obj.id)).find((o) => o && JSON.stringify([o.position, o.rotation || 0]) !== here);
        if (!snap) { say(`${obj.name} hasn't moved yet.`, "info"); return; }
        obj.support = null;
        transformWithChildren(objs, obj, snap.position, snap.rotation || 0);
        obj.support = snap.support && objs.some((o) => o.id === snap.support.id) ? { ...snap.support } : null;
        settle(objs);
        rememberMention(app.discourse.cad, [obj]);
        say(`Put ${obj.name} back where it was.`);
        effects.focus = [obj.id];
        changed = true;
        return;
      }
      case "undo": {
        if (changed) break;
        if (!app.past.length) { say("Nothing to undo.", "info"); break; }
        const prev = app.past[app.past.length - 1];
        app.future = [...app.future, snapshot(app)];
        app.past = app.past.slice(0, -1);
        Object.assign(app, structuredClone(prev));
        say("Undone.");
        effects.simulate = "restart";
        return;
      }
      case "redo": {
        if (!app.future.length) { say("Nothing to redo.", "info"); break; }
        const next = app.future[app.future.length - 1];
        app.past = [...app.past, snapshot(app)];
        app.future = app.future.slice(0, -1);
        Object.assign(app, structuredClone(next));
        say("Redone.");
        effects.simulate = "restart";
        return;
      }
      case "clear": {
        if (frame.relation || frame.targets.some((np) => np.noun && np.noun.type !== "*")) {
          frame = { ...frame, intent: "delete", targets: frame.targets.length ? frame.targets.map((np) => (frame.relation ? { ...np, filter: frame.relation } : np)) : [{ pronoun: "all", filter: frame.relation, text: "everything" }] };
          break;
        }
        const target = frame.mode || (/\b(room|furniture|cad|interior|house)\b/.test(frame.raw + " " + text) ? "cad" : /\b(bench|circuit|electronics?|ecad|breadboard|arduino|board)\b/.test(frame.raw + " " + text) ? "ecad" : app.mode);
        if (target === "ecad") app.ecad = createEcadState(); else app.cad = createCadState();
        if (app.mode !== target) { app.mode = target; effects.modeChanged = true; }
        app.discourse[target] = createDiscourse();
        app.selection = null;
        changed = true;
        say(target === "ecad" ? "Cleared the electronics bench." : "Cleared the room.");
        effects.simulate = "stop";
        return;
      }
      case "help": {
        say(`Try:\n• ${HELP[app.mode].join("\n• ")}`, "info");
        return;
      }
      case "mode": {
        const m = frame.mode || (/(electr|circuit|ecad|arduino)/.test(frame.raw) ? "ecad" : /(cad|room|furniture|interior)/.test(frame.raw) ? "cad" : null);
        if (!m) { say("Switch to which workspace — the 3D room (CAD) or the electronics bench (ECAD)?", "warn"); return; }
        if (app.mode !== m) { app.mode = m; effects.modeChanged = true; }
        say(m === "ecad" ? "Electronics bench (ECAD)." : "3D room (CAD).", "info");
        return;
      }
      case "code": {
        if (app.mode !== "ecad") { app.mode = "ecad"; effects.modeChanged = true; }
        effects.showCode = true;
        say("Here's the Arduino sketch for the current circuit.", "info");
        return;
      }
      case "simulate": {
        if (app.mode !== "ecad" && (app.ecad.blocks.length || /simulat|circuit|arduino/.test(frame.raw))) { app.mode = "ecad"; effects.modeChanged = true; }
        if (app.mode === "ecad") { effects.simulate = "start"; say("Simulation running.", "info"); }
        else say("Simulation applies to the electronics bench.", "info");
        return;
      }
      case "stop": {
        effects.simulate = "stop";
        say("Simulation paused.", "info");
        return;
      }
      case "export": {
        effects.export = frame.format || (app.mode === "ecad" ? "ino" : "glb");
        say(`Exporting ${effects.export.toUpperCase()}…`, "info");
        return;
      }
      case "view": {
        if (!frame.targets.length) { effects.camera = { view: frame.view || "fit", ids: [] }; say(`Camera: ${frame.view || "fit"}.`, "info"); return; }
        break;
      }
      default: break;
    }

    if (frame.mode && frame.intent !== "create") {
      if (app.mode !== frame.mode) { app.mode = frame.mode; effects.modeChanged = true; }
      if (!frame.targets.length) return;
    }

    const domain = domainOf(frame, app.mode);
    if (domain !== app.mode && frame.intent !== "query") {
      app.mode = domain;
      effects.modeChanged = true;
      say(domain === "ecad" ? "Switched to the electronics bench." : "Switched to the 3D room.", "info");
    }
    const ctx = { discourse: app.discourse[domain], selectedId: app.selection, sloppyGroup: i > 0, simSnapshot: extra.simSnapshot, simRunning: extra.simRunning };
    const result = domain === "ecad" ? runEcadFrame(app.ecad, frame, ctx) : runCadFrame(app.cad, frame, ctx);
    messages.push(...result.messages);
    if (result.focus?.length) effects.focus = result.focus;
    if (result.select !== undefined) { app.selection = result.select; effects.select = result.select; }
    if (result.camera) effects.camera = result.camera;
    if (result.simulate) effects.simulate = result.simulate === "start" || effects.simulate === "start" ? "start" : result.simulate;
    if (!["query", "select", "view"].includes(frame.intent)) changed = true;
  });

  // Never leave the person stuck: if nothing worked, offer the closest commands that would.
  if (!messages.some((m) => m.kind === "ok" || m.kind === "info") && messages.some((m) => m.kind === "warn")) {
    const items = suggest(text, app.mode);
    if (items.length) messages.push({ kind: "suggest", text: "Did you mean", items });
  }
  if (changed) {
    if (!corrected) app.past = [...appIn.past, before].slice(-60);
    app.future = [];
    // remembered for "no, I meant …" corrections
    const f0 = parsed.frames.find((f) => f.targets?.length);
    if (!corrected) app.lastCommand = { text, targetText: f0?.targets[0]?.text || null };
  }
  if (app.selection && !app.cad.objects.some((o) => o.id === app.selection) && !app.ecad.parts.some((p) => p.id === app.selection)) app.selection = null;
  return { app, reply: { messages, parse: parsed }, effects };
}

// Direct manipulation from the inspector, with undo and support-tree consistency.
export function applyEdit(appIn, id, mutator, moveMode = false) {
  const app = { ...appIn, cad: structuredClone(appIn.cad) };
  const obj = app.cad.objects.find((o) => o.id === id);
  if (!obj) return appIn;
  const oldPos = [...obj.position];
  const oldYaw = obj.rotation || 0;
  mutator(obj);
  if (moveMode) {
    const newPos = [...obj.position];
    const newYaw = obj.rotation || 0;
    obj.position = oldPos;
    obj.rotation = oldYaw;
    if (obj.support && (Math.abs(newPos[0] - oldPos[0]) > 1e-9 || Math.abs(newPos[1] - oldPos[1]) > 1e-9)) {
      // keep resting on the parent; settle() clamps it inside the surface
    }
    transformWithChildren(app.cad.objects, obj, newPos, newYaw);
  }
  settle(app.cad.objects);
  app.past = [...appIn.past, snapshot(appIn)].slice(-60);
  app.future = [];
  return app;
}

export function loadProject(appIn, json) {
  const data = typeof json === "string" ? JSON.parse(json) : json;
  if (data.format !== "cadvoice" || !data.cad || !data.ecad) throw new Error("Not a CADVoice project file");
  return { ...createApp(), mode: data.mode || "cad", cad: data.cad, ecad: data.ecad, past: [...appIn.past, snapshot(appIn)].slice(-60) };
}

export function applyDrop(appIn, type, point, hitId) {
  const app = { ...appIn, cad: structuredClone(appIn.cad), mode: "cad" };
  const { obj, message } = dropObject(app.cad, type, point, hitId);
  app.selection = obj.id;
  app.past = [...appIn.past, snapshot(appIn)].slice(-60);
  app.future = [];
  rememberMentionSafe(app.discourse.cad, obj);
  return { app, message, id: obj.id };
}

function rememberMentionSafe(d, obj) { d.lastMentioned = [obj.id]; d.lastType = obj.type; d.history.push([obj.id]); }

export { HELP };

// Direct drag in the 3D room: drop onto another object's surface (it rests there, 0 cm gap)
// or onto the floor at the exact point. Everything resting on the dragged object comes along.
export function applyMoveTo(appIn, id, point, dropOnId) {
  const app = { ...appIn, cad: structuredClone(appIn.cad) };
  const objects = app.cad.objects;
  const obj = objects.find((o) => o.id === id);
  if (!obj) return { app: appIn, message: null };
  const family = new Set([id, ...descendantsOf(objects, id).map((d) => d.id)]);
  const target = dropOnId && !family.has(dropOnId) ? objects.find((o) => o.id === dropOnId) : null;
  obj.support = null;
  let message = null;
  if (target) {
    const r = placeRelative(objects, obj, { type: "on" }, [target], { preferred: point });
    if (!r.error) {
      transformWithChildren(objects, obj, r.position, obj.rotation || 0);
      obj.support = r.support;
      message = `${obj.name} now rests on ${target.name} at ${Math.round(r.position[2] * 1000) / 10} cm (gap 0.0 cm).`;
    }
  }
  if (!message) {
    transformWithChildren(objects, obj, [point[0], point[1], 0], obj.rotation || 0);
    message = `Moved ${obj.name} to x ${Math.round(point[0] * 100)} cm, y ${Math.round(point[1] * 100)} cm on the floor.`;
  }
  settle(objects);
  app.selection = id;
  app.past = [...appIn.past, snapshot(appIn)].slice(-60);
  app.future = [];
  return { app, message };
}
