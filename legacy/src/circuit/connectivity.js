/**
 * Pure Circuit Connectivity Graph Engine.
 * Constructs an immutable, deterministic electrical netlist and component connectivity graph
 * from scene components and wiring records without rendering dependencies.
 */

import {
  ARDUINO_UNO_PINS,
  BREADBOARD_CONFIG,
  BREADBOARD_TERMINALS,
  normalizeArduinoPin,
  normalizeBreadboardTerminal,
  normalizeTerminalName,
  getAvailableTerminals,
  getBreadboardNodeId,
  findNearestBreadboardPair,
  findNearestBreadboardResistorSpan
} from "./pins.js";

/**
 * Union-Find (Disjoint-Set) data structure with path compression and rank optimization.
 */
class DisjointSet {
  constructor() {
    this.parent = new Map();
    this.rank = new Map();
  }

  makeSet(x) {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      this.rank.set(x, 0);
    }
  }

  find(x) {
    if (!this.parent.has(x)) {
      this.makeSet(x);
      return x;
    }
    const p = this.parent.get(x);
    if (p !== x) {
      const root = this.find(p);
      this.parent.set(x, root);
      return root;
    }
    return x;
  }

  union(x, y) {
    const rootX = this.find(x);
    const rootY = this.find(y);
    if (rootX === rootY) return;

    const rankX = this.rank.get(rootX) || 0;
    const rankY = this.rank.get(rootY) || 0;

    if (rankX < rankY) {
      this.parent.set(rootX, rootY);
    } else if (rankX > rankY) {
      this.parent.set(rootY, rootX);
    } else {
      this.parent.set(rootY, rootX);
      this.rank.set(rootX, rankX + 1);
    }
  }
}

/**
 * Normalizes terminal key format to `${componentId}:${canonicalTerminal}`.
 * @param {string} componentId
 * @param {string} terminalId
 * @param {string} componentType
 * @returns {string}
 */
export function formatTerminalKey(componentId, terminalId, componentType = "") {
  if (!componentId || !terminalId) return "";
  let canonical = terminalId;
  if (componentType === "arduino") {
    canonical = normalizeArduinoPin(terminalId) || terminalId;
  } else if (componentType === "breadboard") {
    canonical = normalizeBreadboardTerminal(terminalId) || terminalId;
  } else if (componentType) {
    canonical = normalizeTerminalName(componentType, terminalId) || terminalId;
  }
  return `${componentId}:${canonical}`;
}

/**
 * Parses a terminal key back into componentId and terminalId.
 * @param {string} key
 * @returns {{ componentId: string, terminalId: string } | null}
 */
export function parseTerminalKey(key) {
  if (!key || typeof key !== "string" || !key.includes(":")) return null;
  const idx = key.indexOf(":");
  return {
    componentId: key.slice(0, idx),
    terminalId: key.slice(idx + 1)
  };
}

/**
 * Extracts and unifies all valid wire connection records from project data.
 * Merges wire objects from `scene` with standalone `connections` records without duplication.
 * @param {object | Array<object>} project Either { scene, connections } or scene array
 * @returns {{ scene: Array<object>, solidComponents: Array<object>, wires: Array<object> }}
 */
export function extractProjectElements(project) {
  let scene = [];
  let connections = [];

  if (Array.isArray(project)) {
    scene = project;
  } else if (project && typeof project === "object") {
    scene = Array.isArray(project.scene) ? project.scene : [];
    connections = Array.isArray(project.connections) ? project.connections : [];
  }

  const solidComponents = [];
  const wires = [];
  const seenWireIds = new Set();

  for (const obj of scene) {
    if (!obj || !obj.id) continue;
    if (obj.type === "wire") {
      seenWireIds.add(obj.id);
      wires.push({
        id: obj.id,
        name: obj.name || "Jumper Wire",
        color: obj.color || "#3b82f6",
        from: obj.from ? { ...obj.from } : null,
        to: obj.to ? { ...obj.to } : null
      });
    } else {
      solidComponents.push(obj);
    }
  }

  // Include connection records that are not already present in the wire list
  for (const conn of connections) {
    if (!conn || !conn.id || seenWireIds.has(conn.id)) continue;
    seenWireIds.add(conn.id);
    wires.push({
      id: conn.id,
      name: conn.name || `Wire (${conn.from?.terminal} → ${conn.to?.terminal})`,
      color: conn.color || "#3b82f6",
      from: conn.from ? { ...conn.from } : null,
      to: conn.to ? { ...conn.to } : null
    });
  }

  return { scene, solidComponents, wires };
}

