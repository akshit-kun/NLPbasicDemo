// "Understand whatever I say": repeats, needs, scenes, arrangements, questions, corrections,
// circuit effects and diagnostics.
import test from "node:test";
import assert from "node:assert/strict";
import { createApp, runCommand } from "../src/engine.js";
import { parse } from "../src/nlp/parser.js";
import { ROOM } from "../src/cad/smart.js";
import { suggest } from "../src/nlp/suggest.js";

function run(...cmds) {
  let app = createApp();
  const log = [];
  for (const c of cmds) { const r = runCommand(app, c); app = r.app; log.push(...r.reply.messages); }
  return { app, objs: app.cad.objects, d: app.ecad, log, text: log.map((m) => m.text).join("\n"), by: (n) => app.cad.objects.find((o) => o.name === n) };
}

test("everyday words aren't 'corrected' into commands", () => {
  for (const [s, bad] of [["add something to read", "rear"], ["make the room cozy", "copy"], ["dining area for 6", "are"], ["line up 4 chairs", "lime"], ["put the sofa against the wall", "again"]]) {
    assert.ok(!parse(s).corrections.some((c) => c.to === bad), `${s} → ${bad}`);
  }
});

test("'add another' / '2 more' continue the last group, re-spaced around the table", () => {
  const { objs, text } = run("add a table", "add 4 chairs around it", "add another", "add 2 more");
  const chairs = objs.filter((o) => o.type === "chair");
  assert.equal(chairs.length, 7);
  assert.match(text, /now 7 chairs around Table 1/);
  const table = objs.find((o) => o.type === "table");
  for (const c of chairs) {
    const fx = Math.sin(c.rotation), fy = -Math.cos(c.rotation);
    assert.ok(fx * (table.position[0] - c.position[0]) + fy * (table.position[1] - c.position[1]) > 0, `${c.name} faces the table`);
  }
});

test("needs become sensible objects", () => {
  const { objs } = run("i need somewhere to sit", "add something to read", "give me some lighting");
  assert.ok(objs.some((o) => o.type === "sofa"));
  const book = objs.find((o) => o.type === "book");
  assert.ok(book.support, "the book is put on something, not the floor");
  assert.ok(objs.some((o) => o.type === "floor_lamp"));
});

test("scene recipes: cozy, home office, bedroom, dining for 6", () => {
  const cozy = run("make the room cozy").objs.map((o) => o.type);
  for (const t of ["sofa", "coffee_table", "rug", "floor_lamp", "plant", "armchair", "candle"]) assert.ok(cozy.includes(t), `cozy has ${t}`);
  const office = run("set up a home office");
  for (const t of ["monitor", "keyboard", "mouse", "desk_lamp", "mug"]) {
    const o = office.objs.find((x) => x.type === t);
    assert.ok(o?.support, `${t} sits on the desk`);
  }
  const dining = run("dining area for 6").objs;
  assert.equal(dining.filter((o) => o.type === "chair").length, 6);
  assert.equal(dining.find((o) => o.type === "table").size[0], 1.8);
  const bed = run("i want a bedroom").objs;
  assert.equal(bed.filter((o) => o.type === "desk_lamp" && o.support).length, 2);
});

test("room spots: corner, back wall, middle", () => {
  const { by } = run("put the plant in the corner", "put a sofa against the wall", "put a table in the middle");
  const plant = by("Plant 1"), sofa = by("Sofa 1"), table = by("Table 1");
  assert.ok(Math.abs(plant.position[0]) > ROOM.maxX - 0.5 && Math.abs(plant.position[1]) > ROOM.maxY - 0.5);
  assert.ok(Math.abs(sofa.position[1] + sofa.size[1] / 2 - ROOM.maxY) < 0.05, "sofa's back touches the back wall");
  assert.ok(Math.hypot(table.position[0], table.position[1]) < 0.01);
});

