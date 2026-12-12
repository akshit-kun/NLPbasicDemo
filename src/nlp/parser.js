// Stage 2 of the language pipeline: tokens -> clauses -> semantic frames.
//
// A frame is a domain-neutral description of one instruction:
//   { intent, targets:[NP], relation:{type, landmarks:[NP], distance}, destination, attrs,
//     behaviour, pins, direction, angle, ... }
// The executors (cad/engine.js, ecad/engine.js) resolve the NPs against the scene.

import { tokenize } from "./tokenize.js";
import { COLORS } from "./lexicon.js";

const HARD_SEPARATORS = new Set([".", "then", "and then", "after that", "afterwards", "after this", "next", "finally", "lastly", "followed by", "firstly", "secondly"]);
const NP_START = new Set(["det", "num", "ord", "pron", "color", "material", "size", "noun", "pin"]);

// ---------------------------------------------------------------------------------------
// Clause segmentation

function isVerbish(t) { return t.cat === "verb" && !t.weak; }

function segment(tokens) {
  const segments = [];
  let current = { tokens: [], boundary: null };
  let protectAnd = 0; // "between A and B"
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.cat === "rel" && t.value === "between") protectAnd = 1;
    if (t.cat === "sep") {
      if (current.tokens.length) segments.push(current);
      current = { tokens: [], boundary: t.hard || HARD_SEPARATORS.has(t.value) ? "hard" : "soft" };
      protectAnd = 0;
      continue;
    }
    if (t.cat === "and") {
      const prev = tokens[i - 1];
      const next = tokens[i + 1];
      if (protectAnd) { protectAnd = 0; current.tokens.push(t); continue; }
      // lists of pins / numbers: "pins 2 and 3", "5 and 6"
      if (prev && next && ["pin", "num"].includes(prev.cat) && ["pin", "num"].includes(next.cat)) { current.tokens.push(t); continue; }
      if (current.tokens.length) segments.push(current);
      current = { tokens: [], boundary: "and" };
      continue;
    }
    current.tokens.push(t);
  }
  if (current.tokens.length) segments.push(current);
  return segments;
}

const has = (seg, cat, value) => seg.tokens.some((t) => t.cat === cat && (value === undefined || t.value === value));
const hasNounish = (seg) => seg.tokens.some((t) => t.cat === "noun" || t.cat === "pron");
const relIndex = (seg) => seg.tokens.findIndex((t) => t.cat === "rel" && !t.by);
function clauseHasVerb(seg) {
  if (seg.tokens.some(isVerbish)) return true;
  const first = seg.tokens[0];
  return first?.cat === "behav" && hasNounish(seg); // "and blink them"
}

