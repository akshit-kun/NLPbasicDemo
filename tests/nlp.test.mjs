import test from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "../src/nlp/tokenize.js";
import { parse } from "../src/nlp/parser.js";

const frames = (s) => parse(s).frames;

test("spelling, slang and number words are normalised", () => {
  const { tokens, corrections } = tokenize("bro add two resistrs and conect it to aurdino");
  assert.deepEqual(corrections.map((c) => c.to), ["resistors", "connect", "arduino"]);
  assert.equal(tokens[0].value, "create");
  assert.equal(tokens[1].value, 2);
  assert.equal(tokens[2].value.type, "resistor");
  assert.ok(!tokens.some((t) => t.text === "bro"));
});

test("units are attached to numbers (cm, m, ms, ohms, k)", () => {
  const t = tokenize("120cm 1.5 m 500ms 4.7k 220 ohm 2 seconds").tokens;
  assert.deepEqual(t.map((x) => [x.kind, Math.round(x.value * 1000) / 1000]), [["length", 1.2], ["length", 1.5], ["time", 500], ["ohm", 4700], ["ohm", 220], ["time", 2000]]);
});

test("the headline ECAD sentence splits into three clauses with the right intents", () => {
  const f = frames("bro add 2 resistors and connect it to arduino and make them blink alternatively");
  assert.deepEqual(f.map((x) => x.intent), ["create", "connect", "behaviour"]);
  assert.equal(f[0].targets[0].count, 2);
  assert.equal(f[0].targets[0].noun.type, "resistor");
  assert.equal(f[1].targets[0].pronoun, "single");
  assert.equal(f[1].destination.landmarks[0].noun.type, "arduino");
  assert.deepEqual(f[2].behaviour.kinds, ["blink", "alternate"]);
  assert.equal(f[2].targets[0].pronoun, "group");
});

test("'put a table and keep a book on it' = create table, create book on 'it'", () => {
  const f = frames("put a table and keep a book on it");
  assert.equal(f.length, 2);
  assert.equal(f[0].intent, "create");
  assert.equal(f[0].targets[0].noun.type, "table");
  assert.equal(f[1].intent, "create");
  assert.equal(f[1].relation.type, "on");
  assert.equal(f[1].relation.landmarks[0].pronoun, "single");
});

test("coordinated objects share a relation; elliptical clauses inherit the verb", () => {
  const a = frames("put a lamp, a book and a mug on the desk");
  assert.equal(a.length, 1);
  assert.equal(a[0].targets.length, 3);
  assert.equal(a[0].relation.landmarks[0].noun.type, "desk");
  const b = frames("place a laptop on the desk and a mouse next to it");
  assert.equal(b.length, 2);
  assert.equal(b[1].intent, "create");
  assert.equal(b[1].relation.type, "next");
});

test("relations with distances, between, around, surfaces", () => {
  assert.equal(frames("place the lamp 50cm to the left of the sofa")[0].relation.distance, 0.5);
  const btw = frames("put the plant between the sofa and the tv")[0];
  assert.equal(btw.relation.type, "between");
  assert.equal(btw.relation.landmarks.length, 2);
  assert.equal(frames("add 4 chairs around the table")[0].relation.type, "around");
  const shelf = frames("stack 3 books on the second shelf of the bookshelf")[0];
  assert.equal(shelf.relation.surface.ordinal, 2);
  assert.equal(frames("put a plant on the top of the bookshelf")[0].relation.surface.top, true);
});

test("dimensions, scale words and colours", () => {
  assert.deepEqual(frames("add a 120x60x75cm desk")[0].attrs.dims, { 0: 1.2, 1: 0.6, 2: 0.75 });
  assert.deepEqual(frames("make the table 1.5 m wide and 90 cm tall")[0].attrs.dims, { 0: 1.5, 2: 0.9 });
  assert.equal(frames("make it red and twice as big")[0].attrs.scale, 2);
  assert.equal(frames("make it 20% smaller")[0].attrs.scale, 0.8);
  const f = frames("make the second led blue")[0];
  assert.equal(f.targets[0].ordinal, 2);
  assert.equal(f.attrs.color, "blue");
});

test("behaviour details: periods, speed, triggers, phrasal verbs", () => {
  assert.equal(frames("make the leds blink every half a second")[0].behaviour.periodMs, 500);
  assert.equal(frames("make it faster")[0].intent, "behaviour");
  const t = frames("connect the buzzer to pin 8 and make it beep when the button is pressed");
  assert.deepEqual(t[0].pins, ["D8"]);
  assert.equal(t[1].behaviour.trigger, "button");
  assert.deepEqual(frames("turn the red led off")[0].behaviour.kinds, ["off"]);
  assert.equal(frames("turn the chair 90 degrees")[0].intent, "rotate");
  assert.equal(frames("turn the chair to face the table")[0].intent, "face");
});

test("pins: 'pins 2 and 3', 'd13', 'a0'", () => {
  assert.deepEqual(frames("connect the leds to pins 2 and 3")[0].pins, ["D2", "D3"]);
  assert.deepEqual(frames("move the led to d9")[0].pins, ["D9"]);
  assert.deepEqual(frames("connect the knob to a0")[0].pins, ["A0"]);
});

test("questions", () => {
  assert.equal(frames("what is on the table")[0].query, "relation");
  assert.equal(frames("how many chairs are there")[0].query, "count");
});

test("part designators and names: led2, r1, chair 2", () => {
  assert.equal(frames("disconnect led2")[0].targets[0].index, 2);
  assert.equal(frames("set r1 to 330 ohms")[0].targets[0].noun.type, "resistor");
  const f = frames("make led3 purple")[0];
  assert.equal(f.intent, "modify");
  assert.equal(f.targets[0].index, 3);
  assert.equal(frames("move chair 2 next to the table")[0].targets[0].index, 2);
});

test("stop blinking / one by one / lift", () => {
  const s = frames("stop blinking")[0];
  assert.equal(s.intent, "behaviour");
  assert.equal(s.negated, true);
  assert.ok(frames("make them blink one by one")[0].behaviour.kinds.includes("chase"));
  assert.deepEqual(frames("lift the mug 20cm")[0].direction, [0, 0, 1]);
});

test("'turn X towards Y' and friends mean face", () => {
  for (const s of ["turn the chair towards the table", "rotate the chair toward the table", "turn the sofa to the tv", "point the lamp at the sofa", "make the chair face the table"]) {
    const f = frames(s)[0];
    assert.equal(f.intent, "face", s);
    assert.equal(f.relation.type, "facing", s);
  }
  assert.equal(frames("turn the chair 90 degrees")[0].intent, "rotate");
});
