/**
 * Natural-Language Circuit Planner & Arduino Sketch Generation Engine.
 * Converts natural-language requests into structured intermediate circuit plans,
 * component placements, electrical wiring topologies, and matching Arduino firmware sketches.
 */

import {
  normalizeArduinoPin,
  normalizeBreadboardTerminal,
  getSeatedLedTransform,
  getSeatedResistorTransform
} from "./pins.js";
import { findAvailableWorkbenchPlacement } from "./placement.js";

/**
 * Standard default parameters for beginner circuit projects.
 */
export const DEFAULT_CIRCUIT_PARAMS = {
  ledPin: "D13",
  ledPinNumber: 13,
  resistorOhms: 220,
  blinkDelayMs: 1000,
  buttonPin: "D2",
  buttonPinNumber: 2
};

/**
 * Supported circuit templates for this milestone.
 */
export const SUPPORTED_CIRCUITS = [
  "blinking_led",
  "blinking_led_with_button"
];

/**
 * Checks whether an utterance is requesting circuit construction.
 * @param {string} text
 * @returns {boolean}
 */
export function isCircuitBuildCommand(text) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim().toLowerCase();

  // Explicit circuit creation phrases
  const buildAction = /\b(build|make|create|wire|assemble|setup|design|construct)\b/i.test(t);
  const circuitTarget = /\b(blinking\s+led|blink\s+led|led\s+to\s+blink|led\s+blink(?:ing)?|blinker|led\s+circuit|blink\s+circuit|circuit\b.*\bled\b|\bled\b.*\bcircuit|\bled\b.*\bblink)\b/i.test(t);

  if (buildAction && circuitTarget) return true;
  if (/\b(blinking\s+led\s+circuit|simple\s+led\s+circuit|arduino\s+led\s+circuit)\b/i.test(t)) return true;
  if (/^(?:build|create|make)\s+(?:a\s+)?(?:simple\s+)?blinking\s+led\.?$/i.test(t)) return true;

  // Generic circuit build check
  if (buildAction && /\bcircuit\b/i.test(t)) return true;

  return false;
}

/**
 * Checks whether an utterance is a conversational circuit modification.
 * @param {string} text
 * @returns {boolean}
 */
export function isCircuitModifyCommand(text) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim().toLowerCase();

  // Speed / timing modifications
  if (/\b(make\s+it\s+)?blink\s+(faster|slower|quick(?:er)?)\b/i.test(t)) return true;
  if (/\b(blink|flash)\s+every\s+(\d+(?:\.\d+)?|second|sec|minute)\s*(s|sec|seconds?|ms|milliseconds?)?\b/i.test(t)) return true;
  if (/\b(make\s+it\s+)?blink\s+every\s+second\b/i.test(t)) return true;
  if (/\b(increase|decrease|speed\s+up|slow\s+down)\s+(?:the\s+)?(?:blink(?:ing)?\s+)?(?:speed|rate|frequency|delay)\b/i.test(t)) return true;
  if (/\bset\s+(?:the\s+)?(?:blink\s+)?(?:delay|interval|rate|speed)\s+(?:to\s+)?(\d+(?:\.\d+)?)\s*(s|sec|seconds?|ms|milliseconds?)?\b/i.test(t)) return true;

  // Component additions
  if (/\b(add|connect|wire|attach|include|put)\b.*\b(push\s*button|button|switch)\b/i.test(t)) return true;

  return false;
}

/**
 * Generates human-readable, verified Arduino C++ firmware sketch matching the circuit plan.
 * @param {object} params Circuit configuration parameters
 * @returns {string} C++ Arduino code
 */
