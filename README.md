<p align="center">
  <a href="https://cadvoice-studio.netlify.app">
    <img src="docs/readme/banner.svg" width="100%" alt="CADVoice. Speak it. Build it. A sentence types itself and becomes a drawing of a table with a book resting on it, then a circuit whose two LEDs blink in turn.">
  </a>
</p>

<p align="center">
  <a href="https://cadvoice-studio.netlify.app"><img alt="Open the live app" src="https://img.shields.io/badge/Open_the_live_app-ff5b1f?style=for-the-badge&logoColor=white"></a>
  &nbsp;
  <a href="#run-it-on-your-laptop"><img alt="Run it on your laptop" src="https://img.shields.io/badge/Run_it_on_your_laptop-17181c?style=for-the-badge"></a>
</p>

<p align="center">
  <img alt="59 tests passing" src="https://img.shields.io/badge/tests-59_passing-1f9d63?style=flat-square">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-17181c?style=flat-square&logo=react">
  <img alt="three.js" src="https://img.shields.io/badge/three.js-0.179-17181c?style=flat-square&logo=threedotjs">
  <img alt="Vite 7" src="https://img.shields.io/badge/Vite-7-17181c?style=flat-square&logo=vite">
  <img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-17181c?style=flat-square">
</p>

<br>

**CADVoice is a 3D design studio you talk to.** Describe a room and the furniture lands where you meant it, resting exactly on whatever it should. Describe a circuit and it gets placed on a breadboard, wired to an Arduino, simulated, and written up as code you can upload to a real board.

Type it or say it. Slang and typos are fine: *"bro add 2 resistors and connect it to arduino and make them blink alternatively"* works exactly as written.

<br>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/room.gif" width="100%" alt="Typing three sentences builds a table with a book on it, then four chairs around it, then a fifth.">
      <p><b>Rooms.</b> <code>put a table and keep a book on it</code>, then <code>add 4 chairs around the table</code>, then just <code>add another</code>.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/circuit.gif" width="100%" alt="One sentence places an Arduino, a breadboard, two resistors and two LEDs, wires them, and the LEDs start blinking in turn.">
      <p><b>Circuits.</b> One sentence builds, wires and runs the whole thing. Then <code>make it faster</code>.</p>
    </td>
  </tr>
</table>

<br>

## Rooms where things rest exactly on things

<img src="docs/readme/room-book.jpg" width="100%" alt="A table with a red book on it. The inspector reads: Resting on Table 1, bottom at 75 cm, contact gap 0.0 cm.">

Every object knows its real size and which of its surfaces can hold things: a table top, a chair seat, each shelf of a bookshelf. Put a book on a table and the bottom of the book sits at exactly 75 cm. Move the table and the book rides along. Delete it and the book falls to the floor.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/room-dining.jpg" width="100%" alt="A dining table with seven chairs evenly spaced around it, a bowl with an apple, a plate and a bottle.">
      <p><code>add 6 chairs around the table</code>, then <code>add another</code>. It knows you mean another chair, so all seven are re-spaced evenly.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/room-cozy.jpg" width="100%" alt="A sofa facing a coffee table with a candle and a book, a rug, a floor lamp, a plant and an armchair.">
      <p><code>make the room cozy</code>. Three words become eight steps: sofa, rug, coffee table, lamp, plant, armchair, candle, book.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/room-study.jpg" width="100%" alt="A desk with a laptop, mug and lamp, an office chair facing it, and a bookshelf with three books stacked on the second shelf and a plant on top.">
      <p><code>stack 3 books on the second shelf of the bookshelf</code>. Each book rests on the one below it.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/room-living.jpg" width="100%" alt="A living room: a sofa on a rug facing a TV on a stand, a coffee table with a vase and a book between them, a floor lamp and a plant.">
      <p><code>place a coffee table between the sofa and the tv stand</code>, then <code>put a vase and a book on the coffee table</code>.</p>
    </td>
  </tr>
</table>

<br>

## Circuits that actually run

<img src="docs/readme/circuit-alt.jpg" width="100%" alt="An Arduino Uno wired to a breadboard with two resistors and two LEDs. The reply explains each step and the simulator shows 11.7 mA through the lit LED with a logic analyzer trace for pins D12 and D13.">

