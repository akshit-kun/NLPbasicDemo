// Executes parsed frames against the electronics design.
//
// The design is logical: parts, "blocks" (an LED + its resistor on one pin, a button on a pin,
// a knob on an analog pin...) and behaviour tasks. layout.js turns it into a physical
// breadboard build; program.js turns tasks into an Arduino sketch and a simulation.

import { ECAD_PARTS, LED_COLORS, PWM_PINS, formatOhms, canonicalPin } from "./parts.js";
import { resolveNP, rememberMention } from "../nlp/resolve.js";
import { blockInfo as blockInfoFor, describeTask as describeTaskBase } from "./program.js";

const LED_PIN_ORDER = ["D13", "D12", "D11", "D10", "D9", "D8", "D7", "D6", "D5", "D4", "D3", "D2"];
const PWM_ORDER = ["D9", "D10", "D11", "D6", "D5", "D3"];
const BUTTON_ORDER = ["D2", "D3", "D4", "D7", "D8", "D12", "D13"];
const BUZZER_ORDER = ["D8", "D7", "D4", "D6", "D5", "D3"];
const POT_ORDER = ["A0", "A1", "A2", "A3", "A4", "A5"];

export function createEcadState() {
  return { seq: 0, counters: {}, parts: [], blocks: [], tasks: [] };
}

// ---------------------------------------------------------------------------------------
// Design helpers

function newId(state, prefix) { state.seq += 1; return `${prefix}${state.seq}`; }

function addPart(state, type, attrs = {}, extra = {}) {
  const def = ECAD_PARTS[type];
  state.counters[def.prefix] = (state.counters[def.prefix] || 0) + 1;
  const part = {
    id: newId(state, "e"), seq: state.seq, domain: "ecad", type,
    name: def.singleton ? def.label : `${def.prefix}${state.counters[def.prefix]}`,
    label: def.label, attrs: { ...(def.defaults || {}), ...attrs }, ...extra,
  };
  if (type === "led") part.colorName = part.attrs.color;
  state.parts.push(part);
  return part;
}

function ensureBoard(state, say) {
  const added = [];
  if (!state.parts.some((p) => p.type === "arduino")) { addPart(state, "arduino"); added.push("an Arduino Uno"); }
  if (!state.parts.some((p) => p.type === "breadboard")) { addPart(state, "breadboard"); added.push("a breadboard"); }
  if (added.length && say) say(`Set up ${added.join(" and ")} on the bench.`, "info");
}

function usedPins(state) { return new Set(state.blocks.map((b) => b.pin).filter(Boolean)); }

function allocPin(state, order, exclude = new Set()) {
  const used = usedPins(state);
  for (const p of order) if (!used.has(p) && !exclude.has(p)) return p;
  for (const p of LED_PIN_ORDER) if (!used.has(p) && !exclude.has(p)) return p;
  return null;
}

function newBlock(state, kind, fields) {
  const b = { id: newId(state, "b"), kind, order: state.seq, pin: null, ...fields };
  state.blocks.push(b);
  return b;
}

function blockOfPart(state, partId) {
  return state.blocks.find((b) => b.led === partId || b.resistor === partId || b.part === partId) || null;
}

function partById(state, id) { return state.parts.find((p) => p.id === id); }

function normLedColor(name) {
  if (!name) return null;
  if (LED_COLORS[name]) return name;
  const map = { crimson: "red", maroon: "red", navy: "blue", "sky blue": "blue", "light blue": "blue", "dark blue": "blue", cyan: "blue", teal: "green", turquoise: "green", lime: "green", "dark green": "green", "light green": "green", gold: "yellow", violet: "purple", lavender: "purple", magenta: "pink", gray: "white", silver: "white", cream: "white", ivory: "white" };
  return map[name] || null;
}

// Assign `pin` to block b; if another block holds it, swap pins.
function assignPin(state, b, pin) {
  const holder = state.blocks.find((x) => x !== b && x.pin === pin);
  const old = b.pin;
  b.pin = pin;
  if (holder) holder.pin = old || allocPin(state, holder.kind === "button" ? BUTTON_ORDER : holder.kind === "pot" ? POT_ORDER : LED_PIN_ORDER, new Set([pin]));
  return holder;
}

function pinOrderFor(kind) {
  return kind === "button" ? BUTTON_ORDER : kind === "pot" ? POT_ORDER : kind === "buzzer" ? BUZZER_ORDER : LED_PIN_ORDER;
}

function pinOk(kind, pin) {
  if (!pin) return false;
  if (kind === "pot") return /^A[0-5]$/.test(pin);
  if (pin === "5V") return kind === "led" || kind === "resistor";
  return /^D([2-9]|1[0-3])$/.test(pin) || /^A[0-5]$/.test(pin);
}

function removeOutputsFromTasks(state, blockIds) {
  const ids = new Set(blockIds);
  for (const t of state.tasks) {
    if (t.outputs) {
      const keep = t.outputs.map((id, k) => [id, k]).filter(([id]) => !ids.has(id));
      if (t.steps) t.steps = t.steps.map((s) => ({ ...s, levels: keep.map(([, k]) => s.levels[k]) }));
      t.outputs = keep.map(([id]) => id);
    }
    if (t.output && ids.has(t.output)) t.output = null;
  }
  state.tasks = state.tasks.filter((t) => (t.outputs ? t.outputs.length : t.kind === "beep" ? t.output : true));
  const live = new Set(state.tasks.map((t) => t.id));
  for (const t of state.tasks) if (t.kind === "button") t.controls = t.controls.filter((c) => live.has(c));
  state.tasks = state.tasks.filter((t) => t.kind !== "button" || t.controls.length);
  // dedupe identical steps after pruning (e.g. alternate with one LED left)
}

function pruneTasksForBlocks(state, removedBlockIds) {
  const ids = new Set(removedBlockIds);
  removeOutputsFromTasks(state, removedBlockIds);
  state.tasks = state.tasks.filter((t) => !(t.kind === "button" && ids.has(t.button)) && !(t.kind === "potBrightness" && ids.has(t.pot)));
  for (const t of state.tasks) if (t.speedPot && ids.has(t.speedPot)) t.speedPot = null;
}

function orderTasks(state) {
  state.tasks.sort((a, b) => (a.kind === "button") - (b.kind === "button"));
}

// ---------------------------------------------------------------------------------------