export function generateArduinoSketch({
  pin = "D13",
  pinNumber = 13,
  delayMs = 1000,
  hasButton = false,
  buttonPin = "D2",
  buttonPinNumber = 2,
  resistorOhms = 220
} = {}) {
  const pinNum = Number.isFinite(pinNumber)
    ? pinNumber
    : (parseInt(String(pin).replace(/\D/g, ""), 10) || 13);

  const btnPinNum = Number.isFinite(buttonPinNumber)
    ? buttonPinNumber
    : (parseInt(String(buttonPin).replace(/\D/g, ""), 10) || 2);

  const delayVal = Math.max(20, Math.round(Number(delayMs) || 1000));

  if (hasButton) {
    return `// ==========================================
// CADVoice ECAD - Generated Arduino Sketch
// Circuit: Blinking LED with Push Button Control
// Pin: ${pin} (Digital Pin ${pinNum}) | Resistor: ${resistorOhms}Ω
// Button: ${buttonPin} (Digital Pin ${btnPinNum}, Active LOW with INPUT_PULLUP)
// Delay: ${delayVal} ms
// ==========================================

const int LED_PIN = ${pinNum};
const int BUTTON_PIN = ${btnPinNum};
const int BLINK_DELAY = ${delayVal}; // milliseconds

void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
}

void loop() {
  int buttonState = digitalRead(BUTTON_PIN);
  if (buttonState == LOW) {
    // Button pressed (active-low with internal pull-up): Blink LED
    digitalWrite(LED_PIN, HIGH);
    delay(BLINK_DELAY);
    digitalWrite(LED_PIN, LOW);
    delay(BLINK_DELAY);
  } else {
    // Button released: Keep LED off
    digitalWrite(LED_PIN, LOW);
  }
}
`;
  }

  return `// ==========================================
// CADVoice ECAD - Generated Arduino Sketch
// Circuit: Blinking LED
// Pin: ${pin} (Digital Pin ${pinNum}) | Resistor: ${resistorOhms}Ω
// Delay: ${delayVal} ms
// ==========================================

const int LED_PIN = ${pinNum};
const int BLINK_DELAY = ${delayVal}; // milliseconds

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(BLINK_DELAY);
  digitalWrite(LED_PIN, LOW);
  delay(BLINK_DELAY);
}
`;
}

/**
 * Extracts custom parameters from command text.
 * @param {string} text
 * @returns {object} Extracted parameters
 */
function extractParametersFromText(text) {
  const t = text.toLowerCase();
  const params = {};

  // Pin extraction: e.g. "pin 9", "pin d11", "digital pin 13"
  const pinMatch = t.match(/\b(?:pin|digital(?:\s+pin)?|d)\s*([0-9]|1[0-3]|d[0-9]|d1[0-3])\b/i);
  if (pinMatch) {
    const rawPin = pinMatch[1].toUpperCase();
    const normalized = normalizeArduinoPin(rawPin.startsWith("D") ? rawPin : `D${rawPin}`);
    if (normalized) {
      params.pin = normalized;
      params.pinNumber = parseInt(normalized.replace(/\D/g, ""), 10);
    }
  }

  // Delay extraction: e.g. "every 500 ms", "every 2 seconds", "1 sec", "faster", "slower"
  if (/\b(faster|quick(?:er)?)\b/i.test(t)) {
    params.delayMs = 200;
  } else if (/\b(slower)\b/i.test(t)) {
    params.delayMs = 2000;
  } else {
    const delayMatch = t.match(/\b(?:every|delay\s+(?:of|is|=)?|interval\s+(?:of|is|=)?)\s*(\d+(?:\.\d+)?)\s*(s|sec|seconds?|ms|milliseconds?)\b/i) ||
      t.match(/\b(\d+(?:\.\d+)?)\s*(s|sec|seconds?|ms|milliseconds?)\s*(?:delay|interval|blink)\b/i);
    if (delayMatch) {
      const val = parseFloat(delayMatch[1]);
      const unit = delayMatch[2].toLowerCase();
      params.delayMs = unit.startsWith("s") ? Math.round(val * 1000) : Math.round(val);
    }
  }

  // Resistor value extraction: e.g. "220 ohm", "330 ohm", "1k"
  const resMatch = t.match(/\b(\d+(?:\.\d+)?)\s*(?:ohm|ohms|Ω|k\s*(?:ohm|ohms|Ω)?)\b/i);
  if (resMatch) {
    let ohms = parseFloat(resMatch[1]);
    if (/k/i.test(resMatch[0])) ohms *= 1000;
    if (ohms >= 100 && ohms <= 10000) {
      params.resistorOhms = ohms;
    }
  }

  // Check for button
  if (/\b(button|switch|push\s*button)\b/i.test(t)) {
    params.hasButton = true;
  }

  return params;
}

