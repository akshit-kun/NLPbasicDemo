// The vocabulary the language engine understands. Every entry maps a word or multi-word
// phrase to a lexical category and a value. The tokenizer matches the longest phrase first,
// so "coffee table" wins over "table" and "to the left of" wins over "left".

import { CAD_CATALOG, CONTEXTUAL_TYPES, MATERIAL_COLORS } from "../cad/catalog.js";
import { ECAD_PARTS, LED_COLORS } from "../ecad/parts.js";

export const COLORS = {
  red: "#dc2626", crimson: "#b91c1c", maroon: "#7f1d1d", blue: "#2563eb", navy: "#1e3a8a", "sky blue": "#38bdf8",
  "light blue": "#7dd3fc", "dark blue": "#1e3a8a", cyan: "#06b6d4", teal: "#0d9488", turquoise: "#2dd4bf",
  green: "#16a34a", "dark green": "#166534", "light green": "#86efac", lime: "#84cc16", olive: "#6b7d2a",
  yellow: "#facc15", gold: "#d4a537", orange: "#f97316", purple: "#7c3aed", violet: "#8b5cf6", lavender: "#c4b5fd",
  pink: "#ec4899", magenta: "#d946ef", black: "#111827", white: "#f8fafc", gray: "#9ca3af", grey: "#9ca3af",
  "dark gray": "#4b5563", "dark grey": "#4b5563", "light gray": "#d1d5db", "light grey": "#d1d5db", silver: "#c0c6cf",
  brown: "#8b5a2b", beige: "#e8dcc0", cream: "#f5ecd7", tan: "#d2b48c", ivory: "#fffff0", charcoal: "#36454f",
};

export const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, thousand: 1000, dozen: 12, couple: 2, pair: 2, few: 3, several: 3, both: 2, single: 1,
  half: 0.5, quarter: 0.25, once: 1, twice: 2, thrice: 3, double: 2, triple: 3,
};

export const ORDINALS = {
  first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5,
  sixth: 6, "6th": 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, last: -1, latest: -1, newest: -1,
};

// Length units -> metres; time units -> milliseconds; resistance -> ohms.
export const UNITS = {
  mm: ["length", 0.001], millimeter: ["length", 0.001], millimeters: ["length", 0.001], millimetre: ["length", 0.001], millimetres: ["length", 0.001],
  cm: ["length", 0.01], cms: ["length", 0.01], centimeter: ["length", 0.01], centimeters: ["length", 0.01], centimetre: ["length", 0.01], centimetres: ["length", 0.01],
  m: ["length", 1], meter: ["length", 1], meters: ["length", 1], metre: ["length", 1], metres: ["length", 1], mtr: ["length", 1], mtrs: ["length", 1],
  in: ["length", 0.0254], inch: ["length", 0.0254], inches: ["length", 0.0254],
  ft: ["length", 0.3048], foot: ["length", 0.3048], feet: ["length", 0.3048],
  ms: ["time", 1], millisecond: ["time", 1], milliseconds: ["time", 1], msec: ["time", 1],
  s: ["time", 1000], sec: ["time", 1000], secs: ["time", 1000], second: ["time", 1000], seconds: ["time", 1000],
  min: ["time", 60000], minute: ["time", 60000], minutes: ["time", 60000],
  hz: ["freq", 1], hertz: ["freq", 1],
  ohm: ["ohm", 1], ohms: ["ohm", 1], kohm: ["ohm", 1000], kohms: ["ohm", 1000], kiloohm: ["ohm", 1000], kiloohms: ["ohm", 1000], k: ["ohm", 1000], megaohm: ["ohm", 1e6], mohm: ["ohm", 1e6],
  degree: ["angle", 1], degrees: ["angle", 1], deg: ["angle", 1], degs: ["angle", 1],
  percent: ["percent", 1], "%": ["percent", 1],
  v: ["volt", 1], volt: ["volt", 1], volts: ["volt", 1],
};