function mergeSegments(segments) {
  const out = [...segments];
  for (let i = out.length - 1; i >= 1; i--) {
    const R = out[i];
    const L = out[i - 1];
    if (R.boundary === "hard") continue;
    if (clauseHasVerb(R)) continue;
    const andTok = { cat: "and" };
    const rFirst = R.tokens[0];
    const lLast = L.tokens[L.tokens.length - 1];
    const lHasRel = relIndex(L) >= 0 || has(L, "to");
    const rRel = relIndex(R);
    const rNounBeforeRel = rRel > 0 && R.tokens.slice(0, rRel).some((t) => t.cat === "noun" || t.cat === "pron");
    const rOnlyModifiers = !hasNounish(R) && !has(R, "rel") && R.tokens.every((t) => ["behav", "speed", "qty", "every", "color", "material", "cmp", "size", "mult", "num", "x", "times", "dim", "spin", "as", "word", "to", "interval", "dir", "for"].includes(t.cat));
    const lNoNoun = !hasNounish(L) && L.tokens.some((t) => ["color", "material", "size", "num", "det"].includes(t.cat));
    const pinList = rFirst && ["pin", "num"].includes(rFirst.cat) && lLast && ["pin", "num", "qty"].includes(lLast.cat) && !hasNounish(R);
    const rIsPinTarget = rFirst && rFirst.cat === "pin";
    let merge = false;
    if (pinList || rOnlyModifiers) merge = true;
    else if (!lHasRel && rRel >= 0 && rNounBeforeRel) merge = true; // "a lamp and a book on the table"
    else if (lNoNoun && hasNounish(R)) merge = true; // "red and blue leds"
    else if (has(L, "verb", "connect") && !has(L, "to") && (has(R, "to") || rIsPinTarget)) merge = true;
    else if (has(L, "verb", "swap") && hasNounish(R)) merge = true; // "swap the chair and the lamp" // "connect the led and resistor to pin 9"
    if (merge) {
      out.splice(i - 1, 2, { tokens: [...L.tokens, andTok, ...R.tokens], boundary: L.boundary });
    } else {
      R.inheritVerb = true;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Noun phrases

function parseNP(tokens, start) {
  const np = { det: null, count: null, ordinal: null, pronoun: null, noun: null, colors: [], material: null, sizeWord: null, dims: {}, value: null, name: null, plural: false, text: [] };
  let i = start;
  let sawHead = false;
  let pendingNum = null;
  while (i < tokens.length) {
    const t = tokens[i];
    if (sawHead) {
      // post-modifiers: "resistor of 220 ohm", "led in red", "table named bob"
      if (t.cat === "qty" && t.kind === "ohm") { np.value = t.value; np.text.push(t.text); i++; continue; }
      if (t.cat === "of" && tokens[i + 1]?.cat === "qty" && tokens[i + 1].kind === "ohm") { np.value = tokens[i + 1].value; i += 2; continue; }
      if (t.cat === "named" && tokens[i + 1]) { np.name = tokens[i + 1].text; i += 2; continue; }
      if (t.cat === "num" && np.noun && Number.isInteger(t.value) && t.value < 100 && np.index == null && np.count == null && !["x", "times", "unit"].includes(tokens[i + 1]?.cat)) { np.index = t.value; np.text.push(t.text); i++; continue; }
      if (t.cat === "color" && np.noun?.domain === "ecad" && np.noun?.type === "led") { np.postColors = [...(np.postColors || []), t.value]; i++; continue; }
      break;
    }
    if (t.cat === "det") {
      if (t.repeat || (t.value === "another" && /more|another/.test(t.text))) np.repeat = true;
      if (np.det && np.det !== "def" && t.value === "def") { i++; continue; }
      np.det = t.value === "other" && np.det === "def" ? "other" : (np.det === "all" && t.value === "def" ? "all" : t.value);
      if (t.every) np.det = "all";
      np.text.push(t.text); i++; continue;
    }
    if (t.cat === "num") {
      // "2 of the leds"
      if (tokens[i + 1]?.cat === "of") { np.count = t.value; np.subset = true; np.text.push(t.text); i += 2; continue; }
      // "2 x 3 x 1 m" dimensions inside the NP
      if (tokens[i + 1]?.cat === "x") break;
      pendingNum = t.value;
      np.count = t.value;
      np.text.push(t.text); i++; continue;
    }
    if (t.cat === "ord") { np.ordinal = t.value; np.text.push(t.text); i++; continue; }
    if (t.cat === "word" && (np.det || np.colors.length || np.ordinal) && tokens[i + 1] && ["noun", "word", "color", "material"].includes(tokens[i + 1].cat)) { np.adjectives = [...(np.adjectives || []), t.value]; np.text.push(t.text); i++; continue; }
    if (t.cat === "dir" && np.det && tokens[i + 1]?.cat === "noun") { np.adjectives = [...(np.adjectives || []), t.text]; np.text.push(t.text); i++; continue; }
    if (t.cat === "color") { np.colors.push(t.value); np.text.push(t.text); i++; continue; }
    if (t.cat === "material") { np.material = t.value; np.text.push(t.text); i++; continue; }
    if (t.cat === "size" || (t.cat === "dim" && tokens[i + 1] && ["noun", "color", "material", "size"].includes(tokens[i + 1].cat))) { np.sizeWord = t.cat === "size" ? t.value : 1.25; np.text.push(t.text); i++; continue; }
    if (t.cat === "qty" && t.kind === "ohm") { np.value = t.value; np.text.push(t.text); i++; continue; }
    if (t.cat === "qty" && t.kind === "length" && tokens[i + 1]?.cat === "dim") { np.dims[tokens[i + 1].value] = t.value; np.text.push(t.text, tokens[i + 1].text); i += 2; continue; }
    if (t.cat === "qty" && t.kind === "length" && (tokens[i + 1]?.cat === "noun" || tokens[i + 1]?.cat === "material" || tokens[i + 1]?.cat === "color")) { np.dims.auto = t.value; np.text.push(t.text); i++; continue; }
    if (t.cat === "noun") {
      np.noun = t.value;
      np.plural = t.value.plural || (np.count != null && np.count > 1);
      sawHead = true;
      np.text.push(t.text); i++; continue;
    }
    if (t.cat === "pron") {
      if (t.value === "single" && t.text === "one" && (np.colors.length || np.det || np.ordinal || np.sizeWord)) {
        np.pronoun = "one"; // "the red one"
      } else if (np.det === "all" && t.value === "group") {
        np.pronoun = "group";
      } else if (np.det || np.colors.length || np.count != null) {
        // "these two", "both of them"
        np.pronoun = t.value;
      } else {
        np.pronoun = t.value;
      }
      if (t.text === "both" || t.text === "both of them" || t.text === "the two" || t.text === "the pair") np.count = 2;
      sawHead = true;
      np.text.push(t.text); i++; continue;
    }
    break;
  }
  if (i === start) return null;
  if (!np.noun && np.det === "another") np.repeat = true;
  if (!np.noun && !np.pronoun) {
    // determiner-only like "all" / "everything", or adjectives without head: "the red", "another"
    if (np.det === "all") np.pronoun = "all";
    else if (np.det === "another" || np.det === "other") np.pronoun = "one";
    else if (np.colors.length || np.sizeWord || np.material || np.ordinal) np.pronoun = "one";
    else if (pendingNum != null) return null; // bare number, not an NP
    else if (np.det === "def" || np.det === "indef") return null;
  }
  np.text = np.text.join(" ");
  return { np, next: i };
}

function parseNPList(tokens, start) {
  const list = [];
  let i = start;
  while (i < tokens.length) {
    const r = parseNP(tokens, i);
    if (!r) break;
    list.push(r.np);
    i = r.next;
    if (tokens[i]?.cat === "and" && tokens[i + 1] && NP_START.has(tokens[i + 1].cat) && tokens[i + 1].cat !== "pin") { i++; continue; }
    break;
  }
  // Borrow the head noun for adjective-only items: "a red and a blue led"
  const lastHead = [...list].reverse().find((np) => np.noun);
  for (const np of list) {
    if (!np.noun && np.pronoun === "one" && lastHead && !np.det?.startsWith("def") && (np.det === "indef" || np.count != null || np.colors.length)) {
      if (list.indexOf(np) < list.indexOf(lastHead)) { np.noun = lastHead.noun; np.pronoun = null; }
    }
  }
  return { list, next: i };
}

// ---------------------------------------------------------------------------------------
// Frame construction

function emptyFrame(raw) {
  return {
    intent: null, verbText: null, targets: [], relation: null, destination: null, source: null,
    attrs: {}, behaviour: null, pins: [], direction: null, amount: null, angle: null, view: null, mode: null,
    format: null, query: null, rename: null, without: [], with: [], negated: false, raw,
  };
}

function tokenText(tokens) { return tokens.map((t) => t.text).filter(Boolean).join(" "); }

function dimOf(t) {
  if (!t) return null;
  if (t.cat === "dim") return t.value;
  const alt = t.alts?.find((a) => a.cat === "dim");
  return alt ? alt.value : null;
}

function readQuantities(tokens, frame) {
  // Dimensions: "120 x 60 x 75 cm", "2 x 1 m"
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if ((t.cat === "num" || t.cat === "qty") && tokens[i + 1]?.cat === "x" && (tokens[i + 2]?.cat === "num" || tokens[i + 2]?.cat === "qty")) {
      const parts = [t];
      let j = i + 1;
      while (tokens[j]?.cat === "x" && (tokens[j + 1]?.cat === "num" || tokens[j + 1]?.cat === "qty")) { parts.push(tokens[j + 1]); j += 2; }
      const unitTok = parts.find((p) => p.cat === "qty" && p.kind === "length");
      if (!unitTok && tokens[j - 1]?.cat === "num" && tokens[i - 1]?.cat !== "num") {
        // "2x bigger" is a multiplier, not a dimension
        if (parts.length === 1) continue;
      }
      const factor = unitTok ? unitTok.value / unitTok.raw : 0.01; // default cm
      const values = parts.map((p) => (p.cat === "qty" ? p.value : p.value * factor));
      if (parts.length >= 2) {
        frame.attrs.dims = { ...(frame.attrs.dims || {}) };
        values.slice(0, 3).forEach((v, k) => (frame.attrs.dims[k] = v));
        if (parts.length === 2) delete frame.attrs.dims[2];
        tokens.splice(i, j - i);
        i--;
      }
    }
  }
  // "2x bigger", "3 times larger", "twice as big", "half the size", "50% bigger"
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const n1 = tokens[i + 1];
    const n2 = tokens[i + 2];
    if (t.cat === "num" && (n1?.cat === "x" || n1?.cat === "times") && (n2?.cat === "cmp" || n2?.cat === "size" || n2?.cat === "as")) {
      frame.attrs.scale = n2.cat === "cmp" && n2.value < 1 ? 1 / t.value : t.value;
      tokens.splice(i, 3);
      i--;
      continue;
    }
    if (t.cat === "mult") {
      frame.attrs.scale = t.value;
      let j = i + 1;
      while (tokens[j] && ["as", "size", "cmp", "det", "dim", "word", "of"].includes(tokens[j].cat) && j < i + 4) j++;
      tokens.splice(i, j - i);
      i--;
      continue;
    }
    if (t.cat === "qty" && t.kind === "percent" && (n1?.cat === "cmp")) {
      frame.attrs.scale = n1.value >= 1 ? 1 + t.value / 100 : 1 - t.value / 100;
      tokens.splice(i, 2);
      i--;
      continue;
    }
    if (t.cat === "cmp") {
      frame.attrs.scale = frame.attrs.scale ?? t.value;
      frame.attrs.scaleAxis = ["taller", "higher", "shorter"].includes(t.text) ? 2 : ["wider", "narrower"].includes(t.text) ? 0 : ["longer"].includes(t.text) ? 0 : null;
    }
  }
  // Dimension words: "120 cm wide", "width 120 cm", "2 m tall", "height of 90cm"
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.cat === "qty" && t.kind === "length" && dimOf(tokens[i + 1]) != null) {
      frame.attrs.dims = { ...(frame.attrs.dims || {}), [dimOf(tokens[i + 1])]: t.value };
      tokens.splice(i, 2);
      i--;
      continue;
    }
    if (dimOf(t) != null && (t.cat === "dim" || ["width", "height", "depth", "length"].includes(t.text))) {
      let j = i + 1;
      while (tokens[j] && ["of", "to", "as", "word"].includes(tokens[j].cat) && j < i + 3) j++;
      if (tokens[j]?.cat === "qty" && tokens[j].kind === "length") {
        frame.attrs.dims = { ...(frame.attrs.dims || {}), [dimOf(t)]: tokens[j].value };
        tokens.splice(i, j - i + 1);
        i--;
      }
    }
  }
}

