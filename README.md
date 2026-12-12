# CADVoice — speak it, build it

CADVoice turns plain English (typed or spoken) into a 3D room or a working Arduino circuit, in the browser, with no server and no account.

```
put a table and keep a book on it
→ Table 1 (120×80×75 cm) on the floor; Book 1 resting on its top at exactly 75 cm (contact gap 0.0 cm)

bro add 2 resistors and connect it to arduino and make them blink alternatively
→ Arduino Uno + breadboard, R1/R2 (220 Ω) wired to D13/D12. Resistors can't light up,
  so LED1/LED2 are added in series. The sketch is generated and the simulation runs:
  each LED carries 11.7 mA, alternating every 500 ms.
```

## Run it

Easiest: install [Node.js](https://nodejs.org) 20 or newer, then double-click `START-WINDOWS.bat` (Windows) or run `bash start-mac-linux.sh` (Mac/Linux). It installs packages on the first run and opens the app. See `HOW-TO-RUN.txt`.

By hand:

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 58 tests: language, spatial reasoning, wiring, simulation, code generation
npm run build      # production bundle in dist/
```

## Using it

- **Talk or type** in the command dock at the bottom. Voice uses the Web Speech API (Chrome or Edge):
  - tap the orange orb to say one thing,
  - hold **Space** anywhere (when you're not typing) for push-to-talk,
  - turn on **Hands-free** to keep listening — every sentence you finish runs.
  The speaker button reads replies aloud; the chat button opens the full conversation. Press **/** to jump to the text box.
- **Library** (left): click a tile to add it, or drag it onto the scene. In the Room, a dropped object lands exactly where you let go — on top of the furniture under the cursor, or on the floor. In the Circuit, parts are auto-wired onto the breadboard. You can add just a breadboard and an Arduino first, then say "add 2 resistors and make them blink alternately".
- **Hover** anything for a live info card. On the breadboard, hover a hole: its 5-hole strip (or the whole rail) lights up and the card lists what's connected there — Arduino pin, part legs — and the voltage while simulating. Hover Arduino header pins and jumper wires too.
- **Select** by clicking. Room objects get size/position/finish/turn-to-face controls and can be **dragged** directly — drag a mug onto the sofa and it rests on the seat. Circuit parts get a pin picker (busy pins swap), LED colour, resistor value, flip, unplug, delete, and live current/voltage.
- **Navigate**: drag to orbit, right-drag to pan, wheel zooms toward the cursor, double-click to fly to an object. The cube in the corner snaps to standard views (click a face) or orbits (drag it). Side buttons: home, frame selection (F), turntable, labels, snapshot. Esc deselects, Delete removes, Ctrl+Z / Ctrl+Shift+Z undo/redo.

Open **Demos** for one-click scripts: living room, study corner, dining set, alternate blink, traffic light, scanner, button + buzzer, knob dimmer, and "what if there's no resistor".

## Things you can say

**3D room (CAD)**

| You say | What happens |
|---|---|
| put a table and keep a book on it | the book rests on the table top, 0 cm gap |
| add 4 chairs around the table | chairs spread over the sides, tucked in, all facing the table |
| place a laptop on the desk and a mug next to it | the mug goes on the desk beside the laptop, not on the floor |
| put a lamp on the desk / add a lamp | desk lamp on furniture, floor lamp on the floor |
| stack 3 books on the second shelf of the bookshelf | each book rests on the one below |
| put a rug under the sofa | the rug slides under and the sofa now stands on it |
| put the plant between the sofa and the tv | midpoint, avoiding collisions |
| add a sofa facing the tv · turn the chair to face the desk | orientation toward a target |
| place the lamp 50 cm to the left of the sofa | exact edge-to-edge distance |
| make the table 1.5 m wide and blue · make it 20% smaller | things on top are re-seated |
| move the table 1 m left | what rests on it moves with it |
| delete the table | what was on it falls to the floor (or onto whatever is below) |
| what is on the table? · how far is the chair from the tv? | answers from the scene graph |

**Electronics (ECAD)**

| You say | What happens |
|---|---|
| add 2 LEDs and make them blink alternately | auto-wired with 220 Ω resistors, pattern generated, simulation starts |
| add 6 red leds and make them chase back and forth | Knight Rider scanner |
| add a traffic light | red/yellow/green LEDs, 3 s / 3 s / 1 s |
| add a button on pin 2 and make it toggle the led | INPUT_PULLUP + debounced toggle; click the 3D button to press it |
| make the buzzer beep when the button is pressed | tone() while held |
| add a potentiometer to control the led brightness | moves the LED to a PWM pin; drag the knob slider |
| use the potentiometer to control the blink speed | the knob scales the pattern timing |
| make it faster · blink every 200 ms · stop blinking | edits the running behaviour |
| move the LED to pin 9 · set r1 to 1k · make led2 blue · flip the led | pins are swapped if busy |
| add a red led without a resistor · turn it on | the solver finds ~81 mA and the LED burns out |
| show the code · export as ino | the generated sketch |

Typos and slang are fine ("resistrs", "aurdino", "bro", "pls"). Several instructions can go in one sentence; "it", "them", "both", "the red one", "the second chair" and "LED2" all resolve against what you said before.

## How it works

```
text ─► normalise ─► tokenize ─► segment ─► frames ─► resolve ─► execute ─► scene / circuit
        slang,       longest-     clauses,   intent,     it/them,    CAD spatial solver
        typos,       phrase       ellipsis,  targets,    ordinals,   ECAD design → layout →
        numbers,     lexicon      coordin-   relation,   names,      netlist → solver,
        units                     ation      behaviour   filters     sketch + virtual Arduino
```

- **Language (`src/nlp`)** — a rule-based semantic parser. The lexicon maps ~1,000 words and phrases (objects, parts, colours, materials, spatial relations, verbs, behaviours, units) to categories. Clauses are split on "and/then/commas" only when the right-hand side has its own verb; verbless parts inherit the previous verb ("add a table, a chair and a lamp") or share a relation ("put a lamp and a book on the desk"). Each clause becomes a frame. The resolver ties noun phrases to objects using the conversation history, so "it" in "add 2 resistors and connect it to arduino" means both resistors.
- **3D room (`src/cad`)** — every object type knows its real size and its support surfaces (a chair's seat is at 50 % of its height and offset forward; a bookshelf has five shelves plus its top). Objects store the centre of their bottom face, so resting on a surface means the bottom equals the surface height exactly. A support tree carries children when parents move, re-seats them on resize, and drops them by gravity on delete. Free-spot search keeps objects from overlapping on floors and surfaces.
- **Electronics (`src/ecad`)** — commands edit a logical design (LED + resistor on a pin, button on a pin, knob on an analog pin, behaviour tasks). `layout.js` builds a real breadboard layout from it (resistors across the centre trench, LEDs in 2.54 mm rows, ground rails bridged) and derives the netlist from the breadboard strips. `solver.js` is a modified-nodal-analysis DC solver with Arduino pins as 25 Ω sources, INPUT_PULLUP, piecewise-linear LEDs and potentiometers. `program.js` compiles behaviours to a non-blocking `millis()` Arduino sketch and runs the same logic in a virtual Arduino, so the simulation and the code always agree.
- **3D (`src/three`)** — procedural, parametric Three.js models built at their exact sizes, with HDR bloom for LEDs and lamps, an outline for the selection, smooth transitions and CSS labels.

The language engine is deterministic and runs instantly in the browser, so no model training (and no GPU) is needed. A learned model could be added later as a fallback for phrasings the rules miss.

## Project layout

```
src/
  engine.js            utterance → routed frames → new state, undo/redo
  nlp/                 lexicon, tokenizer, parser, reference resolver
  cad/                 object catalogue, spatial solver, CAD executor
  ecad/                parts, layout + netlist, MNA solver, sketch + virtual Arduino, simulator, ECAD executor
  three/               viewport, procedural CAD/ECAD models, canvas textures
  ui/                  React app, panels, voice, demos, exporters
tests/                 node --test suites
legacy/                the previous implementation, kept for reference
```

## Limitations

- The circuit solver is DC with piecewise-linear LEDs, evaluated every 5 ms; it is meant for learning and prototyping, not sign-off. The generated sketch has not been compiled in CI (no Arduino toolchain there); paste it into the Arduino IDE to upload.
- One Arduino Uno per bench. Supported parts: LED, resistor, push button, piezo buzzer, potentiometer.
- Placement uses axis-aligned footprints after rotation, which is conservative for rotated objects.
- Voice recognition depends on the browser (Chrome/Edge).

## Licence

MIT — see [LICENSE](LICENSE).