/**
 * Build a pure, deterministic electrical connectivity graph.
 *
 * Distinctly models:
 * 1. Physical Component Terminals (e.g. Resistor T1 vs T2; Arduino 5V vs GND; LED Anode vs Cathode).
 * 2. Shared Breadboard Nodes (5-hole strips and continuous power rails per breadboard instance).
 * 3. Jumper Wires (merging the connected terminals into one conductive electrical net).
 * 4. Inter-Component Connectivity (components bridging separate nets without merging them).
 *
 * @param {object | Array<object>} project { scene, connections } or scene array
 * @returns {object} Immutable connectivity graph
 */
export function buildConnectivityGraph(project) {
  const { solidComponents, wires } = extractProjectElements(project);
  const ds = new DisjointSet();

  const componentMap = new Map();
  const componentTypeMap = new Map();
  const allTerminalKeys = new Set();
  const terminalMetadata = new Map();

  // 1. Register all solid components and their canonical terminals
  for (const comp of solidComponents) {
    componentMap.set(comp.id, comp);
    componentTypeMap.set(comp.id, comp.type);

    const available = getAvailableTerminals(comp);
    for (const term of available) {
      const termKey = formatTerminalKey(comp.id, term.id, comp.type);
      allTerminalKeys.add(termKey);
      ds.makeSet(termKey);
      terminalMetadata.set(termKey, {
        componentId: comp.id,
        componentType: comp.type,
        componentName: comp.name || comp.type,
        terminalId: term.id,
        terminalName: term.name || term.id,
        nodeId: term.nodeId || null,
        category: term.category || "general"
      });
    }

    // Special internal board connections:
    // A. Arduino Uno internal ground plane: GND.1, GND.2, GND.3 are internally connected on PCB
    if (comp.type === "arduino") {
      const gnd1 = formatTerminalKey(comp.id, "GND.1", "arduino");
      const gnd2 = formatTerminalKey(comp.id, "GND.2", "arduino");
      const gnd3 = formatTerminalKey(comp.id, "GND.3", "arduino");
      ds.union(gnd1, gnd2);
      ds.union(gnd1, gnd3);
    }

    // B. Breadboard internal nodes:
    // All holes belonging to the same internal nodeId on this specific breadboard instance are merged.
    // Separate breadboards do NOT share internal nodes.
    if (comp.type === "breadboard") {
      const nodeToTerms = new Map();
      for (const [tId, tData] of Object.entries(BREADBOARD_TERMINALS)) {
        const key = formatTerminalKey(comp.id, tId, "breadboard");
        allTerminalKeys.add(key);
        ds.makeSet(key);
        if (!nodeToTerms.has(tData.nodeId)) {
          nodeToTerms.set(tData.nodeId, []);
        }
        nodeToTerms.get(tData.nodeId).push(key);
      }
      for (const [, termList] of nodeToTerms) {
        if (termList.length > 1) {
          const first = termList[0];
          for (let i = 1; i < termList.length; i++) {
            ds.union(first, termList[i]);
          }
        }
      }
    }
  }

  // 1b. Process physically seated components (e.g. LED inserted into breadboard holes)
  // Physical lead insertion establishes electrical continuity between component terminals
  // and the corresponding breadboard internal strip nodes.
  for (const comp of solidComponents) {
    let bbId = comp.seated?.breadboardId || comp.seatedBreadboardId;
    let anodeHole = comp.seated?.anodeHole || comp.seatedHoles?.anode;
    let cathodeHole = comp.seated?.cathodeHole || comp.seatedHoles?.cathode;

    // Auto-detect seating if physical coordinates place LED directly in breadboard holes
    if (comp.type === "led" && (!bbId || !anodeHole || !cathodeHole) && Array.isArray(comp.position)) {
      for (const bb of solidComponents) {
        if (bb.type !== "breadboard") continue;
        const pair = findNearestBreadboardPair(comp.position, bb, { maxDistance: 0.005 });
        if (pair && pair.distance < 0.003) {
          bbId = bb.id;
          anodeHole = pair.anodeHole;
          cathodeHole = pair.cathodeHole;
          break;
        }
      }
    }

    // Auto-detect seating if physical coordinates place Resistor directly in breadboard holes
    if (comp.type === "resistor" && (!bbId || (!comp.seated?.t1Hole && !comp.seated?.holeA)) && Array.isArray(comp.position)) {
      for (const bb of solidComponents) {
        if (bb.type !== "breadboard") continue;
        const span = findNearestBreadboardResistorSpan(comp.position, bb, { maxDistance: 0.008 });
        if (span && span.distance < 0.005) {
          bbId = bb.id;
          comp.seated = {
            breadboardId: bb.id,
            holeA: span.holeA,
            holeB: span.holeB,
            t1Hole: span.holeA,
            t2Hole: span.holeB
          };
          break;
        }
      }
    }

    if (bbId && componentMap.has(bbId)) {
      const bbComp = componentMap.get(bbId);
      if (bbComp.type === "breadboard") {
        if (comp.type === "led") {
          if (anodeHole) {
            const anodeKey = formatTerminalKey(comp.id, "anode", "led");
            const bbAnodeKey = formatTerminalKey(bbId, anodeHole, "breadboard");
            allTerminalKeys.add(anodeKey);
            allTerminalKeys.add(bbAnodeKey);
            ds.makeSet(anodeKey);
            ds.makeSet(bbAnodeKey);
            ds.union(anodeKey, bbAnodeKey);
          }
          if (cathodeHole) {
            const cathodeKey = formatTerminalKey(comp.id, "cathode", "led");
            const bbCathodeKey = formatTerminalKey(bbId, cathodeHole, "breadboard");
            allTerminalKeys.add(cathodeKey);
            allTerminalKeys.add(bbCathodeKey);
            ds.makeSet(cathodeKey);
            ds.makeSet(bbCathodeKey);
            ds.union(cathodeKey, bbCathodeKey);
          }
        } else if (comp.type === "resistor") {
          const t1Hole = comp.seated?.t1Hole || comp.seated?.hole1 || comp.seated?.holeA || comp.seated?.lead1Hole || comp.seatedHoles?.t1 || comp.seatedHoles?.holeA;
          const t2Hole = comp.seated?.t2Hole || comp.seated?.hole2 || comp.seated?.holeB || comp.seated?.lead2Hole || comp.seatedHoles?.t2 || comp.seatedHoles?.holeB;
          if (t1Hole) {
            const t1Key = formatTerminalKey(comp.id, "1", "resistor");
            const bbT1Key = formatTerminalKey(bbId, t1Hole, "breadboard");
            allTerminalKeys.add(t1Key);
            allTerminalKeys.add(bbT1Key);
            ds.makeSet(t1Key);
            ds.makeSet(bbT1Key);
            ds.union(t1Key, bbT1Key);
          }
          if (t2Hole) {
            const t2Key = formatTerminalKey(comp.id, "2", "resistor");
            const bbT2Key = formatTerminalKey(bbId, t2Hole, "breadboard");
            allTerminalKeys.add(t2Key);
            allTerminalKeys.add(bbT2Key);
            ds.makeSet(t2Key);
            ds.makeSet(bbT2Key);
            ds.union(t2Key, bbT2Key);
          }
        }
      }
    }
  }

  // 2. Process Jumper Wires: connect valid endpoints into electrical nets
  const validWires = [];
  const invalidWires = [];

  for (const wire of wires) {
    const fromCompId = wire.from?.objectId;
    const fromTermId = wire.from?.terminal;
    const toCompId = wire.to?.objectId;
    const toTermId = wire.to?.terminal;

    const fromCompType = componentTypeMap.get(fromCompId);
    const toCompType = componentTypeMap.get(toCompId);

    const fromKey = fromCompId && fromTermId ? formatTerminalKey(fromCompId, fromTermId, fromCompType) : null;
    const toKey = toCompId && toTermId ? formatTerminalKey(toCompId, toTermId, toCompType) : null;

    if (fromKey && toKey && componentMap.has(fromCompId) && componentMap.has(toCompId)) {
      ds.makeSet(fromKey);
      ds.makeSet(toKey);
      ds.union(fromKey, toKey);
      validWires.push({
        id: wire.id,
        name: wire.name,
        color: wire.color,
        fromKey,
        toKey,
        from: { objectId: fromCompId, terminal: fromTermId },
        to: { objectId: toCompId, terminal: toTermId }
      });
    } else {
      invalidWires.push({
        id: wire.id,
        name: wire.name,
        color: wire.color,
        from: wire.from,
        to: wire.to,
        error: !fromCompId || !toCompId ? "Missing component ID" : "Invalid terminal or missing component"
      });
    }
  }

  // 3. Group terminals by disjoint-set root
  const rootToKeys = new Map();
  for (const key of allTerminalKeys) {
    const root = ds.find(key);
    if (!rootToKeys.has(root)) {
      rootToKeys.set(root, []);
    }
    rootToKeys.get(root).push(key);
  }

  // 4. Assign deterministic, human-readable Net IDs
  // Order: Power/Ground > Signal Arduino GPIO > Breadboard Node > Canonical Terminal Key
  const netIdMap = new Map(); // root -> netId
  const nets = new Map(); // netId -> netDescriptor
  const terminalToNet = new Map(); // terminalKey -> netId

  // Sort roots deterministically for reproducible naming
  const sortedRoots = Array.from(rootToKeys.keys()).sort();

  for (const root of sortedRoots) {
    const keys = rootToKeys.get(root).sort();

    // Check for power and ground references in this net
    let isGround = false;
    let isSupply = false;
    let supplyVoltage = null;
    let supplyName = null;

    for (const key of keys) {
      const parsed = parseTerminalKey(key);
      const comp = componentMap.get(parsed.componentId);
      if (comp?.type === "arduino") {
        const pin = ARDUINO_UNO_PINS[parsed.terminalId];
        if (pin?.category === "ground") {
          isGround = true;
        } else if (pin?.category === "power" && pin.electrical?.voltage) {
          isSupply = true;
          supplyVoltage = pin.electrical.voltage;
          supplyName = pin.id;
        }
      }
    }

    // Determine canonical Net ID
    let netId = "";
    if (isGround) {
      netId = "NET_GND";
    } else if (isSupply && supplyName) {
      netId = `NET_${supplyName.replace(/[^A-Za-z0-9_]/g, "")}`;
    } else {
      // Look for an Arduino pin
      const ardKey = keys.find(k => {
        const p = parseTerminalKey(k);
        return componentTypeMap.get(p.componentId) === "arduino";
      });
      if (ardKey) {
        const p = parseTerminalKey(ardKey);
        netId = `NET_ARD_${p.terminalId}`;
      } else {
        // Look for a breadboard node
        const bbKey = keys.find(k => {
          const p = parseTerminalKey(k);
          return componentTypeMap.get(p.componentId) === "breadboard";
        });
        if (bbKey) {
          const p = parseTerminalKey(bbKey);
          const term = normalizeBreadboardTerminal(p.terminalId);
          const bbTerm = term ? BREADBOARD_TERMINALS[term] : null;
          netId = bbTerm?.nodeId ? `NET_${p.componentId.toUpperCase()}_${bbTerm.nodeId.toUpperCase()}` : `NET_${bbKey.replace(/[:.]/g, "_")}`;
        } else {
          // General deterministic net name from first terminal key
          netId = `NET_${keys[0].replace(/[:.]/g, "_")}`;
        }
      }
    }

    // Ensure unique Net ID if collisions occur between different isolated sets
    let finalNetId = netId;
    let suffix = 1;
    while (nets.has(finalNetId)) {
      finalNetId = `${netId}_${suffix++}`;
    }

    netIdMap.set(root, finalNetId);

    const netTerminals = keys.map(k => {
      terminalToNet.set(k, finalNetId);
      const parsed = parseTerminalKey(k);
      const meta = terminalMetadata.get(k);
      return {
        key: k,
        componentId: parsed.componentId,
        terminalId: parsed.terminalId,
        componentName: meta?.componentName,
        componentType: meta?.componentType,
        terminalName: meta?.terminalName,
        category: meta?.category
      };
    });

    // Associated wires in this net
    const netWires = validWires
      .filter(w => ds.find(w.fromKey) === root || ds.find(w.toKey) === root)
      .map(w => w.id);

    nets.set(finalNetId, {
      id: finalNetId,
      terminals: netTerminals,
      terminalKeys: keys,
      wires: netWires,
      isGround,
      isSupply,
      supplyVoltage
    });
  }

  // 5. Build Component-to-Component Connectivity Map
  // A component can bridge two nets (e.g. Resistor between Net A and Net B)
  const componentBridges = [];
  for (const comp of solidComponents) {
    if (comp.type === "resistor") {
      const t1Key = formatTerminalKey(comp.id, "1", "resistor");
      const t2Key = formatTerminalKey(comp.id, "2", "resistor");
      const net1 = terminalToNet.get(t1Key);
      const net2 = terminalToNet.get(t2Key);
      componentBridges.push({
        componentId: comp.id,
        componentName: comp.name || "Resistor",
        type: "resistor",
        terminals: ["1", "2"],
        terminalKeys: [t1Key, t2Key],
        net1,
        net2,
        resistance: comp.resistance || 220,
        isShorted: Boolean(net1 && net2 && net1 === net2)
      });
    } else if (comp.type === "led") {
      const anodeKey = formatTerminalKey(comp.id, "anode", "led");
      const cathodeKey = formatTerminalKey(comp.id, "cathode", "led");
      const netAnode = terminalToNet.get(anodeKey);
      const netCathode = terminalToNet.get(cathodeKey);
      componentBridges.push({
        componentId: comp.id,
        componentName: comp.name || "LED",
        type: "led",
        terminals: ["anode", "cathode"],
        terminalKeys: [anodeKey, cathodeKey],
        net1: netAnode,
        net2: netCathode,
        forwardVoltage: comp.forwardVoltage || 2.0,
        isShorted: Boolean(netAnode && netCathode && netAnode === netCathode)
      });
    }
  }

  return {
    components: componentMap,
    componentTypes: componentTypeMap,
    nets,
    terminalToNet,
    validWires,
    invalidWires,
    componentBridges,
    metadata: {
      componentCount: solidComponents.length,
      wireCount: wires.length,
      validWireCount: validWires.length,
      netCount: nets.size,
      builtAt: Date.now()
    }
  };
}

