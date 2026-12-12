/**
 * Structured Electrical Validation Engine.
 * Analyzes circuit topology, connection data integrity, component safety,
 * and electrical rules returning structured, machine-readable findings.
 */

import {
  buildConnectivityGraph,
  extractProjectElements,
  formatTerminalKey,
  getTerminalNetId,
  findPathThroughComponents
} from "./connectivity.js";
import { isValidTerminal } from "./connections.js";
import { getAvailableTerminals, getBreadboardNodeId } from "./pins.js";

/**
 * Supported validation profiles.
 * - "structural": Connection syntax and data integrity only.
 * - "circuit": Structural integrity + component safety and electrical warnings (default).
 * - "strict": Circuit profile + warnings for all unused passive components and floating nodes.
 */
export const VALIDATION_PROFILES = ["structural", "circuit", "strict"];

/**
 * Validates a complete circuit project.
 * Pure function: does not mutate inputs.
 *
 * @param {object | Array<object>} project Either { scene, connections } or scene array
 * @param {object} [options={}]
 * @param {"structural" | "circuit" | "strict"} [options.profile="circuit"]
 * @returns {object} Validation result
 */
export function validateCircuit(project, options = {}) {
  const profile = options.profile || "circuit";
  const findings = [];

  const { solidComponents, wires } = extractProjectElements(project);
  const componentMap = new Map(solidComponents.map(c => [c.id, c]));

  // 1. Structural Checks
  checkStructuralIntegrity(wires, solidComponents, componentMap, findings);

  // If profile is "structural" only, stop here or continue if no fatal structural errors
  const hasFatalStructuralErrors = findings.some(f => f.code === "ERR_MISSING_COMPONENT" || f.code === "ERR_INVALID_TERMINAL");

  // 2. Build Connectivity Graph
  // Even if some wires have errors, build the graph using the remaining valid topology
  const graph = buildConnectivityGraph({ scene: solidComponents, connections: wires });

  if (profile !== "structural" && !hasFatalStructuralErrors) {
    // 3. Power and Short-Circuit Checks
    checkPowerAndGroundShorts(graph, findings);

    // 4. LED-Specific Checks
    checkLeds(graph, solidComponents, profile, findings);

    // 5. Resistor-Specific Checks
    checkResistors(graph, solidComponents, profile, findings);

    // 6. General Wire and Net Findings
    checkGeneralTopology(graph, wires, findings);
  }

  // 7. Overall Health Status
  const errorCount = findings.filter(f => f.severity === "error").length;
  const warningCount = findings.filter(f => f.severity === "warning").length;
  const infoCount = findings.filter(f => f.severity === "info").length;

  if (errorCount === 0 && warningCount === 0 && solidComponents.length > 0) {
    findings.push({
      severity: "info",
      code: "INFO_CIRCUIT_OK",
      message: `Circuit topology is sound: ${solidComponents.length} components, ${graph.metadata.netCount} electrical nets, ${graph.metadata.validWireCount} wires.`,
      componentIds: solidComponents.map(c => c.id)
    });
  }

  return {
    valid: errorCount === 0,
    hasErrors: errorCount > 0,
    hasWarnings: warningCount > 0,
    profile,
    summary: {
      errorCount,
      warningCount,
      infoCount,
      totalCount: findings.length
    },
    findings,
    graph
  };
}

/**
 * 1. Structural Validation Rules
 */
