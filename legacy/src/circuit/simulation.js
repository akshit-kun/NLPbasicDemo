/**
 * CADVoice Phase 9: Headless Electrical Circuit Simulation Engine.
 *
 * Provides deterministic DC circuit analysis and discrete microcontroller timing
 * for CADVoice circuits. Independent of Three.js, React, and DOM/UI rendering.
 *
 * Supported Topologies:
 * - DC series loops with Arduino digital output pins (HIGH / LOW) or DC supply pins (5V, 3.3V, VIN).
 * - Current-limiting resistors in series with semiconductor LEDs (placed on anode side, cathode side, or both).
 * - Seated breadboard components (resistors, LEDs) and jumper wires across 5-hole strips and power rails.
 * - Multi-branch parallel loops connected to common sources and ground references.
 * - Polarity analysis: forward conduction vs reverse breakdown blocking.
 * - Fault conditions: open/disconnected circuits, self-shorts, power-to-ground short circuits,
 *   missing current-limiting resistors, and overcurrent conditions.
 *
 * Model Assumptions & Limitations (SPICE Solver Boundary):
 * - Targeted DC and discrete digital timing simulator; does not compute complex AC frequency response,
 *   capacitive transient differential equations, or transistor matrix nonlinearities.
 * - Employs a piecewise-linear diode model with constant forward voltage Vf (from properties.js)
 *   and forward conduction threshold current.
 * - Assumes ideal ATmega328P output driver (0.0V LOW, 5.0V HIGH).
 * - Clamps equivalent short-circuit loop resistance to a safe internal model impedance (10Ω)
 *   when a current-limiting resistor is completely missing, calculating theoretical overcurrent.
 */

import {
  buildConnectivityGraph,
  extractProjectElements,
  formatTerminalKey,
  getTerminalNetId,
  findPathThroughComponents
} from "./connectivity.js";

import { validateCircuit } from "./validation.js";

import {
  LED_FORWARD_VOLTAGES,
  LED_MAX_CURRENT,
  DEFAULT_RESISTANCE,
  getLedForwardVoltage,
  parseResistance
} from "./properties.js";

import { normalizeArduinoPin } from "./pins.js";

/**
 * Electrical simulation constants.
 */
export const NOMINAL_LED_CURRENT_A = 0.020; // 20 mA nominal full brightness
export const MIN_LED_CURRENT_A = 0.0005; // 0.5 mA forward conduction threshold
export const MAX_SAFE_LED_CURRENT_A = 0.030; // 30 mA maximum safe continuous current
export const ARDUINO_PIN_VOLTAGE_HIGH = 5.0; // 5.0 V for ATmega328P
export const ARDUINO_PIN_VOLTAGE_LOW = 0.0; // 0.0 V ground reference
export const INTERNAL_PIN_RESISTANCE_OHMS = 10.0; // Clamped equivalent impedance for missing resistor

/**
 * Creates and initializes a headless circuit simulation instance.
 *
 * @param {object | Array<object>} project Either { scene, connections } or scene array
 * @param {object} [circuitState={}] Optional high-level circuit plan/parameters
 * @param {object} [options={}] Simulation configuration options
 * @returns {object} Initialized simulation state object
 */
export function createCircuitSimulation(project, circuitState = {}, options = {}) {
  const { solidComponents, wires } = extractProjectElements(project);
  const graph = buildConnectivityGraph({ scene: solidComponents, connections: wires });
  const validation = validateCircuit({ scene: solidComponents, connections: wires });

  // Resolve active Arduino pin and timing parameters
  const params = circuitState.parameters || {};
  const activePin = normalizeArduinoPin(params.pin || options.pin || "D13") || "D13";
  const delayMs = typeof params.delayMs === "number" ? params.delayMs :
                  typeof options.delayMs === "number" ? options.delayMs : 1000;

  const simState = {
    // Project and graph references
    project: { scene: solidComponents, connections: wires },
    solidComponents,
    wires,
    graph,
    validation,

    // Timing and clock state
    timeMs: 0,
    isRunning: options.autoStart !== undefined ? Boolean(options.autoStart) : true,
    delayMs,
    pin: activePin,

    // Pin states: default driving pin starts HIGH
    pinStates: {
      [activePin]: options.initialPinState || "HIGH"
    },

    // Dynamic overrides
    resistorOverrides: {},

    // Circuit solution outputs
    hasShortCircuit: false,
    powerGndShort: false,
    ledStates: {},
    resistorStates: {},
    netVoltages: {},
    summary: {
      activeLeds: 0,
      litLeds: 0,
      overcurrentLeds: 0,
      totalCurrentMa: 0,
      status: "INITIALIZING"
    },
    diagnostics: []
  };

  // Compute initial electrical operating points
  solveCircuit(simState);

  return simState;
}