// Spatial relations. Longest phrase wins, so "on top of" beats "on".
export const RELATIONS = {
  on: "on", onto: "on", "on top of": "on", "on to": "on", upon: "on", atop: "on", "top of": "on", "resting on": "on", "sitting on": "on",
  over: "above", above: "above", "high above": "above", "hanging above": "above", "hanging over": "above",
  under: "under", underneath: "under", beneath: "under", below: "under", "under the": "under",
  "next to": "next", beside: "next", besides: "next", "by the side of": "next", alongside: "next", "close to": "next", by: "next", near: "near", nearby: "near", "near to": "near", "adjacent to": "next",
  "left of": "left", "to the left of": "left", "on the left of": "left", "on the left side of": "left_on", "at the left of": "left", "left side of": "left_on", "left of the": "left",
  "right of": "right", "to the right of": "right", "on the right of": "right", "on the right side of": "right_on", "at the right of": "right", "right side of": "right_on",
  "in front of": "front", "infront of": "front", "ahead of": "front", "opposite": "facing", "opposite to": "facing", "across from": "facing", "facing": "facing",
  behind: "behind", "at the back of": "behind", "back of": "behind", "in back of": "behind", "at the rear of": "behind",
  in: "in", inside: "in", into: "in", within: "in", "inside of": "in",
  between: "between", "in between": "between", "in the middle of": "center_on", "at the center of": "center_on", "at the centre of": "center_on", "in the center of": "center_on", "in the centre of": "center_on", "middle of": "center_on", "center of": "center_on",
  around: "around", "all around": "around", surrounding: "around", "round": "around",
  "at the corner of": "corner_on", "in the corner of": "corner_on", "corner of": "corner_on", "at the edge of": "edge_on", "on the edge of": "edge_on", "edge of": "edge_on",
  "away from": "away", "far from": "away", from: "from",
};

// Verbs and fixed verb phrases -> intent. Context can override (e.g. "make" + a new noun = create).
export const VERBS = {
  create: ["add", "create", "insert", "spawn", "generate", "build", "draw", "include", "introduce", "need", "want", "give", "get", "make", "construct", "model", "design", "set up", "setup", "throw in", "drop in", "add in", "bring in", "i want", "i need", "there should be", "let there be"],
  place: ["put", "place", "keep", "set", "position", "lay", "stand", "rest", "stack", "sit", "seat", "hang", "mount", "arrange", "store", "park"],
  move: ["move", "shift", "slide", "drag", "push", "pull", "relocate", "translate", "bring", "nudge", "lift", "raise", "lower", "transfer", "carry", "take"],
  delete: ["delete", "remove", "erase", "destroy", "discard", "eliminate", "get rid of", "take away", "take out", "throw away", "trash", "kill", "drop off", "clear away"],
  modify: ["change", "modify", "update", "paint", "color", "colour", "recolor", "recolour", "dye", "resize", "scale", "enlarge", "shrink", "widen", "stretch", "increase", "decrease", "reduce", "grow", "adjust", "tweak", "edit", "fill", "swap", "replace"],
  rename: ["rename", "call", "name", "label", "title"],
  rotate: ["rotate", "spin", "turn around", "twist", "flip", "orient", "angle"],
  face: ["face", "point", "point at", "point towards", "point toward", "aim"],
  duplicate: ["duplicate", "copy", "clone", "replicate", "mirror"],
  connect: ["connect", "wire", "hook up", "hook", "attach", "link", "plug", "plug in", "join", "tie", "route", "solder", "interface", "drive"],
  disconnect: ["disconnect", "unplug", "detach", "unwire", "unhook", "cut"],
  simulate: ["simulate", "run", "start", "play", "execute", "upload", "flash it", "power on", "power up", "turn on the power", "test", "launch", "go", "resume"],
  stop: ["stop", "pause", "halt", "freeze", "power off", "power down", "end"],
  undo: ["undo", "revert", "go back", "undo that", "oops", "cancel that", "take that back"],
  redo: ["redo", "redo that", "do it again"],
  clear: ["clear", "reset", "start over", "wipe", "empty", "clean", "new scene", "new project", "clear all", "clear everything", "delete everything", "remove everything", "delete all", "remove all"],
  select: ["select", "choose", "pick", "highlight", "find"],
  view: ["zoom", "view", "look", "focus", "show me", "see", "camera", "zoom in", "zoom out", "fit"],
  query: ["what", "where", "how many", "how far", "how big", "how tall", "how high", "which", "is there", "are there", "list", "tell me", "count", "describe", "explain", "why", "whats", "what is", "what's"],
  code: ["code", "sketch", "program", "source", "firmware"],
  help: ["help", "commands", "examples", "what can you do", "how do i", "tutorial"],
  mode: ["switch to", "go to", "open", "enter", "change mode", "mode", "switch over to", "change to"],
  export: ["export", "download", "save", "save as"],
};