/**
 * Get electrical net ID for a specific component terminal.
 * @param {object} graph Connectivity graph
 * @param {string} componentId
 * @param {string} terminalId
 * @returns {string | null}
 */
export function getTerminalNetId(graph, componentId, terminalId) {
  if (!graph || !componentId || !terminalId) return null;
  const compType = graph.componentTypes?.get(componentId) || "";
  const key = formatTerminalKey(componentId, terminalId, compType);
  return graph.terminalToNet?.get(key) || null;
}

/**
 * Get all component terminals that belong to a specific electrical net.
 * @param {object} graph Connectivity graph
 * @param {string} netId
 * @returns {Array<object>}
 */
export function getNetTerminals(graph, netId) {
  if (!graph || !netId || !graph.nets?.has(netId)) return [];
  return graph.nets.get(netId).terminals || [];
}

/**
 * Checks whether two terminals are directly conductively connected (same electrical net).
 * @param {object} graph Connectivity graph
 * @param {string} compA Component ID
 * @param {string} termA Terminal ID
 * @param {string} compB Component ID
 * @param {string} termB Terminal ID
 * @returns {boolean}
 */
export function areTerminalsConductivelyConnected(graph, compA, termA, compB, termB) {
  const netA = getTerminalNetId(graph, compA, termA);
  const netB = getTerminalNetId(graph, compB, termB);
  return Boolean(netA && netB && netA === netB);
}