/**
 * Solves the DC electrical operating points across all circuit components.
 * Pure electrical calculation given current pinStates and graph topology.
 *
 * @param {object} simState The simulation state to update in-place
 * @returns {object} The updated simulation state
 */
export function solveCircuit(simState) {
  if (!simState || !simState.graph) return simState;

  const { graph, solidComponents } = simState;
  const diagnostics = [];

  // 1. Check for Power-to-Ground direct short circuits
  let powerGndShort = false;
  for (const [, net] of graph.nets) {
    if (net.isSupply && net.isGround) {
      powerGndShort = true;
      diagnostics.push({
        severity: "error",
        code: "ERR_SIM_POWER_GND_SHORT",
        message: `Direct short circuit between Power and Ground on net "${net.id}". Virtual circuit breaker tripped.`
      });
      break;
    }
  }

  simState.powerGndShort = powerGndShort;
  simState.hasShortCircuit = powerGndShort;

  if (powerGndShort) {
    // Short circuit shuts down power to prevent undefined states
    simState.ledStates = {};
    simState.resistorStates = {};
    simState.netVoltages = {};
    simState.summary = {
      activeLeds: 0,
      litLeds: 0,
      overcurrentLeds: 0,
      totalCurrentMa: 0,
      status: "SHORT_CIRCUIT_TRIPPED"
    };
    simState.diagnostics = diagnostics;
    return simState;
  }

  // 2. Identify active voltage sources and ground nets
  const sources = resolveVoltageSources(graph, simState.pinStates);
  const groundNetIds = resolveGroundNets(graph);

  // 3. Initialize node voltages dictionary
  const netVoltages = {};
  for (const gndId of groundNetIds) {
    netVoltages[gndId] = 0.0;
  }
  for (const src of sources) {
    netVoltages[src.netId] = src.voltage;
  }

  // 4. Solve for each LED in the circuit
  const leds = solidComponents.filter(c => c.type === "led");
  const ledStates = {};
  const resistorStates = {};
  let totalCurrentA = 0;
  let litCount = 0;
  let overcurrentCount = 0;

  for (const led of leds) {
    const ledResult = evaluateLedBranch(led, graph, sources, groundNetIds, simState.resistorOverrides);
    ledStates[led.id] = ledResult;

    if (ledResult.isLit) {
      litCount++;
      totalCurrentA += ledResult.currentA;
    }
    if (ledResult.isOvercurrent) {
      overcurrentCount++;
    }

    if (ledResult.diagnostics && ledResult.diagnostics.length > 0) {
      diagnostics.push(...ledResult.diagnostics);
    }

    // Record associated resistor electrical states
    if (ledResult.resistorsInLoop) {
      for (const rInfo of ledResult.resistorsInLoop) {
        const rOhms = rInfo.resistance;
        const rCurrentA = ledResult.currentA;
        const rVoltageDrop = rCurrentA * rOhms;
        const rPowerMw = (rCurrentA * rCurrentA * rOhms) * 1000;

        resistorStates[rInfo.componentId] = {
          id: rInfo.componentId,
          name: rInfo.componentName || "Resistor",
          resistance: rOhms,
          currentA: rCurrentA,
          currentMa: Number((rCurrentA * 1000).toFixed(2)),
          voltageDrop: Number(rVoltageDrop.toFixed(3)),
          powerMilliwatts: Number(rPowerMw.toFixed(2)),
          inLoopWithLedId: led.id
        };
      }
    }

    // Update intermediate net voltages
    if (ledResult.netAnode && ledResult.netCathode) {
      if (ledResult.isLit) {
        // Net at cathode is reference ground or cathode-side drop
        const vCathode = netVoltages[ledResult.netCathode] !== undefined ? netVoltages[ledResult.netCathode] : 0.0;
        netVoltages[ledResult.netAnode] = Number((vCathode + ledResult.voltageDrop).toFixed(3));
      }
    }
  }

  // 5. Build summary
  const totalCurrentMa = Number((totalCurrentA * 1000).toFixed(2));
  let status = "READY";
  if (leds.length === 0) {
    status = "NO_LEDS";
  } else if (overcurrentCount > 0) {
    status = "OVERCURRENT";
  } else if (leds.some(l => ledStates[l.id]?.status === "REVERSED")) {
    status = "REVERSED";
  } else if (leds.some(l => ledStates[l.id]?.status === "SHORTED")) {
    status = "SHORTED";
  } else if (litCount > 0) {
    status = "RUNNING";
  } else if (leds.some(l => ledStates[l.id]?.status === "DISCONNECTED")) {
    status = "DISCONNECTED";
  } else {
    status = "OFF";
  }

  simState.ledStates = ledStates;
  simState.resistorStates = resistorStates;
  simState.netVoltages = netVoltages;
  simState.diagnostics = diagnostics;
  simState.summary = {
    activeLeds: leds.length,
    litLeds: litCount,
    overcurrentLeds: overcurrentCount,
    totalCurrentMa,
    status
  };

  return simState;
}