export function runEcadFrame(state, frame, ctx) {
  const out = { messages: [], focus: [], created: [], simulate: null, camera: null };
  const say = (text, kind = "ok") => out.messages.push({ kind, text });
  const resolveList = (nps, opts = {}) => {
    const found = [];
    const missing = [];
    for (const np of nps) {
      const r = resolveNP(np, state.parts, { discourse: ctx.discourse, selectedId: ctx.selectedId, exclude: opts.exclude || new Set(), sloppyGroup: ctx.sloppyGroup });
      if (r.objects.length) found.push(...r.objects); else missing.push(np);
    }
    return { found: [...new Set(found)], missing };
  };

  switch (frame.intent) {
    case "create": return doCreate(state, frame, ctx, out, say, resolveList);
    case "connect": return doConnect(state, frame, ctx, out, say, resolveList);
    case "disconnect": return doDisconnect(state, frame, ctx, out, say, resolveList);
    case "delete": return doDelete(state, frame, ctx, out, say, resolveList);
    case "modify": case "rename": return doModify(state, frame, ctx, out, say, resolveList);
    case "behaviour": return doBehaviour(state, frame, ctx, out, say, resolveList);
    case "move": case "place": {
      // "put the led on pin 9" / "move the led to pin 5"
      if (frame.pins.length) return doConnect(state, { ...frame, intent: "connect" }, ctx, out, say, resolveList);
      say("Parts are laid out on the breadboard automatically. You can change which pin something uses, e.g. “move the LED to pin 9”.", "info");
      return out;
    }
    case "query": return doQuery(state, frame, ctx, out, say, resolveList);
    case "rotate": case "face": {
      if (/flip|reverse/.test(frame.raw)) return doModify(state, { ...frame, intent: "modify", attrs: { ...frame.attrs, flip: true } }, ctx, out, say, resolveList);
      say("Electronics parts keep their breadboard orientation. To reverse an LED say “flip the LED”.", "info");
      return out;
    }
    case "select": {
      const { found } = resolveList(frame.targets);
      if (found.length) { out.select = found[0].id; out.focus = found.map((p) => p.id); rememberMention(ctx.discourse, found); say(`Selected ${found.map((p) => p.name).join(", ")}.`); }
      return out;
    }
    case "view": {
      const { found } = resolveList(frame.targets);
      out.camera = { view: frame.view || "fit", ids: found.map((p) => p.id) };
      say(found.length ? `Focusing on ${found.map((p) => p.name).join(", ")}.` : `Camera: ${frame.view || "fit"} view.`, "info");
      return out;
    }
    default:
      say(`I understood “${frame.raw}”, but it doesn't apply to the electronics bench.`, "warn");
      return out;
  }
}

// ---------------------------------------------------------------------------------------

function ledColorsFor(np, count, frame) {
  const raw = [...(np.colors || [])];
  if (!raw.length && frame.attrs.color) raw.push(frame.attrs.color);
  const colors = raw.map(normLedColor).filter(Boolean);
  if (!colors.length) return new Array(count).fill("red");
  return Array.from({ length: count }, (_, i) => colors[Math.min(i, colors.length - 1)]);
}

function resistorValueFor(np, frame) {
  if (np.value) return np.value;
  for (const w of frame.with || []) if (w.noun?.type === "resistor" && w.value) return w.value;
  if (frame.attrs.value) return frame.attrs.value;
  return null;
}

function createLed(state, color, opts, say) {
  // Fill a waiting resistor-only channel first ("add a resistor ... now add an LED").
  let block = opts.pin ? null : state.blocks.find((b) => b.kind === "resistor" && !b.led);
  const led = addPart(state, "led", { color });
  if (block) {
    block.kind = "led";
    block.led = led.id;
    return { led, block, joined: partById(state, block.resistor) };
  }
  let resistor = null;
  if (!opts.noResistor) resistor = addPart(state, "resistor", { value: opts.value || 220 }, { auto: true });
  block = newBlock(state, "led", { led: led.id, resistor: resistor?.id || null, noResistor: Boolean(opts.noResistor) });
  block.pin = opts.pin && pinOk("led", opts.pin) ? opts.pin : allocPin(state, opts.pwm ? PWM_ORDER : LED_PIN_ORDER);
  if (opts.pin && state.blocks.some((b) => b !== block && b.pin === opts.pin)) assignPin(state, block, opts.pin);
  return { led, block, resistor };
}

function createResistor(state, value, opts) {
  const waiting = opts.pin ? null : state.blocks.find((b) => b.kind === "led" && (b.noResistor || !b.resistor));
  const r = addPart(state, "resistor", { value: value || 220 });
  if (waiting) { waiting.resistor = r.id; waiting.noResistor = false; return { resistor: r, block: waiting, joined: partById(state, waiting.led) }; }
  const block = newBlock(state, "resistor", { resistor: r.id });
  block.pin = opts.pin && pinOk("resistor", opts.pin) ? opts.pin : allocPin(state, LED_PIN_ORDER);
  return { resistor: r, block };
}

function doCreate(state, frame, ctx, out, say, resolveList) {
  const made = [];
  const pins = [...frame.pins];
  const lines = [];
  let any = false;
  for (const np of frame.targets) {
    let type = np.noun?.alt?.domain === "ecad" ? np.noun.alt.type : np.noun?.type;
    if (np.repeat && (!type || type === "*")) type = ctx.discourse.lastCreate?.type || "led";
    if (np.repeat && !np.count) np.count = 1;
    if (!np.repeat && (np.pronoun || (np.det === "def" && !np.count))) {
      // "add it to pin 3" -> connect
      const r = resolveList([np]);
      if (r.found.length) { doConnect(state, { ...frame, intent: "connect", targets: [np] }, ctx, out, say, resolveList); continue; }
    }
    if (!type || type === "*" || type === "circuit") continue;
    if (type === "wire") { if (pins.length || frame.destination) doConnect(state, { ...frame, intent: "connect", targets: [] }, ctx, out, say, resolveList); continue; }
    if (!ECAD_PARTS[type]) { say(`I don't have a “${np.text}” part yet. Available: LED, resistor, button, buzzer, potentiometer.`, "warn"); continue; }
    any = true;
    if (type === "arduino" || type === "breadboard") {
      let p = state.parts.find((x) => x.type === type);
      if (p) say(`There's already ${type === "arduino" ? "an Arduino Uno" : "a breadboard"} on the bench.`, "info");
      else { p = addPart(state, type); lines.push(p.label); }
      made.push(p);
      if (/nano|mega/.test(np.text || "")) say(`I model an Arduino Uno; the ${/nano/.test(np.text) ? "Nano" : "Mega"} uses the same pins for this.`, "info");
      continue;
    }
    ensureBoard(state, say);
    const count = Math.max(1, Math.min(10, Math.round(np.count ?? (np.plural ? 2 : 1))));
    const noResistor = (frame.without || []).some((w) => w.noun?.type === "resistor");
    if (type === "led") {
      const colors = ledColorsFor(np, count, frame);
      const value = resistorValueFor(np, frame);
      const wantsPwm = frame.behaviour?.kinds.some((k) => k === "fade" || k === "brightness");
      for (let i = 0; i < count; i++) {
        const r = createLed(state, colors[i], { pin: pins.shift(), noResistor, value, pwm: wantsPwm }, say);
        made.push(r.led);
        lines.push(r.joined ? `${r.led.name} (${colors[i]}) joined ${r.joined.name} on ${r.block.pin}` : `${r.led.name} (${colors[i]}) on ${r.block.pin}${r.resistor ? ` with ${formatOhms(r.resistor.attrs.value)} resistor ${r.resistor.name}` : noResistor ? " — no resistor (it may burn out!)" : ""}`);
      }
    } else if (type === "resistor") {
      const value = np.value || frame.attrs.value;
      for (let i = 0; i < count; i++) {
        const r = createResistor(state, value, { pin: pins.shift() });
        made.push(r.resistor);
        lines.push(r.joined ? `${r.resistor.name} ${formatOhms(r.resistor.attrs.value)} in series with ${r.joined.name}` : `${r.resistor.name} ${formatOhms(r.resistor.attrs.value)} on ${r.block.pin}`);
      }
    } else if (type === "button" || type === "buzzer" || type === "potentiometer") {
      const kind = type === "potentiometer" ? "pot" : type;
      for (let i = 0; i < count; i++) {
        const part = addPart(state, type, type === "potentiometer" && np.value ? { value: np.value } : {});
        const block = newBlock(state, kind, { part: part.id });
        let pin = pins.shift();
        if (pin && kind === "pot" && /^D/.test(pin)) { say(`A potentiometer needs an analog pin, so I used ${allocPin(state, POT_ORDER)} instead of ${pin}.`, "info"); pin = null; }
        if (pin && pinOk(kind, pin)) assignPin(state, block, pin); else block.pin = allocPin(state, pinOrderFor(kind));
        made.push(part);
        lines.push(`${part.name} (${part.label.toLowerCase()}) on ${block.pin}`);
      }
    }
  }
  if (made.length) {
    if (lines.length) say(`Added ${lines.join("; ")}.`);
    const lastType = made[made.length - 1]?.type;
    if (lastType && lastType !== "arduino" && lastType !== "breadboard") ctx.discourse.lastCreate = { type: lastType };
    if (!frame._fromBehaviour && (!frame.behaviour || !frame.behaviour.kinds.length)) {
      const ledBlocks = made.filter((p) => p.type === "led").map((p) => blockOfPart(state, p.id)).filter(Boolean);
      joinPattern(state, ledBlocks, say);
      if (ledBlocks.length && state.tasks.length) out.simulate = "restart";
    }
    rememberMention(ctx.discourse, made);
    out.created = made.map((p) => p.id);
    out.focus = out.created;
  }
  // A create clause can carry a behaviour: "add a pot to control the LED brightness"
  if (frame.behaviour && frame.behaviour.kinds.length) {
    const subjects = made.length ? made : [];
    doBehaviour(state, { ...frame, intent: "behaviour", targets: [], _subjects: subjects }, ctx, out, say, resolveList);
  } else if (!any && !made.length) {
    if (frame.targets.some((np) => np.noun?.type === "circuit")) say("Tell me what the circuit should do — e.g. “make an LED blink” or “add a traffic light”.", "info");
    else if (!out.messages.length) say("What should I add? LED, resistor, button, buzzer or potentiometer.", "warn");
  }
  return out;
}