/**
 * Finds all components connected directly or through shared nodes to a given component.
 * @param {object} graph Connectivity graph
 * @param {string} componentId
 * @returns {Array<{ componentId: string, componentName: string, componentType: string, connectionType: "wire" | "component", netId: string }>}
 */
export function getConnectedComponents(graph, componentId) {
  if (!graph || !componentId || !graph.components?.has(componentId)) return [];
  const results = [];
  const seenIds = new Set([componentId]);

  // 1. Direct conductive connections through shared nets (wires & breadboard strips)
  for (const [, net] of graph.nets) {
    const hasTarget = net.terminals.some(t => t.componentId === componentId);
    if (!hasTarget) continue;

    for (const t of net.terminals) {
      if (!seenIds.has(t.componentId)) {
        seenIds.add(t.componentId);
        results.push({
          componentId: t.componentId,
          componentName: t.componentName,
          componentType: t.componentType,
          connectionType: "wire",
          netId: net.id
        });
      }
    }
  }

  // 2. Component bridges (resistor, led, etc.)
  for (const bridge of graph.componentBridges) {
    if (bridge.componentId === componentId) {
      // Find what connects to bridge's net1 and net2
      for (const netId of [bridge.net1, bridge.net2]) {
        if (!netId || !graph.nets.has(netId)) continue;
        for (const t of graph.nets.get(netId).terminals) {
          if (!seenIds.has(t.componentId)) {
            seenIds.add(t.componentId);
            results.push({
              componentId: t.componentId,
              componentName: t.componentName,
              componentType: t.componentType,
              connectionType: "component",
              netId
            });
          }
        }
      }
    } else {
      // If bridge shares a net with componentId
      const targetNets = new Set();
      for (const [, net] of graph.nets) {
        if (net.terminals.some(t => t.componentId === componentId)) {
          targetNets.add(net.id);
        }
      }
      if ((bridge.net1 && targetNets.has(bridge.net1)) || (bridge.net2 && targetNets.has(bridge.net2))) {
        if (!seenIds.has(bridge.componentId)) {
          seenIds.add(bridge.componentId);
          results.push({
            componentId: bridge.componentId,
            componentName: bridge.componentName,
            componentType: bridge.type,
            connectionType: "component",
            netId: bridge.net1 || bridge.net2
          });
        }
      }
    }
  }

  return results;
}

