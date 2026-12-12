// Stage 1 of the language pipeline: raw text -> normalised, spell-corrected lexical tokens.
//
//   "bro add 2 resistrs and conect it to arduino"  ->
//   [verb:create] [num:2] [noun:resistor(pl)] [and] [verb:connect] [pron:single] [to] [noun:arduino]

import {
  COLORS, NUMBER_WORDS, ORDINALS, UNITS, RELATIONS, VERBS, BEHAVIOURS, SPEED_WORDS, SIZE_WORDS,
  COMPARATIVE_SCALE, DIMENSION_WORDS, DIRECTIONS, PRONOUNS, DETERMINERS, FILLERS, REWRITES, NOUNS, MATERIALS, vocabulary,
  NEEDS, SCENES, EFFECTS, ARRANGEMENTS, SPOTS, AMOUNTS, RESTORE_PHRASES, SWAP_VERBS,
} from "./lexicon.js";
import { ENGLISH } from "./english.js";

// ---------------------------------------------------------------------------------------
// Phrase dictionary: phrase -> token template. Built once. Earlier categories win when a
// phrase appears in two tables, so the order below encodes precedence.

const DICT = new Map();
let MAX_PHRASE = 1;

function put(phrase, token, { override = false } = {}) {
  const key = phrase.toLowerCase().trim();
  if (!key) return;
  if (DICT.has(key) && !override) {
    const existing = DICT.get(key);
    existing.alts = existing.alts || [];
    existing.alts.push(token);
    return;
  }
  DICT.set(key, token);
  MAX_PHRASE = Math.max(MAX_PHRASE, key.split(" ").length);
}

const SEPARATORS = ["then", "and then", "after that", "afterwards", "after this", "next", "also", "plus", "as well as", "and also", "followed by", "finally", "lastly", "firstly", "secondly"];