/**
 * Evaluates the electrical operating point of a single LED component within the graph.
 *
 * @param {object} led
 * @param {object} graph
 * @param {Array<object>} sources
 * @param {Array<string>} groundNetIds
 * @param {object} resistorOverrides
 * @returns {object} Evaluated LED simulation result
 */
function evaluateLedBranch(led, graph, sources, groundNetIds, resistorOverrides = {}) {
  const anodeKey = formatTerminalKey(led.id, "anode", "led");
  const cathodeKey = formatTerminalKey(led.id, "cathode", "led");

  const netAnode = getTerminalNetId(graph, led.id, "anode");
  const netCathode = getTerminalNetId(graph, led.id, "cathode");

  const colorName = led.colorName || (led.color === "#22c55e" ? "green" : led.color === "#3b82f6" ? "blue" : "red");
  const forwardVoltage = typeof led.forwardVoltage === "number" ? led.forwardVoltage : getLedForwardVoltage(colorName);

  const baseResult = {
    id: led.id,
    name: led.name || "LED",
    color: led.color || "#ef4444",
    forwardVoltage,
    netAnode,
    netCathode,
    currentA: 0,
    currentMa: 0,
    voltageDrop: 0,
    brightness: 0,
    isLit: false,
    status: "OFF",
    isReverseBiased: false,
    isDisconnected: false,
    isShorted: false,
    hasMissingResistor: false,
    isOvercurrent: false,
    seriesResistanceOhms: 0,
    resistorsInLoop: [],
    drivingSource: null,
    groundReference: null,
    diagnostics: []
  };

  // Case 1: Unconnected terminals
  if (!netAnode || !netCathode) {
    baseResult.status = "DISCONNECTED";
    baseResult.isDisconnected = true;
    baseResult.diagnostics.push({
      severity: "warning",
      code: "WARN_SIM_LED_DISCONNECTED",
      message: `LED "${led.name || led.id}" has floating or unconnected terminals.`
    });
    return baseResult;
  }

  // Case 2: Direct short circuit across LED leads (both in same electrical net)
  if (netAnode === netCathode) {
    baseResult.status = "SHORTED";
    baseResult.isShorted = true;
    baseResult.diagnostics.push({
      severity: "warning",
      code: "WARN_SIM_LED_SHORTED",
      message: `LED "${led.name || led.id}" has both leads shorted together on net "${netAnode}".`
    });
    return baseResult;
  }

  // Case 3: Test Forward-Bias Loop (Source -> Resistors -> Anode; Cathode -> Resistors -> Ground)
  for (const src of sources) {
    for (const gndNetId of groundNetIds) {
      const pathAnode = findPathThroughComponents(graph, src.netId, netAnode, {
        allowedComponentTypes: ["resistor"],
        excludeComponentId: led.id
      });

      const pathCathode = findPathThroughComponents(graph, netCathode, gndNetId, {
        allowedComponentTypes: ["resistor"],
        excludeComponentId: led.id
      });

      if (pathAnode.found && pathCathode.found) {
        // Valid forward closed loop!
        const intermediateResistors = [...pathAnode.intermediateComponents, ...pathCathode.intermediateComponents];
        const loopResistors = [];
        let totalR = 0;

        for (const bridge of intermediateResistors) {
          const override = resistorOverrides[bridge.componentId];
          const ohms = typeof override === "number" ? override :
                       typeof bridge.resistance === "number" ? bridge.resistance : DEFAULT_RESISTANCE;
          loopResistors.push({
            componentId: bridge.componentId,
            componentName: bridge.componentName,
            resistance: ohms
          });
          totalR += ohms;
        }

        baseResult.seriesResistanceOhms = totalR;
        baseResult.resistorsInLoop = loopResistors;
        baseResult.drivingSource = `${src.sourceName} (${src.voltage}V)`;
        baseResult.groundReference = `Ground (${gndNetId})`;

        // Voltage and current calculations
        const vSource = src.voltage;
        if (vSource > 0) {
          if (totalR === 0) {
            // Missing current-limiting resistor!
            baseResult.hasMissingResistor = true;
            baseResult.isOvercurrent = true;
            baseResult.status = "OVERCURRENT";
            // Theoretical clamped loop current using internal impedance
            const iOvercurrent = Math.max(0, (vSource - forwardVoltage) / INTERNAL_PIN_RESISTANCE_OHMS);
            baseResult.currentA = iOvercurrent;
            baseResult.currentMa = Number((iOvercurrent * 1000).toFixed(2));
            baseResult.voltageDrop = forwardVoltage;
            baseResult.isLit = true;
            baseResult.brightness = 1.0;
            baseResult.diagnostics.push({
              severity: "error",
              code: "ERR_SIM_MISSING_RESISTOR",
              message: `LED "${led.name || led.id}" is connected directly across supply without a current-limiting resistor (${baseResult.currentMa} mA)! Overcurrent will burn out the LED.`
            });
            return baseResult;
          }

          // Normal forward-biased conduction
          if (vSource > forwardVoltage) {
            const currentA = (vSource - forwardVoltage) / totalR;
            const currentMa = Number((currentA * 1000).toFixed(2));
            const isLit = currentA >= MIN_LED_CURRENT_A;
            const isOvercurrent = currentA >= (MAX_SAFE_LED_CURRENT_A - 1e-6);

            baseResult.currentA = currentA;
            baseResult.currentMa = currentMa;
            baseResult.voltageDrop = forwardVoltage;
            baseResult.isLit = isLit;
            baseResult.isOvercurrent = isOvercurrent;
            baseResult.brightness = Math.min(1.0, currentA / NOMINAL_LED_CURRENT_A);
            baseResult.status = isOvercurrent ? "OVERCURRENT" : (isLit ? "NORMAL" : "OFF");

            if (isOvercurrent) {
              baseResult.diagnostics.push({
                severity: "warning",
                code: "WARN_SIM_OVERCURRENT",
                message: `Current through LED "${led.name || led.id}" (${currentMa} mA) exceeds safe rating of ${MAX_SAFE_LED_CURRENT_A * 1000} mA.`
              });
            }

            return baseResult;
          } else {
            // Insufficient driving voltage (e.g. source <= forward voltage)
            baseResult.status = "OFF";
            baseResult.isLit = false;
            baseResult.currentA = 0;
            baseResult.currentMa = 0;
            baseResult.voltageDrop = vSource;
            return baseResult;
          }
        } else {
          // Source voltage is 0.0V (e.g. GPIO is LOW)
          baseResult.status = "OFF";
          baseResult.isLit = false;
          baseResult.currentA = 0;
          baseResult.currentMa = 0;
          baseResult.voltageDrop = 0;
          return baseResult;
        }
      }
    }
  }

  // Case 4: Test Reverse-Bias Loop (Source -> Resistors -> Cathode; Anode -> Resistors -> Ground)
  for (const src of sources) {
    for (const gndNetId of groundNetIds) {
      const pathCathode = findPathThroughComponents(graph, src.netId, netCathode, {
        allowedComponentTypes: ["resistor"],
        excludeComponentId: led.id
      });

      const pathAnode = findPathThroughComponents(graph, netAnode, gndNetId, {
        allowedComponentTypes: ["resistor"],
        excludeComponentId: led.id
      });

      if (pathCathode.found && pathAnode.found) {
        // Reverse-biased polarity! Diode blocks reverse conduction
        baseResult.status = "REVERSED";
        baseResult.isReverseBiased = true;
        baseResult.isLit = false;
        baseResult.currentA = 0;
        baseResult.currentMa = 0;
        baseResult.voltageDrop = src.voltage;
        baseResult.drivingSource = `${src.sourceName} (${src.voltage}V)`;
        baseResult.groundReference = `Ground (${gndNetId})`;
        baseResult.diagnostics.push({
          severity: "warning",
          code: "WARN_SIM_REVERSED_POLARITY",
          message: `LED "${led.name || led.id}" is connected with reversed polarity (cathode to positive, anode to ground). Diode blocks reverse current.`
        });
        return baseResult;
      }
    }
  }

  // Case 5: Incomplete circuit / open loop
  baseResult.status = "DISCONNECTED";
  baseResult.isDisconnected = true;
  baseResult.diagnostics.push({
    severity: "info",
    code: "INFO_SIM_OPEN_LOOP",
    message: `LED "${led.name || led.id}" has no complete electrical path between an active source and ground reference.`
  });
  return baseResult;
}