// Behaviour words for electronics ("make them blink alternately").
export const BEHAVIOURS = {
  blink: ["blink", "blinks", "blinking", "flash", "flashes", "flashing", "flicker", "flickering", "strobe", "pulse", "toggle on and off", "go on and off", "blinky"],
  alternate: ["alternately", "alternatively", "alternating", "alternate", "alternated", "one after another", "one after the other", "back and forth", "turn by turn", "in turns", "by turns", "ping pong", "ping-pong", "wig wag", "wigwag", "police"],
  chase: ["chase", "chasing", "in sequence", "sequentially", "one by one", "one at a time", "running light", "running lights", "knight rider", "scanner", "wave", "sequence", "in a row", "cascade", "domino"],
  together: ["together", "simultaneously", "at the same time", "all at once", "in sync", "synchronized", "in unison"],
  fade: ["fade", "fading", "breathe", "breathing", "glow slowly", "dim and brighten", "pulse slowly", "smoothly"],
  on: ["turn on", "switch on", "light up", "lit", "glow", "shine", "stay on", "always on", "illuminate"],
  off: ["turn off", "switch off", "shut off", "stay off", "dark", "unlit"],
  toggle: ["toggle", "toggles", "toggling", "controls", "control", "operate", "operates", "trigger", "triggers"],
  hold: ["while pressed", "while held", "when pressed", "when i press", "when pushed", "when the button is pressed", "on press", "press", "pressed", "pushed", "held", "while holding", "as long as"],
  beep: ["beep", "beeps", "beeping", "buzz", "buzzes", "buzzing", "sound", "ring", "chirp", "tone", "siren", "play a tone", "make noise", "make a sound"],
  traffic: ["traffic light", "traffic lights", "traffic signal", "signal light", "stop light", "stoplight"],
  sos: ["sos", "morse", "s o s", "distress"],
  brightness: ["brightness", "dimmer", "dim", "dimming", "intensity", "how bright"],
  speed: ["speed", "rate", "frequency", "tempo"],
};

export const SPEED_WORDS = {
  faster: 0.5, "much faster": 0.33, quicker: 0.5, "more quickly": 0.5, rapidly: 0.4, fast: 0.4, quick: 0.5, quickly: 0.5, rapid: 0.4, "very fast": 0.25, "super fast": 0.2, "really fast": 0.25,
  slower: 2, "much slower": 3, "more slowly": 2, slowly: 2.5, slow: 2.5, "very slow": 4, "really slow": 4, "super slow": 5, leisurely: 2.5,
};

export const SIZE_WORDS = {
  tiny: 0.4, "very small": 0.5, small: 0.75, little: 0.75, mini: 0.6, compact: 0.8, medium: 1, normal: 1, regular: 1, standard: 1,
  big: 1.3, large: 1.4, huge: 2, giant: 2.5, enormous: 2.5, massive: 2.2, "very big": 1.7, "very large": 1.8, tall: 1.25, short: 0.8, wide: 1.25, long: 1.25, narrow: 0.8,
};

export const COMPARATIVE_SCALE = {
  bigger: 1.25, larger: 1.25, smaller: 0.8, tinier: 0.7, taller: 1.2, higher: 1.2, shorter: 0.8, lower: 0.85, wider: 1.2, narrower: 0.85, longer: 1.2, thicker: 1.2, thinner: 0.85,
  "a bit bigger": 1.1, "a little bigger": 1.1, "a bit smaller": 0.9, "a little smaller": 0.9, "much bigger": 1.6, "much smaller": 0.6,
};