function buildDictionary() {
  for (const s of SEPARATORS) put(s, { cat: "sep", value: s });
  put("and", { cat: "and" }); put("&", { cat: "and" }); put("or", { cat: "and", value: "or" });
  put("to", { cat: "to" }); put("towards", { cat: "to" }); put("toward", { cat: "to" }); put("onto the", { cat: "rel", value: "on" });
  put("with", { cat: "with" }); put("using", { cat: "with" }); put("via", { cat: "with" }); put("through", { cat: "with" }); put("thru", { cat: "with" });
  put("without", { cat: "without" }); put("no", { cat: "without" }); put("but no", { cat: "without" });
  put("of", { cat: "of" }); put("as", { cat: "as" }); put("than", { cat: "than" });
  put("times", { cat: "times" }); put("x", { cat: "x" }); put("by", { cat: "rel", value: "next", by: true });
  put("every", { cat: "every" }); put("each", { cat: "det", value: "all", every: true }); put("per", { cat: "every" }); put("interval", { cat: "interval" }); put("delay", { cat: "interval" }); put("period", { cat: "interval" }); put("duration", { cat: "interval" });
  put("clockwise", { cat: "spin", value: -1 }); put("counterclockwise", { cat: "spin", value: 1 }); put("counter clockwise", { cat: "spin", value: 1 }); put("anticlockwise", { cat: "spin", value: 1 }); put("anti clockwise", { cat: "spin", value: 1 });
  put("upside down", { cat: "spin", value: 0, flip: true });
  put("view", { cat: "viewword" }); put("top view", { cat: "viewname", value: "top" }); put("front view", { cat: "viewname", value: "front" }); put("side view", { cat: "viewname", value: "side" });
  put("3d view", { cat: "viewname", value: "iso" }); put("isometric", { cat: "viewname", value: "iso" }); put("perspective", { cat: "viewname", value: "iso" }); put("bird's eye", { cat: "viewname", value: "top" }); put("birds eye", { cat: "viewname", value: "top" }); put("from above", { cat: "viewname", value: "top" }); put("from the top", { cat: "viewname", value: "top" }); put("from the front", { cat: "viewname", value: "front" }); put("from the side", { cat: "viewname", value: "side" }); put("reset view", { cat: "viewname", value: "reset" }); put("reset the view", { cat: "viewname", value: "reset" }); put("reset camera", { cat: "viewname", value: "reset" });
  put("zoom in", { cat: "viewname", value: "in" }); put("zoom out", { cat: "viewname", value: "out" }); put("closer look", { cat: "viewname", value: "in" });
  put("cad", { cat: "modename", value: "cad" }); put("cad mode", { cat: "modename", value: "cad" }); put("room", { cat: "modename", value: "cad", weak: true }); put("furniture mode", { cat: "modename", value: "cad" }); put("interior", { cat: "modename", value: "cad", weak: true }); put("3d mode", { cat: "modename", value: "cad" });
  put("ecad", { cat: "modename", value: "ecad" }); put("e cad", { cat: "modename", value: "ecad" }); put("electronics", { cat: "modename", value: "ecad" }); put("electronics mode", { cat: "modename", value: "ecad" }); put("electronic", { cat: "modename", value: "ecad", weak: true }); put("circuit mode", { cat: "modename", value: "ecad" }); put("ecad mode", { cat: "modename", value: "ecad" });
  put("stl", { cat: "format", value: "stl" }); put("obj", { cat: "format", value: "obj" }); put("glb", { cat: "format", value: "glb" }); put("gltf", { cat: "format", value: "glb" }); put("json", { cat: "format", value: "json" }); put("ino", { cat: "format", value: "ino" }); put("png", { cat: "format", value: "png" }); put("screenshot", { cat: "format", value: "png" }); put("image", { cat: "format", value: "png" }); put("bom", { cat: "format", value: "bom" }); put("bill of materials", { cat: "format", value: "bom" }); put("csv", { cat: "format", value: "bom" });
  put("named", { cat: "named" }); put("called", { cat: "named" }); put("labelled", { cat: "named" }); put("labeled", { cat: "named" });
  put("instead", { cat: "instead" }); put("instead of", { cat: "instead" });
  put("percent", { cat: "unit", value: ["percent", 1] }); put("%", { cat: "unit", value: ["percent", 1] });
  put("apart", { cat: "apart" }); put("gap", { cat: "apart" }); put("spacing", { cat: "apart" }); put("spaced", { cat: "apart" }); put("away", { cat: "dir", value: [0, 1, 0], away: true });
  put("same", { cat: "same" }); put("too", { cat: "filler" }); put("again", { cat: "again" });
  put("not", { cat: "not" }); put("dont", { cat: "not" }); put("don't", { cat: "not" }); put("never", { cat: "not" });
  put("if", { cat: "cond" }); put("when", { cat: "cond" }); put("whenever", { cat: "cond" }); put("while", { cat: "cond" }); put("once", { cat: "cond", maybeNum: true });
  put("turn", { cat: "verb", value: "turn" }); put("turn into", { cat: "verb", value: "modify" }); put("make", { cat: "verb", value: "make" }); put("set", { cat: "verb", value: "set" });
  put("go", { cat: "verb", value: "simulate", weak: true }); put("goes", { cat: "verb", value: "move", weak: true }); put("belongs", { cat: "verb", value: "move", weak: true });
  put("fit", { cat: "viewname", value: "fit" }); put("fit view", { cat: "viewname", value: "fit" }); put("fit all", { cat: "viewname", value: "fit" }); put("show everything", { cat: "viewname", value: "fit" });
  put("show the code", { cat: "verb", value: "code" }); put("show code", { cat: "verb", value: "code" }); put("generate the code", { cat: "verb", value: "code" }); put("generate code", { cat: "verb", value: "code" }); put("write the code", { cat: "verb", value: "code" }); put("write code", { cat: "verb", value: "code" });
  put("light up", { cat: "behav", value: "on" });
  put("for", { cat: "for" });
  for (const [phrase, n] of [["a couple of", 2], ["a couple", 2], ["couple of", 2], ["couple", 2], ["a pair of", 2], ["pair of", 2], ["pair", 2], ["a few", 3], ["few", 3], ["several", 3], ["a dozen", 12], ["dozen", 12], ["a bunch of", 4], ["bunch of", 4], ["lots of", 5], ["many", 4], ["some", 2]]) put(phrase, { cat: "num", value: n, vague: true });
  for (const [phrase, f] of [["twice", 2], ["double", 2], ["triple", 3], ["thrice", 3], ["half", 0.5], ["quarter", 0.25], ["twice as", 2], ["half as", 0.5]]) put(phrase, { cat: "mult", value: f });
  put("current", { cat: "word", value: "current" });

  for (const phrase of RESTORE_PHRASES) put(phrase, { cat: "verb", value: "restore" });
  for (const phrase of SWAP_VERBS) put(phrase, { cat: "verb", value: "swap" });
  for (const [kind, list] of Object.entries(EFFECTS)) for (const phrase of list) put(phrase, { cat: "behav", value: kind, effect: true });
  for (const [id, list] of Object.entries(SCENES)) for (const phrase of list) put(phrase, { cat: "scene", value: id });
  for (const [id, list] of Object.entries(NEEDS)) for (const phrase of list) put(phrase, { cat: "need", value: id });
  for (const [id, list] of Object.entries(ARRANGEMENTS)) for (const phrase of list) put(phrase, { cat: "arrange", value: id });
  for (const [id, list] of Object.entries(SPOTS)) for (const phrase of list) put(phrase, { cat: "spot", value: id });
  for (const [id, list] of Object.entries(AMOUNTS)) for (const phrase of list) put(phrase, { cat: "amount", value: id });
  for (const phrase of ["off", "off of", "down from", "out of"]) put(phrase, { cat: "rel", value: "from", off: true });
  for (const phrase of ["how much", "what pins", "which pins", "is there any", "are there any"]) put(phrase, { cat: "verb", value: "query" });
  for (const phrase of ["one more", "another one", "same again", "the same again", "one more time"]) put(phrase, { cat: "det", value: "another", repeat: true });
  for (const [intent, list] of Object.entries(VERBS)) for (const phrase of list) put(phrase, { cat: "verb", value: intent });
  for (const [kind, list] of Object.entries(BEHAVIOURS)) for (const phrase of list) put(phrase, { cat: "behav", value: kind });
  for (const [phrase, rel] of Object.entries(RELATIONS)) put(phrase, { cat: "rel", value: rel });
  for (const [phrase, value] of NOUNS) put(phrase, { cat: "noun", value });
  for (const [phrase, hex] of Object.entries(COLORS)) put(phrase, { cat: "color", value: phrase, hex });
  for (const [phrase, hex] of Object.entries(MATERIALS)) put(phrase, { cat: "material", value: phrase.replace(/en$/, ""), hex });
  for (const [phrase, factor] of Object.entries(SPEED_WORDS)) put(phrase, { cat: "speed", value: factor });
  for (const [phrase, factor] of Object.entries(COMPARATIVE_SCALE)) put(phrase, { cat: "cmp", value: factor });
  for (const [phrase, factor] of Object.entries(SIZE_WORDS)) put(phrase, { cat: "size", value: factor });
  for (const [phrase, axis] of Object.entries(DIMENSION_WORDS)) put(phrase, { cat: "dim", value: axis });
  for (const [phrase, vec] of Object.entries(DIRECTIONS)) put(phrase, { cat: "dir", value: vec });
  for (const [phrase, kind] of Object.entries(PRONOUNS)) put(phrase, { cat: "pron", value: kind });
  for (const [phrase, kind] of Object.entries(DETERMINERS)) put(phrase, { cat: "det", value: kind });
  for (const [phrase, n] of Object.entries(ORDINALS)) put(phrase, { cat: "ord", value: n });
  for (const [phrase, unit] of Object.entries(UNITS)) put(phrase, { cat: "unit", value: unit });
  for (const phrase of FILLERS) put(phrase, { cat: "filler" });
}
buildDictionary();