Resistors can't light up on their own, so CADVoice adds an LED in series with each one and tells you it did. It then solves the circuit (4.71 V on the pin, 11.7 mA through the LED), runs the blink pattern on a virtual Arduino, and draws the pin signals on a logic analyzer.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/circuit-hover.jpg" width="100%" alt="Close-up of the breadboard. Hovering hole 3h shows a card: strip 3 f to j, 5 holes joined, connected to Arduino D13 and R1 lead 1, voltage 4.71 V.">
      <p><b>Hover any hole.</b> Its whole strip lights up, and a card lists what's connected and the live voltage.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/circuit-traffic-code.jpg" width="100%" alt="A red, yellow and green LED traffic light on the breadboard, with the generated Arduino sketch in the code panel.">
      <p><code>add a traffic light</code>. The <b>Code</b> tab holds a real Arduino sketch, non-blocking with <code>millis()</code>, ready to paste into the Arduino IDE.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/circuit-knight.jpg" width="100%" alt="Six red LEDs in a row scanning back and forth, with six traces on the logic analyzer.">
      <p><code>add 6 red leds and make them chase back and forth</code>, then <code>make it faster</code>.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/circuit-police.jpg" width="100%" alt="Four LEDs recoloured red and blue, flashing like police lights.">
      <p><code>make them police lights</code>. It recolours the LEDs red and blue and writes the flash pattern. <code>make a disco</code>, <code>make a night light</code>, <code>make a doorbell</code> and <code>make an alarm</code> work too.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/circuit-button.jpg" width="100%" alt="A push button, a green LED and a piezo buzzer on the breadboard, with the simulator waiting for the button to be held.">
      <p><code>add a button on pin 2 and make it toggle the led</code>. Click the 3D button to press it, and the buzzer beeps while you hold it.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/room-select.jpg" width="100%" alt="The sofa selected in the living room, with the inspector showing its size, position, finish and a turn-to-face menu.">
      <p><b>Or do it by hand.</b> Click anything to edit its size, position, colour, pin or resistor value. Drag parts from the library on the left.</p>
    </td>
  </tr>
</table>

<br>

## It keeps up with the conversation

<img src="docs/readme/room-suggest.jpg" width="100%" alt="After the made-up command 'blorp the table', the reply says it couldn't work out what to do and offers three clickable suggestions: make the table 1.5 m wide, add a table for 4, make the table blue.">

You don't have to talk like a manual. When it really can't tell what you meant, it suggests three commands built around the object you mentioned, and you click one.

| You say | It understands |
|---|---|
| `add another` | one more of what you just made, joining the same group |
| `no` &nbsp;·&nbsp; `never mind` | undo that |
| `I meant the lamp` | redo your last command, with the lamp this time |
| `put it back` | return the object to where it was before |
| `move it a bit to the left` | a small nudge, not a metre |
| `is the book on the table?` | a straight yes or no, from the scene |
| `i need somewhere to sit` | a sofa, because it seats the most people |
| `why isn't led2 blinking?` | checks wiring, pin and pattern, then explains |
| `what pins are free?` | the Arduino pins you can still use |
| `turn led3 off` &nbsp;·&nbsp; `turn them back on` | pauses and resumes parts of a pattern |

<br>

## How it works

<img src="docs/readme/how-it-works.svg" width="100%" alt="How one sentence becomes a working circuit. Step 1: every word is tagged as an action, a part, a reference, a behaviour or filler. Step 2: they are grouped into three commands (create 2 resistors; connect them to Arduino; make them blink alternately), and 'it' and 'them' are worked out. Step 3: CADVoice places the parts, wires them, solves the circuit and writes the code.">

<details>
<summary><b>The details, for the curious</b></summary>
<br>

- **Language (`src/nlp`).** A rule-based parser. A lexicon of about 1,000 words and phrases maps objects, parts, colours, materials, spatial relations, verbs, behaviours and units to categories. Spelling is corrected against it, but never turns a real English word into a different one. Sentences split on "and", "then" and commas only where the next part has its own verb, so "add a table, a chair and a lamp" stays one command. A resolver ties "it", "them", "the second chair", "the red one" and "LED2" to real objects using the conversation so far.
- **Rooms (`src/cad`).** Each object stores the centre of its bottom face, so resting on a surface means the bottom equals that surface's height exactly. A support tree carries children when a parent moves, re-seats them when it's resized, and drops them by gravity when it's deleted. A free-spot search stops objects overlapping on floors and surfaces.
- **Circuits (`src/ecad`).** Commands edit a logical design: an LED and resistor on a pin, a button, a knob, a behaviour. `layout.js` turns that into a real breadboard layout on 2.54 mm holes and derives the netlist from the strips. `solver.js` is a DC nodal-analysis solver with Arduino pins as 25 Ω sources, INPUT_PULLUP, and LEDs that burn out above their rating. `program.js` compiles behaviours to a `millis()` Arduino sketch and runs the same logic on a virtual Arduino, so the simulation and the code always agree.
- **3D (`src/three`).** Every model is built in code at its real size with three.js. LEDs and lamps glow, the selection gets an outline, and the camera has its own orbit, pan, fly-to and view cube.
- **Voice (`src/ui`).** The browser's speech recognition, or on-device Whisper (about 80 MB, downloaded once) when the browser's service isn't available. After that download, it works offline.

</details>

<br>

## Run it on your laptop

