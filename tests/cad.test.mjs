import test from "node:test";
import assert from "node:assert/strict";
import { createApp, runCommand } from "../src/engine.js";
import { worldSurfaces, footprint } from "../src/cad/spatial.js";

function run(...cmds) {
  let app = createApp();
  const log = [];
  for (const c of cmds) { const r = runCommand(app, c); app = r.app; log.push(...r.reply.messages.map((m) => m.text)); }
  return { app, objs: app.cad.objects, log, by: (name) => app.cad.objects.find((o) => o.name === name) };
}
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const overlap = (a, b) => { const fa = footprint(a), fb = footprint(b); return fa.minX < fb.maxX - 1e-6 && fa.maxX > fb.minX + 1e-6 && fa.minY < fb.maxY - 1e-6 && fa.maxY > fb.minY + 1e-6; };

test("a book put on a table rests exactly on its top surface (0 cm gap)", () => {
  const { by } = run("put a table and keep a book on it");
  const table = by("Table 1");
  const book = by("Book 1");
  close(book.position[2], table.position[2] + table.size[2]);
  assert.deepEqual(book.support, { id: table.id, surface: 0 });
});

test("things placed on the same surface never overlap and stay inside it", () => {
  const { by, objs } = run("add a desk", "put a laptop, a book, a mug and a lamp on the desk");
  const desk = by("Desk 1");
  const s = worldSurfaces(desk)[0];
  const onDesk = objs.filter((o) => o.support?.id === desk.id);
  assert.equal(onDesk.length, 4);
  for (const o of onDesk) {
    close(o.position[2], 0.75);
    const f = footprint(o);
    assert.ok(f.minX >= s.center[0] - s.halfX - 1e-6 && f.maxX <= s.center[0] + s.halfX + 1e-6);
  }
  for (let i = 0; i < onDesk.length; i++) for (let j = i + 1; j < onDesk.length; j++) assert.ok(!overlap(onDesk[i], onDesk[j]), `${onDesk[i].name} overlaps ${onDesk[j].name}`);
});

test("a lamp on a desk becomes a desk lamp; a lamp on the floor is a floor lamp", () => {
  const { objs } = run("add a desk", "put a lamp on the desk", "add a lamp");
  assert.deepEqual(objs.filter((o) => /lamp/.test(o.type)).map((o) => o.type), ["desk_lamp", "floor_lamp"]);
});

test("resizing a table re-seats what is on it; moving it carries them along", () => {
  const { by } = run("put a table and keep a book on it", "make the table 1 m tall", "move the table 50 cm left");
  const t = by("Table 1"), b = by("Book 1");
  close(b.position[2], 1.0);
  close(t.position[0], -0.5);
  assert.ok(Math.abs(b.position[0] - t.position[0]) < 0.6);
});

test("chairs around a table are distributed per side and face it", () => {
  const { objs, by } = run("add a table 1.8 m wide", "add 6 chairs around the table");
  const table = by("Table 1");
  const chairs = objs.filter((o) => o.type === "chair");
  assert.equal(chairs.length, 6);
  for (const c of chairs) {
    // the chair's front (-Y local) points toward the table centre
    const fx = Math.sin(c.rotation), fy = -Math.cos(c.rotation);
    const tx = table.position[0] - c.position[0], ty = table.position[1] - c.position[1];
    assert.ok(fx * tx + fy * ty > 0, `${c.name} does not face the table`);
  }
  assert.equal(new Set(chairs.map((c) => c.name)).size, 6);
});

test("stacking: each book rests on the previous one", () => {
  const { objs } = run("add a bookshelf", "stack 3 books on the second shelf of the bookshelf");
  const books = objs.filter((o) => o.type === "book");
  assert.equal(books.length, 3);
  close(books[1].position[2], books[0].position[2] + books[0].size[2]);
  close(books[2].position[2], books[1].position[2] + books[1].size[2]);
  assert.equal(books[1].support.id, books[0].id);
});