function readBehaviour(tokens, frame) {
  const kinds = tokens.filter((t) => t.cat === "behav").map((t) => t.value);
  if (!kinds.length && !(tokens.some((t) => t.cat === "speed") && frame.intent === "behaviour")) return;
  const b = { kinds: [...new Set(kinds)], periodMs: null, speedFactor: null, durationMs: null, frequency: null, trigger: null };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.cat === "qty" && t.kind === "time") {
      const prev = tokens[i - 1];
      if (prev?.cat === "for") b.durationMs = t.value; else b.periodMs = t.value;
    }
    if (t.cat === "every" && tokens[i + 1]?.cat === "num") b.periodMs = tokens[i + 1].value * 1000;
    if (t.cat === "qty" && t.kind === "freq") b.frequency = t.value;
    if (t.cat === "speed") b.speedFactor = (b.speedFactor || 1) * t.value;
  }
  if (kinds.includes("hold")) b.trigger = "button";
  if (tokens.some((t) => t.cat === "cond") || kinds.includes("hold")) {
    const btn = tokens.find((t) => t.cat === "noun" && t.value.type === "button");
    const pot = tokens.find((t) => t.cat === "noun" && t.value.type === "potentiometer");
    if (btn) b.trigger = "button";
    if (pot) b.trigger = "potentiometer";
  }
  if (tokens.some((t) => t.cat === "noun" && t.value.type === "potentiometer") && (kinds.includes("brightness") || kinds.includes("fade") || kinds.includes("toggle") || kinds.includes("speed") || tokens.some((t) => t.cat === "speed"))) b.trigger = "potentiometer";
  frame.behaviour = b;
}

