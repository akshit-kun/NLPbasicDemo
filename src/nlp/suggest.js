// "Did you mean…?" — when a sentence can't be acted on, rank known-good commands by how much
// meaning they share with it (same objects, verbs, relations, behaviours), and adapt the best
// ones to the objects the person mentioned.
import { tokenize } from "./tokenize.js";

const EXAMPLES = {
  cad: [
    "put a table and keep a book on it", "add a sofa", "add 4 chairs around the table", "add another chair",
    "put a lamp on the desk", "put a mug next to the laptop", "move the chair next to the table", "move it a bit to the left",
    "turn the chair towards the table", "rotate the sofa 90 degrees", "make the table blue", "make it twice as big",
    "make the table 1.5 m wide", "delete the lamp", "delete everything on the table", "put the plant in the corner",
    "put the sofa against the wall", "put the chairs in a row", "arrange the chairs in a circle", "stack the books",
    "swap the chair and the lamp", "put it back", "what is on the table?", "is the book on the table?", "how many chairs are there?",
    "make the room cozy", "set up a home office", "make a reading corner", "set up a bedroom", "dining area for 6",
    "i need somewhere to sit", "add something to read", "add a desk with a laptop on it", "add a table for 4", "undo",
  ],
  ecad: [
    "add 2 leds and make them blink alternately", "add a red led", "add another led", "add a traffic light",
    "add a button and make it toggle the led", "make the buzzer beep when the button is pressed", "add a potentiometer to control the led brightness",
    "make it faster", "make it a bit slower", "make the leds blink every 200 ms", "make the led blink 3 times", "make them police lights",
    "make a disco", "make a night light", "make a doorbell", "make the leds chase back and forth", "connect the led to pin 9",
    "make led2 blue", "set the resistor to 330 ohms", "flip the led", "turn everything off", "turn them back on",
    "why isn't the led blinking?", "what does the code do?", "what pins are free?", "show the code", "run the simulation",
  ],
};

function features(text) {
  const { tokens } = tokenize(text);
  const f = new Map();
  const add = (k, w) => f.set(k, (f.get(k) || 0) + w);
  for (const t of tokens) {
    if (t.cat === "noun" && t.value.type !== "*") add(`noun:${t.value.type}`, 3);
    else if (t.cat === "verb") add(`verb:${t.value}`, 2);
    else if (["behav", "rel", "scene", "need", "arrange", "spot", "color", "dir", "pin", "speed", "cmp"].includes(t.cat)) add(`${t.cat}:${typeof t.value === "object" ? JSON.stringify(t.value) : t.value}`, 2);
    else if (t.cat === "word" && t.text.length > 2) add(`w:${t.text}`, 1);
  }
  return { f, nouns: tokens.filter((t) => t.cat === "noun" && t.value.type !== "*").map((t) => ({ type: t.value.type, domain: t.value.domain, text: t.text })) };
}

function score(a, b) {
  let shared = 0, total = 0;
  const keys = new Set([...a.keys(), ...b.keys()]);
  for (const k of keys) { const x = a.get(k) || 0, y = b.get(k) || 0; shared += Math.min(x, y); total += Math.max(x, y); }
  return total ? shared / total : 0;
}

const cache = new Map();
function exampleFeatures(mode) {
  if (!cache.has(mode)) cache.set(mode, EXAMPLES[mode].map((text) => ({ text, ...features(text) })));
  return cache.get(mode);
}

export function suggest(text, mode, limit = 3) {
  const q = features(text);
  const pool = exampleFeatures(mode);
  const ranked = pool.map((e) => ({ e, s: score(q.f, e.f) })).sort((a, b) => b.s - a.s);
  const out = [];
  const add = (t) => { if (t && !out.includes(t) && t.toLowerCase() !== text.toLowerCase().trim()) out.push(t); };
  // Adapt the best match to the person's own object: "put a lamp on the desk" → "put a vase on the desk"
  const mine = q.nouns.find((n) => n.domain === mode || n.domain === "*") || q.nouns[0];
  for (const { e, s } of ranked) {
    if (out.length >= limit) break;
    if (s <= 0 && out.length) break;
    if (mine && e.nouns.length && !e.nouns.some((n) => n.type === mine.type) && e.nouns[0].domain === mine.domain) {
      const swapped = e.text.replace(new RegExp(`\\b${e.nouns[0].text}\\b`), mine.text);
      if (swapped !== e.text) { add(swapped); continue; }
    }
    add(e.text);
  }
  if (mine && out.length < limit) add(mode === "ecad" ? `add a ${mine.text}` : `add a ${mine.text}`);
  return out.slice(0, limit);
}