/**
 * Find all terminals on non-breadboard components that have no wire connections.
 * (Breadboard holes are sockets and typically remain unused).
 * @param {object} graph Connectivity graph
 * @returns {Array<{ componentId: string, componentName: string, componentType: string, terminalId: string, terminalName: string }>}
 */
export function getUnconnectedTerminals(graph) {
  if (!graph || !graph.components) return [];
  const unconnected = [];

  for (const [compId, comp] of graph.components) {
    // Breadboards have 400+ tie points; listing all empty holes is not meaningful
    if (comp.type === "breadboard") continue;

    const available = getAvailableTerminals(comp);
    for (const term of available) {
      const netId = getTerminalNetId(graph, compId, term.id);
      if (!netId || !graph.nets.has(netId)) {
        unconnected.push({
          componentId: compId,
          componentName: comp.name || comp.type,
          componentType: comp.type,
          terminalId: term.id,
          terminalName: term.name || term.id
        });
        continue;
      }

      const net = graph.nets.get(netId);
      // If the net has NO wires and only contains terminals from this same component
      const hasWires = net.wires && net.wires.length > 0;
      const otherComps = net.terminals.some(t => t.componentId !== compId);
      if (!hasWires && !otherComps) {
        unconnected.push({
          componentId: compId,
          componentName: comp.name || comp.type,
          componentType: comp.type,
          terminalId: term.id,
          terminalName: term.name || term.id
        });
      }
    }
  }

  return unconnected;
}