function resolveVerb(tokens, vIndex, prevFrame) {
  const v = tokens[vIndex];
  const after = tokens.slice(vIndex + 1);
  const firstNP = parseNP(after, 0)?.np;
  const isNew = (np) => np && (np.det === "indef" || np.det === "another" || (np.count != null && np.det !== "def" && !np.pronoun && np.noun) || (!np.det && np.noun && !np.pronoun && !np.ordinal));
  const hasBehav = after.some((t) => t.cat === "behav");
  const hasRel = after.some((t) => t.cat === "rel" && !t.by);
  const hasAttr = after.some((t) => ["color", "material", "cmp", "mult", "qty", "dim", "size"].includes(t.cat));
  switch (v.value) {
    case "make":
      if (after.some((t) => t.cat === "scene")) return "scene";
      if (hasBehav) return "behaviour";
      if (firstNP && firstNP.index != null) return "modify";
      if (firstNP && !firstNP.det && firstNP.count == null && hasAttr) return "modify";
      if (after.some((t) => t.cat === "speed") && !after.some((t) => ["color", "material", "cmp", "mult", "dim", "size"].includes(t.cat))) return "behaviour";
      if (isNew(firstNP) && firstNP.noun) return "create";
      return "modify";
    case "set":
      if (tokens.some((t) => t.cat === "verb" && t.text === "set up")) return "create";
      if (hasRel) return isNew(firstNP) ? "create" : "move";
      if (hasBehav) return "behaviour";
      return "modify";
    case "turn":
      if (after.some((t) => t.cat === "qty" && t.kind === "angle") || after.some((t) => t.cat === "spin" || t.cat === "dir" || t.cat === "rel")) return "rotate";
      if (after.some((t) => t.cat === "color" || t.cat === "material")) return "modify";
      if (hasBehav) return "behaviour";
      return "rotate";
    case "place":
      if (isNew(firstNP)) return "create";
      if (!hasRel && hasAttr && !after.some((t) => t.cat === "dir")) return "modify";
      return "move";
    case "create":
      if (firstNP && (firstNP.pronoun || firstNP.det === "def") && !firstNP.count && hasRel) return "move";
      if (hasBehav && (!firstNP || !firstNP.noun)) return "behaviour";
      return "create";
    case "move":
      if (isNew(firstNP) && firstNP.det === "indef") return "create";
      return "move";
    case "modify":
      return "modify";
    case "stop":
      if (hasBehav) return "behaviour_stop";
      return "stop";
    case "simulate":
      // "run the leds" is not a thing; "start blinking" is a behaviour
      if (hasBehav) return "behaviour";
      return "simulate";
    case "query":
      return "query";
    default:
      return v.value;
  }
}