test("deleting a table lets the things on it fall to the floor", () => {
  const { objs, log } = run("put a table and keep a book on it", "delete the table");
  assert.equal(objs.length, 1);
  close(objs[0].position[2], 0);
  assert.equal(objs[0].support, null);
  assert.ok(log.some((l) => /dropped to the floor/.test(l)));
});

test("a rug slid under a sofa lifts the sofa onto the rug", () => {
  const { by } = run("add a sofa", "put a rug under the sofa");
  const sofa = by("Sofa 1"), rug = by("Rug 1");
  close(sofa.position[2], rug.size[2]);
  assert.equal(sofa.support.id, rug.id);
});

test("objects placed beside each other don't collide", () => {
  const { objs } = run("add a sofa", "add a plant to the left of the sofa", "add a floor lamp to the right of the sofa", "add a coffee table in front of the sofa");
  for (let i = 0; i < objs.length; i++) for (let j = i + 1; j < objs.length; j++) assert.ok(!overlap(objs[i], objs[j]), `${objs[i].name} overlaps ${objs[j].name}`);
});

test("references: 'it', 'the red one', ordinals, and auto-created landmarks", () => {
  const { by, log } = run("put a book on the table", "add a red chair and a blue chair", "make the red one 2x bigger", "rotate the second chair 90 degrees");
  assert.ok(log.some((l) => /no table yet/.test(l)));
  close(by("Chair 1").size[2], 1.8);
  close(by("Chair 2").rotation, Math.PI / 2);
});

test("undo and redo restore the scene", () => {
  let app = createApp();
  app = runCommand(app, "add a table").app;
  app = runCommand(app, "add a chair").app;
  assert.equal(app.cad.objects.length, 2);
  app = runCommand(app, "undo").app;
  assert.equal(app.cad.objects.length, 1);
  app = runCommand(app, "redo").app;
  assert.equal(app.cad.objects.length, 2);
});

test("queries describe the support tree", () => {
  const { log } = run("put a table and keep a book on it", "what is on the table");
  assert.ok(log.some((l) => /On Table 1: Book 1/.test(l)));
});

test("'delete everything on the table' only removes what rests on it", () => {
  const { objs } = run("put a table and keep a book on it", "add a chair", "put a mug on the book", "delete everything on the table");
  assert.deepEqual(objs.map((o) => o.type).sort(), ["chair", "table"]);
});

test("lifting raises an object instead of sliding it", () => {
  const { by } = run("put a table and keep a book on it", "lift the book 20cm");
  close(by("Book 1").position[2], 0.95);
});

test("'turn the chair towards the table' points the chair's front at the table", () => {
  const { by } = run("add a table", "add a chair 2 m to the right of the table", "turn the chair towards the table");
  const c = by("Chair 1"), t = by("Table 1");
  const fx = Math.sin(c.rotation), fy = -Math.cos(c.rotation);
  const dx = t.position[0] - c.position[0], dy = t.position[1] - c.position[1];
  assert.ok((fx * dx + fy * dy) / Math.hypot(dx, dy) > 0.999);
});

test("library drop onto a table rests the object exactly at the drop point; drag carries children", async () => {
  const { applyDrop, applyMoveTo } = await import("../src/engine.js");
  let { app } = run("add a table");
  const table = app.cad.objects[0];
  const d = applyDrop(app, "book", [0.3, 0.1], table.id);
  const book = d.app.cad.objects.find((o) => o.type === "book");
  assert.deepEqual(book.position, [0.3, 0.1, 0.75]);
  assert.equal(book.support.id, table.id);
  const lamp = applyDrop(d.app, "lamp", [-0.3, 0], table.id).app.cad.objects.find((o) => /lamp/.test(o.type));
  assert.equal(lamp.type, "desk_lamp");
  const m = applyMoveTo(d.app, table.id, [-2, 1], null);
  const moved = m.app.cad.objects.find((o) => o.id === book.id);
  close(moved.position[0], -1.7);
  close(moved.position[2], 0.75);
  const back = applyMoveTo(m.app, book.id, [3, 3], null).app.cad.objects.find((o) => o.id === book.id);
  assert.equal(back.support, null);
  close(back.position[2], 0);
});