function doConnect(state, frame, ctx, out, say, resolveList) {
  let { found } = resolveList(frame.targets.length ? frame.targets : [{ pronoun: "single" }]);
  // "connect a led to pin 9" with no LED yet
  if (!found.length && frame.targets.some((np) => np.noun && np.noun.type !== "*")) {
    return doCreate(state, { ...frame, intent: "create" }, ctx, out, say, resolveList);
  }
  found = found.filter((p) => p.type !== "arduino" && p.type !== "breadboard");
  if (!found.length) { say("Connect what? Try “connect the LED to pin 9”.", "warn"); return out; }
  ensureBoard(state, say);

  // Destination part: "connect the led to the resistor", "connect the button to the led"
  let destParts = [];
  if (frame.destination) {
    const r = resolveList(frame.destination.landmarks, { exclude: new Set(found.map((p) => p.id)) });
    destParts = r.found;
    for (const np of frame.destination.landmarks) {
      const pin = np.noun ? null : canonicalPin(np.text);
      if (pin) frame.pins.push(pin);
    }
  }
  const dest = destParts.find((p) => p.type !== "arduino" && p.type !== "breadboard");
  if (dest) {
    const src = found[0];
    const kinds = [src.type, dest.type].sort().join("+");
    if (kinds === "led+resistor") {
      const led = src.type === "led" ? src : dest;
      const res = src.type === "resistor" ? src : dest;
      const lb = blockOfPart(state, led.id);
      const rb = blockOfPart(state, res.id);
      if (lb && rb && lb === rb) { say(`${led.name} and ${res.name} are already in series.`, "info"); return out; }
      // Move the LED into the resistor's channel; drop the LED's auto-added resistor.
      if (lb) {
        if (lb.resistor) { const auto = partById(state, lb.resistor); if (auto?.auto) state.parts = state.parts.filter((p) => p.id !== auto.id); }
        state.blocks = state.blocks.filter((b) => b !== lb);
        pruneTasksForBlocks(state, [lb.id]);
      }
      if (rb) {
        if (rb.led && rb.led !== led.id) { say(`${res.name} already drives another LED.`, "warn"); return out; }
        rb.kind = "led"; rb.led = led.id;
        say(`${led.name} is now in series with ${res.name} on ${rb.pin}.`);
      }
      rememberMention(ctx.discourse, [led, res]);
      return out;
    }
    if (src.type === "button" || dest.type === "button" || src.type === "potentiometer" || dest.type === "potentiometer") {
      const trigger = [src, dest].find((p) => p.type === "button" || p.type === "potentiometer");
      const target = [src, dest].find((p) => p !== trigger);
      return doBehaviour(state, { ...frame, intent: "behaviour", targets: [], _subjects: [trigger], _objects: [target], behaviour: { kinds: trigger.type === "button" ? ["toggle"] : ["brightness"], trigger: trigger.type === "button" ? "button" : "potentiometer" } }, ctx, out, say, resolveList);
    }
  }

  const pins = frame.pins.filter(Boolean);
  const lines = [];
  for (let i = 0; i < found.length; i++) {
    const part = found[i];
    let b = blockOfPart(state, part.id);
    if (!b) {
      const kind = part.type === "potentiometer" ? "pot" : part.type;
      b = newBlock(state, kind, part.type === "led" ? { led: part.id } : part.type === "resistor" ? { resistor: part.id } : { part: part.id });
    }
    const wanted = pins[i] ?? (pins.length === 1 && found.length === 1 ? pins[0] : null);
    if (wanted) {
      if (!pinOk(b.kind, wanted)) { say(`${wanted} won't work for ${part.name}${b.kind === "pot" ? " — it needs an analog pin (A0–A5)" : ""}.`, "warn"); continue; }
      const swapped = assignPin(state, b, wanted);
      lines.push(`${part.name} → ${wanted}${swapped ? ` (moved ${blockName(state, swapped)} to ${swapped.pin})` : ""}`);
    } else {
      if (!b.pin) b.pin = allocPin(state, pinOrderFor(b.kind));
      lines.push(`${part.name} → ${b.pin}`);
    }
  }
  if (lines.length) say(`Wired ${lines.join(", ")}.`);
  rememberMention(ctx.discourse, found);
  out.focus = found.map((p) => p.id);
  if (state.tasks.length) out.simulate = "restart";
  return out;
}

function blockName(state, b) { return partById(state, b.led || b.part || b.resistor)?.name || b.id; }

function doDisconnect(state, frame, ctx, out, say, resolveList) {
  const { found } = resolveList(frame.targets.length ? frame.targets : [{ pronoun: "single" }]);
  const lines = [];
  for (const p of found) {
    const b = blockOfPart(state, p.id);
    if (b && b.pin) { lines.push(`${p.name} (was ${b.pin})`); b.pin = null; }
  }
  say(lines.length ? `Disconnected ${lines.join(", ")} from the Arduino.` : "Nothing to disconnect.", lines.length ? "ok" : "warn");
  rememberMention(ctx.discourse, found);
  out.simulate = state.tasks.length ? "restart" : null;
  return out;
}