/**
 * Resolves all active voltage source nets in the circuit.
 * Includes configured Arduino GPIO pins (evaluated against HIGH/LOW pinStates)
 * and fixed power supply pins (5V, 3V3, VIN).
 *
 * @param {object} graph
 * @param {object} pinStates
 * @returns {Array<{ netId: string, sourceName: string, pin: string, voltage: number, isGpio: boolean }>}
 */
function resolveVoltageSources(graph, pinStates = {}) {
  const sources = [];
  const seenNets = new Set();

  for (const [netId, net] of graph.nets) {
    for (const term of net.terminals) {
      if (term.componentType === "arduino") {
        const pin = term.terminalId;

        // Check if this is a registered digital GPIO pin
        if (pin in pinStates) {
          const state = pinStates[pin];
          const voltage = state === "HIGH" ? ARDUINO_PIN_VOLTAGE_HIGH : ARDUINO_PIN_VOLTAGE_LOW;
          sources.push({
            netId,
            sourceName: `Arduino ${pin}`,
            pin,
            state,
            voltage,
            isGpio: true
          });
          seenNets.add(netId);
          break;
        }

        // Check dedicated power supply pins
        if (["5V", "3V3", "VIN"].includes(pin) && !seenNets.has(netId)) {
          const voltage = pin === "3V3" ? 3.3 : ARDUINO_PIN_VOLTAGE_HIGH;
          sources.push({
            netId,
            sourceName: `Arduino ${pin}`,
            pin,
            state: "POWER",
            voltage,
            isGpio: false
          });
          seenNets.add(netId);
          break;
        }
      }
    }
  }

  return sources;
}