function checkStructuralIntegrity(wires, solidComponents, componentMap, findings) {
  const seenWireSignatures = new Map();

  for (const wire of wires) {
    const fromCompId = wire.from?.objectId;
    const fromTerm = wire.from?.terminal;
    const toCompId = wire.to?.objectId;
    const toTerm = wire.to?.terminal;

    // Check malformed wire records
    if (!wire.from || !wire.to) {
      findings.push({
        severity: "error",
        code: "ERR_MALFORMED_WIRE",
        message: `Wire "${wire.name || wire.id}" has incomplete endpoint definitions.`,
        componentIds: [],
        suggestion: "Ensure both ends of the wire are connected to valid components."
      });
      continue;
    }

    // Free floating wires (neither end attached to an object)
    if (!fromCompId && !toCompId) {
      findings.push({
        severity: "info",
        code: "INFO_FREE_WIRE",
        message: `Wire "${wire.name || wire.id}" has both endpoints free on the workbench.`,
        componentIds: [],
        suggestion: "Connect the wire endpoints to component terminals."
      });
      continue;
    }

    // Partially connected wires (one end connected, one end free)
    if (!fromCompId || !toCompId) {
      const connectedId = fromCompId || toCompId;
      const comp = componentMap.get(connectedId);
      findings.push({
        severity: "info",
        code: "INFO_PARTIAL_WIRE",
        message: `Wire "${wire.name || wire.id}" has one free endpoint not connected to any component.`,
        componentIds: connectedId ? [connectedId] : [],
        suggestion: `Connect the free end of the wire attached to ${comp?.name || "component"}.`
      });
      continue;
    }

    // Check missing component references
    const fromObj = componentMap.get(fromCompId);
    if (!fromObj) {
      findings.push({
        severity: "error",
        code: "ERR_MISSING_COMPONENT",
        message: `Wire "${wire.name || wire.id}" references missing component ID "${fromCompId}".`,
        componentIds: [fromCompId],
        suggestion: "Remove the dangling wire or add the referenced component back to the workspace."
      });
      continue;
    }

    const toObj = componentMap.get(toCompId);
    if (!toObj) {
      findings.push({
        severity: "error",
        code: "ERR_MISSING_COMPONENT",
        message: `Wire "${wire.name || wire.id}" references missing component ID "${toCompId}".`,
        componentIds: [toCompId],
        suggestion: "Remove the dangling wire or add the referenced component back to the workspace."
      });
      continue;
    }

    // Check invalid terminal references
    if (!isValidTerminal(fromObj, fromTerm)) {
      findings.push({
        severity: "error",
        code: "ERR_INVALID_TERMINAL",
        message: `Invalid terminal "${fromTerm}" on ${fromObj.name} (${fromObj.type}).`,
        componentIds: [fromObj.id],
        terminalIds: [{ componentId: fromObj.id, terminalId: fromTerm }],
        suggestion: `Choose a valid terminal from the available pins on ${fromObj.name}.`
      });
      continue;
    }

    if (!isValidTerminal(toObj, toTerm)) {
      findings.push({
        severity: "error",
        code: "ERR_INVALID_TERMINAL",
        message: `Invalid terminal "${toTerm}" on ${toObj.name} (${toObj.type}).`,
        componentIds: [toObj.id],
        terminalIds: [{ componentId: toObj.id, terminalId: toTerm }],
        suggestion: `Choose a valid terminal from the available pins on ${toObj.name}.`
      });
      continue;
    }

    // Check self-connections
    if (fromCompId === toCompId) {
      if (fromTerm === toTerm) {
        findings.push({
          severity: "error",
          code: "ERR_SELF_LOOP",
          message: `Wire "${wire.name || wire.id}" connects terminal "${fromTerm}" of ${fromObj.name} directly to itself.`,
          componentIds: [fromObj.id],
          terminalIds: [{ componentId: fromObj.id, terminalId: fromTerm }],
          suggestion: "Connect the wire to a different component terminal or tie point."
        });
        continue;
      }

      // Breadboard same-node self short
      if (fromObj.type === "breadboard") {
        const nodeFrom = getBreadboardNodeId(fromTerm);
        const nodeTo = getBreadboardNodeId(toTerm);
        if (nodeFrom && nodeTo && nodeFrom === nodeTo) {
          findings.push({
            severity: "error",
            code: "ERR_SELF_LOOP",
            message: `Holes "${fromTerm}" and "${toTerm}" on ${fromObj.name} already share internal node "${nodeFrom}". Jumper wire is a redundant self-loop.`,
            componentIds: [fromObj.id],
            terminalIds: [
              { componentId: fromObj.id, terminalId: fromTerm },
              { componentId: fromObj.id, terminalId: toTerm }
            ],
            suggestion: "Remove the redundant jumper wire between holes of the same strip."
          });
          continue;
        }
      }
    }

    // Check duplicate wires
    const keyA = `${fromCompId}:${fromTerm}`;
    const keyB = `${toCompId}:${toTerm}`;
    const sig = keyA < keyB ? `${keyA}<->${keyB}` : `${keyB}<->${keyA}`;

    if (seenWireSignatures.has(sig)) {
      findings.push({
        severity: "error",
        code: "ERR_DUPLICATE_WIRE",
        message: `Duplicate wire detected between ${fromObj.name} (${fromTerm}) and ${toObj.name} (${toTerm}).`,
        componentIds: [fromCompId, toCompId],
        terminalIds: [
          { componentId: fromCompId, terminalId: fromTerm },
          { componentId: toCompId, terminalId: toTerm }
        ],
        suggestion: "Remove the duplicate wire."
      });
    } else {
      seenWireSignatures.set(sig, wire.id);
    }
  }
}