function doDelete(state, frame, ctx, out, say, resolveList) {
  const nps = frame.targets.length ? frame.targets : [{ pronoun: "single" }];
  let { found } = resolveList(nps);
  if (nps.some((np) => np.pronoun === "all" || np.det === "all" && np.noun?.type === "*")) found = state.parts.filter((p) => p.type !== "arduino" && p.type !== "breadboard");
  if (/\b(code|program|behaviou?r|blink|animation|pattern)s?\b/.test(frame.raw) && !frame.targets.some((np) => np.noun)) {
    state.tasks = [];
    say("Removed all behaviours; the outputs are now idle.");
    out.simulate = "restart";
    return out;
  }
  found = found.filter((p) => p.type !== "arduino" && p.type !== "breadboard");
  if (!found.length) { say("I couldn't find that part.", "warn"); return out; }
  const removedBlocks = [];
  for (const p of found) {
    const b = blockOfPart(state, p.id);
    state.parts = state.parts.filter((x) => x.id !== p.id);
    if (!b) continue;
    if (b.led === p.id) {
      b.led = null;
      if (b.resistor && partById(state, b.resistor)) { b.kind = "resistor"; }
      else removedBlocks.push(b.id);
    } else if (b.resistor === p.id) {
      b.resistor = null;
      if (b.led) { b.noResistor = true; say(`Careful: ${partById(state, b.led)?.name} now has no resistor.`, "warn"); }
      else removedBlocks.push(b.id);
    } else removedBlocks.push(b.id);
  }
  state.blocks = state.blocks.filter((b) => !removedBlocks.includes(b.id));
  pruneTasksForBlocks(state, removedBlocks);
  say(`Removed ${found.map((p) => p.name).join(", ")}.`);
  ctx.discourse.lastMentioned = [];
  out.removed = found.map((p) => p.id);
  out.simulate = "restart";
  return out;
}

function doModify(state, frame, ctx, out, say, resolveList) {
  const { found } = resolveList(frame.targets.length ? frame.targets : [{ pronoun: "single" }]);
  if (!found.length) { say("I couldn't find that part.", "warn"); return out; }
  const lines = [];
  const color = normLedColor(frame.attrs.color);
  for (const p of found) {
    if (p.type === "led" && color) { p.attrs.color = color; p.colorName = color; lines.push(`${p.name} is now ${color}`); }
    if (p.type === "led" && (frame.attrs.flip || /flip|reverse|backwards|polarity/.test(frame.raw))) { p.attrs.reversed = !p.attrs.reversed; lines.push(`${p.name} is now ${p.attrs.reversed ? "reversed (it won't light)" : "the right way round"}`); }
    if ((p.type === "resistor" || p.type === "potentiometer") && frame.attrs.value) { p.attrs.value = frame.attrs.value; p.auto = false; lines.push(`${p.name} = ${formatOhms(frame.attrs.value)}`); }
    if (p.type === "led" && frame.attrs.value) {
      const b = blockOfPart(state, p.id);
      const r = b?.resistor && partById(state, b.resistor);
      if (r) { r.attrs.value = frame.attrs.value; lines.push(`${r.name} (for ${p.name}) = ${formatOhms(frame.attrs.value)}`); }
    }
    if (frame.rename) { p.name = frame.rename.toUpperCase().replace(/\s+/g, "_"); lines.push(`renamed to ${p.name}`); }
  }
  if (!lines.length) {
    if (frame.attrs.color && !color) say(`LEDs come in ${Object.keys(LED_COLORS).join(", ")}.`, "warn");
    else say("What should I change? e.g. “make the LED blue” or “set the resistor to 330 ohms”.", "warn");
    return out;
  }
  say(`${lines.join("; ")}.`);
  rememberMention(ctx.discourse, found);
  out.focus = found.map((p) => p.id);
  out.simulate = state.tasks.length ? "restart" : null;
  return out;
}

// ---------------------------------------------------------------------------------------
// Behaviour

const DEFAULT_STEP = { blink: 500, alternate: 500, chase: 150, sos: 200 };

// Builds the step table for a named pattern over n outputs. Stored on the task as `gen` so the
// pattern can be rebuilt when LEDs are added later ("add another LED" joins the blinking).
export function patternSteps(gen, n) {
  const all = (v) => Array.from({ length: n }, () => v);
  const ms = gen.ms;
  switch (gen.kind) {
    case "alternate": return [0, 1].map((ph) => ({ levels: Array.from({ length: n }, (_, i) => (i % 2 === ph ? 1 : 0)), ms }));
    case "chase": return [...Array(n).keys()].map((k) => ({ levels: Array.from({ length: n }, (_, i) => (i === k ? 1 : 0)), ms }));
    case "bounce": {
      const order = [...Array(n).keys(), ...[...Array(n).keys()].reverse().slice(1, -1)];
      return order.map((k) => ({ levels: Array.from({ length: n }, (_, i) => (i === k ? 1 : 0)), ms }));
    }
    case "police": {
      const steps = [];
      for (const ph of [0, 1]) for (let f = 0; f < 3; f++) {
        steps.push({ levels: Array.from({ length: n }, (_, i) => (i % 2 === ph ? 1 : 0)), ms: Math.round(ms * 0.6) });
        steps.push({ levels: all(0), ms: Math.round(ms * 0.6) });
      }
      steps[steps.length - 1].ms = ms * 2;
      return steps;
    }
    case "strobe": return [{ levels: all(1), ms: Math.max(20, Math.round(ms * 0.25)) }, { levels: all(0), ms }];
    case "heartbeat": return [{ levels: all(1), ms: Math.round(ms * 0.7) }, { levels: all(0), ms: Math.round(ms * 0.7) }, { levels: all(1), ms: Math.round(ms * 0.7) }, { levels: all(0), ms: Math.round(ms * 4) }];
    case "disco": {
      let seed = 7;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      return Array.from({ length: 10 }, () => {
        const levels = Array.from({ length: n }, () => (rnd() > 0.5 ? 1 : 0));
        if (!levels.some(Boolean)) levels[Math.floor(rnd() * n)] = 1;
        return { levels, ms };
      });
    }
    default: return [{ levels: all(1), ms }, { levels: all(0), ms }];
  }
}
const GEN_LABEL = { blink: "blink", together: "blink together", alternate: "alternate blink", chase: "chase", bounce: "back-and-forth scanner", police: "police lights", strobe: "strobe", heartbeat: "heartbeat", disco: "disco lights" };
const GEN_MS = { blink: 500, alternate: 500, chase: 150, bounce: 120, police: 100, strobe: 160, heartbeat: 160, disco: 180 };

// New LEDs join an existing group pattern instead of sitting dark.
function joinPattern(state, newBlocks, say) {
  if (!newBlocks.length) return;
  const groups = state.tasks.filter((t) => t.kind === "pattern" && t.gen && t.outputs.length >= 1);
  if (groups.length !== 1) return;
  const t = groups[0];
  const free = newBlocks.filter((b) => !state.tasks.some((x) => (x.outputs || []).includes(b.id)));
  if (!free.length) return;
  t.outputs.push(...free.map((b) => b.id));
  t.steps = patternSteps(t.gen, t.outputs.length);
  say(`${free.map((b) => blockName(state, b)).join(", ")} joined the ${t.label}.`, "info");
}

function stepMs(b, kind) {
  if (b.periodMs) return Math.max(20, Math.round(b.periodMs));
  if (b.frequency) return Math.max(20, Math.round(500 / b.frequency));
  const base = DEFAULT_STEP[kind] ?? 500;
  return Math.max(20, Math.round(base * (b.speedFactor || 1)));
}

function ensurePwm(state, blocks, say) {
  const moved = [];
  for (const b of blocks) {
    if (b.pin && PWM_PINS.includes(b.pin)) continue;
    const pin = allocPin(state, PWM_ORDER);
    if (!pin) { say("Ran out of PWM pins (3, 5, 6, 9, 10, 11).", "warn"); continue; }
    const old = b.pin;
    b.pin = pin;
    moved.push(`${blockName(state, b)} ${old ? old + " → " : "→ "}${pin}`);
  }
  if (moved.length) say(`Brightness needs PWM pins, so I moved ${moved.join(", ")}.`, "info");
}