export const DIMENSION_WORDS = {
  width: 0, wide: 0, broad: 0, long: 0, length: 0, breadth: 0,
  depth: 1, deep: 1, thick: 1,
  height: 2, tall: 2, high: 2,
};

export const DIRECTIONS = {
  left: [-1, 0, 0], leftward: [-1, 0, 0], leftwards: [-1, 0, 0], west: [-1, 0, 0],
  right: [1, 0, 0], rightward: [1, 0, 0], rightwards: [1, 0, 0], east: [1, 0, 0],
  forward: [0, -1, 0], forwards: [0, -1, 0], front: [0, -1, 0], closer: [0, -1, 0], toward: [0, -1, 0], towards: [0, -1, 0], south: [0, -1, 0],
  back: [0, 1, 0], backward: [0, 1, 0], backwards: [0, 1, 0], away: [0, 1, 0], further: [0, 1, 0], farther: [0, 1, 0], north: [0, 1, 0],
  up: [0, 0, 1], upward: [0, 0, 1], upwards: [0, 0, 1], higher: [0, 0, 1],
  down: [0, 0, -1], downward: [0, 0, -1], downwards: [0, 0, -1], lower: [0, 0, -1],
};

export const PRONOUNS = {
  it: "single", this: "single", that: "single", "this one": "single", "that one": "single", "the same": "single", one: "single",
  them: "group", they: "group", these: "group", those: "group", "all of them": "group", "both of them": "group", "each of them": "group", "the two": "group", "the pair": "group", "the ones": "group", ones: "group", both: "group", each: "group",
  everything: "all", "all of it": "all", "the whole thing": "all", "all objects": "all", "every object": "all", "all items": "all", "the scene": "all",
};

export const DETERMINERS = {
  a: "indef", an: "indef", another: "another", "one more": "another", "a new": "indef", new: "indef", some: "indef", any: "indef", extra: "another", additional: "another", more: "another",
  the: "def", this: "def", that: "def", these: "def", those: "def", my: "def", our: "def", its: "def", their: "def",
  all: "all", every: "all", each: "all", "all the": "all", "all of the": "all", "every single": "all",
  other: "other", "the other": "other",
};

// Words to drop: politeness, slang, hedges, discourse markers.
export const FILLERS = [
  "bro", "bruh", "dude", "man", "mate", "buddy", "pal", "yo", "hey", "hi", "hello", "ok", "okay", "alright", "right now", "pls", "plz", "please", "kindly",
  "can you", "could you", "would you", "will you", "can u", "could u", "would u", "will u", "you", "u", "i want you to", "i want u to", "i would like you to", "i'd like you to", "i need you to",
  "just", "simply", "quickly go", "go ahead and", "go ahead", "lets", "let's", "let us", "maybe", "perhaps", "basically", "actually", "so", "um", "uh", "hmm", "well",
  "for me", "thanks", "thank you", "thx", "ty", "cheers", "real quick", "somehow", "kinda", "sort of", "nicely", "properly", "gently", "carefully", "neatly", "exactly", "precisely", "now",
  "i", "me", "we", "us", "does", "did", "should", "will", "would", "can", "could", "is", "are", "be", "am", "was", "the scene", "in the scene", "to the scene", "in the workspace", "to the workspace", "into the scene", "of them all", "for the circuit", "in the circuit", "to the circuit",
];