const VOCAB = vocabulary();
for (const k of DICT.keys()) k.split(" ").forEach((w) => w.length > 2 && VOCAB.add(w));
const VOCAB_LIST = [...VOCAB];

// ---------------------------------------------------------------------------------------
// Spelling correction (Damerau–Levenshtein with early exit).

function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

const COMMON = new Set(("a an the it is to of in on at by for with and or but not no yes this that these those them they there here my your our its his her " +
  "be am are was were has have had do does did can could should would will shall may might must from up down out over under into onto " +
  "what where when how which who why some any all each every both other another more most less few many much very too also just than then so " +
  "if as like about after before again near far side top bottom middle center centre corner edge front back left right one ones led leds pin pins bench workbench room house space scene board project everything something make made want like look").split(" "));

const corrCache = new Map();
export function correctWord(word) {
  if (word.length < 4 || VOCAB.has(word) || COMMON.has(word) || ENGLISH.has(word) || ENGLISH.has(word.replace(/(ing|ed|es|s|ly|er)$/, "")) || /\d/.test(word)) return word;
  if (corrCache.has(word)) return corrCache.get(word);
  const max = word.length >= 6 ? 2 : 1;
  let best = word;
  let bestD = max + 1;
  for (const candidate of VOCAB_LIST) {
    if (Math.abs(candidate.length - word.length) > max) continue;
    if (candidate[0] !== word[0] && max === 1) continue;
    const dist = editDistance(word, candidate, max);
    if (dist < bestD || (dist === bestD && candidate.length > best.length)) { bestD = dist; best = candidate; }
  }
  const result = bestD <= max ? best : word;
  corrCache.set(word, result);
  return result;
}