/**
 * 2. Power and Ground Short Circuit Checks
 */
function checkPowerAndGroundShorts(graph, findings) {
  // Check if any single net contains BOTH a recognized power supply and a ground reference
  for (const [, net] of graph.nets) {
    if (net.isGround && net.isSupply) {
      const supplyTerms = net.terminals.filter(t => t.category === "power");
      const groundTerms = net.terminals.filter(t => t.category === "ground");

      findings.push({
        severity: "error",
        code: "ERR_POWER_GND_SHORT",
        message: `Direct short circuit between ${supplyTerms.map(t => t.terminalName).join("/") || "Supply"} and Ground (${groundTerms.map(t => t.terminalName).join("/") || "GND"}).`,
        componentIds: Array.from(new Set(net.terminals.map(t => t.componentId))),
        netIds: [net.id],
        suggestion: "Disconnect the direct wire path between power and ground before powering the circuit."
      });
    }
  }
}

/**
 * 3. LED-Specific Validation Rules
 */
function checkLeds(graph, solidComponents, profile, findings) {
  const leds = solidComponents.filter(c => c.type === "led");

  for (const led of leds) {
    const anodeKey = formatTerminalKey(led.id, "anode", "led");
    const cathodeKey = formatTerminalKey(led.id, "cathode", "led");

    const netAnodeId = graph.terminalToNet?.get(anodeKey);
    const netCathodeId = graph.terminalToNet?.get(cathodeKey);

    const netAnode = netAnodeId ? graph.nets.get(netAnodeId) : null;
    const netCathode = netCathodeId ? graph.nets.get(netCathodeId) : null;

    const anodeHasWires = Boolean(netAnode && (netAnode.wires.length > 0 || netAnode.terminals.some(t => t.componentId !== led.id)));
    const cathodeHasWires = Boolean(netCathode && (netCathode.wires.length > 0 || netCathode.terminals.some(t => t.componentId !== led.id)));

    // A. Completely unconnected LED
    if (!anodeHasWires && !cathodeHasWires) {
      findings.push({
        severity: profile === "strict" ? "warning" : "info",
        code: "WARN_UNCONNECTED_LED",
        message: `LED "${led.name}" has neither terminal connected.`,
        componentIds: [led.id],
        terminalIds: [
          { componentId: led.id, terminalId: "anode" },
          { componentId: led.id, terminalId: "cathode" }
        ],
        suggestion: "Connect the anode (+) to a digital GPIO or supply (via resistor) and cathode (-) to ground."
      });
      continue;
    }

    // B. Partially connected LED (one lead connected, one floating)
    if (anodeHasWires !== cathodeHasWires) {
      const floatingTerminal = anodeHasWires ? "cathode (-)" : "anode (+)";
      const connectedTerminal = anodeHasWires ? "anode (+)" : "cathode (-)";
      findings.push({
        severity: "warning",
        code: "WARN_PARTIAL_LED",
        message: `LED "${led.name}" has only its ${connectedTerminal} connected; ${floatingTerminal} is floating.`,
        componentIds: [led.id],
        terminalIds: [{ componentId: led.id, terminalId: anodeHasWires ? "cathode" : "anode" }],
        suggestion: `Connect the ${floatingTerminal} to complete the circuit path.`
      });
      continue;
    }

    // C. Shorted LED (both anode and cathode connected to the same net)
    if (netAnodeId && netCathodeId && netAnodeId === netCathodeId) {
      findings.push({
        severity: "warning",
        code: "WARN_SHORTED_LED",
        message: `LED "${led.name}" has both anode and cathode connected to the same electrical net (${netAnodeId}), shorting it out.`,
        componentIds: [led.id],
        terminalIds: [
          { componentId: led.id, terminalId: "anode" },
          { componentId: led.id, terminalId: "cathode" }
        ],
        netIds: [netAnodeId],
        suggestion: "Connect anode and cathode to distinct electrical nets."
      });
      continue;
    }

    // D. Direct Supply Connection Without Current-Limiting Resistor
    // Check if anode net is connected directly to a positive voltage supply (e.g. 5V, 3.3V, VIN or high GPIO)
    // and cathode net is connected directly to ground, WITHOUT a resistor in the series path.
    if (netAnode && netCathode) {
      const anodeHasDirectSupply = netAnode.isSupply || netAnode.terminals.some(t => t.componentType === "arduino" && ["5V", "3V3", "VIN"].includes(t.terminalId));
      const cathodeHasDirectGnd = netCathode.isGround || netCathode.terminals.some(t => t.componentType === "arduino" && t.terminalId.startsWith("GND"));

      // Also check reverse: cathode to supply, anode to ground
      const cathodeHasDirectSupply = netCathode.isSupply || netCathode.terminals.some(t => t.componentType === "arduino" && ["5V", "3V3", "VIN"].includes(t.terminalId));
      const anodeHasDirectGnd = netAnode.isGround || netAnode.terminals.some(t => t.componentType === "arduino" && t.terminalId.startsWith("GND"));

      if ((anodeHasDirectSupply && cathodeHasDirectGnd) || (cathodeHasDirectSupply && anodeHasDirectGnd)) {
        // Verify if a resistor sits anywhere in series between supply and ground for this branch
        let hasSeriesResistor = false;

        for (const [netId, net] of graph.nets) {
          if (net.isSupply || net.terminals.some(t => t.componentType === "arduino" && ["5V", "3V3", "VIN"].includes(t.terminalId))) {
            const path = findPathThroughComponents(graph, netId, netAnodeId, { allowedComponentTypes: ["resistor"], excludeComponentId: led.id });
            if (path.found && path.intermediateComponents.length > 0) {
              hasSeriesResistor = true;
              break;
            }
          }
        }

        if (!hasSeriesResistor) {
          for (const [netId, net] of graph.nets) {
            if (net.isGround) {
              const path = findPathThroughComponents(graph, netCathodeId, netId, { allowedComponentTypes: ["resistor"], excludeComponentId: led.id });
              if (path.found && path.intermediateComponents.length > 0) {
                hasSeriesResistor = true;
                break;
              }
            }
          }
        }

        if (!hasSeriesResistor) {
          findings.push({
            severity: "warning",
            code: "WARN_LED_NO_RESISTOR",
            message: `LED "${led.name}" is connected directly across power and ground without a current-limiting resistor. The LED may burn out.`,
            componentIds: [led.id],
            terminalIds: [
              { componentId: led.id, terminalId: "anode" },
              { componentId: led.id, terminalId: "cathode" }
            ],
            netIds: [netAnodeId, netCathodeId],
            suggestion: "Add a 220 Ω to 1 kΩ resistor in series with the LED to limit forward current."
          });
        }
      }
    }
  }
}