/**
 * Resolves all ground reference net IDs in the circuit.
 *
 * @param {object} graph
 * @returns {Array<string>} Array of net IDs that connect to ground
 */
function resolveGroundNets(graph) {
  const groundNets = [];
  for (const [netId, net] of graph.nets) {
    if (net.isGround || net.terminals.some(t => t.componentType === "arduino" && t.terminalId.startsWith("GND"))) {
      groundNets.push(netId);
    }
  }
  return groundNets;
}

/**
 * Steps the simulation forward by `dtMs` milliseconds.
 * Updates internal clock, toggles microcontroller digital output pin state
 * based on the configured blink period (`delayMs`), and re-solves circuit operating points.
 *
 * @param {object} simState The simulation state to update
 * @param {number} dtMs Delta time in milliseconds
 * @returns {object} The updated simulation state
 */
export function stepSimulation(simState, dtMs = 0) {
  if (!simState || typeof dtMs !== "number" || dtMs < 0) return simState;

  if (simState.isRunning) {
    simState.timeMs += dtMs;

    // Evaluate microcontroller blink timing
    if (simState.delayMs > 0 && simState.pin) {
      const cycleMs = simState.delayMs * 2;
      const phase = simState.timeMs % cycleMs;
      const nextPinState = phase < simState.delayMs ? "HIGH" : "LOW";

      if (simState.pinStates[simState.pin] !== nextPinState) {
        simState.pinStates[simState.pin] = nextPinState;
      }
    }
  }

  return solveCircuit(simState);
}