function doBehaviour(state, frame, ctx, out, say, resolveList) {
  const b = frame.behaviour || { kinds: [] };
  const kinds = new Set(b.kinds);
  if (frame.negated) { kinds.clear(); kinds.add("off"); }
  ensureBoard(state, say);

  // Who does what: subjects ("the leds" / "the button") and objects ("... toggle the LED").
  let subjects = frame._subjects || [];
  let objects = frame._objects || [];
  const created = [];
  if (!frame._subjects) {
    for (const np of frame.targets) {
      const r = resolveList([np]);
      const isNew = np.det === "indef" || (np.count && np.det !== "def" && !np.pronoun);
      if (r.found.length && !isNew) subjects.push(...r.found);
      else if (np.noun && ECAD_PARTS[np.noun.type] && np.noun.type !== "arduino") {
        const sub = { messages: out.messages, focus: [], created: [] };
        doCreate(state, { ...frame, intent: "create", targets: [np], behaviour: null, pins: frame.pins, _fromBehaviour: true }, ctx, sub, say, resolveList);
        const fresh = sub.created.map((id) => partById(state, id)).filter(Boolean);
        subjects.push(...fresh);
        created.push(...fresh);
      }
    }
  }
  if (!frame._objects && b.objects) objects.push(...resolveList(b.objects).found);
  subjects = [...new Set(subjects)];

  // Triggers
  let trigger = b.trigger;
  if (!trigger && subjects.some((p) => p.type === "button") && (kinds.has("toggle") || kinds.has("hold") || objects.length)) trigger = "button";
  if (!trigger && subjects.some((p) => p.type === "potentiometer") && objects.length) trigger = "potentiometer";
  let triggerPart = [...subjects, ...objects].find((p) => p.type === (trigger === "button" ? "button" : "potentiometer"));
  if (trigger === "button" || trigger === "potentiometer") {
    subjects = subjects.filter((p) => p !== triggerPart);
    objects = objects.filter((p) => p !== triggerPart);
  }
  let outputsParts = (subjects.length ? subjects : objects).filter((p) => ["led", "resistor", "buzzer"].includes(p.type));
  if (!outputsParts.length && objects.length) outputsParts = objects.filter((p) => ["led", "resistor", "buzzer"].includes(p.type));

  // Special patterns that define their own parts
  if (kinds.has("traffic")) return trafficLight(state, frame, ctx, out, say);
  if (kinds.has("doorbell")) { kinds.add("beep"); kinds.add("hold"); trigger = "button"; b.frequency = b.frequency || 880; b.continuous = true; }
  if (kinds.has("alarm")) { kinds.add("beep"); kinds.add("strobe"); b.frequency = b.frequency || 2500; b.periodMs = b.periodMs || 300; }
  const wantsBeep = kinds.has("beep") || outputsParts.some((p) => p.type === "buzzer");
  if (wantsBeep && !outputsParts.some((p) => p.type === "buzzer")) {
    let bz = state.parts.find((p) => p.type === "buzzer");
    if (!bz) {
      bz = addPart(state, "buzzer");
      const blk = newBlock(state, "buzzer", { part: bz.id });
      blk.pin = allocPin(state, BUZZER_ORDER);
      say(`Added piezo buzzer ${bz.name} on ${blk.pin}.`);
      created.push(bz);
    }
    if (kinds.has("beep") && !outputsParts.some((p) => p.type === "led")) outputsParts = [bz];
    else outputsParts.push(bz);
  }

  // No outputs named: use every LED channel, or make one.
  if (!outputsParts.length) {
    const leds = state.blocks.filter((x) => x.kind === "led" || x.kind === "resistor").map((x) => partById(state, x.led || x.resistor));
    if (leds.length) outputsParts = leds;
    else if (!kinds.has("off") && !kinds.has("speed") && !(kinds.has("doorbell") && !kinds.has("blink"))) {
      const palette = kinds.has("police") ? ["red", "blue"] : kinds.has("disco") ? ["red", "green", "blue", "yellow"] : kinds.has("nightlight") ? ["white"] : kinds.has("alarm") ? ["red"] : ["red", "green", "yellow", "blue"];
      const n = kinds.has("police") ? 2 : kinds.has("disco") ? 4 : kinds.has("alternate") ? 2 : kinds.has("chase") ? 4 : 1;
      for (let i = 0; i < n; i++) {
        const r = createLed(state, palette[i % palette.length], { pwm: kinds.has("fade") || kinds.has("brightness") || kinds.has("nightlight") }, say);
        outputsParts.push(r.led); created.push(r.led);
      }
      say(`Added ${outputsParts.map((p) => `${p.name} (${p.attrs.color})`).join(", ")} with 220 Ω resistors.`);
    }
  }

  // An alarm flashes the LEDs already on the bench before adding a new one.
  if (kinds.has("alarm") && !outputsParts.some((p) => p.type === "led" || p.type === "resistor")) {
    for (const x of state.blocks.filter((x) => x.kind === "led" || x.kind === "resistor")) outputsParts.push(partById(state, x.led || x.resistor));
  }
  {
    const ledsNow = outputsParts.filter((p) => p.type === "led" || p.type === "resistor").length;
    const extra = kinds.has("disco") && ledsNow < 3 ? ["green", "blue", "yellow", "red"].slice(0, 4 - ledsNow)
      : kinds.has("police") && ledsNow === 1 ? ["blue"]
      : kinds.has("alarm") && ledsNow === 0 ? ["red"] : [];
    const added = [];
    for (const color of extra) { const r = createLed(state, color, {}, say); outputsParts.push(r.led); created.push(r.led); added.push(`${r.led.name} (${color})`); }
    if (added.length) say(`${kinds.has("disco") ? "Disco needs a few colours" : kinds.has("police") ? "Police lights need two LEDs" : "An alarm should flash too"}, so I added ${added.join(", ")}.`, "info");
  }

  // Resistors can't light up: complete each resistor-only channel with an LED.
  const completed = [];
  const finalOutputs = [];
  for (const p of outputsParts) {
    let blk = blockOfPart(state, p.id);
    if (!blk) {
      blk = newBlock(state, p.type === "buzzer" ? "buzzer" : p.type, p.type === "led" ? { led: p.id } : p.type === "resistor" ? { resistor: p.id } : { part: p.id });
      blk.pin = allocPin(state, p.type === "buzzer" ? BUZZER_ORDER : LED_PIN_ORDER);
    }
    if (blk.kind === "resistor" && !blk.led) {
      const led = addPart(state, "led", { color: "red" });
      blk.kind = "led"; blk.led = led.id;
      completed.push(`${led.name}↔${p.name}`);
      created.push(led);
    }
    if (!blk.pin) blk.pin = allocPin(state, pinOrderFor(blk.kind));
    if (!finalOutputs.includes(blk)) finalOutputs.push(blk);
  }
  if (completed.length) say(`Resistors can't light up on their own, so I put an LED in series with each one (${completed.join(", ")}).`, "info");
  const outIds = finalOutputs.map((x) => x.id);
  const ledBlocks = finalOutputs.filter((x) => x.kind === "led");
  const buzzBlocks = finalOutputs.filter((x) => x.kind === "buzzer");
  const names = (blocks) => blocks.map((x) => blockName(state, x)).join(", ");

  // Speed-only commands adjust existing timing ("make it faster")
  if ((kinds.has("speed") && kinds.size === 1) || (!kinds.size && b.speedFactor)) {
    const factor = b.speedFactor || (/\b(up|increase|more|quicken|double)\b/.test(frame.raw) ? 0.5 : /\b(down|decrease|reduce|less|halve)\b/.test(frame.raw) ? 2 : 1);
    let touched = 0;
    const scaleSteps = (t) => {
      if (t.gen) { t.gen.ms = Math.max(20, Math.round(b.periodMs || t.gen.ms * factor)); t.steps = patternSteps(t.gen, t.outputs.length); }
      else t.steps = t.steps.map((st) => ({ ...st, ms: Math.max(20, Math.round(b.periodMs || st.ms * factor)) }));
    };
    for (const t of state.tasks) {
      if (outIds.length && t.outputs && !t.outputs.some((id) => outIds.includes(id)) && !(t.output && outIds.includes(t.output))) continue;
      if (t.steps) { scaleSteps(t); touched++; }
      if (t.kind === "fade") { t.periodMs = Math.max(200, Math.round(t.periodMs * factor)); touched++; }
      if (t.kind === "beep" && t.onMs) { t.onMs = Math.max(20, Math.round(t.onMs * factor)); t.offMs = Math.max(20, Math.round(t.offMs * factor)); touched++; }
    }
    if (!touched && outIds.length) {
      for (const t of state.tasks) {
        if (t.steps) { scaleSteps(t); touched++; }
        if (t.kind === "fade") { t.periodMs = Math.max(200, Math.round(t.periodMs * factor)); touched++; }
        if (t.kind === "beep" && t.onMs) { t.onMs = Math.max(20, Math.round(t.onMs * factor)); t.offMs = Math.max(20, Math.round(t.offMs * factor)); touched++; }
      }
    }
    say(touched ? `Made it ${factor < 1 ? "faster" : "slower"} (×${(1 / factor).toFixed(2)} speed).` : "There's no running behaviour to speed up yet — try “make the LEDs blink” first.", touched ? "ok" : "warn");
    out.simulate = "restart";
    return out;
  }

  // "use the knob to control the blink speed": attach the pot to existing patterns.
  if (trigger === "potentiometer" && (kinds.has("speed") || /\b(speed|rate|tempo|fast|faster|slow|slower|frequency)\b/.test(frame.raw)) && !kinds.has("brightness")) {
    const pot = ensureTrigger(state, "potentiometer", triggerPart, say, created);
    const named = subjects.length || objects.length;
    let patterns = state.tasks.filter((t) => t.kind === "pattern" && (!named || t.outputs.some((id) => outIds.includes(id))));
    if (!patterns.length && ledBlocks.length) {
      removeOutputsFromTasks(state, outIds);
      const d = stepMs(b, "blink");
      const t = { id: newId(state, "t"), kind: "pattern", label: "blink", outputs: ledBlocks.map((x) => x.id), steps: [{ levels: ledBlocks.map(() => 1), ms: d }, { levels: ledBlocks.map(() => 0), ms: d }] };
      state.tasks.push(t);
      patterns = [t];
    }
    for (const t of patterns) t.speedPot = pot.id;
    orderTasks(state);
    say(`${blockName(state, pot)} now sets the speed of ${patterns.map((t) => t.label || "the pattern").join(", ")} (turn it from 0.2× to 3× the base timing).`);
    out.simulate = "start";
    return out;
  }

  // "make the button toggle the LEDs" while they already blink/fade: gate what's there.
  const EFFECTS = ["blink", "alternate", "chase", "fade", "on", "beep", "sos", "brightness", "traffic", "off"];
  if (trigger === "button" && ![...kinds].some((k) => EFFECTS.includes(k))) {
    const existing = state.tasks.filter((t) => t.kind !== "button" && ((t.outputs || []).some((id) => outIds.includes(id)) || outIds.includes(t.output)));
    if (existing.length) {
      const btn = ensureTrigger(state, "button", triggerPart, say, created);
      const ids = new Set(existing.map((t) => t.id));
      for (const t of state.tasks) if (t.kind === "button") t.controls = t.controls.filter((c) => !ids.has(c));
      state.tasks = state.tasks.filter((t) => t.kind !== "button" || t.controls.length);
      const mode = kinds.has("hold") ? "hold" : "toggle";
      state.tasks.push({ id: newId(state, "t"), kind: "button", button: btn.id, mode, controls: [...ids] });
      orderTasks(state);
      say(`${blockName(state, btn)} now ${mode === "toggle" ? "toggles" : "enables (while held)"} ${existing.map((t) => t.label || t.kind).join(", ")} on ${names(finalOutputs)}.`);
      rememberMention(ctx.discourse, finalOutputs.map((x) => partById(state, x.led || x.part || x.resistor)).filter(Boolean));
      out.simulate = "start";
      return out;
    }
  }

  // "turn them back on" after "turn everything off": resume what was running
  if (kinds.has("on") && kinds.size === 1 && state.parked?.length) {
    const live = new Set(state.blocks.map((x) => x.id));
    const resumed = state.parked.map((t) => ({ ...t, outputs: t.outputs ? t.outputs.filter((id) => live.has(id)) : t.outputs })).filter((t) => (t.outputs ? t.outputs.length : true));
    if (resumed.length && resumed.some((t) => (t.outputs || [t.output]).some((id) => outIds.includes(id)))) {
      removeOutputsFromTasks(state, resumed.flatMap((t) => t.outputs || [t.output]));
      state.tasks.push(...resumed);
      state.parked = [];
      orderTasks(state);
      say(`Back on — resumed ${resumed.map((t) => t.label || t.kind).join(", ")}.`);
      out.simulate = "start";
      return out;
    }
  }
  if (kinds.has("off")) {
    const touching = state.tasks.filter((t) => t.kind !== "button" && ((t.outputs || []).some((id) => outIds.includes(id)) || outIds.includes(t.output)));
    if (touching.length) state.parked = structuredClone(touching);
  }

  // Replace whatever was driving these outputs.
  removeOutputsFromTasks(state, outIds);
  const newTasks = [];
  const mk = (task) => { const t = { id: newId(state, "t"), ...task }; newTasks.push(t); return t; };
  let summary = "";

  if (kinds.has("off")) {
    summary = `${names(finalOutputs)} turned off`;
  } else if (trigger === "potentiometer" && (kinds.has("brightness") || kinds.has("toggle") || kinds.has("fade") || !kinds.has("blink"))) {
    const pot = ensureTrigger(state, "potentiometer", triggerPart, say, created);
    ensurePwm(state, ledBlocks, say);
    mk({ kind: "potBrightness", pot: pot.id, outputs: ledBlocks.map((x) => x.id) });
    summary = `${blockName(state, pot)} controls the brightness of ${names(ledBlocks)}`;
  } else if (kinds.has("fade")) {
    ensurePwm(state, ledBlocks, say);
    const period = b.periodMs ? b.periodMs * 2 : Math.round(2000 * (b.speedFactor || 1));
    mk({ kind: "fade", outputs: ledBlocks.map((x) => x.id), periodMs: Math.max(200, period), alternate: kinds.has("alternate") });
    summary = `${names(ledBlocks)} ${kinds.has("alternate") ? "cross-fade" : "fade in and out"} (${Math.max(200, period)} ms cycle)`;
  } else if (kinds.has("sos")) {
    const d = stepMs(b, "sos");
    const steps = [];
    const on = (n, ms) => { for (let i = 0; i < n; i++) { steps.push({ levels: ledBlocks.map(() => 1), ms }); steps.push({ levels: ledBlocks.map(() => 0), ms: d }); } };
    on(3, d); steps[steps.length - 1].ms = d * 3; on(3, d * 3); steps[steps.length - 1].ms = d * 3; on(3, d); steps[steps.length - 1].ms = d * 7;
    mk({ kind: "pattern", label: "SOS in Morse code", outputs: ledBlocks.map((x) => x.id), steps });
    summary = `${names(ledBlocks)} flash SOS in Morse code`;
  } else if (kinds.has("nightlight") && ledBlocks.length) {
    ensurePwm(state, ledBlocks, say);
    const duty = Math.round(255 * (b.level || 0.25));
    mk({ kind: "glow", outputs: ledBlocks.map((x) => x.id), duty });
    summary = `${names(ledBlocks)} glow softly at ${Math.round((duty / 255) * 100)}% — a night light`;
  } else if (ledBlocks.length && ["police", "strobe", "heartbeat", "disco", "chase", "alternate", "blink", "together", "speed"].some((k) => kinds.has(k))) {
    const bounce = /knight|back and forth|scanner|bounce|ping/.test(frame.raw);
    const n = ledBlocks.length;
    let kind = kinds.has("police") ? "police" : kinds.has("strobe") ? "strobe" : kinds.has("heartbeat") ? "heartbeat" : kinds.has("disco") ? "disco"
      : kinds.has("chase") && n > 1 ? (bounce ? "bounce" : "chase") : kinds.has("alternate") && n > 1 ? "alternate" : "blink";
    if (kind === "police" && n >= 2) {
      const recolored = [];
      ledBlocks.forEach((x, i) => { const led = partById(state, x.led); const want = i % 2 === 0 ? "red" : "blue"; if (led && led.attrs.color !== want) { led.attrs.color = want; led.colorName = want; recolored.push(`${led.name} ${want}`); } });
      if (recolored.length) say(`Police lights are red and blue, so I made ${recolored.join(", ")}.`, "info");
    }
    const base = b.periodMs || b.frequency ? stepMs(b, kind === "blink" ? "blink" : "alternate") : Math.round((GEN_MS[kind] || 500) * (b.speedFactor || 1));
    const gen = { kind, ms: Math.max(20, base) };
    const t = mk({ kind: "pattern", label: GEN_LABEL[kind === "blink" && n > 1 ? "together" : kind], gen, outputs: ledBlocks.map((x) => x.id), steps: patternSteps(gen, n) });
    if (b.times) t.cycles = Math.max(1, Math.round(b.times));
    const verb = { police: "flash like police lights", strobe: "strobe", heartbeat: "pulse like a heartbeat", disco: "flash in disco patterns", chase: "light up one after another", bounce: "scan back and forth", alternate: "blink alternately", blink: n > 1 ? "blink together" : "blink" }[kind];
    summary = `${names(ledBlocks)} ${verb}${b.times ? ` ${b.times} time${b.times > 1 ? "s" : ""}, then stop` : `, ${gen.ms} ms per step`}`;
  } else if (ledBlocks.length && (kinds.has("on") || kinds.has("toggle") || kinds.has("hold") || trigger === "button")) {
    mk({ kind: "steady", outputs: ledBlocks.map((x) => x.id), level: 1 });
    summary = `${names(ledBlocks)} on`;
  }
  if (buzzBlocks.length) {
    for (const bz of buzzBlocks) {
      const continuous = b.continuous || (trigger === "button" && !/beep|beeps|beeping/.test(frame.raw));
      const freq = b.frequency && b.frequency > 50 ? b.frequency : 2000;
      const period = b.periodMs || Math.round(800 * (b.speedFactor || 1));
      const on = Math.max(30, Math.min(250, Math.round(period / 3)));
      mk({ kind: "beep", output: bz.id, freq, onMs: continuous ? 0 : on, offMs: continuous ? 0 : Math.max(30, period - on) });
      summary += `${summary ? "; " : ""}${blockName(state, bz)} ${continuous ? `sounds a ${freq} Hz tone` : `beeps at ${freq} Hz`}`;
    }
  }

  if (trigger === "button" && newTasks.length) {
    const btn = ensureTrigger(state, "button", triggerPart, say, created);
    const mode = kinds.has("hold") ? "hold" : "toggle";
    state.tasks.push(...newTasks);
    const bt = { id: newId(state, "t"), kind: "button", button: btn.id, mode, controls: newTasks.map((t) => t.id) };
    state.tasks.push(bt);
    summary = `${blockName(state, btn)} ${mode === "toggle" ? "toggles" : "activates (while held)"}: ${summary}`;
  } else {
    state.tasks.push(...newTasks);
  }
  // speed knob: "use the pot to control the blink speed"
  if (trigger === "potentiometer" && kinds.has("blink") && newTasks.some((t) => t.kind === "pattern")) {
    const pot = ensureTrigger(state, "potentiometer", triggerPart, say, created);
    for (const t of newTasks) if (t.kind === "pattern") t.speedPot = pot.id;
    summary += ` — ${blockName(state, pot)} sets the speed`;
  }
  orderTasks(state);
  if (summary) say(`${summary[0].toUpperCase()}${summary.slice(1)}.`);
  const mentioned = finalOutputs.map((x) => partById(state, x.led || x.part || x.resistor)).filter(Boolean);
  rememberMention(ctx.discourse, mentioned);
  out.created.push(...created.map((p) => p.id));
  out.focus = mentioned.map((p) => p.id);
  out.simulate = "start";
  return out;
}