/**
 * Searches for a conductive or component-bridged path between two electrical nets.
 * Useful for verifying whether a current-limiting resistor sits between power/GPIO and an LED.
 * @param {object} graph
 * @param {string} startNetId
 * @param {string} endNetId
 * @param {object} [options={}]
 * @returns {{ found: boolean, path: Array<object>, intermediateComponents: Array<object> }}
 */
export function findPathThroughComponents(graph, startNetId, endNetId, options = {}) {
  if (!graph || !startNetId || !endNetId) {
    return { found: false, path: [], intermediateComponents: [] };
  }

  if (startNetId === endNetId) {
    return { found: true, path: [startNetId], intermediateComponents: [] };
  }

  // BFS search through component bridges
  const queue = [{ currentNet: startNetId, path: [startNetId], components: [] }];
  const visitedNets = new Set([startNetId]);

  while (queue.length > 0) {
    const { currentNet, path, components } = queue.shift();

    for (const bridge of graph.componentBridges) {
      if (options.excludeComponentId && bridge.componentId === options.excludeComponentId) {
        continue;
      }
      if (options.allowedComponentTypes && !options.allowedComponentTypes.includes(bridge.type)) {
        continue;
      }

      let nextNet = null;
      if (bridge.net1 === currentNet && bridge.net2) {
        nextNet = bridge.net2;
      } else if (bridge.net2 === currentNet && bridge.net1) {
        nextNet = bridge.net1;
      }

      if (nextNet && !visitedNets.has(nextNet)) {
        visitedNets.add(nextNet);
        const nextPath = [...path, nextNet];
        const nextComponents = [...components, bridge];

        if (nextNet === endNetId) {
          return {
            found: true,
            path: nextPath,
            intermediateComponents: nextComponents
          };
        }

        queue.push({
          currentNet: nextNet,
          path: nextPath,
          components: nextComponents
        });
      }
    }
  }

  return { found: false, path: [], intermediateComponents: [] };
}