function buildFrame(clause, prevFrame) {
  const tokens = clause.tokens.filter((t) => t.cat !== "filler");
  const frame = emptyFrame(tokenText(tokens));
  if (!tokens.length) return null;

  // negation: "don't blink", "not on the table"
  if (tokens.some((t) => t.cat === "not")) frame.negated = true;

  readQuantities(tokens, frame);

  // "blink 3 times", "a table for 6", plus scene/need/arrangement/spot/amount words
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.cat === "num" && tokens[i + 1]?.cat === "times" && !["cmp", "size", "as"].includes(tokens[i + 2]?.cat)) { frame.times = t.value; tokens.splice(i, 2); i--; continue; }
    if (t.cat === "for" && tokens[i + 1]?.cat === "num") { frame.forCount = tokens[i + 1].value; tokens.splice(i, 2 + (tokens[i + 2]?.cat === "word" && /people|persons|guests|of us|seats|person/.test(tokens[i + 2].text) ? 1 : 0)); i--; continue; }
    if (t.cat === "need") frame.need = t.value;
    if (t.cat === "scene") frame.scene = t.value;
    if (t.cat === "arrange") frame.arrange = t.value;
    if (t.cat === "spot") frame.spot = t.value;
    if (t.cat === "amount") frame.amountWord = t.value;
  }

  // ---- verb
  let vIndex = tokens.findIndex(isVerbish);
  if (vIndex >= 0) {
    frame.verbText = tokens[vIndex].text;
    frame.intent = resolveVerb(tokens, vIndex, prevFrame);
    if (frame.intent === "behaviour_stop") { frame.intent = "behaviour"; frame.negated = true; }
  } else if (clause.inheritVerb && prevFrame) {
    frame.intent = prevFrame.intent === "behaviour" ? "behaviour" : prevFrame.intent;
    frame.verbText = prevFrame.verbText;
    frame.inherited = true;
    if (prevFrame.intent === "connect" && !tokens.some((t) => t.cat === "to")) frame.inheritTarget = true;
    vIndex = -1;
  }

  // ---- intents without arguments
  const all = tokens;
  const viewTok = all.find((t) => t.cat === "viewname");
  if (viewTok) frame.view = viewTok.value;
  const modeTok = all.find((t) => t.cat === "modename");
  if (modeTok && (frame.intent === "mode" || frame.intent === null || frame.intent === "view" || frame.intent === "create" || !modeTok.weak)) frame.mode = modeTok.value;
  const fmt = all.find((t) => t.cat === "format");
  if (fmt) frame.format = fmt.value;

  // ---- theme NPs (after the verb, or subject before a behaviour/relation when there's no verb)
  const body = vIndex >= 0 ? tokens.slice(vIndex + 1) : tokens;
  let k = 0;
  // skip leading adverbs/words
  while (k < body.length && ["word", "speed", "again", "as", "arrange", "amount", "spot", "scene", "need"].includes(body[k].cat) && !NP_START.has(body[k].cat)) k++;
  const themeStart = k;
  const theme = parseNPList(body, themeStart);
  frame.targets = theme.list;
  k = theme.next;

  // A "make it red / make the LEDs blink" theme might come after "make" + adjectives
  readBehaviour(body, frame);

  // ---- the rest: relations, 'to' phrases, attributes, pins, directions
  for (; k < body.length; k++) {
    const t = body[k];
    if (t.cat === "rel") {
      if (t.by && body[k + 1] && (body[k + 1].cat === "qty" || body[k + 1].cat === "num")) continue; // "by 20 cm"
      // "on the top of the shelf": skip the empty first relation
      if (body[k + 1]?.cat === "rel" || (body[k + 1]?.cat === "det" && body[k + 2]?.cat === "rel")) {
        if (t.value === "on" && /top/.test((body[k + 1]?.cat === "rel" ? body[k + 1] : body[k + 2]).text)) body[(body[k + 1]?.cat === "rel" ? k + 1 : k + 2)].topOf = true;
        continue;
      }
      const rel = { type: t.value, landmarks: [], distance: null, text: t.text };
      if (/top of/.test(t.text) || t.topOf) rel.surface = { top: true, adjectives: [] };
      // distance directly before: "50 cm to the left of"
      const prev = body[k - 1];
      if (prev && prev.cat === "qty" && prev.kind === "length") rel.distance = prev.value;
      const r = parseNPList(body, k + 1);
      rel.landmarks = r.list;
      // "on the second shelf of the bookshelf", "on the top shelf of it", "on the seat of the chair"
      if (r.list.length === 1 && body[r.next]?.cat === "of") {
        const r2 = parseNP(body, r.next + 1);
        if (r2) { rel.surface = { ordinal: r.list[0].ordinal, adjectives: r.list[0].adjectives || [], word: r.list[0].text }; rel.landmarks = [r2.np]; r.next = r2.next; }
      } else if (r.list.length === 1 && (r.list[0].adjectives || r.list[0].ordinal) && r.list[0].noun?.type === "bookshelf") {
        rel.surface = { ordinal: r.list[0].ordinal, adjectives: r.list[0].adjectives || [], word: r.list[0].text };
      }
      if (t.value === "between" && rel.landmarks.length < 2) {
        const r2 = parseNP(body, r.next + (body[r.next]?.cat === "and" ? 1 : 0));
        if (r2) { rel.landmarks.push(r2.np); r.next = r2.next; }
      }
      // "away from" with distance after: "2 m away from the wall"
      if (t.value === "from" && frame.relation === null && prev?.cat === "dir" && prev.away) rel.type = "away";
      if (t.value === "from") {
        // "from the table" — the source (for move/remove) unless it's "2m from the wall"
        if (prev && prev.cat === "qty") { rel.type = "near"; rel.distance = prev.value; frame.relation = rel; }
        else frame.source = rel;
      } else if (frame.intent === "delete" || frame.intent === "modify" || frame.intent === "select" || frame.intent === "query" || frame.intent === "rotate" || frame.intent === "duplicate" || (frame.relation && frame.destination === null && (frame.intent === "move"))) {
        if (frame.intent === "query" && !frame.relation) frame.relation = rel;
        else if (frame.intent === "rotate" && rel.type === "facing") frame.relation = rel;
        else if (frame.targets.length && !frame.targets[frame.targets.length - 1].filter) frame.targets[frame.targets.length - 1].filter = rel;
        else frame.relation = rel;
      } else if (!frame.relation) {
        frame.relation = rel;
      } else {
        frame.relation2 = rel;
      }
      k = r.next - 1;
      continue;
    }
    if (t.cat === "to") {
      const n = body[k + 1];
      if (!n) continue;
      if (n.cat === "pin") {
        let j = k + 1;
        while (body[j] && (body[j].cat === "pin" || (body[j].cat === "and" && body[j + 1]?.cat === "pin") || (body[j].cat === "num" && body[j - 1]?.cat === "and"))) {
          if (body[j].cat === "pin") frame.pins.push(body[j].value);
          if (body[j].cat === "num") frame.pins.push(`D${body[j].value}`);
          j++;
        }
        k = j - 1;
        continue;
      }
      if (n.cat === "num" && frame.intent === "connect") { frame.pins.push(`D${n.value}`); k++; continue; }
      if (n.cat === "color" || n.cat === "material" || n.cat === "qty") continue; // handled as attributes
      if ((n.cat === "det" && body[k + 2]?.cat === "dir") || n.cat === "dir") continue; // "to the left"
      const r = parseNPList(body, k + 1);
      if (r.list.length) {
        if (frame.intent === "rename") frame.rename = tokenText(body.slice(k + 1));
        else frame.destination = { type: "to", landmarks: r.list };
        k = r.next - 1;
      } else if (n.cat === "word" && (frame.intent === "rename" || frame.intent === "modify")) {
        frame.rename = tokenText(body.slice(k + 1).filter((x) => x.cat === "word" || x.cat === "noun"));
      }
      continue;
    }
    if (t.cat === "with" || t.cat === "without") {
      const r = parseNPList(body, k + 1);
      if (t.cat === "with") frame.with.push(...r.list); else frame.without.push(...r.list);
      if (r.list.length) k = r.next - 1;
      if (t.cat === "with" && r.list.length) {
        // optional relation back to the main object: "on it", "around it", "next to it"
        const n = body[r.next];
        let relType = null;
        if (n?.cat === "rel" && body[r.next + 1]?.cat === "pron") { relType = n.value; k = r.next + 1; }
        else if (n?.cat === "arrange") { relType = n.value; k = r.next; }
        frame.companions = [...(frame.companions || []), ...r.list.map((np) => ({ np, rel: relType }))];
      }
      continue;
    }
    if (t.cat === "pin") { frame.pins.push(t.value); continue; }
    if (t.cat === "behav" && frame.behaviour) {
      const r = parseNPList(body, k + 1);
      if (r.list.length) { frame.behaviour.objects = [...(frame.behaviour.objects || []), ...r.list]; k = r.next - 1; }
      continue;
    }
    if (t.cat === "verb" && t.value === "face") {
      const r = parseNPList(body, k + 1);
      if (r.list.length) { frame.relation = { type: "facing", landmarks: r.list }; frame.intent = "face"; k = r.next - 1; }
      continue;
    }
    if (t.cat === "named" && body[k + 1]) { frame.rename = tokenText(body.slice(k + 1)); break; }
  }

  // ---- attributes (anywhere in the clause, but not inside theme NPs — those stay on the NP)
  const themeTokens = new Set(body.slice(themeStart, theme.next));
  for (const t of body) {
    if (themeTokens.has(t)) continue;
    if (t.cat === "color") frame.attrs.color = t.value;
    if (t.cat === "material") frame.attrs.material = t.value;
    if (t.cat === "size" && !frame.attrs.scale) frame.attrs.sizeWord = t.value;
    if (t.cat === "qty" && t.kind === "ohm") frame.attrs.value = t.value;
    if (t.cat === "qty" && t.kind === "angle") frame.angle = t.value;
    if (t.cat === "qty" && t.kind === "length" && !frame.relation?.distance) frame.amount = frame.amount ?? t.value;
    if (t.cat === "qty" && t.kind === "percent" && frame.behaviour) frame.behaviour.level = t.value / 100;
    if (t.cat === "dir") frame.direction = t.value;
    if (t.cat === "spin") { frame.spin = t.value; if (t.flip) frame.flip = true; }
  }
  // "make it 2 m" style: a lone length with no dimension word
  if (frame.intent === "modify" && frame.amount && !frame.attrs.dims && !frame.direction) { frame.attrs.dims = { auto: frame.amount }; frame.amount = null; }
  // "make the table red": colour in the theme NP of a modify belongs to the frame
  if ((frame.intent === "modify") && frame.targets.length === 1) {
    const np = frame.targets[0];
    if (np.postColors?.length && !frame.attrs.color) { frame.attrs.color = np.postColors.pop(); }
    if (np.value && !frame.attrs.value) { frame.attrs.value = np.value; np.value = null; }
    if (Object.keys(np.dims).length && !frame.attrs.dims) { frame.attrs.dims = np.dims; np.dims = {}; }
  }
  if (frame.intent === "modify" && frame.targets.length === 0 && frame.attrs.color && prevFrame) frame.targets = [{ pronoun: "single", colors: [], dims: {}, text: "it" }];

  if (frame.relation && !frame.relation.landmarks.length && frame.relation.type !== "around") frame.relation = null;
  // merge post-head colours of new LEDs ("add 2 leds green")
  for (const np of frame.targets) if (np.postColors?.length && frame.intent !== "modify") { np.colors.push(...np.postColors); np.postColors = []; }
  if (frame.intent === "create" && frame.relation?.type === "facing" && frame.relation2) { frame.facing = frame.relation; frame.relation = frame.relation2; }
  else if (frame.relation2?.type === "facing") frame.facing = frame.relation2;

  // ---- new high-level intents
  if (frame.scene && (!frame.intent || ["create", "modify", "make", "move", "place"].includes(frame.intent))) frame.intent = "scene";
  if (!frame.arrange && /^(stack|pile)$/.test(frame.verbText || "") && !frame.relation && frame.targets.length && frame.targets.every((np) => np.pronoun || np.det === "def" || np.det === "all")) frame.arrange = "stack";
  if (frame.arrange && frame.intent !== "delete" && frame.intent !== "query" && frame.intent !== "scene") frame.intent = "arrange";
  if (!frame.intent && frame.need) frame.intent = "create";
  if (!frame.intent && frame.spot && frame.targets.length) frame.intent = frame.targets.some((np) => np.det === "indef" || (np.count && !np.det)) ? "create" : "move";
  if (!frame.intent && tokens.some((t) => t.cat === "speed")) {
    frame.intent = "behaviour";
    readBehaviour(body, frame);
  }
  if (frame.behaviour?.speedFactor && frame.amountWord === "small") frame.behaviour.speedFactor = frame.behaviour.speedFactor < 1 ? 0.8 : 1.25;
  if (frame.times && frame.behaviour) frame.behaviour.times = frame.times;
  // "rotate it 45" — a bare number in a rotation is degrees
  if ((frame.intent === "rotate" || frame.intent === "turn") && frame.angle == null) {
    const n = tokens.find((t, i) => t.cat === "num" && tokens[i - 1]?.cat !== "noun");
    if (n) frame.angle = n.value;
  }

  // ---- infer intent when there was no verb
  if (!frame.intent) {
    if (frame.behaviour?.kinds.length) frame.intent = "behaviour";
    else if (frame.view) frame.intent = "view";
    else if (frame.mode) frame.intent = "mode";
    else if (frame.pins.length && frame.targets.length) frame.intent = "connect";
    else if (frame.relation && frame.targets.length) frame.intent = frame.targets.some((np) => np.det === "indef" || (np.count && !np.det) || (!np.det && np.noun && !np.pronoun)) ? "create" : "move";
    else if ((frame.attrs.color || frame.attrs.scale || frame.attrs.dims || frame.attrs.value) && frame.targets.some((np) => np.det === "def" || np.pronoun)) frame.intent = "modify";
    else if (frame.targets.some((np) => np.noun && !np.pronoun && np.det !== "def")) frame.intent = "create";
    else if (frame.angle != null) frame.intent = "rotate";
    else if (frame.direction) frame.intent = "move";
    else return null;
  }
  if (frame.intent === "view" && !frame.view && frame.targets.length) frame.view = "focus";
  if (frame.intent === "mode" && !frame.mode) {
    if (frame.targets.some((np) => np.noun?.domain === "ecad")) frame.mode = "ecad";
  }
  if (frame.intent === "behaviour" && !frame.behaviour) readBehaviour(body, frame);
  if (frame.intent === "behaviour" && frame.behaviour && !frame.behaviour.kinds.length && frame.behaviour.speedFactor) frame.behaviour.kinds.push("speed");
  if (frame.intent === "rename" && !frame.rename) {
    const words = body.slice(theme.next).filter((t) => t.cat === "word" || t.cat === "noun");
    if (words.length) frame.rename = tokenText(words);
  }
  if (frame.intent === "query") {
    frame.query = classifyQuery(clause.tokens, frame);
    if (!frame.targets.length) {
      for (let q = 0; q < body.length; q++) {
        if (body[q].cat !== "noun") continue;
        let start = q;
        while (start > 0 && ["det", "color", "ord"].includes(body[start - 1].cat)) start--;
        const r = parseNP(body, start);
        if (r) { frame.targets.push(r.np); q = r.next - 1; }
      }
      if (frame.relation && frame.query === "relation") frame.targets = [];
    }
  }
  if (frame.intent === "move" && !frame.direction && !frame.relation && !frame.destination) {
    if (/^(lift|raise)$/.test(frame.verbText)) frame.direction = [0, 0, 1];
    if (/^(lower)$/.test(frame.verbText)) frame.direction = [0, 0, -1];
  }
  if (frame.intent === "rotate" && frame.relation?.type === "facing") frame.intent = "face";
  // "turn the chair towards the table" / "rotate the sofa to the tv"
  if (frame.intent === "rotate" && frame.angle == null && frame.destination && !frame.spin) { frame.intent = "face"; frame.relation = { type: "facing", landmarks: frame.destination.landmarks }; frame.destination = null; }
  if (frame.intent === "face" && !frame.relation && frame.destination) { frame.relation = { type: "facing", landmarks: frame.destination.landmarks }; frame.destination = null; }
  if (frame.intent === "face" && !frame.relation) {
    let st = theme.next;
    while (body[st] && ["word", "to", "rel"].includes(body[st].cat)) st++;
    const r = parseNPList(body, st);
    if (r.list.length) frame.relation = { type: "facing", landmarks: r.list };
  }
  return frame;
}