function ensureTrigger(state, type, part, say, created) {
  if (part) { const blk = blockOfPart(state, part.id); if (blk) { if (!blk.pin) blk.pin = allocPin(state, pinOrderFor(blk.kind)); return blk; } }
  const existing = state.blocks.find((x) => x.kind === (type === "button" ? "button" : "pot"));
  if (existing) { if (!existing.pin) existing.pin = allocPin(state, pinOrderFor(existing.kind)); return existing; }
  const p = addPart(state, type);
  const kind = type === "button" ? "button" : "pot";
  const blk = newBlock(state, kind, { part: p.id });
  blk.pin = allocPin(state, pinOrderFor(kind));
  created.push(p);
  say(`Added ${p.name} (${p.label.toLowerCase()}) on ${blk.pin}.`);
  return blk;
}

function trafficLight(state, frame, ctx, out, say) {
  const want = ["red", "yellow", "green"];
  const ledBlocks = state.blocks.filter((x) => x.kind === "led");
  const chosen = [];
  for (const color of want) {
    let blk = ledBlocks.find((x) => partById(state, x.led)?.attrs.color === color && !chosen.includes(x));
    if (!blk) { const r = createLed(state, color, {}, say); blk = r.block; }
    chosen.push(blk);
  }
  removeOutputsFromTasks(state, chosen.map((x) => x.id));
  const s = frame.behaviour?.speedFactor || 1;
  const steps = [
    { levels: [1, 0, 0], ms: Math.round(3000 * s) },
    { levels: [0, 0, 1], ms: Math.round(3000 * s) },
    { levels: [0, 1, 0], ms: Math.round(1000 * s) },
  ];
  state.tasks.push({ id: newId(state, "t"), kind: "pattern", label: "traffic light", outputs: chosen.map((x) => x.id), steps });
  orderTasks(state);
  say(`Traffic light: ${chosen.map((x) => `${blockName(state, x)} ${partById(state, x.led).attrs.color} on ${x.pin}`).join(", ")} — red 3 s → green 3 s → yellow 1 s.`);
  out.simulate = "start";
  out.focus = chosen.map((x) => x.led);
  rememberMention(ctx.discourse, chosen.map((x) => partById(state, x.led)));
  return out;
}