/**
 * 4. Resistor-Specific Validation Rules
 */
function checkResistors(graph, solidComponents, profile, findings) {
  const resistors = solidComponents.filter(c => c.type === "resistor");

  for (const res of resistors) {
    const t1Key = formatTerminalKey(res.id, "1", "resistor");
    const t2Key = formatTerminalKey(res.id, "2", "resistor");

    const net1Id = graph.terminalToNet?.get(t1Key);
    const net2Id = graph.terminalToNet?.get(t2Key);

    const net1 = net1Id ? graph.nets.get(net1Id) : null;
    const net2 = net2Id ? graph.nets.get(net2Id) : null;

    const t1HasWires = Boolean(net1 && (net1.wires.length > 0 || net1.terminals.some(t => t.componentId !== res.id)));
    const t2HasWires = Boolean(net2 && (net2.wires.length > 0 || net2.terminals.some(t => t.componentId !== res.id)));

    // A. Completely unconnected resistor
    if (!t1HasWires && !t2HasWires) {
      findings.push({
        severity: profile === "strict" ? "warning" : "info",
        code: "WARN_UNCONNECTED_RESISTOR",
        message: `Resistor "${res.name}" (${res.value || "220 Ω"}) has neither terminal connected.`,
        componentIds: [res.id],
        terminalIds: [
          { componentId: res.id, terminalId: "1" },
          { componentId: res.id, terminalId: "2" }
        ],
        suggestion: "Connect resistor terminals 1 and 2 to your circuit path."
      });
      continue;
    }

    // B. Partially connected resistor
    if (t1HasWires !== t2HasWires) {
      const floatingTerminal = t1HasWires ? "Terminal 2" : "Terminal 1";
      const connectedTerminal = t1HasWires ? "Terminal 1" : "Terminal 2";
      findings.push({
        severity: "warning",
        code: "WARN_PARTIAL_RESISTOR",
        message: `Resistor "${res.name}" has only ${connectedTerminal} connected; ${floatingTerminal} is floating.`,
        componentIds: [res.id],
        terminalIds: [{ componentId: res.id, terminalId: t1HasWires ? "2" : "1" }],
        suggestion: `Connect ${floatingTerminal} to complete the circuit path through the resistor.`
      });
      continue;
    }

    // C. Shorted resistor (both terminals on the exact same net)
    if (net1Id && net2Id && net1Id === net2Id) {
      findings.push({
        severity: "warning",
        code: "WARN_SHORTED_RESISTOR",
        message: `Resistor "${res.name}" has both terminals connected to the same net (${net1Id}), shorting it out.`,
        componentIds: [res.id],
        terminalIds: [
          { componentId: res.id, terminalId: "1" },
          { componentId: res.id, terminalId: "2" }
        ],
        netIds: [net1Id],
        suggestion: "Connect terminals 1 and 2 to distinct electrical nets."
      });
    }
  }
}

/**
 * 5. General Wire and Net Findings
 */
function checkGeneralTopology(graph, wires, findings) {
  // Check for empty breadboards with zero active connections
  for (const [compId, comp] of graph.components) {
    if (comp.type === "breadboard") {
      let activeHoles = 0;
      for (const [, net] of graph.nets) {
        const hasBbHole = net.terminals.some(t => t.componentId === compId);
        const hasExternal = net.terminals.some(t => t.componentId !== compId);
        if (hasBbHole && (hasExternal || net.wires.length > 0)) {
          activeHoles++;
        }
      }
      if (activeHoles === 0) {
        findings.push({
          severity: "info",
          code: "INFO_EMPTY_BREADBOARD",
          message: `Breadboard "${comp.name}" has no components or wires plugged in.`,
          componentIds: [compId],
          suggestion: "Use jumper wires to connect Arduino and components to the breadboard."
        });
      }
    }
  }
}