// ---------------------------------------------------------------------------------------

function preprocess(text) {
  let s = ` ${String(text).toLowerCase()} `;
  s = s.replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/Ω|ω/g, " ohm ").replace(/°/g, " degrees ").replace(/×/g, " x ");
  s = s.replace(/(\d),(\d{3})\b/g, "$1$2"); // 1,000 -> 1000
  for (const [pattern, replacement] of REWRITES) s = s.replace(pattern, replacement);
  s = s.replace(/\b(\d+(?:\.\d+)?)\s*([kKmM])\s*(ohms?|Ω)\b/g, (_, n, p, u) => `${n} ${p.toLowerCase() === "k" ? "kohm" : "megaohm"}`);
  s = s.replace(/\b(\d+(?:\.\d+)?)r\b/g, "$1 ohm"); // 220r
  s = s.replace(/\b(\d+)k(\d)\b/g, "$1.$2 kohm"); // 4k7
  s = s.replace(/(\d)\s*[x*]\s*(?=\d)/g, "$1 x ");
  s = s.replace(/\b(\d+(?:\.\d+)?)(mm|cm|m|km|ms|s|sec|secs|min|hz|khz|k|kohm|ohms?|v|deg|degrees|in|inch|inches|ft|feet|%|x)\b/g, "$1 $2");
  s = s.replace(/\b(\d+(?:\.\d+)?)%/g, "$1 %");
  s = s.replace(/\b3\.3\s*v\b/g, " 3v3 ").replace(/\b5\s*v(olts?)?\b/g, " 5v ").replace(/\bvcc\b/g, " 5v ");
  s = s.replace(/[!?]/g, " . ").replace(/;/g, " , ").replace(/,/g, " , ");
  s = s.replace(/(\D)\.(\D|$)/g, "$1 . $2").replace(/(\d)\.(\s|$)/g, "$1 . $2");
  s = s.replace(/["()\[\]{}]/g, " ").replace(/\s-\s/g, " , ").replace(/(\w)-(\w)/g, "$1 $2");
  s = s.replace(/'s\b/g, " 's").replace(/\bit 's\b/g, "it is").replace(/\bwhat 's\b/g, "what is").replace(/\bthere 's\b/g, "there is").replace(/\bthat 's\b/g, "that is").replace(/\blet 's\b/g, "lets");
  s = s.replace(/n't\b/g, " not").replace(/'ll\b/g, " will").replace(/'re\b/g, " are").replace(/'m\b/g, " am").replace(/'d\b/g, " would");
  return s.replace(/\s+/g, " ").trim();
}

// Join spelled-out numbers: "twenty five" -> 25, "two hundred twenty" -> 220.
function wordsToNumbers(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const n = NUMBER_WORDS[w];
    const isCountWord = n != null && !["both", "couple", "pair", "few", "several", "dozen", "half", "quarter", "once", "twice", "thrice", "double", "triple", "single"].includes(w);
    const prev = words[i - 1];
    const keepOne = w === "one" && (["the", "this", "that", "other", "another", "each", "which", "every", "last", "first", "second", "third", "new", "same", "any", "no", "big", "small", "left", "right", "middle", "red", "blue", "green", "yellow", "white", "black", "front", "back", "by", "after"].includes(prev) || ["more", "by", "of", "after", "at"].includes(words[i + 1]));
    if (!isCountWord || keepOne) { out.push(w); continue; }
    let total = 0;
    let current = n;
    let j = i + 1;
    while (j < words.length) {
      const next = words[j];
      const v = NUMBER_WORDS[next];
      if (next === "hundred") { current *= 100; j++; continue; }
      if (next === "thousand") { total += current * 1000; current = 0; j++; continue; }
      if (next === "and" && NUMBER_WORDS[words[j + 1]] != null && NUMBER_WORDS[words[j + 1]] < 100 && current >= 100) { j++; continue; }
      if (v != null && v < 100 && v > 0 && current % 100 >= 20 && current % 10 === 0 && v < 10) { current += v; j++; continue; }
      if (v != null && v < 100 && current >= 100 && current % 100 === 0) { current += v; j++; continue; }
      break;
    }
    out.push(String(total + current));
    i = j - 1;
  }
  return out;
}

function isNumber(word) { return /^-?\d+(?:\.\d+)?$/.test(word); }

// ---------------------------------------------------------------------------------------

export function tokenize(text, { names = [] } = {}) {
  const corrections = [];
  const pre = preprocess(text);
  let words = pre.split(" ").filter(Boolean);
  // Custom object names ("bob", "my reading lamp") are matched before spelling correction.
  const nameList = names
    .map((n) => ({ id: n.id, words: String(n.name).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean), domain: n.domain }))
    .filter((n) => n.words.length && !/^[a-z]+ ?\d+$/.test(n.words.join(" ")) && !["arduino uno", "breadboard"].includes(n.words.join(" ")))
    .sort((a, b) => b.words.length - a.words.length);
  const nameHits = new Map();
  for (let i = 0; i < words.length; i++) {
    for (const n of nameList) {
      if (n.words.every((w, k) => words[i + k] === w)) {
        nameHits.set(i, n);
        words.splice(i, n.words.length, "§name" + i);
        break;
      }
    }
  }
  words = words.map((w) => {
    if (w.startsWith("§name")) return w;
    const fixed = correctWord(w);
    const stem = fixed.replace(/e$/, "");
    const inflection = fixed !== w && w.startsWith(stem) && /^(e?d|ing|s|es|er|ly)$/.test(w.slice(stem.length));
    if (fixed !== w && !inflection) corrections.push({ from: w, to: fixed });
    return fixed;
  });
  words = wordsToNumbers(words);

  const tokens = [];
  let pinMode = false; // after "pin"/"pins", bare numbers are pins
  for (let i = 0; i < words.length; ) {
    const w = words[i];

    if (w.startsWith("§name")) {
      const n = nameHits.get(Number(w.slice(5)));
      tokens.push({ cat: "noun", value: { domain: n.domain, type: "*", id: n.id, plural: false }, text: n.words.join(" ") });
      i++;
      continue;
    }
    // Pins: "pin 13", "pins 2 and 3", "digital pin 9", "pin number 4", "d13", "a0", "5v", "gnd"
    if (w === "pin" || w === "pins" || ((w === "digital" || w === "analog" || w === "analogue") && (words[i + 1] === "pin" || words[i + 1] === "pins"))) {
      let j = i + 1;
      let analog = w !== "pin" && w !== "pins" && w.startsWith("analog");
      if (words[j] === "pin" || words[j] === "pins") j++;
      if (words[j] === "number" || words[j] === "no" || words[j] === "#") j++;
      if (words[j] && (isNumber(words[j]) || /^[ad]\d{1,2}$/.test(words[j]))) {
        tokens.push(pinToken(words[j], analog, `${words.slice(i, j + 1).join(" ")}`));
        pinMode = true;
        i = j + 1;
        continue;
      }
      tokens.push({ cat: "pinword", text: w });
      pinMode = true;
      i++;
      continue;
    }
    if (pinMode && isNumber(w) && Number(w) <= 13 && Number.isInteger(Number(w))) {
      tokens.push(pinToken(w, false, w));
      i++;
      continue;
    }
    if (/^[d]\d{1,2}$/.test(w) && Number(w.slice(1)) <= 13) { tokens.push(pinToken(w, false, w)); pinMode = true; i++; continue; }
    if (/^a[0-5]$/.test(w)) { tokens.push(pinToken(w, true, w)); pinMode = true; i++; continue; }
    if (w === "5v" || w === "3v3" || w === "gnd" || w === "ground") {
      tokens.push({ cat: "pin", value: w === "5v" ? "5V" : w === "3v3" ? "3V3" : "GND", text: w });
      i++;
      continue;
    }
    if (!["and", ",", "or"].includes(w) && !isNumber(w)) pinMode = false;

    if (isNumber(w)) {
      tokens.push({ cat: "num", value: Number(w), text: w });
      i++;
      continue;
    }
    if (w === "." ) { tokens.push({ cat: "sep", value: ".", hard: true, text: "." }); i++; continue; }
    if (w === ",") { tokens.push({ cat: "sep", value: ",", comma: true, text: "," }); i++; continue; }

    // Longest dictionary phrase starting here.
    let matched = null;
    for (let len = Math.min(MAX_PHRASE, words.length - i); len >= 1; len--) {
      const phrase = words.slice(i, i + len).join(" ");
      const entry = DICT.get(phrase);
      if (entry) { matched = { ...entry, text: phrase, len }; break; }
    }
    if (matched) {
      // "in" right after a number is inches; "k" after a number is kilo-ohms; "m" alone is metres
      if (matched.cat === "rel" && matched.value === "in" && tokens.at(-1)?.cat === "num" && !["the", "a", "an", "it", "my", "this", "that"].includes(words[i + 1])) {
        tokens.push({ cat: "unit", value: UNITS.inch, text: "in" });
      } else if (matched.cat !== "filler") {
        const { len, ...token } = matched;
        tokens.push(token);
      }
      i += matched.len;
      continue;
    }
    tokens.push({ cat: "word", value: w, text: w });
    i++;
  }

  // Attach units to the preceding number: [num 120][unit cm] -> num with unit metres.
  const merged = [];
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    const next = tokens[k + 1];
    const unitReading = next && (next.cat === "unit" ? next : next.alts?.find((a) => a.cat === "unit"));
    if (t.cat === "num" && unitReading) {
      const [kind, factor] = unitReading.value;
      merged.push({ cat: "qty", kind, value: t.value * factor, raw: t.value, unit: next.text, text: `${t.text} ${next.text}` });
      k++;
      continue;
    }
    merged.push(t);
  }
  return { tokens: merged, corrections, normalized: pre };
}

function pinToken(raw, analog, text) {
  let pin;
  if (/^a\d$/.test(raw)) pin = raw.toUpperCase();
  else if (/^d\d+$/.test(raw)) pin = `D${Number(raw.slice(1))}`;
  else pin = analog ? `A${Number(raw)}` : `D${Number(raw)}`;
  return { cat: "pin", value: pin, text };
}

export function describeTokens(tokens) {
  return tokens.map((t) => `${t.cat}:${typeof t.value === "object" ? JSON.stringify(t.value) : t.value ?? t.text}`).join(" ");
}