// ---------------------------------------------------------------------------------------

function doQuery(state, frame, ctx, out, say, resolveList) {
  const q = frame.query;
  const parts = state.parts.filter((p) => p.type !== "arduino" && p.type !== "breadboard");
  if (!parts.length) { say("The bench is empty. Try “add 2 LEDs and make them blink alternately”.", "info"); return out; }
  const { found } = resolveList(frame.targets);
  if (q === "count") {
    const np = frame.targets[0];
    const n = parts.filter((p) => !np?.noun || np.noun.type === "*" || p.type === np.noun.type).length;
    say(`There ${n === 1 ? "is" : "are"} ${n} ${np?.noun && np.noun.type !== "*" ? ECAD_PARTS[np.noun.type]?.label.toLowerCase() + (n === 1 ? "" : "s") : "parts"}.`, "info");
    return out;
  }
  if (q === "electrical") {
    const targets = found.length ? found : parts.filter((p) => p.type === "led");
    if (!ctx.simSnapshot) { say("Run the simulation first and I'll measure it.", "info"); return out; }
    for (const p of targets) {
      const led = p.type === "led" ? p : partById(state, blockOfPart(state, p.id)?.led);
      const s = led && ctx.simSnapshot.leds?.[led.id];
      if (s) say(`${led.name}: ${(s.current * 1000).toFixed(1)} mA, ${s.vd.toFixed(2)} V across it — ${s.on ? "lit" : "off"} right now (20 mA is the LED's limit).`, "info");
    }
    return out;
  }
  if (q === "freepins") {
    const used = new Set(state.blocks.map((b) => b.pin).filter(Boolean));
    const free = ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13"].filter((pin) => !used.has(pin));
    const freeA = ["A0", "A1", "A2", "A3", "A4", "A5"].filter((pin) => !used.has(pin));
    say(`Free digital pins: ${free.join(", ") || "none"} (PWM-capable: ${free.filter((x) => PWM_PINS.includes(x)).join(", ") || "none"}). Free analog pins: ${freeA.join(", ") || "none"}. In use: ${[...used].join(", ") || "nothing yet"}.`, "info");
    return out;
  }
  if (q === "explain") {
    const info = blockInfoFor(state);
    if (!state.tasks.length) { say("The code only sets up the pins right now — nothing is animated. Try “make the LEDs blink”.", "info"); return out; }
    say(`The sketch runs these behaviours side by side using millis() timers (no delay(), so nothing blocks):`, "info");
    for (const t of state.tasks) say(`• ${describeTaskPlain(t, info)}`, "info");
    return out;
  }
  if (q === "why") {
    const targets = found.length ? found : parts.filter((p) => p.type === "led");
    for (const p of targets) {
      const b = blockOfPart(state, p.id);
      const led = p.type === "led" ? p : partById(state, b?.led);
      const reasons = [];
      if (!b?.pin) reasons.push("it isn't connected to an Arduino pin (say “connect it to pin 9”)");
      if (led?.attrs.reversed) reasons.push("it's inserted backwards, so no current flows (say “flip it”)");
      if (b && !state.tasks.some((t) => (t.outputs || []).includes(b.id) || t.output === b.id)) reasons.push("no behaviour drives it, so its pin stays LOW (say “make it blink”)");
      const gate = state.tasks.find((t) => t.kind === "button" && t.controls.some((c) => state.tasks.find((x) => x.id === c && (x.outputs || []).includes(b?.id))));
      if (gate) reasons.push(`it only runs when ${blockName(state, state.blocks.find((x) => x.id === gate.button))} is ${gate.mode === "toggle" ? "pressed to toggle it on" : "held down"}`);
      if (b?.kind === "led" && (b.noResistor || !b.resistor)) reasons.push("there's no resistor — it may have burned out from too much current");
      const s = led && ctx.simSnapshot?.leds?.[led.id];
      if (s?.on && !reasons.length) say(`${p.name} is working — ${(s.current * 1000).toFixed(1)} mA right now. If it looks off, it may be in the dark half of its pattern.`, "info");
      else if (!ctx.simRunning && !reasons.length) say(`${p.name} looks fine — the simulation is just paused. Press ▶ Run.`, "info");
      else say(reasons.length ? `${p.name}: ${reasons.join("; ")}.` : `${p.name} looks correctly wired and driven.`, "info");
    }
    return out;
  }
  const targets = found.length ? found : parts;
  for (const p of targets) {
    const b = blockOfPart(state, p.id);
    const extra = p.type === "resistor" || p.type === "potentiometer" ? ` ${formatOhms(p.attrs.value)}` : p.type === "led" ? ` ${p.attrs.color}` : "";
    say(`${p.name}${extra}: ${b?.pin ? `connected to ${b.pin}` : "not connected"}${b?.kind === "led" && b.resistor && p.type === "led" ? ` through ${partById(state, b.resistor)?.name}` : ""}.`, "info");
  }
  return out;
}