test("arrangements: row, stack, circle", () => {
  const row = run("add 4 chairs", "line them up").objs.filter((o) => o.type === "chair");
  assert.equal(new Set(row.map((c) => c.position[1].toFixed(3))).size, 1, "same y = a row");
  const stack = run("add 3 books", "stack them").objs.filter((o) => o.type === "book");
  assert.equal(stack[1].support.id, stack[0].id);
  assert.equal(stack[2].support.id, stack[1].id);
  const circle = run("add 5 stools", "arrange the stools in a circle").objs;
  const cx = circle.reduce((s, o) => s + o.position[0], 0) / 5, cy = circle.reduce((s, o) => s + o.position[1], 0) / 5;
  const radii = circle.map((o) => Math.hypot(o.position[0] - cx, o.position[1] - cy));
  assert.ok(Math.max(...radii) - Math.min(...radii) < 0.01);
});

test("'a bit', 'put it back', swap", () => {
  const r = run("add a table", "move it a bit to the left");
  assert.ok(Math.abs(r.by("Table 1").position[0] + 0.1) < 1e-6);
  const back = run("add a table", "move it 2 m to the right", "put it back");
  assert.ok(Math.abs(back.by("Table 1").position[0]) < 1e-6);
  const sw = run("add a chair", "add a lamp", "swap the chair and the lamp");
  assert.ok(sw.text.includes("Swapped"));
});

test("questions never move things; yes/no answers", () => {
  const r = run("put a table and keep a book on it", "add a mug", "is the mug on the table", "is the book on the table", "are there any chairs");
  assert.equal(r.by("Mug 1").support, null, "asking didn't move the mug");
  assert.match(r.text, /No — Mug 1 is on the floor/);
  assert.match(r.text, /Yes — Book 1 is resting on Table 1/);
  assert.match(r.text, /No, there aren't any yet/);
});

test("corrections and undo phrases", () => {
  const r = run("add a red chair and a blue chair", "paint the red one green", "no i meant the blue one");
  const chairs = r.objs.filter((o) => o.type === "chair");
  assert.deepEqual(chairs.map((c) => c.colorName), ["red", "green"]);
  const u = run("add a table", "add a lamp", "never mind");
  assert.equal(u.objs.length, 1);
});

test("custom names and compound requests", () => {
  const r = run("add a desk with a laptop on it", "rename the desk to bob", "make bob blue", "add a table for 4");
  assert.equal(r.objs.find((o) => o.type === "laptop").support.id, r.objs.find((o) => o.type === "desk").id);
  assert.equal(r.objs.find((o) => o.type === "desk").colorName, "blue");
  assert.equal(r.objs.filter((o) => o.type === "chair").length, 4);
});

test("circuit: new LEDs join the running pattern; effects; N times; back on", () => {
  const r = run("add 2 leds and make them blink alternately", "add another led");
  assert.equal(r.d.tasks[0].outputs.length, 3);
  assert.match(r.text, /joined the alternate blink/);
  const p = run("add a led", "make it police lights");
  assert.deepEqual(p.d.parts.filter((x) => x.type === "led").map((x) => x.attrs.color), ["red", "blue"]);
  const t = run("add a led", "make it blink 3 times");
  assert.equal(t.d.tasks[0].cycles, 3);
  const on = run("add 2 leds and make them chase", "turn everything off", "turn them back on");
  assert.equal(on.d.tasks[0].gen.kind, "chase");
  const nl = run("make a night light");
  assert.equal(nl.d.tasks[0].kind, "glow");
  const db = run("make a doorbell");
  assert.ok(db.d.tasks.some((x) => x.kind === "button" && x.mode === "hold"));
});

test("circuit questions: free pins, explain, why", () => {
  const r = run("add 2 leds and make them blink alternately", "what pins are free", "what does the code do", "add a led", "turn led3 off", "why is led3 not blinking");
  assert.match(r.text, /Free digital pins: .*D2/);
  assert.match(r.text, /alternate blink — 2 steps/);
  assert.match(r.text, /no behaviour drives it/);
});

test("never stuck: unknown sentences get suggestions", () => {
  const r = run("blorp the table");
  const s = r.log.find((m) => m.kind === "suggest");
  assert.ok(s && s.items.length >= 2);
  assert.ok(suggest("put the vase on the desk please", "cad").length > 0);
});