You need [Node.js](https://nodejs.org) 20 or newer. Then:

| Windows | Mac or Linux |
|---|---|
| Download this repo (green **Code** button, then **Download ZIP**), unzip it, and double-click **`START-WINDOWS.bat`** | Download and unzip it, open a terminal in the folder, and run **`bash start-mac-linux.sh`** |

The first run installs packages, which takes a minute or two. Then your browser opens at `http://localhost:5173`. [HOW-TO-RUN.txt](HOW-TO-RUN.txt) has the same steps with a few tips.

If you'd rather use the terminal yourself:

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # 59 tests: language, spatial reasoning, wiring, simulation, code
npm run build   # production bundle in dist/
```

Or skip all of it and use **[the live app](https://cadvoice-studio.netlify.app)**.

<br>

## Things to try

<details>
<summary><b>Rooms</b></summary>
<br>

| You say | What happens |
|---|---|
| `put a table and keep a book on it` | the book rests on the table top, 0.0 cm gap |
| `add 4 chairs around the table` | chairs spread over the sides, all facing the table |
| `add a table for 6` &nbsp;·&nbsp; `dining area for 6` | table sized to fit, chairs placed around it |
| `make the room cozy` &nbsp;·&nbsp; `set up a home office` &nbsp;·&nbsp; `make a reading corner` | a whole arrangement, step by step |
| `place a laptop on the desk and a mug next to it` | the mug goes on the desk beside the laptop, not on the floor |
| `stack 3 books on the second shelf of the bookshelf` | each book rests on the one below |
| `put a rug under the sofa` | the rug slides under and the sofa now stands on it |
| `put the plant in the corner` &nbsp;·&nbsp; `put the sofa against the wall` | real corners and walls of the room |
| `put the chairs in a row` &nbsp;·&nbsp; `arrange them in a circle` | arrangements |
| `turn the chair towards the table` &nbsp;·&nbsp; `rotate the sofa 90 degrees` | facing and turning |
| `place the lamp 50 cm to the left of the sofa` | exact edge-to-edge distance |
| `make the table 1.5 m wide and blue` &nbsp;·&nbsp; `make it 20% smaller` | things on top are re-seated |
| `swap the chair and the lamp` | they trade places |
| `delete the table` | what was on it falls to the floor |
| `what is on the table?` &nbsp;·&nbsp; `how many chairs are there?` | answers from the scene |

</details>

<details>
<summary><b>Circuits</b></summary>
<br>

| You say | What happens |
|---|---|
| `add 2 leds and make them blink alternately` | wired with 220 Ω resistors, pattern written, simulation starts |
| `add 6 red leds and make them chase back and forth` | a scanner, like the car on TV |
| `add a traffic light` | red, yellow and green, 3 s / 3 s / 1 s |
| `make them police lights` &nbsp;·&nbsp; `make a disco` &nbsp;·&nbsp; `make a night light` | effects, with extra LEDs added if needed |
| `make a doorbell` | a button and a buzzer, wired and programmed |
| `make an alarm` | a buzzer beeping at 2500 Hz with a red LED strobing |
| `add a button on pin 2 and make it toggle the led` | INPUT_PULLUP with debounce; click the 3D button |
| `make the buzzer beep when the button is pressed` | `tone()` while held |
| `add a potentiometer to control the led brightness` | moves the LED to a PWM pin; drag the knob |
| `make it faster` &nbsp;·&nbsp; `a bit slower` &nbsp;·&nbsp; `blink every 200 ms` &nbsp;·&nbsp; `blink 3 times` | edits the running pattern |
| `move the led to pin 9` &nbsp;·&nbsp; `set r1 to 1k` &nbsp;·&nbsp; `make led2 blue` | pins swap if one is busy |
| `add a red led without a resistor` &nbsp;·&nbsp; `turn it on` | the solver finds about 81 mA and the LED burns out |
| `show the code` &nbsp;·&nbsp; `export as ino` | the generated sketch |

</details>

Open **Demos** in the app for one-click examples: living room, study corner, dining set, alternate blink, traffic light, scanner, button and buzzer, knob dimmer, and what happens without a resistor.

<br>

## Project layout

```
src/
  engine.js     a sentence in, a new scene out (with undo and redo)
  nlp/          lexicon, tokenizer, parser, reference resolver, suggestions
  cad/          object catalogue, spatial solver, scenes and arrangements
  ecad/         parts, breadboard layout and netlist, circuit solver, sketch writer, virtual Arduino
  three/        3D viewport, models, view cube
  ui/           React app, panels, voice input, demos
tests/          node --test suites
docs/readme/    the images on this page
legacy/         the earlier prototype, kept for reference
```

## Limits worth knowing

- The circuit solver is DC with simplified LEDs, re-solved every 5 ms. It's for learning and prototyping, not sign-off. Paste the sketch into the Arduino IDE to upload it to a real board.
- One Arduino Uno per bench. Parts: LED, resistor, push button, piezo buzzer, potentiometer.
- Placement uses box footprints, which is a little cautious with rotated objects.
- Browser speech works best in Chrome or Edge. Anywhere else, switch the voice toggle to **on-device**.

## Credits and licence

Started from [Charis-E-Shiny/CADVoice](https://github.com/Charis-E-Shiny/CADVoice) and rebuilt from the ground up. MIT licensed, see [LICENSE](LICENSE).