// Static design checks shown in the Checks panel.
export function checkDesign(state, layout) {
  const issues = [];
  for (const b of state.blocks) {
    const name = blockName(state, b);
    if (!b.pin) issues.push({ level: "warn", text: `${name} isn't connected to the Arduino.` });
    if (b.kind === "resistor") issues.push({ level: "info", text: `${name}'s far end is open — add an LED to complete the circuit.` });
    if (b.kind === "led" && (b.noResistor || !b.resistor) && b.pin) issues.push({ level: "error", text: `${name} has no current-limiting resistor; expect ~${Math.round((5 - (LED_COLORS[partById(state, b.led)?.attrs.color]?.vf || 2)) / 37 * 1000)} mA (max 20 mA).` });
    if (b.kind === "led" && partById(state, b.led)?.attrs.reversed) issues.push({ level: "warn", text: `${name} is inserted backwards and will never light.` });
  }
  for (const t of state.tasks) {
    if ((t.kind === "fade" || t.kind === "potBrightness") && t.outputs.some((id) => { const b = state.blocks.find((x) => x.id === id); return b && b.pin && !PWM_PINS.includes(b.pin); })) issues.push({ level: "warn", text: "A fading output is on a non-PWM pin." });
  }
  for (const w of layout?.warnings || []) if (!issues.some((i) => i.text.includes(w.text))) issues.push({ level: "error", text: w.text });
  if (!issues.length && state.blocks.length) issues.push({ level: "ok", text: "No wiring problems found." });
  return issues;
}

// Plain-English explanation of a behaviour task (for "what does the code do?").
function describeTaskPlain(t, info) {
  const n = (ids) => ids.map((id) => info.get(id)?.name).filter(Boolean).join(", ");
  if (t.kind === "pattern") {
    const total = t.steps.reduce((s, x) => s + x.ms, 0);
    return `${n(t.outputs)}: ${t.label} — ${t.steps.length} steps repeating every ${total} ms${t.cycles ? `, ${t.cycles} times then off` : ""}${t.speedPot ? `; ${info.get(t.speedPot)?.name} scales the speed` : ""}.`;
  }
  if (t.kind === "button") return `${info.get(t.button)?.name} is read with debouncing; ${t.mode === "toggle" ? "each press switches" : "holding it runs"} the behaviour(s) it controls.`;
  if (t.kind === "potBrightness") return `${info.get(t.pot)?.name} is read with analogRead (0–1023) and sets the PWM brightness (0–255) of ${n(t.outputs)}.`;
  return describeTaskBase(t, info) + ".";
}