// Fixed phrases rewritten before tokenising (slang, abbreviations, common voice-typing errors).
export const REWRITES = [
  [/\bw\/o\b/g, "without"], [/\bw\/\b/g, "with"], [/\b&\b/g, " and "], [/\bthru\b/g, "through"], [/\btho\b/g, ""],
  [/\bwanna\b/g, "want to"], [/\bgonna\b/g, "going to"], [/\bgimme\b/g, "give me"], [/\blemme\b/g, "let me"],
  [/\bl\.e\.d\.?s?\b/g, "led"],
  // part designators: led2 -> "led 2", r1 -> "resistor 1", sw1 -> "button 1"
  [/\bled(\d{1,2})\b/g, "led $1"], [/\br(\d{1,2})\b/g, "resistor $1"], [/\bsw(\d{1,2})\b/g, "button $1"], [/\bbz(\d{1,2})\b/g, "buzzer $1"], [/\bpot(\d{1,2})\b/g, "potentiometer $1"],
  // separable phrasal verbs: "turn the led on" -> "turn on the led"
  [/\b(turn|switch|power|shut)\s+((?:it|them|everything|all|both|all of them|(?:the|that|this|those|these|my)\s+\w+(?:\s+\w+)?|\w+(?:\s+\d+)?))\s+(?:back\s+)?(on|off|up|down)\b(?!\s+(?:the|a|an|top|it|of)\b)/g, "$1 $3 $2"],
  [/\blight\s+(it|them)\s+up\b/g, "light up $1"],
  [/\b(spread|space|line|bunch|pile|stack)\s+(them|it|those|these|all|everything|(?:the|my)\s+\w+)\s+(out|up|apart)\b/g, "$1 $3 $2"],
  [/\b(?:n+o+|nope|nah)\s*,?\s*(?:i\s+)?(?:meant|mean)\b/g, "i mean"], [/\bardu?i?n?o?\s+uno\b/g, "arduino"],
  [/\bon\s+top\b(?!\s+of)/g, "on top of it"], [/\bontop\b/g, "on top of"],
  [/\bhalf a second\b/g, "500 ms"], [/\bhalf second\b/g, "500 ms"], [/\bquarter of a second\b/g, "250 ms"], [/\ba second\b/g, "1 second"],
  [/\bevery second\b/g, "every 1 second"], [/\beach second\b/g, "every 1 second"], [/\bper second\b/g, "every 1 second"],
  [/\bon and off\b/g, "blink"], [/\boff and on\b/g, "blink"],
  [/\bcolou?red\b/g, "color"], [/\bgrey\b/g, "gray"],
];

// ---------------------------------------------------------------------------------------
// Build the phrase dictionary used by the tokenizer.

function plural(word) {
  if (/(s|x|ch|sh)$/.test(word)) return word + "es";
  if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + "ies";
  if (/f$/.test(word)) return word.slice(0, -1) + "ves";
  return word + "s";
}

function pluralPhrase(phrase) {
  const parts = phrase.split(" ");
  parts[parts.length - 1] = plural(parts[parts.length - 1]);
  return parts.join(" ");
}

export const NOUNS = new Map(); // phrase -> { domain, type, plural }

function addNoun(phrase, domain, type) {
  if (!NOUNS.has(phrase)) NOUNS.set(phrase, { domain, type, plural: false });
  const p = pluralPhrase(phrase);
  if (!NOUNS.has(p)) NOUNS.set(p, { domain, type, plural: true });
}