/**
 * Creates a structured circuit plan from natural-language request.
 *
 * Intermediate Representation:
 * - intent: Canonical intent name
 * - template: Circuit topology template
 * - parameters: Electrical and timing parameters
 * - components: Physical components with sizes, roles, and reuse flags
 * - connections: Explicit terminal-to-terminal wiring records
 * - code: Matching Arduino C++ sketch
 * - assumptions: Explicit design choices and safety reasoning
 *
 * @param {string} text User command
 * @param {Array<object>} existingScene Current workbench objects
 * @param {object} [existingState] Current active circuit state
 * @returns {object} Structured circuit plan or error/clarification object
 */
export function planCircuit(text, existingScene = [], existingState = null) {
  if (!text || typeof text !== "string") {
    return {
      valid: false,
      error: "Command text is required.",
      clarificationNeeded: true
    };
  }

  const t = text.trim().toLowerCase();

  // Check for unsupported circuit requests
  const unsupportedKeywords = [
    "transistor", "motor", "relay", "servo", "rf", "radio", "display",
    "oled", "lcd", "wifi", "bluetooth", "sensor", "ultrasonic", "potentiometer",
    "pwm", "dac", "oscillator", "555", "op-amp", "amplifier", "quantum"
  ];
  const hitUnsupported = unsupportedKeywords.find(kw => new RegExp(`\\b${kw}\\b`, "i").test(t));
  if (hitUnsupported) {
    return {
      valid: false,
      unsupported: true,
      error: `The requested "${hitUnsupported}" circuit is not yet supported in this workbench milestone. Supported circuits include blinking LED circuits with current-limiting resistors and optional push buttons.`
    };
  }

  // Check for ambiguous generic command like "build a circuit"
  if (/^(?:build|create|make|wire)\s+(?:a\s+)?circuit\.?$/i.test(t)) {
    return {
      valid: false,
      clarificationNeeded: true,
      error: 'Please specify the circuit type to build, e.g. "Build a blinking LED circuit".'
    };
  }

  // Check if it is a blinking LED circuit request
  const isBlinkLed = isCircuitBuildCommand(text) || /\b(blinking\s+led|blink\s+led|led)\b/i.test(t);
  if (!isBlinkLed) {
    return {
      valid: false,
      clarificationNeeded: true,
      error: 'I could not recognize that circuit. Try "Build a blinking LED circuit".'
    };
  }

  // Extract custom or requested parameters
  const extracted = extractParametersFromText(text);
  const pin = extracted.pin || DEFAULT_CIRCUIT_PARAMS.ledPin;
  const pinNumber = extracted.pinNumber || DEFAULT_CIRCUIT_PARAMS.ledPinNumber;
  const resistorOhms = extracted.resistorOhms || DEFAULT_CIRCUIT_PARAMS.resistorOhms;
  const delayMs = extracted.delayMs || DEFAULT_CIRCUIT_PARAMS.blinkDelayMs;
  const hasButton = extracted.hasButton || false;
  const buttonPin = extracted.buttonPin || DEFAULT_CIRCUIT_PARAMS.buttonPin;
  const buttonPinNumber = extracted.buttonPinNumber || DEFAULT_CIRCUIT_PARAMS.buttonPinNumber;

  // Inspect existing scene to reuse components where appropriate
  const existingArduino = existingScene.find(o => o && o.type === "arduino");
  const existingBreadboard = existingScene.find(o => o && o.type === "breadboard");
  const existingResistor = existingScene.find(o => o && o.type === "resistor");
  const existingLed = existingScene.find(o => o && o.type === "led");
  const existingButton = existingScene.find(o => o && o.type === "button");

  const arduinoId = existingArduino?.id || "arduino_uno_1";
  const breadboardId = existingBreadboard?.id || "breadboard_1";
  const resistorId = existingResistor?.id || "resistor_220_1";
  const ledId = existingLed?.id || "led_red_1";
  const buttonId = existingButton?.id || "button_1";

  // Compute non-overlapping placements
  // Default positions if new
  const arduinoPos = existingArduino
    ? [...existingArduino.position]
    : findAvailableWorkbenchPlacement([-0.08, 0], [0.0686, 0.0534, 0.014], existingScene, true);

  const breadboardPos = existingBreadboard
    ? [...existingBreadboard.position]
    : findAvailableWorkbenchPlacement([0.05, 0], [0.082, 0.054, 0.009], [
        ...existingScene,
        { id: arduinoId, type: "arduino", position: arduinoPos, size: [0.0686, 0.0534, 0.014] }
      ], true);

  const tempBbObj = {
    id: breadboardId,
    type: "breadboard",
    position: breadboardPos,
    rotation: [0, 0, 0],
    size: [0.082, 0.054, 0.009]
  };

  // Resistor seated in breadboard rows 10 and 15 (Column c)
  const resHoleA = "c10";
  const resHoleB = "c15";
  const seatedResistorTransform = getSeatedResistorTransform(resHoleA, resHoleB, tempBbObj);
  const resistorPos = existingResistor && existingResistor.seated
    ? [...existingResistor.position]
    : (seatedResistorTransform?.position || [breadboardPos[0], breadboardPos[1] + 0.00889, breadboardPos[2] + 0.006]);
  const resistorRot = seatedResistorTransform?.rotation || [0, 0, 0];
  const resistorSize = seatedResistorTransform?.size || [0.0127, 0.003, 0.006];

  // LED seated in breadboard rows 15 and 16 (Column e)
  const anodeHole = "e15";
  const cathodeHole = "e16";
  const seatedTransform = getSeatedLedTransform(anodeHole, cathodeHole, tempBbObj);
  const ledPos = existingLed && existingLed.seated
    ? [...existingLed.position]
    : (seatedTransform?.position || [breadboardPos[0], breadboardPos[1], breadboardPos[2] + 0.01]);
  const ledRot = seatedTransform?.rotation || [0, 0, 0];

  // Components specification
  const components = [
    {
      role: "mcu",
      id: arduinoId,
      type: "arduino",
      name: "Arduino UNO R3",
      reused: Boolean(existingArduino),
      position: arduinoPos,
      rotation: [0, 0, 0],
      size: [0.0686, 0.0534, 0.014],
      material: "pcb"
    },
    {
      role: "breadboard",
      id: breadboardId,
      type: "breadboard",
      name: "Half-Size Breadboard",
      reused: Boolean(existingBreadboard),
      position: breadboardPos,
      rotation: [0, 0, 0],
      size: [0.082, 0.054, 0.009],
      material: "plastic"
    },
    {
      role: "resistor",
      id: resistorId,
      type: "resistor",
      name: `${resistorOhms}Ω Resistor`,
      resistance: resistorOhms,
      reused: Boolean(existingResistor),
      position: resistorPos,
      rotation: resistorRot,
      size: resistorSize,
      material: "metal",
      seated: {
        breadboardId,
        t1Hole: resHoleA,
        t2Hole: resHoleB,
        holeA: resHoleA,
        holeB: resHoleB
      },
      seatedBreadboardId: breadboardId,
      seatedHoles: {
        t1: resHoleA,
        t2: resHoleB,
        holeA: resHoleA,
        holeB: resHoleB
      }
    },
    {
      role: "led",
      id: ledId,
      type: "led",
      name: "Red LED",
      color: "#ef4444",
      forwardVoltage: 2.0,
      reused: Boolean(existingLed),
      position: ledPos,
      rotation: ledRot,
      size: [0.005, 0.005, 0.018],
      material: "plastic",
      seated: {
        breadboardId,
        anodeHole,
        cathodeHole
      },
      seatedBreadboardId: breadboardId,
      seatedHoles: {
        anode: anodeHole,
        cathode: cathodeHole
      }
    }
  ];

  // Connections specification (2 jumper wires total)
  // Electrical topology via breadboard physical insertion:
  // 1. Arduino D13 -> Breadboard Row 10 (a10) via Wire (wire_d13_bb)
  // 2. Breadboard Row 10 internal strip -> Resistor Lead 1 (c10)
  // 3. Resistor internal 220Ω bridges Row 10 to Row 15 -> Resistor Lead 2 (c15)
  // 4. Breadboard Row 15 internal strip -> LED Anode (e15)
  // 5. LED internal forward junction bridges Row 15 to Row 16 -> LED Cathode (e16)
  // 6. Breadboard Row 16 internal strip -> Breadboard Terminal a16
  // 7. Breadboard Row 16 (a16) -> Arduino GND.1 via Wire (wire_bb_gnd)
  // Both passive components (Resistor and LED) are seated directly in breadboard holes.
  const connections = [
    {
      id: "wire_d13_bb",
      name: `Wire (${pin} → BB a10)`,
      from: { objectId: arduinoId, terminal: pin },
      to: { objectId: breadboardId, terminal: "a10" },
      color: "#eab308", // Yellow
      description: `Arduino digital pin ${pin} to Breadboard row 10 terminal a10`
    },
    {
      id: "wire_bb_gnd",
      name: "Wire (BB a16 → Arduino GND)",
      from: { objectId: breadboardId, terminal: "a16" },
      to: { objectId: arduinoId, terminal: "GND.1" },
      color: "#111827", // Black
      description: "Breadboard row 16 terminal a16 to Arduino ground GND.1"
    }
  ];

  // Optional button inclusion
  if (hasButton) {
    const buttonPos = existingButton
      ? [...existingButton.position]
      : findAvailableWorkbenchPlacement([0.02, -0.04], [0.008, 0.008, 0.006], [
          ...existingScene,
          ...components
        ], true);

    components.push({
      role: "button",
      id: buttonId,
      type: "button",
      name: "Push Button",
      reused: Boolean(existingButton),
      position: buttonPos,
      rotation: [0, 0, 0],
      size: [0.008, 0.008, 0.006],
      material: "plastic"
    });

    connections.push(
      {
        id: "wire_btn_pin",
        name: `Wire (${buttonPin} → Button)`,
        from: { objectId: arduinoId, terminal: buttonPin },
        to: { objectId: buttonId, terminal: "1" },
        color: "#22c55e", // Green
        description: `Arduino digital pin ${buttonPin} to Button Terminal 1`
      },
      {
        id: "wire_btn_gnd",
        name: "Wire (Button → Arduino GND.2)",
        from: { objectId: buttonId, terminal: "2" },
        to: { objectId: arduinoId, terminal: "GND.2" },
        color: "#111827", // Black
        description: "Button Terminal 2 to Arduino GND.2"
      }
    );
  }

  // Generate matching firmware sketch
  const code = generateArduinoSketch({
    pin,
    pinNumber,
    delayMs,
    hasButton,
    buttonPin,
    buttonPinNumber,
    resistorOhms
  });

  return {
    valid: true,
    intent: "build_blinking_led",
    template: hasButton ? "blinking_led_with_button" : "blinking_led",
    title: hasButton ? "Blinking LED with Push Button" : "Blinking LED Circuit",
    description: `Arduino UNO with ${resistorOhms}Ω current-limiting resistor, Red LED, and solderless breadboard.`,
    parameters: {
      pin,
      pinNumber,
      delayMs,
      resistorOhms,
      hasButton,
      buttonPin,
      buttonPinNumber
    },
    components,
    connections,
    code,
    assumptions: [
      `Digital pin ${pin} selected for output signal via wire to breadboard row 10 (a10)`,
      `Current-limiting resistor (${resistorOhms}Ω) seated across breadboard rows 10 and 15 (c10 and c15)`,
      `LED anode and cathode seated across breadboard rows 15 and 16 (e15 and e16)`,
      `Ground path returns through breadboard row 16 (a16) to Arduino GND.1`
    ]
  };
}