/**
 * Sets an Arduino digital pin to HIGH or LOW manually, overriding clock timing.
 *
 * @param {object} simState
 * @param {string} pin e.g. "D13"
 * @param {"HIGH" | "LOW"} state
 * @returns {object} Updated simulation state
 */
export function setArduinoPin(simState, pin, state) {
  if (!simState) return simState;
  const canonical = normalizeArduinoPin(pin) || pin;
  const validState = String(state).toUpperCase() === "HIGH" ? "HIGH" : "LOW";
  simState.pinStates[canonical] = validState;
  return solveCircuit(simState);
}

/**
 * Configures the microcontroller blink timing delay in milliseconds.
 *
 * @param {object} simState
 * @param {number} delayMs
 * @returns {object} Updated simulation state
 */
export function setBlinkTiming(simState, delayMs) {
  if (!simState || typeof delayMs !== "number" || delayMs < 0) return simState;
  simState.delayMs = delayMs;
  return solveCircuit(simState);
}

/**
 * Dynamically changes the resistance value of a resistor and recalculates current.
 *
 * @param {object} simState
 * @param {string} resistorId ID of the resistor component
 * @param {number | string} ohms Numerical resistance or string (e.g. 330 or "330 ohm")
 * @returns {object} Updated simulation state
 */
export function setResistorValue(simState, resistorId, ohms) {
  if (!simState || !resistorId) return simState;

  let val = ohms;
  if (typeof ohms === "string") {
    const parsed = parseResistance(ohms);
    val = parsed ? parsed.resistance : DEFAULT_RESISTANCE;
  }

  if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
    simState.resistorOverrides[resistorId] = val;
    return solveCircuit(simState);
  }

  return simState;
}

/**
 * Pauses the simulation clock.
 *
 * @param {object} simState
 * @returns {object} Updated simulation state
 */
export function pauseSimulation(simState) {
  if (simState) simState.isRunning = false;
  return simState;
}

/**
 * Resumes the simulation clock.
 *
 * @param {object} simState
 * @returns {object} Updated simulation state
 */
export function resumeSimulation(simState) {
  if (simState) simState.isRunning = true;
  return simState;
}

/**
 * Resets the simulation clock to 0 and restores initial pin states.
 *
 * @param {object} simState
 * @returns {object} Updated simulation state
 */
export function resetSimulation(simState) {
  if (!simState) return simState;
  simState.timeMs = 0;
  if (simState.pin) {
    simState.pinStates[simState.pin] = "HIGH";
  }
  return solveCircuit(simState);
}

/**
 * Returns a human-readable diagnostic and electrical summary of the current simulation.
 *
 * @param {object} simState
 * @returns {object} Structured summary
 */
export function getSimulationSummary(simState) {
  if (!simState) return { status: "UNINITIALIZED" };
  const { summary, pin, pinStates, timeMs, ledStates, resistorStates } = simState;

  return {
    timeSeconds: Number((timeMs / 1000).toFixed(2)),
    pin,
    pinState: pinStates[pin] || "UNKNOWN",
    status: summary.status,
    totalCurrentMa: summary.totalCurrentMa,
    litLeds: summary.litLeds,
    activeLeds: summary.activeLeds,
    hasShortCircuit: simState.hasShortCircuit,
    leds: Object.values(ledStates).map(l => ({
      id: l.id,
      name: l.name,
      color: l.color,
      isLit: l.isLit,
      currentMa: l.currentMa,
      voltageDrop: l.voltageDrop,
      status: l.status,
      seriesResistanceOhms: l.seriesResistanceOhms
    })),
    resistors: Object.values(resistorStates).map(r => ({
      id: r.id,
      resistance: r.resistance,
      currentMa: r.currentMa,
      voltageDrop: r.voltageDrop,
      powerMilliwatts: r.powerMilliwatts
    }))
  };
}
