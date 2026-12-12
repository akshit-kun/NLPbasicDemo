// What the component library offers in each workspace.
// Room items drop straight into the scene (onto whatever is under the cursor).
// Circuit items are sent as plain-English commands so the same engine wires them up.
import { CAD_CATALOG } from "../cad/catalog.js";

const cad = (type, label) => ({ id: type, icon: type, label: label || CAD_CATALOG[type]?.label || type, type });

export const ROOM_LIBRARY = [
  { title: "Furniture", items: ["table", "coffee_table", "desk", "chair", "office_chair", "stool", "sofa", "armchair", "bed", "bookshelf", "cabinet", "nightstand", "tv_stand", "wardrobe"].map((t) => cad(t)) },
  { title: "Light & tech", items: [cad("lamp", "Lamp"), cad("floor_lamp"), cad("desk_lamp"), cad("tv"), cad("monitor"), cad("laptop"), cad("keyboard"), cad("mouse"), cad("phone"), cad("clock")] },
  { title: "Tabletop & decor", items: ["book", "mug", "plate", "bowl", "bottle", "vase", "plant", "candle", "frame", "apple", "pen", "rug", "box", "ball"].map((t) => cad(t)) },
  { title: "Shapes", items: ["cube", "cylinder", "sphere", "cone"].map((t) => cad(t)) },
];

const part = (id, icon, label, command, sub, swatch) => ({ id, icon, label, command, sub, swatch });

export const CIRCUIT_LIBRARY = [
  { title: "Boards", items: [part("arduino", "arduino", "Arduino Uno", "add an arduino", "ATmega328P · 5 V"), part("breadboard", "breadboard", "Breadboard", "add a breadboard", "30 rows · 2 rails")] },
  {
    title: "Lights & sound",
    items: [
      part("led-red", "led", "Red LED", "add a red led", "Vf 2.0 V", "#ff3b30"),
      part("led-green", "led", "Green LED", "add a green led", "Vf 2.2 V", "#22c55e"),
      part("led-blue", "led", "Blue LED", "add a blue led", "Vf 3.0 V", "#3b82f6"),
      part("led-yellow", "led", "Yellow LED", "add a yellow led", "Vf 2.1 V", "#facc15"),
      part("led-white", "led", "White LED", "add a white led", "Vf 3.0 V", "#e5e7eb"),
      part("buzzer", "buzzer", "Piezo buzzer", "add a buzzer", "tone()"),
    ],
  },
  { title: "Inputs", items: [part("button", "button", "Push button", "add a button", "INPUT_PULLUP"), part("pot", "potentiometer", "Potentiometer", "add a potentiometer", "10 kΩ · analog")] },
  {
    title: "Resistors",
    items: [
      part("r220", "resistor", "220 Ω", "add a 220 ohm resistor", "red-red-brown"),
      part("r330", "resistor", "330 Ω", "add a 330 ohm resistor", "orange-orange-brown"),
      part("r1k", "resistor", "1 kΩ", "add a 1k resistor", "brown-black-red"),
      part("r10k", "resistor", "10 kΩ", "add a 10k resistor", "brown-black-orange"),
    ],
  },
  {
    title: "Ready-made circuits",
    items: [
      part("q-alt", "wave", "Alternate blink", "add 2 leds and make them blink alternately", "2 LEDs"),
      part("q-traffic", "traffic", "Traffic light", "add a traffic light", "3 LEDs"),
      part("q-knight", "wave", "Scanner", "add 6 red leds and make them chase back and forth", "6 LEDs"),
      part("q-dimmer", "potentiometer", "Knob dimmer", "add a blue led and a potentiometer to control the led brightness", "PWM"),
    ],
  },
];