for (const [type, entry] of Object.entries(CAD_CATALOG)) for (const name of entry.names) addNoun(name, "cad", type);
for (const [type, entry] of Object.entries(CONTEXTUAL_TYPES)) for (const name of entry.names) addNoun(name, "cad", type);
for (const [type, entry] of Object.entries(ECAD_PARTS)) for (const name of entry.names) {
  // "light"/"lamp" are ambiguous; mark them so the parser can decide by context.
  const existing = NOUNS.get(name);
  if (existing && existing.domain === "cad") {
    NOUNS.set(name, { ...existing, alt: { domain: "ecad", type } });
    NOUNS.set(pluralPhrase(name), { ...NOUNS.get(pluralPhrase(name)), alt: { domain: "ecad", type } });
  } else addNoun(name, "ecad", type);
}
// Extra irregulars / generic words
for (const [phrase, value] of [["shelves", { domain: "cad", type: "bookshelf", plural: true }], ["leds", { domain: "ecad", type: "led", plural: true }],
  ["furniture", { domain: "cad", type: "*", plural: true }], ["object", { domain: "*", type: "*", plural: false }], ["objects", { domain: "*", type: "*", plural: true }],
  ["thing", { domain: "*", type: "*", plural: false }], ["things", { domain: "*", type: "*", plural: true }], ["item", { domain: "*", type: "*", plural: false }], ["items", { domain: "*", type: "*", plural: true }],
  ["stuff", { domain: "*", type: "*", plural: true }], ["components", { domain: "ecad", type: "*", plural: true }], ["component", { domain: "ecad", type: "*", plural: false }],
  ["parts", { domain: "ecad", type: "*", plural: true }], ["part", { domain: "ecad", type: "*", plural: false }], ["wires", { domain: "ecad", type: "wire", plural: true }],
  ["wire", { domain: "ecad", type: "wire", plural: false }], ["jumper", { domain: "ecad", type: "wire", plural: false }], ["jumpers", { domain: "ecad", type: "wire", plural: true }],
  ["circuit", { domain: "ecad", type: "circuit", plural: false }], ["lights", { domain: "ecad", type: "led", plural: true, alt: { domain: "cad", type: "lamp" } }]]) NOUNS.set(phrase, value);

export const MATERIALS = MATERIAL_COLORS;
export const LED_COLOR_NAMES = Object.keys(LED_COLORS);

// All words the spell-corrector may snap to.
export function vocabulary() {
  const words = new Set();
  const addWords = (phrase) => phrase.split(" ").forEach((w) => w.length > 2 && words.add(w));
  for (const k of NOUNS.keys()) addWords(k);
  for (const k of Object.keys(COLORS)) addWords(k);
  for (const k of Object.keys(MATERIALS)) addWords(k);
  for (const list of Object.values(VERBS)) list.forEach(addWords);
  for (const list of Object.values(BEHAVIOURS)) list.forEach(addWords);
  for (const k of Object.keys(RELATIONS)) addWords(k);
  for (const k of Object.keys(NUMBER_WORDS)) addWords(k);
  for (const k of Object.keys(ORDINALS)) addWords(k);
  for (const k of Object.keys(UNITS)) addWords(k);
  for (const k of Object.keys(SIZE_WORDS)) addWords(k);
  for (const k of Object.keys(COMPARATIVE_SCALE)) addWords(k);
  for (const k of Object.keys(DIMENSION_WORDS)) addWords(k);
  for (const k of Object.keys(DIRECTIONS)) addWords(k);
  for (const k of Object.keys(SPEED_WORDS)) addWords(k);
  ["degrees", "times", "every", "pins", "without", "with", "and", "then", "ground", "simulation", "together", "brightness", "interval", "delay", "period", "duration", "value", "ohms", "volts", "analog", "digital", "pin"].forEach((w) => words.add(w));
  return words;
}

// ---------------------------------------------------------------------------------------
// World knowledge: what people mean when they describe a need instead of naming an object.
export const NEEDS = {
  seat: ["somewhere to sit", "something to sit on", "a place to sit", "place to sit", "seating", "a seat", "seats", "places to sit", "more seating"],
  read: ["something to read", "reading material", "stuff to read", "things to read"],
  drink: ["something to drink", "a drink", "drinks", "a beverage", "coffee", "tea"],
  light: ["lighting", "some light", "more light", "a light source", "light source", "something to light the room", "illumination"],
  storage: ["storage", "somewhere to store things", "somewhere to store", "something to store", "a place to put my stuff", "somewhere to keep things", "storage space"],
  sleep: ["somewhere to sleep", "something to sleep on", "a place to sleep", "place to sleep"],
  work: ["somewhere to work", "a place to work", "place to work", "workstation", "work station", "something to work on"],
  green: ["greenery", "something green", "some greenery", "some plants", "nature"],
  decor: ["decoration", "decorations", "decor", "something pretty", "something decorative", "ornament", "ornaments"],
  watch: ["something to watch", "entertainment", "a screen to watch"],
  eat: ["somewhere to eat", "a place to eat", "something to eat", "food"],
};