function classifyQuery(tokens, frame) {
  const text = tokens.map((t) => t.text).join(" ");
  if (/how many|count/.test(text)) return "count";
  if (/how far|distance/.test(text)) return "distance";
  if (/how (big|tall|high|wide|long)|size|dimension/.test(text)) return "size";
  if (/where/.test(text)) return "where";
  if (/why|not working|isn't|isnt|doesn't|doesnt|won't|wont/.test(text)) return "why";
  if (/current|voltage|volt|amp|bright|drawing|power/.test(text)) return "electrical";
  if (/(free|available|unused|spare|empty|open).*pin|pin.*(free|available|unused|spare|left)/.test(text)) return "freepins";
  if (/code|program|sketch|doing|do\b|explain|behaviou?r/.test(text) && !/pin/.test(text)) return "explain";
  if (/pin/.test(text)) return "pins";
  if (frame.relation) return "relation";
  return "list";
}

// ---------------------------------------------------------------------------------------

const UNDO_ONLY = /^\s*(no+|nope|nah|never ?mind|nvm|scrap that|cancel( that)?|not like that|not that|that'?s wrong|wrong|oops|undo( that| it)?|take it back|revert( that)?)\s*[.!]*\s*$/i;
const YES_NO = /^\s*(is|are|was|were|does|did|has|have)\b/i;
const CORRECTION = /^\s*(?:no+|nope|nah|sorry)?\s*,?\s*i\s+(?:mean|meant)\s+(.+)$/i;

export function parse(text, options = {}) {
  if (UNDO_ONLY.test(text)) {
    const f = emptyFrame(text);
    f.intent = "undo";
    return { text, normalized: text.toLowerCase(), corrections: [], frames: [f], tokens: [] };
  }
  const corr = CORRECTION.exec(text);
  if (corr) {
    const f = emptyFrame(text);
    f.intent = "correct";
    f.replacement = corr[1].trim();
    return { text, normalized: text.toLowerCase(), corrections: [], frames: [f], tokens: [] };
  }
  const { tokens, corrections, normalized } = tokenize(text, options);
  const segments = mergeSegments(segment(tokens));
  const frames = [];
  let prev = null;
  for (const seg of segments) {
    const frame = buildFrame(seg, prev);
    if (frame) { frames.push(frame); prev = frame; }
  }
  // "make an alarm": a lone alarm is the alarm effect (beeping buzzer + flashing LED), not just a
  // buzzer. "connect the alarm to pin 8" or "add an alarm clock" keep their usual meaning.
  for (const f of frames) {
    const t = f.targets[0];
    if (f.intent === "create" && f.targets.length === 1 && t.noun?.type === "buzzer" && /\balarm\b/.test(t.text) && !/\bclock\b/.test(f.raw)
      && !f.pins.length && !f.relation && (t.count == null || t.count === 1)) {
      f.intent = "behaviour";
      f.targets = [];
      f.behaviour = { kinds: ["alarm"], periodMs: null, speedFactor: null, durationMs: null, frequency: null, trigger: null, ...(f.behaviour || {}), ...{ kinds: ["alarm"] } };
    }
  }
  // Yes/no questions ("is the mug on the desk?", "are there any chairs?") must never act.
  if (YES_NO.test(text)) {
    for (const f of frames) {
      f.intent = "query";
      f.query = /^\s*(is|are)\s+there\b/i.test(text) ? "exists" : "yesno";
      if (!f.relation && f.destination) { f.relation = { type: "on", landmarks: f.destination.landmarks }; f.destination = null; }
    }
  }
  return { text, normalized, corrections, frames, tokens };
}

export function colorHex(name) {
  return COLORS[name] || null;
}