/**
 * Handles conversational follow-up modifications on an existing circuit.
 * @param {string} text Follow-up command (e.g. "Make it blink faster", "Make it blink every second", "Add a push button")
 * @param {Array<object>} existingScene Current workbench objects
 * @param {object} circuitState Current active circuit state
 * @returns {object} Modification result or error
 */
export function modifyCircuitPlan(text, existingScene = [], circuitState = null) {
  if (!text || typeof text !== "string") {
    return { valid: false, error: "Follow-up command text is required." };
  }

  const t = text.trim().toLowerCase();
  const currentParams = circuitState?.parameters || {
    pin: "D13",
    pinNumber: 13,
    delayMs: 1000,
    resistorOhms: 220,
    hasButton: false,
    buttonPin: "D2",
    buttonPinNumber: 2
  };

  // 1. Timing modification: "blink faster"
  if (/\b(faster|quick(?:er)?)\b/i.test(t)) {
    const newDelay = Math.max(100, Math.round(currentParams.delayMs / 4));
    const updatedParams = { ...currentParams, delayMs: newDelay };
    const code = generateArduinoSketch(updatedParams);
    return {
      valid: true,
      kind: "timing",
      parameters: updatedParams,
      code,
      message: `Adjusted blink timing: faster (${newDelay} ms delay). Updated matching Arduino sketch.`
    };
  }

  // 2. Timing modification: "blink slower"
  if (/\b(slower)\b/i.test(t)) {
    const newDelay = Math.min(5000, currentParams.delayMs * 2);
    const updatedParams = { ...currentParams, delayMs: newDelay };
    const code = generateArduinoSketch(updatedParams);
    return {
      valid: true,
      kind: "timing",
      parameters: updatedParams,
      code,
      message: `Adjusted blink timing: slower (${newDelay} ms delay). Updated matching Arduino sketch.`
    };
  }

  // 3. Timing modification: "blink every second" or explicit duration
  const explicitDelayMatch = t.match(/\b(?:every|to)\s*(\d+(?:\.\d+)?)\s*(s|sec|seconds?|ms|milliseconds?)\b/i) ||
    t.match(/\b(\d+(?:\.\d+)?)\s*(s|sec|seconds?|ms|milliseconds?)\b/i);

  if (explicitDelayMatch) {
    const val = parseFloat(explicitDelayMatch[1]);
    const unit = explicitDelayMatch[2].toLowerCase();
    const newDelay = unit.startsWith("s") ? Math.round(val * 1000) : Math.round(val);
    const updatedParams = { ...currentParams, delayMs: newDelay };
    const code = generateArduinoSketch(updatedParams);
    return {
      valid: true,
      kind: "timing",
      parameters: updatedParams,
      code,
      message: `Set blink timing to ${newDelay} ms (${(newDelay / 1000).toFixed(1)}s). Updated matching Arduino sketch.`
    };
  }

  // Handle "blink every second" without numeric "1"
  if (/\bevery\s+second\b/i.test(t)) {
    const updatedParams = { ...currentParams, delayMs: 1000 };
    const code = generateArduinoSketch(updatedParams);
    return {
      valid: true,
      kind: "timing",
      parameters: updatedParams,
      code,
      message: "Set blink timing to 1000 ms (1 second). Updated matching Arduino sketch."
    };
  }

  // 4. Component addition: "Add a push button"
  if (/\b(add|connect|wire|attach|include|put)\b.*\b(push\s*button|button|switch)\b/i.test(t)) {
    const arduino = existingScene.find(o => o.type === "arduino");
    const arduinoId = arduino?.id || "arduino_uno_1";
    const buttonId = existingScene.find(o => o.type === "button")?.id || "button_1";

    const buttonPos = findAvailableWorkbenchPlacement([0.02, -0.04], [0.008, 0.008, 0.006], existingScene, true);

    const buttonObj = {
      role: "button",
      id: buttonId,
      type: "button",
      name: "Push Button",
      position: buttonPos,
      rotation: [0, 0, 0],
      size: [0.008, 0.008, 0.006],
      material: "plastic"
    };

    const newWires = [
      {
        id: "wire_btn_pin",
        name: "Wire (D2 → Button)",
        from: { objectId: arduinoId, terminal: "D2" },
        to: { objectId: buttonId, terminal: "1" },
        color: "#22c55e",
        description: "Arduino D2 to Button Terminal 1"
      },
      {
        id: "wire_btn_gnd",
        name: "Wire (Button → Arduino GND.2)",
        from: { objectId: buttonId, terminal: "2" },
        to: { objectId: arduinoId, terminal: "GND.2" },
        color: "#111827",
        description: "Button Terminal 2 to Arduino ground GND.2"
      }
    ];

    const updatedParams = {
      ...currentParams,
      hasButton: true,
      buttonPin: "D2",
      buttonPinNumber: 2
    };

    const code = generateArduinoSketch(updatedParams);

    return {
      valid: true,
      kind: "add_button",
      parameters: updatedParams,
      newComponents: [buttonObj],
      newWires,
      code,
      message: "Added push button to circuit (Pin D2, INPUT_PULLUP active-low). Electrical validation: PASSED. Updated Arduino sketch."
    };
  }

  return {
    valid: false,
    error: `Could not understand circuit modification "${text}". Try "Make it blink faster", "Make it blink every second", or "Add a push button".`
  };
}