// Whole-scene requests expand into several concrete commands (see cad/recipes.js).
export const SCENES = {
  cozy: ["cozy", "cosy", "comfy", "homely", "snug", "relaxing", "warm and cozy", "more cozy", "cozier", "cosier", "more comfortable", "comfortable"],
  office: ["home office", "office", "study area", "study space", "workspace", "work space", "study corner", "work corner", "a place to study", "somewhere to study"],
  reading: ["reading corner", "reading nook", "reading area", "reading spot", "book corner", "library corner"],
  bedroom: ["bedroom", "bed room", "sleeping area"],
  living: ["living room", "lounge", "living area", "sitting room", "tv area", "hangout area", "family room"],
  dining: ["dining area", "dining room", "dining set", "dining table set", "dinner table", "eating area", "dining space", "dining"],
};

// Named circuit effects ("make police lights").
export const EFFECTS = {
  police: ["police lights", "police light", "police", "cop lights", "emergency lights", "emergency light", "siren lights", "ambulance lights"],
  heartbeat: ["heartbeat", "heart beat", "like a heart", "heartbeat pattern"],
  strobe: ["strobe", "strobe light", "strobing", "stroboscope", "flash fast", "flash rapidly"],
  disco: ["disco", "disco lights", "party lights", "party mode", "rainbow", "dance lights", "fun lights"],
  doorbell: ["doorbell", "door bell", "bell button", "ding dong"],
  nightlight: ["night light", "nightlight", "night lamp", "soft glow", "dim glow"],
  alarm: ["burglar alarm", "alarm system", "security alarm", "intruder alarm"],
};

export const ARRANGEMENTS = {
  row: ["in a row", "in a line", "in one line", "in a straight line", "lined up", "line up", "line them up", "side by side", "next to each other", "in a single row"],
  circle: ["in a circle", "in a ring", "in a round", "circle", "in circular"],
  grid: ["in a grid", "in rows", "in a square", "in a block"],
  spread: ["spread out", "spread apart", "space out", "space them out", "evenly spaced", "evenly", "further apart", "farther apart", "more space between"],
  stack: ["on top of each other", "pile up", "in a stack", "in a pile", "one on top of another", "stacked"],
  gather: ["closer together", "close together", "bunch up", "huddle", "tighter"],
};

// Places in the room itself (the room is a 6 m × 5 m floor area).
export const SPOTS = {
  "corner": ["in the corner", "into the corner", "in a corner", "the corner of the room", "in the room corner", "to the corner"],
  "corner-back-left": ["in the back left corner", "back left corner", "far left corner", "top left corner"],
  "corner-back-right": ["in the back right corner", "back right corner", "far right corner", "top right corner"],
  "corner-front-left": ["in the front left corner", "front left corner", "bottom left corner", "near left corner"],
  "corner-front-right": ["in the front right corner", "front right corner", "bottom right corner", "near right corner"],
  "wall-back": ["against the wall", "by the wall", "along the wall", "next to the wall", "against the back wall", "by the back wall", "to the wall", "on the wall", "near the wall"],
  "wall-left": ["against the left wall", "by the left wall", "along the left wall", "on the left wall"],
  "wall-right": ["against the right wall", "by the right wall", "along the right wall", "on the right wall"],
  "center": ["in the middle of the room", "in the center of the room", "in the centre of the room", "middle of the room", "center of the room", "centre of the room", "in the middle", "in the center", "in the centre", "at the center", "at the centre", "to the middle", "to the center"],
};

export const AMOUNTS = {
  small: ["a bit", "a little", "a little bit", "slightly", "a tad", "a touch", "just a bit", "a smidge", "somewhat"],
  large: ["a lot", "much more", "a lot more", "really far", "way more", "way further"],
};

export const RESTORE_PHRASES = ["put it back", "put back", "put them back", "move it back where it was", "back where it was", "where it was", "back to where it was", "back to its place", "return it", "put it where it was", "back to the original position"];
export const SWAP_VERBS = ["swap", "switch places", "exchange", "trade places", "interchange", "swap places", "switch around"];
