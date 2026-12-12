import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { interpretCommand } from "./nlp.js";
import { realAssembly, loadRealModels } from "./realModels.js";
import { fallbackEnabled, askFallback } from "./nlu/fallback.js";
import { createWiresGroup, createWireMesh, createPinMarkersLayer, createSnapIndicatorMesh, createDualSnapIndicatorMesh, createPinHoverIndicator, createPinSelectionIndicator, createPinLabelsLayer, disposeHierarchy } from "./circuit/wires.js";
import { validateConnection, pruneDanglingConnections, removeConnectionsForObject, defaultWireColor, getWireWorldCoordinates } from "./circuit/connections.js";
import { initializeElectricalProperties } from "./circuit/properties.js";
import { ARDUINO_UNO_PINS, BREADBOARD_TERMINALS, getAvailableTerminals, getAllComponentPins, findNearestPin, getTerminalWorldPosition, getPinDetails, getPinCapabilities, getPinFunctionDescription, getPinConnectionStatus, attachPinColliders, findNearestBreadboardPair, isBreadboardHolePairValidForLed, getSeatedLedTransform, findNearestBreadboardResistorSpan, getSeatedResistorTransform } from "./circuit/pins.js";
import { isPlacementOverlapping, findAvailableWorkbenchPlacement } from "./circuit/placement.js";
import { buildConnectivityGraph } from "./circuit/connectivity.js";
import { validateCircuit, VALIDATION_PROFILES } from "./circuit/validation.js";
import {
  createCircuitSimulation,
  stepSimulation,
  solveCircuit,
  setArduinoPin,
  setBlinkTiming,
  setResistorValue,
  pauseSimulation,
  resumeSimulation,
  resetSimulation,
  getSimulationSummary
} from "./circuit/simulation.js";
import { FreeFlyController } from "./camera/freeFlyControls.js";
import "./styles.css";
import "./responsive.css";

const MATERIAL_COLORS = {
  wood: "#8b5a2b",
  metal: "#9ca3af",
  steel: "#6b7280",
  aluminum: "#d1d5db",
  plastic: "#f3f4f6",
  glass: "#93c5fd",
  copper: "#b87333",
  pcb: "#176b4d",
  default: "#94a3b8"
};

const COLORS = ["#94a3b8","#ef4444","#f97316","#eab308","#22c55e","#06b6d4","#3b82f6","#8b5cf6","#ec4899","#111827","#ffffff"];

function getCategoryColor(category) {
  const map = {
    power: "#ef4444",
    ground: "#10b981",
    digital: "#0284c7",
    analog: "#d97706",
    gpio: "#0284c7",
    passive: "#7c3aed",
    anode: "#ef4444",
    cathode: "#10b981",
    breadboard: "#64748b"
  };
  return map[category] || "#0284c7";
}

function uid(prefix="obj") { return `${prefix}_${Math.random().toString(36).slice(2,8)}_${Date.now().toString(36)}`; }
function cmToM(v) { return Number(v || 0) / 100; }
function mmToM(v) { return Number(v || 0) / 1000; }
function downloadBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function downloadText(text, filename, type="text/plain") {
  downloadBlob(new Blob([text], {type}), filename);
}

function defaultColorFor(material="default") {
  return MATERIAL_COLORS[material.toLowerCase()] || MATERIAL_COLORS.default;
}

function deriveConnectionsFromScene(scene) {
  if (!Array.isArray(scene)) return [];
  const conns = [];
  for (const obj of scene) {
    if (obj.type === "wire" && obj.from?.objectId && obj.from?.terminal && obj.to?.objectId && obj.to?.terminal) {
      conns.push({
        id: obj.id,
        from: { objectId: obj.from.objectId, terminal: obj.from.terminal },
        to: { objectId: obj.to.objectId, terminal: obj.to.terminal },
        color: obj.color
      });
    }
  }
  return conns;
}

function makeObject(type, props={}) {
  const presets = {
    cube: {name:"Cube", size:[1,1,1], material:"default"},
    table: {name:"Table", size:[1.2,.6,.75], material:"wood"},
    chair: {name:"Chair", size:[.6,.6,.9], material:"wood"},
    desk: {name:"Desk", size:[1.2,.6,.75], material:"wood"},
    wall: {name:"Wall", size:[3,.12,2.5], material:"default"},
    cylinder: {name:"Cylinder", size:[.5,.5,1], material:"metal"},
    sphere: {name:"Sphere", size:[.7,.7,.7], material:"plastic"},
    lamp: {name:"Lamp", size:[.35,.35,.7], material:"metal"},
    pcb: {name:"PCB", size:[.1,.06,.0016], material:"pcb"},
    resistor: {name:"Resistor", size:[.01,.004,.004], material:"metal"},
    led: {name:"LED", size:[.005,.005,.018], material:"plastic"},
    mcu: {name:"MCU", size:[.012,.012,.004], material:"plastic"},
    arduino: {name:"Arduino UNO R3", size:[.0686,.0534,.014], material:"pcb"},
    breadboard: {name:"Half-Size Breadboard", size:[.082,.054,.009], material:"plastic"},
    button: {name:"Push Button", size:[.008,.008,.006], material:"plastic"},
    wire: {name:"Jumper Wire", size:[.05,.002,.002], material:"copper"},
    laptop: {name:"Laptop", size:[.32,.22,.025], material:"aluminum"},
    sofa: {name:"Sofa", size:[1.9,.9,.8], material:"fabric"}
  };
  const p = presets[type] || presets.cube;
  const base = {
    id: props.id || uid(type),
    type,
    name: props.name || p.name,
    position: props.position ? [...props.position] : [0,0,0],
    rotation: props.rotation ? [...props.rotation] : [0,0,0],
    size: props.size ? [...props.size] : p.size,
    material: props.material || p.material,
    color: props.color || (type === "wire" ? "#3b82f6" : defaultColorFor(props.material || p.material)),
    relations: props.relations || [],
    value: props.value,
    seated: props.seated || null,
    seatedBreadboardId: props.seatedBreadboardId || (props.seated?.breadboardId ?? null),
    seatedHoles: props.seatedHoles || (props.seated ? { anode: props.seated.anodeHole, cathode: props.seated.cathodeHole } : null),
    resistance: props.resistance
  };
  if (type === "wire") {
    base.from = props.from ? { ...props.from } : { objectId: null, terminal: null, position: [-0.02, 0.01, 0.005] };
    base.to = props.to ? { ...props.to } : { objectId: null, terminal: null, position: [0.02, 0.01, 0.005] };
  }
  return initializeElectricalProperties(base, props.value);
}

function validateProject(data) {
  const allowedTypes=["cube","table","chair","desk","wall","cylinder","sphere","lamp","pcb","resistor","led","mcu","laptop","arduino","wire","breadboard","button"];
  const allowedMaterials=Object.keys(MATERIAL_COLORS);
  if(!data||data.format!=="CADVoice"||data.version!==1||!Array.isArray(data.scene)||data.scene.length>1000){
    throw new Error("Project format or version is unsupported.");
  }
  const identifiers=new Set();
  for(const object of data.scene){
    if(!object||typeof object.id!=="string"||!object.id||identifiers.has(object.id)||
      typeof object.name!=="string"||!object.name.trim()||object.name.length>120||
      !allowedTypes.includes(object.type)||!allowedMaterials.includes(object.material)||
      !/^#[0-9a-f]{6}$/i.test(object.color)||
      !Array.isArray(object.size)||object.size.length!==3||!object.size.every(value=>Number.isFinite(value)&&value>0&&value<=100)||
      !Array.isArray(object.position)||object.position.length!==3||!object.position.every(value=>Number.isFinite(value)&&Math.abs(value)<=10000)||
      !Array.isArray(object.rotation)||object.rotation.length!==3||!object.rotation.every(Number.isFinite)||
      (object.screenAngle!==undefined&&(!Number.isFinite(object.screenAngle)||object.screenAngle<70||object.screenAngle>170))||
      (object.relations!==undefined&&!Array.isArray(object.relations))
    )throw new Error("Project contains an invalid object.");
    identifiers.add(object.id);
  }
  const rawConnections = Array.isArray(data.connections) ? data.connections : [];
  const validConnections = rawConnections.filter(c =>
    c && typeof c.id === "string" &&
    c.from && typeof c.from.objectId === "string" && identifiers.has(c.from.objectId) && typeof c.from.terminal === "string" &&
    c.to && typeof c.to.objectId === "string" && identifiers.has(c.to.objectId) && typeof c.to.terminal === "string"
  );

  const sceneObjects = data.scene.map(object => ({
    ...object,
    name: object.name.trim(),
    relations: (object.relations || []).slice(0, 100)
  }));

  // Auto-synthesize wire objects from legacy connections if not present in scene
  const sceneWireIds = new Set(sceneObjects.filter(o => o.type === "wire").map(o => o.id));
  for (const conn of validConnections) {
    if (!sceneWireIds.has(conn.id)) {
      sceneObjects.push({
        id: conn.id,
        type: "wire",
        name: `Wire (${conn.from.terminal} → ${conn.to.terminal})`,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        size: [0.05, 0.002, 0.002],
        material: "copper",
        color: conn.color || defaultWireColor(conn.from.terminal, conn.to.terminal),
        from: { objectId: conn.from.objectId, terminal: conn.from.terminal, position: null },
        to: { objectId: conn.to.objectId, terminal: conn.to.terminal, position: null },
        relations: []
      });
      identifiers.add(conn.id);
    }
  }

  return {
    mode: data.mode === "ECAD" ? "ECAD" : "CAD",
    scene: sceneObjects,
    connections: validConnections
  };
}

function buildGeometry(obj) {
  const [x,y,z] = obj.size;
  if (obj.type === "cylinder" || obj.type === "lamp") return new THREE.CylinderGeometry(x/2, x/2, z, 32).rotateX(Math.PI/2);
  if (obj.type === "sphere") return new THREE.SphereGeometry(x/2, 32, 20);
  if (obj.type === "resistor") return new THREE.BoxGeometry(x,y,z);
  if (obj.type === "led") return new THREE.CylinderGeometry(x/2,x/2,z,24).rotateX(Math.PI/2);
  return new THREE.BoxGeometry(x,y,z);
}

function matFor(obj, color=obj.color) {
  return new THREE.MeshStandardMaterial({
    color,
    metalness: ["metal","steel","aluminum","copper"].includes(obj.material) ? .65 : 0,
    roughness: .42
  });
}
function part(geometry, material, position=[0,0,0], rotation=[0,0,0]) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...position); m.rotation.set(...rotation);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function getResistorBands(ohms) {
  const EIA_COLORS = [
    "#111827", // 0 Black
    "#78350f", // 1 Brown
    "#dc2626", // 2 Red
    "#ea580c", // 3 Orange
    "#eab308", // 4 Yellow
    "#16a34a", // 5 Green
    "#2563eb", // 6 Blue
    "#7c3aed", // 7 Violet
    "#6b7280", // 8 Gray
    "#f8fafc"  // 9 White
  ];
  const gold = "#d4af37"; // 5% tolerance
  const val = Number(ohms) || 220;
  if (val <= 0) return [EIA_COLORS[2], EIA_COLORS[2], EIA_COLORS[1], gold];
  const str = val.toExponential();
  const [mantissa, expStr] = str.split("e");
  const digits = mantissa.replace(".", "").slice(0, 2).padEnd(2, "0");
  const d1 = parseInt(digits[0], 10) || 0;
  const d2 = parseInt(digits[1], 10) || 0;
  const exp = parseInt(expStr, 10) || 0;
  const mult = Math.max(0, exp - 1);
  return [
    EIA_COLORS[d1] || EIA_COLORS[2],
    EIA_COLORS[d2] || EIA_COLORS[2],
    EIA_COLORS[mult] || EIA_COLORS[1],
    gold
  ];
}

function createMesh(obj, scene = [], isSelected = false) {
  if (obj.type === "wire") {
    const wireMesh = createWireMesh(obj, scene, { isSelected });
    return wireMesh || new THREE.Group();
  }

  const root = new THREE.Group();
  root.position.set(...obj.position);
  root.rotation.set(...obj.rotation.map(Number));
  root.userData.objectId = obj.id;
  const [w,d,h] = obj.size;
  const mat = matFor(obj);
  const real = realAssembly(obj);
  if (real) {
    if (obj.type === "led") {
      const ledColor = obj.color || "#ef4444";
      real.traverse((node) => {
        if (node.isMesh) {
          if (node.name === "lens" || node.parent?.name === "lens" || (!node.name.startsWith("pin_") && node.material)) {
            node.userData.isLedLens = true;
            node.userData.componentId = obj.id;
            if (node.material) {
              node.material = node.material.clone();
              node.material.color = new THREE.Color(ledColor);
              node.material.emissive = new THREE.Color(ledColor);
              node.material.emissiveIntensity = 0.0;
            }
          } else if (node.name.startsWith("pin_") && node.material) {
            node.material = node.material.clone();
            node.material.color = new THREE.Color("#cbd5e1");
            node.material.metalness = 0.85;
            node.material.roughness = 0.25;
          }
        }
      });
    }
    root.add(real);
    attachPinColliders(root, obj);
    return root;
  }

  // Parametric visual assemblies so furniture/components don't look like cubes.
  if (obj.type === "table" || obj.type === "desk") {
    const topH = Math.max(.055, h*.08);
    const leg = Math.max(.045, Math.min(w,d)*.07);
    root.add(part(new THREE.BoxGeometry(w,d,topH), mat, [0,0,h/2-topH/2]));
    const lx=w/2-leg/2, lz=h/2-topH;
    for (const x of [-lx,lx]) for (const z of [-d/2+leg/2,d/2-leg/2])
      root.add(part(new THREE.BoxGeometry(leg,leg,h-topH), mat, [x,z*0+0,z], [0,0,0]));
    root.children.slice(1).forEach((m,i)=>{
      const x = i%2===0 ? -lx : lx;
      const y = i<2 ? -d/2+leg/2 : d/2-leg/2;
      m.position.set(x,y,-topH/2);
    });
  } else if (obj.type === "chair") {
    const wood = mat;
    const seatH = h*.52, seatT = Math.max(.05,h*.07), leg=.055, floor=-h/2;
    root.add(part(new THREE.BoxGeometry(w,d,seatT), wood, [0,0,seatH-h/2]));
    const lx=w/2-leg/2, ly=d/2-leg/2;
    for (const x of [-lx,lx]) for (const y of [-ly,ly])
      root.add(part(new THREE.BoxGeometry(leg,leg,seatH), wood, [x,y,floor+seatH/2]));
    root.add(part(new THREE.BoxGeometry(leg,leg,h-seatH), wood, [-lx,ly,(h+seatH)/2-h/2]));
    root.add(part(new THREE.BoxGeometry(leg,leg,h-seatH), wood, [lx,ly,(h+seatH)/2-h/2]));
    root.add(part(new THREE.BoxGeometry(w,leg*.9,h*.30), wood, [0,ly,h*.76-h/2]));
    root.add(part(new THREE.BoxGeometry(w*.82,leg*.75,h*.18), wood, [0,ly,h*.58-h/2]));
  } else if (obj.type === "lamp") {
    root.add(part(new THREE.CylinderGeometry(w*.34,w*.40,h*.08,32).rotateX(Math.PI/2), mat, [0,0,-h/2+h*.04]));
    root.add(part(new THREE.CylinderGeometry(w*.045,w*.045,h*.58,24).rotateX(Math.PI/2), mat, [0,0,-h*.16]));
    root.add(part(new THREE.ConeGeometry(w*.42,w*.32,32,1,true).rotateX(Math.PI/2), matFor(obj, obj.color), [0,0,h*.25]));
    root.add(part(new THREE.SphereGeometry(w*.12,24,16), new THREE.MeshStandardMaterial({color:"#fff7c2", emissive:"#fff0a0", emissiveIntensity:1.5}), [0,0,h*.10]));
  } else if (obj.type === "wall") {
    root.add(part(new THREE.BoxGeometry(w,d,h), mat));
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w,d,h)), new THREE.LineBasicMaterial({color:"#475569"}));
    root.add(edge);
  } else if (obj.type === "laptop") {
    const baseH = Math.max(.012, h);
    const deckH = Math.max(.003, baseH*.22);
    const silver = matFor(obj, obj.color);
    const dark = matFor(obj, "#20242a");
    const screenMat = new THREE.MeshStandardMaterial({
      color: "#111827", metalness: .05, roughness: .18,
      emissive: "#0b1220", emissiveIntensity: .15
    });
    const keyboardMat = matFor(obj, "#2b3037");
    root.add(part(new THREE.BoxGeometry(w,d,baseH), silver, [0,0,-h/2+baseH/2]));
    root.add(part(new THREE.BoxGeometry(w*.92,d*.72,deckH), keyboardMat, [0,-d*.035,-h/2+baseH+deckH/2]));
    root.add(part(new THREE.BoxGeometry(w*.24,d*.30,.002), dark, [0,-d*.11,-h/2+baseH+deckH+.0015]));
    for(let r=0;r<5;r++) for(let c=0;c<11;c++){
      const kw=w*.055, kd=d*.045;
      root.add(part(new THREE.BoxGeometry(kw,kd,.0015), matFor(obj,"#606771"),
        [(-w*.30)+c*w*.06, d*.08-r*d*.055, -h/2+baseH+deckH+.0025]));
    }
    const screenW=w*.96, screenH=w*.62, bezel=.008;
    const screenDepth=.012;
    const screenGroup=new THREE.Group();
    screenGroup.position.set(0,d*.43,-h/2+baseH);
    const openAngle = obj.screenAngle ?? 110;
    screenGroup.rotation.x = THREE.MathUtils.degToRad(openAngle-180);
    screenGroup.add(part(new THREE.BoxGeometry(screenW,screenDepth,screenH), dark, [0,0,screenH/2]));
    screenGroup.add(part(new THREE.BoxGeometry(screenW-bezel*2,.003,screenH-bezel*2), screenMat, [0,-screenDepth/2-.002,screenH/2]));
    screenGroup.add(part(new THREE.BoxGeometry(screenW,.004,bezel), matFor(obj,"#343a40"), [0,-screenDepth/2-.004,bezel/2]));
    root.add(screenGroup);
    root.add(part(new THREE.CylinderGeometry(.006,.006,d*.10,20), silver, [-w*.22,d*.40,-h/2+baseH], [0,0,Math.PI/2]));
    root.add(part(new THREE.CylinderGeometry(.006,.006,d*.10,20), silver, [w*.22,d*.40,-h/2+baseH], [0,0,Math.PI/2]));
  } else if (obj.type === "arduino") {
    const boardThickness=.0016, boardZ=-h/2+boardThickness/2;
    const boardTop=-h/2+boardThickness;
    const boardShape=new THREE.Shape();
    const radius=.004;
    boardShape.moveTo(-w/2+radius,-d/2);
    boardShape.lineTo(w/2-radius,-d/2); boardShape.quadraticCurveTo(w/2,-d/2,w/2,-d/2+radius);
    boardShape.lineTo(w/2,d/2-radius); boardShape.quadraticCurveTo(w/2,d/2,w/2-radius,d/2);
    boardShape.lineTo(-w/2+radius,d/2); boardShape.quadraticCurveTo(-w/2,d/2,-w/2,d/2-radius);
    boardShape.lineTo(-w/2,-d/2+radius); boardShape.quadraticCurveTo(-w/2,-d/2,-w/2+radius,-d/2);
    const boardGeometry=new THREE.ExtrudeGeometry(boardShape,{depth:boardThickness,bevelEnabled:false});
    const board=part(boardGeometry,mat,[0,0,boardZ-boardThickness/2]);
    root.add(board);
    const component=(geometry,material,x,y,z)=>root.add(part(geometry,material,[x,y,boardTop+(h/2-z)]));
    const green=matFor(obj,"#087443"), dark=matFor(obj,"#20252b");
    const gold=matFor(obj,"#d4af37"), steel=matFor(obj,"#b8c2cc");
    const pinMat=matFor(obj,"#c7a64b");
    const copper=matFor(obj,"#dcae36");
    for (const [x,y] of [[-w*.39,-d*.39],[w*.39,-d*.39],[-w*.39,d*.39],[w*.39,d*.39]]) {
      component(new THREE.CylinderGeometry(.0025,.0025,.0004,24).rotateX(Math.PI/2),gold,x,y,h/2-.0001);
      component(new THREE.CylinderGeometry(.0011,.0011,.0005,20).rotateX(Math.PI/2),dark,x,y,h/2+.0002);
    }
    component(new THREE.BoxGeometry(.018,.014,.011),steel,-w*.36,-d*.07,h/2-.0055);
    component(new THREE.BoxGeometry(.013,.013,.012),dark,-w*.34,-d*.34,h/2-.006);
    component(new THREE.CylinderGeometry(.004,.004,.009,24),dark,-w*.26,-d*.34,h/2-.0045);
    component(new THREE.BoxGeometry(.027,.010,.004),dark,w*.03,-d*.14,h/2-.002);
    component(new THREE.BoxGeometry(.009,.005,.003),green,-w*.20,-d*.12,h/2-.0015);
    component(new THREE.BoxGeometry(.007,.005,.003),dark,w*.30,-d*.20,h/2-.0015);
    component(new THREE.BoxGeometry(.007,.005,.003),dark,w*.30,d*.21,h/2-.0015);
    component(new THREE.BoxGeometry(.006,.004,.003),dark,w*.24,-d*.35,h/2-.0015);
    for(const x of [-w*.30,-w*.12,w*.17,w*.38]){
      for(const y of [-d*.47,d*.47]){
        component(new THREE.BoxGeometry(.004,.002,.006),dark,x,y,h/2-.003);
        component(new THREE.BoxGeometry(.001,.001,.006),pinMat,x,y,h/2-.006);
      }
    }
    for(let i=0;i<6;i++) for(const y of [-d*.37,d*.37]){
      const x=-w*.20+i*w*.075;
      component(new THREE.CylinderGeometry(.001,.001,.0025,12).rotateX(Math.PI/2),copper,x,y,h/2-.0001);
      component(new THREE.BoxGeometry(.001,.001,.006),pinMat,x,y,h/2-.004);
    }
    for(let i=0;i<4;i++){
      const x=-w*.16+i*w*.11;
      component(new THREE.BoxGeometry(.002,.003,.003),steel,x,d*.20,h/2-.0015);
    }
    component(new THREE.BoxGeometry(.004,.005,.003),dark,-w*.05,d*.20,h/2-.0015);
    component(new THREE.SphereGeometry(.0015,12,8),new THREE.MeshStandardMaterial({color:"#ef4444",emissive:"#ef4444",emissiveIntensity:.7}),w*.32,d*.02,h/2-.001);
  } else if (obj.type === "pcb") {
    root.add(part(new THREE.BoxGeometry(w,d,h), mat));
    const sil = new THREE.MeshStandardMaterial({color:"#e5e7eb",metalness:.1,roughness:.3});
    for (const x of [-w*.38,w*.38]) for (const y of [-d*.38,d*.38])
      root.add(part(new THREE.CylinderGeometry(.0015,.0015,.002,16).rotateX(Math.PI/2), sil, [x,y,h/2+.001]));
  } else if (obj.type === "mcu") {
    root.add(part(new THREE.BoxGeometry(w,d,h), matFor(obj,"#20252b")));
    const pinMat=matFor(obj,"#d4af37");
    for(let i=-2;i<=2;i++){ root.add(part(new THREE.BoxGeometry(.001,w*.08,h*.5),pinMat,[i*w*.18,-d/2-.001,0])); root.add(part(new THREE.BoxGeometry(.001,w*.08,h*.5),pinMat,[i*w*.18,d/2+.001,0])); }
  } else if (obj.type === "breadboard") {
    const plasticMat = new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      roughness: 0.45,
      metalness: 0.05
    });

    let topMaterial = plasticMat;
    if (typeof document !== "undefined" && typeof document.createElement === "function") {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 1024;
        canvas.height = 675;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const W = 1024, H = 675;
          const toPx = (lx, ly) => ({
            px: Math.round(((lx + 0.041) / 0.082) * W),
            py: Math.round(((0.027 - ly) / 0.054) * H)
          });

          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(0, 0, W, H);

          // Subtle outer perimeter
          ctx.strokeStyle = "#e2e8f0";
          ctx.lineWidth = 4;
          ctx.strokeRect(4, 4, W - 8, H - 8);

          // Central DIP trench background
          const trenchTop = toPx(0, 0.0022).py;
          const trenchBot = toPx(0, -0.0022).py;
          ctx.fillStyle = "#e2e8f0";
          ctx.fillRect(40, trenchTop, W - 80, trenchBot - trenchTop);
          ctx.strokeStyle = "#cbd5e1";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(40, trenchTop, W - 80, trenchBot - trenchTop);

          // Power rail stripes
          const topMinusY = toPx(0, 0.02159).py;
          const topPlusY = toPx(0, 0.01905).py;
          const botPlusY = toPx(0, -0.01905).py;
          const botMinusY = toPx(0, -0.02159).py;

          ctx.lineWidth = 3;
          // Blue ground lines (outer rails)
          ctx.strokeStyle = "#2563eb";
          ctx.beginPath();
          ctx.moveTo(48, topMinusY - 14); ctx.lineTo(W - 48, topMinusY - 14);
          ctx.moveTo(48, botMinusY + 14); ctx.lineTo(W - 48, botMinusY + 14);
          ctx.stroke();

          // Red power lines (inner rails)
          ctx.strokeStyle = "#dc2626";
          ctx.beginPath();
          ctx.moveTo(48, topPlusY + 14); ctx.lineTo(W - 48, topPlusY + 14);
          ctx.moveTo(48, botPlusY - 14); ctx.lineTo(W - 48, botPlusY - 14);
          ctx.stroke();

          // Polarity markings
          ctx.font = "bold 20px 'Segoe UI', monospace, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          ctx.fillStyle = "#2563eb";
          ctx.fillText("-", 30, topMinusY);
          ctx.fillText("-", W - 30, topMinusY);
          ctx.fillText("-", 30, botMinusY);
          ctx.fillText("-", W - 30, botMinusY);

          ctx.fillStyle = "#dc2626";
          ctx.fillText("+", 30, topPlusY);
          ctx.fillText("+", W - 30, topPlusY);
          ctx.fillText("+", 30, botPlusY);
          ctx.fillText("+", W - 30, botPlusY);

          // Row numbers (1, 5, 10, 15, 20, 25, 30)
          ctx.fillStyle = "#475569";
          ctx.font = "bold 13px 'Segoe UI', sans-serif";
          for (let r = 1; r <= 30; r++) {
            if (r === 1 || r % 5 === 0) {
              const xPos = toPx((r - 1 - 14.5) * 0.00254, 0).px;
              ctx.fillText(String(r), xPos, topPlusY + 28);
              ctx.fillText(String(r), xPos, botPlusY - 28);
            }
          }

          // Column letters
          ctx.fillStyle = "#64748b";
          ctx.font = "bold 13px 'Segoe UI', monospace, sans-serif";
          const colLetters = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
          const yMap = {
            a: 0.01397, b: 0.01143, c: 0.00889, d: 0.00635, e: 0.00381,
            f: -0.00381, g: -0.00635, h: -0.00889, i: -0.01143, j: -0.01397
          };
          for (const col of colLetters) {
            const yPos = toPx(0, yMap[col]).py;
            ctx.fillText(col.toUpperCase(), 30, yPos);
            ctx.fillText(col.toUpperCase(), W - 30, yPos);
          }

          // Socket openings
          for (const t of Object.values(BREADBOARD_TERMINALS)) {
            const pt = toPx(t.localPosition[0], t.localPosition[1]);
            ctx.fillStyle = "#cbd5e1";
            ctx.fillRect(pt.px - 6, pt.py - 6, 12, 12);
            ctx.fillStyle = "#1e293b";
            ctx.fillRect(pt.px - 4, pt.py - 4, 8, 8);
            ctx.fillStyle = "#94a3b8";
            ctx.fillRect(pt.px - 1, pt.py - 2, 2, 4);
          }

          const texture = new THREE.CanvasTexture(canvas);
          texture.minFilter = THREE.LinearFilter;
          topMaterial = new THREE.MeshStandardMaterial({
            map: texture,
            roughness: 0.45,
            metalness: 0.05
          });
        }
      } catch (_) {}
    }

    const materials = [
      plasticMat, plasticMat,
      plasticMat, plasticMat,
      topMaterial, plasticMat
    ];
    root.add(new THREE.Mesh(new THREE.BoxGeometry(w, d, h), materials));

    // Recessed 3D central DIP trench
    const trenchMat = new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.5 });
    root.add(part(new THREE.BoxGeometry(w * 0.92, 0.0042, 0.0018), trenchMat, [0, 0, h / 2 - 0.0009]));

    // Power rail isolation grooves
    const grooveMat = new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.5 });
    root.add(part(new THREE.BoxGeometry(w * 0.94, 0.0008, 0.0006), grooveMat, [0, 0.0165, h / 2 - 0.0003]));
    root.add(part(new THREE.BoxGeometry(w * 0.94, 0.0008, 0.0006), grooveMat, [0, -0.0165, h / 2 - 0.0003]));
  } else if (obj.type === "resistor") {
    if (obj.seated) {
      // Physically seated through-hole axial resistor:
      // - w is row span (e.g. 12.7mm for 5 rows)
      // - ceramic body elevated above breadboard face
      // - leads bent 90° downward penetrating breadboard holes at x = -w/2 and x = +w/2
      const bodyLen = Math.min(0.0065, Math.max(0.0035, w * 0.52));
      const bodyRadius = 0.00125;
      const bodyElevZ = 0.0010;
      const ceramicMat = new THREE.MeshStandardMaterial({
        color: "#d2b48c",
        roughness: 0.5,
        metalness: 0.05
      });
      const silverMat = new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        metalness: 0.85,
        roughness: 0.25
      });

      // 1. Ceramic cylindrical body (horizontal along X)
      root.add(part(
        new THREE.CylinderGeometry(bodyRadius, bodyRadius, bodyLen, 24).rotateZ(Math.PI / 2),
        ceramicMat,
        [0, 0, bodyElevZ]
      ));

      // 2. 4 EIA color code bands
      const bands = getResistorBands(obj.resistance || 220);
      const bandPositions = [-bodyLen * 0.33, -bodyLen * 0.11, bodyLen * 0.11, bodyLen * 0.33];
      bands.forEach((color, idx) => {
        const bandMat = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.4,
          metalness: color === "#d4af37" ? 0.8 : 0.1
        });
        root.add(part(
          new THREE.CylinderGeometry(bodyRadius * 1.03, bodyRadius * 1.03, 0.0006, 24).rotateZ(Math.PI / 2),
          bandMat,
          [bandPositions[idx], 0, bodyElevZ]
        ));
      });

      // 3. Silver leads bent 90° downward into breadboard holes
      const leadRadius = 0.00032;
      const holeX1 = -w / 2;
      const holeX2 = w / 2;
      const horizLen = Math.max(0.0004, (w - bodyLen) / 2);
      const vertLen = bodyElevZ - (-h / 2);
      const vertMidZ = (bodyElevZ + (-h / 2)) / 2;

      // Left lead
      const leftHorizMidX = -bodyLen / 2 - horizLen / 2;
      root.add(part(
        new THREE.CylinderGeometry(leadRadius, leadRadius, horizLen, 12).rotateZ(Math.PI / 2),
        silverMat,
        [leftHorizMidX, 0, bodyElevZ]
      ));
      root.add(part(
        new THREE.SphereGeometry(leadRadius * 1.08, 12, 12),
        silverMat,
        [holeX1, 0, bodyElevZ]
      ));
      root.add(part(
        new THREE.CylinderGeometry(leadRadius, leadRadius, vertLen, 12).rotateX(Math.PI / 2),
        silverMat,
        [holeX1, 0, vertMidZ]
      ));

      // Right lead
      const rightHorizMidX = bodyLen / 2 + horizLen / 2;
      root.add(part(
        new THREE.CylinderGeometry(leadRadius, leadRadius, horizLen, 12).rotateZ(Math.PI / 2),
        silverMat,
        [rightHorizMidX, 0, bodyElevZ]
      ));
      root.add(part(
        new THREE.SphereGeometry(leadRadius * 1.08, 12, 12),
        silverMat,
        [holeX2, 0, bodyElevZ]
      ));
      root.add(part(
        new THREE.CylinderGeometry(leadRadius, leadRadius, vertLen, 12).rotateX(Math.PI / 2),
        silverMat,
        [holeX2, 0, vertMidZ]
      ));
    } else {
      root.add(part(new THREE.CylinderGeometry(w*.18, w*.18, w*.72, 20), matFor(obj,"#d6b98c"), [0,0,0], [0,Math.PI/2,0]));
      root.add(part(new THREE.CylinderGeometry(w*.035,w*.035,w*.28,12), matFor(obj,"#c0a080"), [-w*.5,0,0],[0,Math.PI/2,0]));
      root.add(part(new THREE.CylinderGeometry(w*.035,w*.035,w*.28,12), matFor(obj,"#c0a080"), [w*.5,0,0],[0,Math.PI/2,0]));
    }
  } else if (obj.type === "led") {
    const leadLen = h * 0.5;
    const leadRadius = 0.00035;
    const silverMat = new THREE.MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.85, roughness: 0.25 });
    const lensColor = obj.color || "#ef4444";
    const lensMat = new THREE.MeshStandardMaterial({
      color: lensColor,
      transparent: true,
      opacity: 0.85,
      roughness: 0.2,
      emissive: new THREE.Color(lensColor),
      emissiveIntensity: 0.0
    });
    const anodeX = -0.00127;
    const cathodeX = 0.00127;
    const leadCenterZ = -h/2 + leadLen/2;
    // Anode lead (longer lead, touches bottom at -h/2)
    root.add(part(new THREE.CylinderGeometry(leadRadius, leadRadius, leadLen, 12).rotateX(Math.PI/2), silverMat, [anodeX, 0, leadCenterZ]));
    // Cathode lead (slightly shorter lead from bottom)
    const cathLen = leadLen * 0.9;
    const cathCenterZ = -h/2 + (leadLen - cathLen) + cathLen/2;
    root.add(part(new THREE.CylinderGeometry(leadRadius, leadRadius, cathLen, 12).rotateX(Math.PI/2), silverMat, [cathodeX, 0, cathCenterZ]));

    // LED plastic lens body (flange ring + cylindrical body + top dome)
    const bodyBottomZ = -h/2 + leadLen;
    const bodyHeight = h - leadLen;
    const domeRadius = w / 2;
    const cylinderHeight = Math.max(0.001, bodyHeight - domeRadius);
    const cylinderCenterZ = bodyBottomZ + cylinderHeight / 2;
    const domeCenterZ = bodyBottomZ + cylinderHeight;

    // Rim / flange at base of lens
    const flangeMesh = part(new THREE.CylinderGeometry(w * 0.58, w * 0.58, 0.001, 24).rotateX(Math.PI/2), lensMat, [0, 0, bodyBottomZ + 0.0005]);
    flangeMesh.userData.isLedLens = true;
    flangeMesh.userData.componentId = obj.id;
    root.add(flangeMesh);

    // Cylindrical lens body
    const bodyMesh = part(new THREE.CylinderGeometry(w/2, w/2, cylinderHeight, 24).rotateX(Math.PI/2), lensMat, [0, 0, cylinderCenterZ]);
    bodyMesh.userData.isLedLens = true;
    bodyMesh.userData.componentId = obj.id;
    root.add(bodyMesh);

    // Top dome
    const domeMesh = part(new THREE.SphereGeometry(domeRadius, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI/2), lensMat, [0, 0, domeCenterZ]);
    domeMesh.userData.isLedLens = true;
    domeMesh.userData.componentId = obj.id;
    root.add(domeMesh);
  } else {
    root.add(part(buildGeometry(obj), mat));
  }
  attachPinColliders(root, obj);
  return root;
}

/**
 * Synchronizes calculated simulation electrical states with 3D LED visual materials.
 * Updates emissive intensity smoothly when electrical state or brightness changes.
 * Avoids redundant material updates every animation frame.
 *
 * @param {object} simState The active simulation state
 * @param {THREE.Group} group The 3D scene objects group
 * @param {Array<object>} scene Current scene objects descriptor array
 */
function updateLedVisuals(simState, group, scene) {
  if (!simState || !group || !Array.isArray(scene)) return;

  const leds = scene.filter(o => o.type === "led");
  if (leds.length === 0) return;

  for (const led of leds) {
    const ledState = simState.ledStates?.[led.id];
    const ledGroup = group.children.find(child => child.userData?.objectId === led.id);
    if (!ledGroup) continue;

    // Conditions that turn the LED OFF:
    // - DISCONNECTED
    // - REVERSED
    // - SHORTED
    // - OVERCURRENT
    // - Tripped breaker (powerGndShort / hasShortCircuit)
    // - State OFF or !isLit
    const isElectricallyOn = Boolean(
      ledState &&
      ledState.isLit &&
      !ledState.isOvercurrent &&
      !ledState.hasMissingResistor &&
      ledState.status !== "OVERCURRENT" &&
      ledState.status !== "DISCONNECTED" &&
      ledState.status !== "REVERSED" &&
      ledState.status !== "SHORTED" &&
      !simState.hasShortCircuit &&
      !simState.powerGndShort
    );

    // Target emissive intensity (scaled by simulated brightness; nominal 1.0 -> 1.8)
    const targetIntensity = isElectricallyOn
      ? Math.max(0.6, Math.min(2.2, 0.6 + (ledState.brightness || 1.0) * 1.4))
      : 0.0;

    const ledColor = led.color || "#ef4444";

    ledGroup.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      const isLens = Boolean(node.userData?.isLedLens || node.name === "lens" || node.parent?.name === "lens");
      if (!isLens) return;

      const prevIntensity = node.userData.currentEmissiveIntensity;
      if (prevIntensity === undefined || Math.abs(prevIntensity - targetIntensity) > 0.01) {
        node.userData.currentEmissiveIntensity = targetIntensity;
        node.material.emissiveIntensity = targetIntensity;

        if (targetIntensity > 0) {
          if (!node.material.emissive || !node.material.emissive.isColor) {
            node.material.emissive = new THREE.Color(ledColor);
          } else {
            node.material.emissive.set(ledColor);
          }
        }
      }
    });
  }
}

function parseNumber(text, unit="cm") {
  const m = String(text).match(/(-?\d+(?:\.\d+)?)\s*(mm|cm|m)?/i);
  if (!m) return null;
  const n = Number(m[1]), u = (m[2] || unit).toLowerCase();
  return u === "mm" ? mmToM(n) : u === "m" ? n : cmToM(n);
}

function parseDimensions(text, type) {
  const lower = text.toLowerCase();
  let size = type === "chair" ? [.6,.6,.9] :
    type === "table" || type === "desk" ? [1.2,.6,.75] :
    type === "laptop" ? [.32,.22,.025] : [1,1,1];
  const unit = lower.includes("mm") ? "mm" : lower.includes(" m ") || lower.endsWith("m") ? "m" : "cm";
  const vals = [...lower.matchAll(/(\d+(?:\.\d+)?)\s*(mm|cm|m)?/g)].map(m => {
    const u = (m[2] || unit).toLowerCase(), n=Number(m[1]);
    return u==="mm"?mmToM(n):u==="m"?n:cmToM(n);
  });
  const w = lower.match(/(?:width|wide)\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?/);
  const d = lower.match(/(?:depth|deep)\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?/);
  const h = lower.match(/(?:height|tall|high)\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?/);
  const l = lower.match(/(?:length|long)\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?/);
  const conv = m => {
    if (!m) return null;
    const n=Number(m[1]), u=(m[2]||unit).toLowerCase();
    return u==="mm"?mmToM(n):u==="m"?n:cmToM(n);
  };
  if (w || d || h || l) {
    size = [conv(w||l)||size[0], conv(d)||size[1], conv(h)||size[2]];
  } else if (vals.length >= 3 && /(\d).*(?:x|by|×).*?(\d).*(?:x|by|×).*?(\d)/i.test(lower)) {
    size = vals.slice(0,3);
  }
  return size;
}

function detectType(text) {
  const t=text.toLowerCase();
  const types=["laptop","table","chair","desk","wall","cube","cylinder","sphere","lamp","pcb","resistor","led","mcu","wire","breadboard"];
  return types.find(x => new RegExp(`\\b${x}s?\\b`).test(t)) || "cube";
}

function parseColor(text, material) {
  const t=text.toLowerCase();
  const names={red:"#ef4444",blue:"#3b82f6",green:"#22c55e",yellow:"#eab308",orange:"#f97316",purple:"#8b5cf6",pink:"#ec4899",black:"#111827",white:"#ffffff",gray:"#94a3b8",grey:"#94a3b8",brown:"#8b5a2b"};
  for (const [k,v] of Object.entries(names)) if (new RegExp(`\\b${k}\\b`).test(t)) return v;
  return defaultColorFor(material);
}

function spatialPlacement(newObj, scene, text) {
  const t=text.toLowerCase();
  const refs=scene.filter(o => o.id !== newObj.id);
  let ref = refs.find(o => t.includes(o.name.toLowerCase())) || refs.find(o => t.includes(o.type));
  if (!ref) return newObj;
  const isCircuit = ["arduino", "breadboard", "pcb", "resistor", "led", "mcu"].includes(ref.type) && ["arduino", "breadboard", "pcb", "resistor", "led", "mcu"].includes(newObj.type);
  const gap = isCircuit ? (/\b(above|on top|over|below|under)\b/.test(t) ? 0.005 : 0.025) : 0.12;
  const p=[...ref.position];
  if (/\b(left|to the left)\b/.test(t)) p[0] -= (ref.size[0]+newObj.size[0])/2+gap;
  else if (/\b(right|to the right)\b/.test(t)) p[0] += (ref.size[0]+newObj.size[0])/2+gap;
  else if (/\b(above|on top|over)\b/.test(t)) p[1] += (ref.size[1]+newObj.size[1])/2+gap;
  else if (/\b(below|under)\b/.test(t)) p[1] -= (ref.size[1]+newObj.size[1])/2+gap;
  else if (/\b(behind|back)\b/.test(t)) p[2] -= (ref.size[2]+newObj.size[2])/2+gap;
  else p[0] += (ref.size[0]+newObj.size[0])/2+gap;
  return {...newObj, position:p, relations:[{relation:"spatial",target:ref.id,text}]};
}

function sceneToOpenSCAD(scene) {
  const objects = scene.filter(o => o.type !== "wire");
  return `// CADVoice generated OpenSCAD\n// Units: millimeters\n\n${objects.map(o => {
    const [x,y,z]=o.size.map(v=>Math.round(v*1000*100)/100);
    const [px,py,pz]=o.position.map(v=>Math.round(v*1000*100)/100);
    const [rx,ry,rz]=o.rotation.map(v=>+(v*180/Math.PI).toFixed(2));
    const geometry=o.type==="cylinder"
      ? `translate([0,0,${-z/2}]) cylinder(h=${z}, r=${x/2}, $fn=48);`
      : o.type==="sphere" ? `sphere(r=${x/2}, $fn=48);` : `cube([${x},${y},${z}], center=true);`;
    return `translate([${px},${py},${pz}]) rotate([${rx},${ry},${rz}]) color("${o.color}") ${geometry}`;
  }).join("\n")}`;
}
function sceneToCadQuery(scene) {
  const objects = scene.filter(o => o.type !== "wire");
  return `# CADVoice generated CadQuery\n# Units: millimeters\nimport cadquery as cq\n\nassembly = cq.Assembly()\n${objects.map(o => {
    const [x,y,z]=o.size.map(v=>Math.round(v*1000*100)/100);
    const [px,py,pz]=o.position.map(v=>Math.round(v*1000*100)/100);
    const [rx,ry,rz]=o.rotation.map(v=>+(v*180/Math.PI).toFixed(2));
    const name=o.id.replace(/[^a-zA-Z0-9_]/g,"_");
    return `shape_${name} = cq.Workplane("XY").box(${x}, ${y}, ${z}).rotate((0,0,0), (1,0,0), ${rx}).rotate((0,0,0), (0,1,0), ${ry}).rotate((0,0,0), (0,0,1), ${rz}).translate((${px}, ${py}, ${pz}))\nassembly.add(shape_${name}.val(), name="${name}", color=cq.Color("${o.color}"))`;
  }).join("\n")}\n\nassembly.save("design.step")`;
}
function sceneToOpenJSCAD(scene) {
  const objects = scene.filter(o => o.type !== "wire");
  return `// CADVoice generated OpenJSCAD\nconst { cuboid, cylinder, sphere } = require('@jscad/modeling').primitives;\nconst { translate, rotate } = require('@jscad/modeling').transforms;\n\nconst objects = [\n${objects.map(o=>{
    const [x,y,z]=o.size.map(v=>Math.round(v*1000*100)/100);
    const [px,py,pz]=o.position.map(v=>Math.round(v*1000*100)/100);
    const [rx,ry,rz]=o.rotation.map(v=>+(v*180/Math.PI).toFixed(2));
    const shape=o.type==="sphere"?`sphere({radius:${x/2},segments:32})`:o.type==="cylinder"?`cylinder({radius:${x/2},height:${z},segments:32})`:`cuboid({size:[${x},${y},${z}]})`;
    return `  translate([${px},${py},${pz}], rotate([${rx},${ry},${rz}], ${shape}))`;
  }).join(",\n")}\n];\nmodule.exports = { main: () => objects };`;
}

function App(){
  const [scene,setScene]=useState([]);
  const [connections,setConnections]=useState([]);
  const [selected,setSelected]=useState(null);
  const [tool,setTool]=useState("select"); // "select" | "move" | "rotate" | "wire"
  const [axisLock,setAxisLock]=useState(false); // false: free plane, true: constrained axis
  const [snapCandidate,setSnapCandidate]=useState(null);
  const [prompt,setPrompt]=useState("");
  const [status,setStatus]=useState("Ready — no account or database required.");
  const [tab,setTab]=useState("visual");
  const [modelsVersion,setModelsVersion]=useState(0);
  const [aiOn,setAiOn]=useState(false);
  const [scriptLang,setScriptLang]=useState("openscad");
  const [script,setScript]=useState("");
  const [exportOpen,setExportOpen]=useState(false);
  const [mode,setMode]=useState("CAD");
  const [cameraMode,setCameraMode]=useState("orbit");
  const [selectedPin,setSelectedPin]=useState(null);
  const selectedPinRef=useRef(null);
  selectedPinRef.current=selectedPin;
  const [hoveredPin,setHoveredPin]=useState(null);
  const hoveredPinRef=useRef(null);
  hoveredPinRef.current=hoveredPin;
  const [hoverPos,setHoverPos]=useState({x:0, y:0});
  const [showPinLabels,setShowPinLabels]=useState(false);
  const showPinLabelsRef=useRef(showPinLabels);
  showPinLabelsRef.current=showPinLabels;
  const [validationResult, setValidationResult] = useState(null);
  const [validationProfile, setValidationProfile] = useState("circuit");
  const [showValidationPanel, setShowValidationPanel] = useState(false);
  const [arduinoCode, setArduinoCode] = useState(null);
  const arduinoCodeRef = useRef(arduinoCode);
  arduinoCodeRef.current = arduinoCode;
  const [circuitState, setCircuitState] = useState(null);
  const circuitStateRef = useRef(circuitState);
  circuitStateRef.current = circuitState;
  const [codeCopied, setCodeCopied] = useState(false);
  const [showSimPanel, setShowSimPanel] = useState(true);
  const [simUiState, setSimUiState] = useState(null);

  const handlePlay = () => {
    if (simulationRef.current) {
      resumeSimulation(simulationRef.current);
      setSimUiState(s => s ? { ...s, isRunning: true } : s);
    }
  };

  const handlePause = () => {
    if (simulationRef.current) {
      pauseSimulation(simulationRef.current);
      setSimUiState(s => s ? { ...s, isRunning: false } : s);
    }
  };

  const handleReset = () => {
    if (simulationRef.current) {
      resetSimulation(simulationRef.current);
      const summary = getSimulationSummary(simulationRef.current);
      const pin = simulationRef.current.pin || "D13";
      const pinState = simulationRef.current.pinStates[pin] || "HIGH";
      setSimUiState({
        ...summary,
        isRunning: simulationRef.current.isRunning,
        delayMs: simulationRef.current.delayMs,
        pin,
        pinState,
        voltage: pinState === "HIGH" ? 5.0 : 0.0,
        powerGndShort: simulationRef.current.powerGndShort,
        hasShortCircuit: simulationRef.current.hasShortCircuit,
        diagnostics: simulationRef.current.diagnostics || []
      });
      updateLedVisuals(simulationRef.current, groupRef.current, sceneStateRef.current);
    }
  };

  useEffect(() => {
    const timer = setInterval(() => {
      const sim = simulationRef.current;
      if (sim) {
        const summary = getSimulationSummary(sim);
        const pin = sim.pin || "D13";
        const pinState = sim.pinStates[pin] || "LOW";
        const voltage = pinState === "HIGH" ? 5.0 : 0.0;
        setSimUiState({
          ...summary,
          isRunning: sim.isRunning,
          delayMs: sim.delayMs,
          pin,
          pinState,
          voltage,
          powerGndShort: sim.powerGndShort,
          hasShortCircuit: sim.hasShortCircuit,
          diagnostics: sim.diagnostics || []
        });
      } else {
        setSimUiState(null);
      }
    }, 100);

    return () => clearInterval(timer);
  }, []);

  const runCircuitValidation = (explicitProfile) => {
    const prof = explicitProfile || validationProfile;
    const res = validateCircuit(
      { scene: sceneStateRef.current, connections: connectionsStateRef.current },
      { profile: prof }
    );
    setValidationResult(res);
    setShowValidationPanel(true);
    if (res.hasErrors) {
      setStatus(`Circuit validation: ${res.summary.errorCount} error(s) detected.`);
    } else if (res.hasWarnings) {
      setStatus(`Circuit validation: ${res.summary.warningCount} warning(s) detected.`);
    } else {
      setStatus("Circuit validation passed. All checks healthy.");
    }
    return res;
  };

  const canvasRef=useRef(null);
  const sceneStateRef=useRef(scene);
  const connectionsStateRef=useRef(connections);
  const historyRef=useRef({undo:[],redo:[]});
  const rendererRef=useRef(null);
  const scene3dRef=useRef(null);
  const groupRef=useRef(null);
  const cameraRef=useRef(null);
  const controlsRef=useRef(null);
  const freeFlyRef=useRef(null);
  const cameraModeRef=useRef(cameraMode);
  cameraModeRef.current=cameraMode;
  const gridRef=useRef(null);
  const selectionHelperRef=useRef(null);
  const pinHoverLayerRef=useRef(null);
  const pinSelectionLayerRef=useRef(null);
  const pinLabelsLayerRef=useRef(null);
  const toolRef=useRef(tool);
  toolRef.current=tool;
  const axisLockRef=useRef(axisLock);
  axisLockRef.current=axisLock;
  const dragRef=useRef(null);
  const potentialDragRef=useRef(null);
  const lastPointerRef=useRef({x:0, y:0, valid:false});
  const snapCandidateRef=useRef(null);
  snapCandidateRef.current=snapCandidate;
  const pinMarkersLayerRef=useRef(null);
  const snapIndicatorRef=useRef(null);
  const executeCommandRef=useRef(null);
  const simulationRef=useRef(null);

  const selectedObj=scene.find(o=>o.id===selected);

  // Setup Three.js scene, camera, lighting, and render loop
  useEffect(()=>{
    const container=canvasRef.current;
    if(!container) return;

    const sc=new THREE.Scene(); sc.background=new THREE.Color("#f8fafc");
    sc.add(new THREE.HemisphereLight(0xffffff,0x64748b,2));
    const dir=new THREE.DirectionalLight(0xffffff,2.5); dir.position.set(5,8,6); dir.castShadow=true; sc.add(dir);

    const isEcad = mode === "ECAD";
    if(freeFlyRef.current) freeFlyRef.current.setIsEcad(isEcad);
    const grid=new THREE.GridHelper(isEcad ? 0.6 : 12, isEcad ? 60 : 24, 0x94a3b8, 0xe2e8f0);
    grid.rotation.x=Math.PI/2; sc.add(grid);
    gridRef.current = grid;

    const axes=new THREE.AxesHelper(isEcad ? 0.05 : 1.5); sc.add(axes);
    let renderer;
    try{
      renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    }catch(error){
      setStatus(`3D rendering is unavailable in this browser: ${error.message}`);
      return;
    }

    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(container.clientWidth,container.clientHeight);
    renderer.shadowMap.enabled=true;
    container.appendChild(renderer.domElement);

    const camera=new THREE.PerspectiveCamera(45,container.clientWidth/container.clientHeight, 0.005, 100);
    camera.up.set(0,0,1);
    if(isEcad){
      camera.position.set(0.18, -0.22, 0.16);
    }else{
      camera.position.set(2.5, -3.2, 2.2);
    }

    const controls=new OrbitControls(camera,renderer.domElement);
    controls.enableDamping=true;
    controls.minPolarAngle=0.005; // Prevent exact gimbal-lock pole singularity
    controls.maxPolarAngle=Math.PI-0.005;
    controls.minDistance=0.015; // Allow close pin inspection
    controls.maxDistance=50.0;
    controls.target.set(0,0, isEcad ? 0.005 : 0);

    const freeFly = new FreeFlyController(camera, renderer.domElement, controls, {
      isEcad,
      initialMode: cameraModeRef.current,
      onModeChange: (m) => setCameraMode(m),
      onStatus: (msg) => setStatus(msg)
    });
    freeFlyRef.current = freeFly;

    const group=new THREE.Group(); sc.add(group);
    rendererRef.current=renderer;
    scene3dRef.current=sc;
    groupRef.current=group;
    cameraRef.current=camera;
    controlsRef.current=controls;

    const resize=()=>{
      const width=container.clientWidth,height=container.clientHeight;
      if(!width||!height)return;
      camera.aspect=width/height;
      camera.updateProjectionMatrix();
      renderer.setSize(width,height);
    };
    const observer=new ResizeObserver(resize);
    observer.observe(container);
    resize();

    let raf;
    let lastTime = performance.now();
    const loop=()=>{
      const now = performance.now();
      const delta = (now - lastTime) / 1000;
      lastTime = now;

      // Update free-fly flight controls & smooth lerp navigation
      if(freeFlyRef.current){
        freeFlyRef.current.update(delta);
      }

      // Coordinated watchdog: Ensure OrbitControls is only active when in orbit mode and not looking/dragging
      if(!dragRef.current && controls){
        const shouldBeActive = cameraModeRef.current === "orbit" && !freeFlyRef.current?.isLooking;
        if(controls.enabled !== shouldBeActive){
          controls.enabled = shouldBeActive;
        }
      }

      if(controls && controls.enabled){
        controls.update();
      }

      // Step electrical circuit simulation & update component visual behavior
      if(simulationRef.current){
        stepSimulation(simulationRef.current, delta * 1000);
        updateLedVisuals(simulationRef.current, groupRef.current, sceneStateRef.current);
      }

      if(selectionHelperRef.current) selectionHelperRef.current.update();
      renderer.render(sc,camera);
      raf=requestAnimationFrame(loop);
    };
    loop();

    return ()=>{
      cancelAnimationFrame(raf);
      observer.disconnect();
      freeFly.dispose();
      controls.dispose();
      renderer.dispose();
      if(container.contains(renderer.domElement))container.removeChild(renderer.domElement);
      rendererRef.current=null;
      scene3dRef.current=null;
      cameraRef.current=null;
      controlsRef.current=null;
      freeFlyRef.current=null;
    };
  },[]);

  // Update grid scale when CAD/ECAD mode switches
  useEffect(()=>{
    const sc=scene3dRef.current;
    if(!sc) return;
    if(gridRef.current){
      sc.remove(gridRef.current);
      gridRef.current.geometry?.dispose();
      gridRef.current.material?.dispose();
    }
    const isEcad = mode === "ECAD";
    if(freeFlyRef.current) freeFlyRef.current.setIsEcad(isEcad);
    const grid=new THREE.GridHelper(isEcad ? 0.6 : 12, isEcad ? 60 : 24, 0x94a3b8, 0xe2e8f0);
    grid.rotation.x=Math.PI/2;
    sc.add(grid);
    gridRef.current = grid;
  },[mode]);

  useEffect(()=>{
    loadRealModels(import.meta.env.BASE_URL+"models3d/")
      .then(()=>setModelsVersion(v=>v+1))
      .catch(error=>setStatus(`Real 3D models unavailable (${error.message}); using built-in shapes.`));
    fallbackEnabled().then(setAiOn);
  },[]);

  // Render 3D objects, wires, and handles
  useEffect(()=>{
    sceneStateRef.current=scene;
    connectionsStateRef.current=connections;
    const group=groupRef.current; if(!group) return;

    while(group.children.length){
      const child=group.children[0];
      disposeHierarchy(child);
      group.remove(child);
    }

    const sceneWireIds = new Set(scene.filter(o => o.type === "wire").map(o => o.id));
    scene.forEach(o => group.add(createMesh(o, scene, o.id === selected)));

    // Standalone connections backward-compatibility
    const standaloneConnections = connections.filter(c => !sceneWireIds.has(c.id));
    if (standaloneConnections.length) {
      group.add(createWiresGroup(standaloneConnections, scene, { selectedId: selected }));
    }
  },[scene,connections,selected,modelsVersion]);

  // Visual selection box outline helper
  useEffect(()=>{
    const sc=scene3dRef.current;
    const group=groupRef.current;
    if(!sc||!group) return;

    if(selectionHelperRef.current){
      sc.remove(selectionHelperRef.current);
      selectionHelperRef.current.dispose?.();
      selectionHelperRef.current = null;
    }

    if(!selected) return;
    const targetObj = scene.find(o => o.id === selected);
    if(!targetObj || targetObj.type === "wire") return;

    const targetMesh = group.children.find(child => child.userData?.objectId === selected);
    if(targetMesh){
      const helper = new THREE.BoxHelper(targetMesh, 0x38bdf8);
      sc.add(helper);
      selectionHelperRef.current = helper;
    }
  },[selected,scene]);

  // Synchronize headless electrical simulation engine with current circuit & parameters
  useEffect(() => {
    const project = { scene, connections };
    const hasCircuitComponents = scene.some(o => ["arduino", "led", "resistor"].includes(o.type));

    if (hasCircuitComponents) {
      if (!simulationRef.current) {
        simulationRef.current = createCircuitSimulation(project, circuitStateRef.current);
      } else {
        const prevTime = simulationRef.current.timeMs;
        const prevRunning = simulationRef.current.isRunning;
        const prevOverrides = { ...simulationRef.current.resistorOverrides };
        simulationRef.current = createCircuitSimulation(project, circuitStateRef.current, {
          autoStart: prevRunning
        });
        simulationRef.current.timeMs = prevTime;
        simulationRef.current.isRunning = prevRunning;
        simulationRef.current.resistorOverrides = prevOverrides;
        solveCircuit(simulationRef.current);
      }
    } else {
      simulationRef.current = null;
    }
  }, [scene, connections, circuitState]);

  // 3D Visual Feedback: Hover Indicator
  useEffect(() => {
    const sc = scene3dRef.current;
    if (!sc) return;
    if (pinHoverLayerRef.current) {
      sc.remove(pinHoverLayerRef.current);
      disposeHierarchy(pinHoverLayerRef.current);
      pinHoverLayerRef.current = null;
    }
    if (hoveredPin?.worldPosition) {
      const ind = createPinHoverIndicator(hoveredPin.worldPosition);
      sc.add(ind);
      pinHoverLayerRef.current = ind;
    }
  }, [hoveredPin]);

  // 3D Visual Feedback: Selected Pin Indicator
  useEffect(() => {
    const sc = scene3dRef.current;
    if (!sc) return;
    if (pinSelectionLayerRef.current) {
      sc.remove(pinSelectionLayerRef.current);
      disposeHierarchy(pinSelectionLayerRef.current);
      pinSelectionLayerRef.current = null;
    }
    if (selectedPin) {
      const currentObj = scene.find(o => o.id === selectedPin.objectId);
      const worldPos = currentObj ? getTerminalWorldPosition(currentObj, selectedPin.terminal) : selectedPin.worldPosition;
      if (worldPos) {
        const ind = createPinSelectionIndicator(worldPos);
        sc.add(ind);
        pinSelectionLayerRef.current = ind;
      }
    }
  }, [selectedPin, scene]);

  // 3D Visual Feedback: Pin Labels Layer (Toggleable)
  useEffect(() => {
    const sc = scene3dRef.current;
    if (!sc) return;
    if (pinLabelsLayerRef.current) {
      sc.remove(pinLabelsLayerRef.current);
      disposeHierarchy(pinLabelsLayerRef.current);
      pinLabelsLayerRef.current = null;
    }
    if (showPinLabels) {
      const pins = getAllComponentPins(sceneStateRef.current);
      const layer = createPinLabelsLayer(pins);
      sc.add(layer);
      pinLabelsLayerRef.current = layer;
    }
  }, [showPinLabels, scene]);

  // Candidate pin markers and snap indicator
  const showPinMarkers = () => {
    const sc = scene3dRef.current;
    if (!sc) return;
    if (pinMarkersLayerRef.current) {
      sc.remove(pinMarkersLayerRef.current);
      disposeHierarchy(pinMarkersLayerRef.current);
      pinMarkersLayerRef.current = null;
    }
    const pins = getAllComponentPins(sceneStateRef.current);
    const layer = createPinMarkersLayer(pins);
    sc.add(layer);
    pinMarkersLayerRef.current = layer;
  };

  const hidePinMarkers = () => {
    const sc = scene3dRef.current;
    if (sc && pinMarkersLayerRef.current) {
      sc.remove(pinMarkersLayerRef.current);
      disposeHierarchy(pinMarkersLayerRef.current);
      pinMarkersLayerRef.current = null;
    }
  };

  const showSnapIndicator = (pos) => {
    const sc = scene3dRef.current;
    if (!sc || !pos) return;
    if (snapIndicatorRef.current) {
      sc.remove(snapIndicatorRef.current);
      disposeHierarchy(snapIndicatorRef.current);
      snapIndicatorRef.current = null;
    }
    const ind = createSnapIndicatorMesh(pos);
    sc.add(ind);
    snapIndicatorRef.current = ind;
  };

  const hideSnapIndicator = () => {
    const sc = scene3dRef.current;
    if (sc && snapIndicatorRef.current) {
      sc.remove(snapIndicatorRef.current);
      disposeHierarchy(snapIndicatorRef.current);
      snapIndicatorRef.current = null;
    }
  };

  const dualSnapRef = useRef(null);

  const showDualSnapIndicator = (pos1, pos2) => {
    const sc = scene3dRef.current;
    if (!sc || !pos1 || !pos2) return;
    if (dualSnapRef.current) {
      sc.remove(dualSnapRef.current);
      disposeHierarchy(dualSnapRef.current);
      dualSnapRef.current = null;
    }
    const ind = createDualSnapIndicatorMesh(pos1, pos2);
    sc.add(ind);
    dualSnapRef.current = ind;
  };

  const hideDualSnapIndicator = () => {
    const sc = scene3dRef.current;
    if (sc && dualSnapRef.current) {
      sc.remove(dualSnapRef.current);
      disposeHierarchy(dualSnapRef.current);
      dualSnapRef.current = null;
    }
  };

  useEffect(() => {
    window.__CADVOICE__ = {
      THREE,
      scene,
      connections,
      selected,
      selectedPin,
      hoveredPin,
      camera: cameraRef.current,
      scene3d: scene3dRef.current,
      group: groupRef.current,
      setSelectedPin,
      setHoveredPin,
      setHoverPos,
      setShowPinLabels,
      showPinLabels,
      makeObject,
      getTerminalWorldPosition,
      findNearestBreadboardPair,
      isBreadboardHolePairValidForLed,
      getSeatedLedTransform,
      findNearestBreadboardResistorSpan,
      getSeatedResistorTransform,
      getAllComponentPins,
      validateCircuit,
      buildConnectivityGraph,
      runCircuitValidation,
      validationResult,
      arduinoCode,
      setArduinoCode,
      circuitState,
      simulationRef,
      getSimulation: () => simulationRef.current,
      setArduinoPin: (pin, state) => setArduinoPin(simulationRef.current, pin, state),
      stepSimulation: (dt) => stepSimulation(simulationRef.current, dt),
      solveCircuit: () => solveCircuit(simulationRef.current),
      updateLedVisuals: () => updateLedVisuals(simulationRef.current, groupRef.current, sceneStateRef.current),
      handlePlay,
      handlePause,
      handleReset,
      showSimPanel,
      setShowSimPanel,
      simUiState,
      changeScene: (fn) => changeScene(fn),
      executeCommand: (txt) => executeCommandRef.current?.(txt)
    };
  }, [scene, connections, selected, selectedPin, hoveredPin, showPinLabels, validationResult, arduinoCode, circuitState]);

  const changeScene=(next)=>{
    const current=sceneStateRef.current;
    const value=typeof next==="function"?next(current):next;
    if(value===current)return;

    const currentConns=connectionsStateRef.current;
    const wireConns = deriveConnectionsFromScene(value);
    const removedWireIds = new Set(
      current.filter(o => o.type === "wire" && !value.some(v => v.id === o.id)).map(o => o.id)
    );
    const mergedConns = [...wireConns];
    for (const c of currentConns) {
      if (!mergedConns.some(m => m.id === c.id) && !removedWireIds.has(c.id)) {
        mergedConns.push(c);
      }
    }
    const nextConns=pruneDanglingConnections(mergedConns, value);

    historyRef.current.undo.push({
      scene: current,
      connections: currentConns,
      circuitState: circuitStateRef.current,
      arduinoCode: arduinoCodeRef.current
    });
    if(historyRef.current.undo.length>100)historyRef.current.undo.shift();
    historyRef.current.redo=[];
    sceneStateRef.current=value;
    setScene(value);

    connectionsStateRef.current=nextConns;
    setConnections(nextConns);
  };

  const changeConnections=(next)=>{
    const current=connectionsStateRef.current;
    const value=typeof next==="function"?next(current):next;
    if(value===current)return;
    historyRef.current.undo.push({
      scene: sceneStateRef.current,
      connections: current,
      circuitState: circuitStateRef.current,
      arduinoCode: arduinoCodeRef.current
    });
    if(historyRef.current.undo.length>100)historyRef.current.undo.shift();
    historyRef.current.redo=[];
    connectionsStateRef.current=value;
    setConnections(value);
  };

  const undoScene=()=>{
    const previous=historyRef.current.undo.pop();
    if(!previous){setStatus("Nothing to undo.");return;}
    historyRef.current.redo.push({
      scene: sceneStateRef.current,
      connections: connectionsStateRef.current,
      circuitState: circuitStateRef.current,
      arduinoCode: arduinoCodeRef.current
    });
    const nextScene = previous.scene || previous;
    const nextConns = previous.connections || [];
    sceneStateRef.current=nextScene;setScene(nextScene);
    connectionsStateRef.current=nextConns;setConnections(nextConns);
    if (previous.circuitState !== undefined) {
      circuitStateRef.current = previous.circuitState;
      setCircuitState(previous.circuitState);
    }
    if (previous.arduinoCode !== undefined) {
      setArduinoCode(previous.arduinoCode);
    }
    setSelected(null);
    const val = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
    setValidationResult(val);
    setStatus("Undid last change.");
  };
  const redoScene=()=>{
    const next=historyRef.current.redo.pop();
    if(!next){setStatus("Nothing to redo.");return;}
    historyRef.current.undo.push({
      scene: sceneStateRef.current,
      connections: connectionsStateRef.current,
      circuitState: circuitStateRef.current,
      arduinoCode: arduinoCodeRef.current
    });
    const nextScene = next.scene || next;
    const nextConns = next.connections || [];
    sceneStateRef.current=nextScene;setScene(nextScene);
    connectionsStateRef.current=nextConns;setConnections(nextConns);
    if (next.circuitState !== undefined) {
      circuitStateRef.current = next.circuitState;
      setCircuitState(next.circuitState);
    }
    if (next.arduinoCode !== undefined) {
      setArduinoCode(next.arduinoCode);
    }
    setSelected(null);
    const val = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
    setValidationResult(val);
    setStatus("Redid change.");
  };

  const toggleCameraMode = (explicitMode) => {
    const next = explicitMode || (cameraMode === "free" ? "orbit" : "free");
    setCameraMode(next);
    if (freeFlyRef.current) {
      freeFlyRef.current.setMode(next);
    }
    setStatus(next === "free"
      ? "Free-Fly camera active. Hold Right-Mouse to look • W/S/A/D to fly • E/Q up/down."
      : "Orbit camera active. Left-click drag on empty space to orbit target.");
  };

  // Safe camera views with smooth transitions without gimbal lock
  const changeView=(view)=>{
    const camera=cameraRef.current,controls=controlsRef.current,group=groupRef.current;
    if(!camera||!controls||!group)return;

    const bounds=new THREE.Box3().setFromObject(group);
    const isEcad = mode === "ECAD" || sceneStateRef.current.some(o => ["arduino","pcb","resistor","led","mcu","wire"].includes(o.type));
    const defaultCenter = isEcad ? new THREE.Vector3(0,0,0.005) : new THREE.Vector3(0,0,0);
    const defaultSize = isEcad ? new THREE.Vector3(0.12,0.08,0.03) : new THREE.Vector3(2,2,2);

    const center=bounds.isEmpty()?defaultCenter:bounds.getCenter(new THREE.Vector3());
    const size=bounds.isEmpty()?defaultSize:bounds.getSize(new THREE.Vector3());

    const minDistance = isEcad ? 0.15 : 0.8;
    const maxDistance = isEcad ? 0.55 : 25.0;
    const distance=Math.min(maxDistance, Math.max(minDistance, Math.max(size.length(),.05)*1.65));

    camera.up.set(0, 0, 1); // Consistent Z-up

    let targetPos;
    if(view==="top"){
      // Offset slightly along Y so view direction is not collinear with camera.up (avoids gimbal lock)
      targetPos = new THREE.Vector3(center.x, center.y - 0.0002, center.z + distance);
    } else if(view==="front"){
      targetPos = new THREE.Vector3(center.x, center.y - distance, center.z);
    } else if(view==="side"){
      targetPos = new THREE.Vector3(center.x + distance, center.y, center.z);
    } else {
      // 3D / Fit
      targetPos = new THREE.Vector3(center.x + distance*0.65, center.y - distance*0.65, center.z + distance*0.55);
    }

    if(freeFlyRef.current){
      freeFlyRef.current.animateTo(targetPos, center, 0.35);
    } else {
      controls.target.copy(center);
      camera.position.copy(targetPos);
      camera.lookAt(center);
      controls.update();
    }
    setStatus(`Camera view set to ${view}.`);
  };

  // Project screen coordinate through camera to find workbench plane position
  const getWorkbenchPlacementPosition = (objSize = [0.05, 0.05, 0.01]) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const container = canvasRef.current;
    const isEcad = mode === "ECAD" || objSize[0] < 0.3 || sceneStateRef.current.some(o => ["arduino","breadboard","pcb","resistor","led","mcu"].includes(o.type));

    let anchor = null;

    // 1. Try cursor projected position on workbench plane
    if (lastPointerRef.current?.valid && camera && container) {
      const rect = container.getBoundingClientRect();
      const x = ((lastPointerRef.current.x - rect.left) / rect.width) * 2 - 1;
      const y = -((lastPointerRef.current.y - rect.top) / rect.height) * 2 + 1;

      if (x >= -1 && x <= 1 && y >= -1 && y <= 1) {
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(x, y), camera);

        // Safe parallel ray check: require non-zero Z component
        if (Math.abs(raycaster.ray.direction.z) > 0.02) {
          const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
          const hit = new THREE.Vector3();
          if (raycaster.ray.intersectPlane(plane, hit)) {
            const target = controls?.target || new THREE.Vector3(0, 0, 0);
            if (hit.distanceTo(target) < 15.0) {
              anchor = [hit.x, hit.y];
            }
          }
        }
      }
    }

    // 2. Fallback anchor: Camera target center on workbench
    if (!anchor) {
      const baseTarget = controls?.target ? controls.target.clone() : new THREE.Vector3(0, 0, 0);
      anchor = [baseTarget.x, baseTarget.y];
    }

    // 3. Find collision-free placement position respecting physical bounding boxes
    return findAvailableWorkbenchPlacement(anchor, objSize, sceneStateRef.current, isEcad);
  };

  const spawnComponent = (type, props = {}) => {
    const o = makeObject(type, props);
    const pos = getWorkbenchPlacementPosition(o.size);
    o.position = pos;
    if (type === "wire") {
      o.from = { objectId: null, terminal: null, position: [pos[0] - 0.025, pos[1], pos[2] + 0.003] };
      o.to = { objectId: null, terminal: null, position: [pos[0] + 0.025, pos[1], pos[2] + 0.003] };
    }
    changeScene(s => [...s, o]);
    setSelected(o.id);
    setStatus(`Added ${o.name} to workspace.`);
    return o;
  };

  // Pointer interaction: selection, translation, rotation, wire handles, and whole-wire movement
  useEffect(()=>{
    const container = canvasRef.current;
    if(!container) return;

    // Track mouse position over canvas for placement
    const onCanvasPointerMove = (e) => {
      lastPointerRef.current = { x: e.clientX, y: e.clientY, valid: true };
    };
    const onCanvasPointerLeave = () => {
      // Keep coordinates but mark invalid if outside, and remove hover feedback
      lastPointerRef.current.valid = false;
      setHoveredPin(null);
    };
    container.addEventListener("pointermove", onCanvasPointerMove);
    container.addEventListener("pointerleave", onCanvasPointerLeave);

    const onPointerDown = (e) => {
      // Left click only for manipulation
      if(e.button !== 0) return;
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      const group = groupRef.current;
      if(!camera || !controls || !group) return;

      const rect = container.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(x, y), camera);

      const intersects = raycaster.intersectObjects(group.children, true);

      // 1. Check if an endpoint handle of a wire was clicked
      const handleHit = intersects.find(hit => {
        let cur = hit.object;
        while(cur && cur !== group){
          if(cur.userData?.type === "wire-handle") return true;
          cur = cur.parent;
        }
        return false;
      });

      if(handleHit){
        let cur = handleHit.object;
        while(cur && cur.userData?.type !== "wire-handle") cur = cur.parent;
        const { objectId: wireId, handle } = cur.userData;
        controls.enabled = false;
        try { container.setPointerCapture(e.pointerId); } catch(_) {}
        setSelected(wireId);
        dragRef.current = {
          mode: "wire-handle",
          wireId,
          handle,
          dragPlaneZ: handleHit.point.z || 0.005
        };
        showPinMarkers();
        return;
      }

      // 2. Check if an individual pin or pin label was clicked
      const pinHits = intersects.filter(hit => {
        let cur = hit.object;
        while(cur && cur !== group){
          if(cur.userData?.type === "component-pin" || cur.userData?.type === "pin-label") return true;
          cur = cur.parent;
        }
        return false;
      });

      // Prioritize component terminals (LED anode/cathode, resistor, arduino) over underlying breadboard sockets
      const pinHit = pinHits.find(h => {
        let cur = h.object;
        while(cur && cur.userData?.type !== "component-pin" && cur.userData?.type !== "pin-label") cur = cur.parent;
        return cur?.userData?.componentType !== "breadboard";
      }) || pinHits[0];

      let clickedPin = null;
      if(pinHit){
        let cur = pinHit.object;
        while(cur && cur.userData?.type !== "component-pin" && cur.userData?.type !== "pin-label") cur = cur.parent;
        const u = cur.userData;
        clickedPin = getPinDetails(u.objectId, u.terminal, sceneStateRef.current, connectionsStateRef.current);
      } else {
        // Proximity check on active components: within 5mm in 3D space (1.8mm for breadboard holes)
        const allPins = getAllComponentPins(sceneStateRef.current);
        let closestPin = null;
        let minRayDist = 0.005;
        for (const p of allPins) {
          const pinVec = new THREE.Vector3(...p.worldPosition);
          const dist = raycaster.ray.distanceToPoint(pinVec);
          const maxThresh = p.componentType === "breadboard" ? 0.0018 : 0.005;
          if (dist < minRayDist && dist < maxThresh) {
            // Prioritize discrete component pin over breadboard hole
            if (!closestPin || p.componentType !== "breadboard" || closestPin.componentType === "breadboard") {
              minRayDist = dist;
              closestPin = p;
            }
          }
        }
        if (closestPin) {
          clickedPin = getPinDetails(closestPin.objectId, closestPin.terminal, sceneStateRef.current, connectionsStateRef.current);
        }
      }

      // If tool is "wire", start drawing wire from this pin
      if(toolRef.current === "wire" && clickedPin){
        controls.enabled = false;
        try { container.setPointerCapture(e.pointerId); } catch(_) {}
        const newWire = makeObject("wire", {
          name: `Wire (${clickedPin.pinName})`,
          color: defaultWireColor(clickedPin.terminal, ""),
          from: {
            objectId: clickedPin.objectId,
            terminal: clickedPin.terminal,
            position: clickedPin.worldPosition
          },
          to: {
            objectId: null,
            terminal: null,
            position: [clickedPin.worldPosition[0] + 0.02, clickedPin.worldPosition[1] + 0.01, clickedPin.worldPosition[2]]
          }
        });
        changeScene(s => [...s, newWire]);
        setSelected(newWire.id);
        setSelectedPin(null);
        dragRef.current = {
          mode: "wire-handle",
          wireId: newWire.id,
          handle: "to",
          dragPlaneZ: clickedPin.worldPosition[2]
        };
        showPinMarkers();
        return;
      }

      // If clicked a pin in Select or Move mode: Select the pin without moving component
      if(clickedPin){
        setSelectedPin(clickedPin);
        setSelected(clickedPin.objectId);
        setStatus(`Selected pin ${clickedPin.pinName} (${clickedPin.terminal}) on ${clickedPin.objectName}.`);
        potentialDragRef.current = null;
        dragRef.current = null;
        return;
      }

      // 3. Check for object or wire body hit
      const objectHit = intersects.find(hit => {
        let cur = hit.object;
        while(cur && cur !== group){
          if(cur.userData?.objectId) return true;
          cur = cur.parent;
        }
        return false;
      });

      if(objectHit){
        let cur = objectHit.object;
        while(cur && !cur.userData?.objectId) cur = cur.parent;
        const objId = cur.userData.objectId;
        const obj = sceneStateRef.current.find(o => o.id === objId);
        setSelected(objId);
        setSelectedPin(null);

        if(obj){
          // Check if wire body was clicked -> whole-wire movement
          if(obj.type === "wire"){
            const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
            const planeHit = new THREE.Vector3();
            raycaster.ray.intersectPlane(plane, planeHit);

            const coords = getWireWorldCoordinates(obj, sceneStateRef.current);
            const startFrom = coords ? [...coords.from] : [-0.02, 0, 0.005];
            const startTo = coords ? [...coords.to] : [0.02, 0, 0.005];

            // Set up potential drag so pure selection clicks don't interrupt OrbitControls
            potentialDragRef.current = {
              mode: "wire-body",
              wireId: objId,
              pointerDownPos: { x: e.clientX, y: e.clientY },
              startPlanePos: planeHit ? planeHit.clone() : new THREE.Vector3(0, 0, 0),
              startFrom,
              startTo,
              fromAttached: Boolean(obj.from?.objectId && obj.from?.terminal),
              toAttached: Boolean(obj.to?.objectId && obj.to?.terminal),
              fromTarget: obj.from?.objectId ? { ...obj.from } : null,
              toTarget: obj.to?.objectId ? { ...obj.to } : null
            };
            return;
          }

          // Component move or rotate
          if(toolRef.current === "move" || toolRef.current === "select"){
            const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -obj.position[2]);
            const planeHit = new THREE.Vector3();
            raycaster.ray.intersectPlane(plane, planeHit);
            const isBb = obj.type === "breadboard";
            const childInitialPositions = isBb
              ? Object.fromEntries(sceneStateRef.current.filter(o => o.seatedBreadboardId === objId || o.seated?.breadboardId === objId).map(o => [o.id, [...o.position]]))
              : {};
            potentialDragRef.current = {
              mode: "object-move",
              objectId: objId,
              pointerDownPos: { x: e.clientX, y: e.clientY },
              startPlanePos: planeHit ? planeHit.clone() : new THREE.Vector3(...obj.position),
              startObjPos: [...obj.position],
              childInitialPositions
            };
            return;
          } else if(toolRef.current === "rotate"){
            const isBb = obj.type === "breadboard";
            const childInitialStates = isBb
              ? Object.fromEntries(sceneStateRef.current.filter(o => o.seatedBreadboardId === objId || o.seated?.breadboardId === objId).map(o => [o.id, { position: [...o.position], rotation: [...o.rotation] }]))
              : {};
            potentialDragRef.current = {
              mode: "object-rotate",
              objectId: objId,
              pointerDownPos: { x: e.clientX, y: e.clientY },
              startPointerX: e.clientX,
              startObjRot: [...obj.rotation],
              startObjPos: [...obj.position],
              childInitialStates
            };
            return;
          }
        }
        return;
      }

      // 4. Clicked empty space
      if(toolRef.current === "select"){
        setSelected(null);
        setSelectedPin(null);
      }
    };

    const onPointerMove = (e) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      const group = groupRef.current;
      if (!camera || !group) return;

      // Check if potential drag has moved past the 3px threshold
      if(potentialDragRef.current && !dragRef.current){
        const p = potentialDragRef.current;
        const dist = Math.hypot(e.clientX - p.pointerDownPos.x, e.clientY - p.pointerDownPos.y);
        if(dist > 3){
          if(controls) controls.enabled = false;
          try { container.setPointerCapture(e.pointerId); } catch(_) {}
          dragRef.current = { ...p };
          potentialDragRef.current = null;
          setHoveredPin(null);
        }
      }

      // Handle hover feedback: highlight pin and show tooltip when not actively dragging
      if(!dragRef.current && !freeFlyRef.current?.isLooking && camera){
        const rect = container.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(x, y), camera);

        const intersects = raycaster.intersectObjects(group.children, true);
        const pinHits = intersects.filter(hit => {
          let cur = hit.object;
          while(cur && cur !== group){
            if(cur.userData?.type === "component-pin" || cur.userData?.type === "pin-label") return true;
            cur = cur.parent;
          }
          return false;
        });

        // Prioritize component terminals over underlying breadboard sockets
        const pinHit = pinHits.find(h => {
          let cur = h.object;
          while(cur && cur.userData?.type !== "component-pin" && cur.userData?.type !== "pin-label") cur = cur.parent;
          return cur?.userData?.componentType !== "breadboard";
        }) || pinHits[0];

        let foundPin = null;
        if(pinHit){
          let cur = pinHit.object;
          while(cur && cur.userData?.type !== "component-pin" && cur.userData?.type !== "pin-label") cur = cur.parent;
          const u = cur.userData;
          foundPin = getPinDetails(u.objectId, u.terminal, sceneStateRef.current, connectionsStateRef.current);
        } else {
          // Proximity check near component pins: within 5mm in 3D space (1.8mm for breadboard holes)
          const allPins = getAllComponentPins(sceneStateRef.current);
          let closestPin = null;
          let minRayDist = 0.005;
          for (const p of allPins) {
            const pinVec = new THREE.Vector3(...p.worldPosition);
            const dist = raycaster.ray.distanceToPoint(pinVec);
            const maxThresh = p.componentType === "breadboard" ? 0.0018 : 0.005;
            if (dist < minRayDist && dist < maxThresh) {
              if (!closestPin || p.componentType !== "breadboard" || closestPin.componentType === "breadboard") {
                minRayDist = dist;
                closestPin = p;
              }
            }
          }
          if (closestPin) {
            foundPin = getPinDetails(closestPin.objectId, closestPin.terminal, sceneStateRef.current, connectionsStateRef.current);
          }
        }

        if(foundPin){
          setHoveredPin(foundPin);
          setHoverPos({ x: e.clientX, y: e.clientY });
        } else if(hoveredPinRef.current){
          setHoveredPin(null);
        }

        // Handle snap candidate if tool is wire
        if(toolRef.current === "wire"){
          if(foundPin){
            showSnapIndicator(foundPin.worldPosition);
            setSnapCandidate(foundPin);
          } else {
            hideSnapIndicator();
            setSnapCandidate(null);
          }
        }
        return;
      }

      const rect = container.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(x, y), camera);

      const drag = dragRef.current;

      if(drag.mode === "wire-handle"){
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -drag.dragPlaneZ);
        const hitPoint = new THREE.Vector3();
        if(!raycaster.ray.intersectPlane(plane, hitPoint)) return;

        // 3-tier snapping: Direct collider hit -> 3D proximity -> workbench plane proximity
        let nearestPin = null;
        const allPins = getAllComponentPins(sceneStateRef.current);

        // 1. Direct collider hit
        const intersects = raycaster.intersectObjects(group.children, true);
        const pinHits = intersects.filter(hit => {
          let cur = hit.object;
          while(cur && cur !== group){
            if(cur.userData?.type === "component-pin" || cur.userData?.type === "pin-label") return true;
            cur = cur.parent;
          }
          return false;
        });
        const directPinHit = pinHits.find(h => {
          let cur = h.object;
          while(cur && cur.userData?.type !== "component-pin" && cur.userData?.type !== "pin-label") cur = cur.parent;
          return cur?.userData?.componentType !== "breadboard";
        }) || pinHits[0];

        if (directPinHit) {
          let cur = directPinHit.object;
          while(cur && cur.userData?.type !== "component-pin" && cur.userData?.type !== "pin-label") cur = cur.parent;
          const u = cur.userData;
          nearestPin = allPins.find(p => p.objectId === u.objectId && p.terminal === u.terminal);
        }

        // 2. 3D ray distance proximity check
        if (!nearestPin) {
          let closestDist = 0.008;
          for (const p of allPins) {
            const pinVec = new THREE.Vector3(...p.worldPosition);
            const dist = raycaster.ray.distanceToPoint(pinVec);
            const maxThresh = p.componentType === "breadboard" ? 0.0022 : 0.006;
            if (dist < closestDist && dist < maxThresh) {
              if (!nearestPin || p.componentType !== "breadboard" || nearestPin.componentType === "breadboard") {
                closestDist = dist;
                nearestPin = p;
              }
            }
          }
        }

        // 3. Fallback to plane hit distance
        if (!nearestPin) {
          const nearest = findNearestPin([hitPoint.x, hitPoint.y, hitPoint.z], allPins, 0.012);
          if (nearest) nearestPin = nearest.pin;
        }

        let targetPos;
        if(nearestPin){
          targetPos = nearestPin.worldPosition;
          showSnapIndicator(targetPos);
          setSnapCandidate(nearestPin);
        } else {
          targetPos = [hitPoint.x, hitPoint.y, hitPoint.z];
          hideSnapIndicator();
          setSnapCandidate(null);
        }

        // Live wire preview update
        setScene(prevScene => prevScene.map(o => {
          if(o.id !== drag.wireId) return o;
          const updatedHandle = nearestPin
            ? { objectId: nearestPin.objectId, terminal: nearestPin.terminal, position: targetPos }
            : { objectId: null, terminal: null, position: targetPos };
          return {
            ...o,
            [drag.handle]: updatedHandle
          };
        }));
      } else if(drag.mode === "wire-body"){
        // Requirement 3: Whole-wire movement translating entire wire and free endpoints
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        const hitPoint = new THREE.Vector3();
        if(!raycaster.ray.intersectPlane(plane, hitPoint)) return;

        let dx = hitPoint.x - drag.startPlanePos.x;
        let dy = hitPoint.y - drag.startPlanePos.y;

        const isConstrained = axisLockRef.current || e.shiftKey;
        if(isConstrained){
          if(Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }

        const snapGrid = 0.001;
        dx = Math.round(dx / snapGrid) * snapGrid;
        dy = Math.round(dy / snapGrid) * snapGrid;

        setScene(prevScene => prevScene.map(o => {
          if(o.id !== drag.wireId) return o;
          const nextFrom = drag.fromAttached
            ? { ...drag.fromTarget }
            : { objectId: null, terminal: null, position: [drag.startFrom[0] + dx, drag.startFrom[1] + dy, drag.startFrom[2]] };
          const nextTo = drag.toAttached
            ? { ...drag.toTarget }
            : { objectId: null, terminal: null, position: [drag.startTo[0] + dx, drag.startTo[1] + dy, drag.startTo[2]] };
          return {
            ...o,
            from: nextFrom,
            to: nextTo
          };
        }));
      } else if(drag.mode === "object-move"){
        // Requirement 2: 2D plane ray intersection across workbench
        const targetObj = sceneStateRef.current.find(o => o.id === drag.objectId);
        if(!targetObj) return;
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -drag.startObjPos[2]);
        const hitPoint = new THREE.Vector3();
        if(!raycaster.ray.intersectPlane(plane, hitPoint)) return;

        let dx = hitPoint.x - drag.startPlanePos.x;
        let dy = hitPoint.y - drag.startPlanePos.y;

        // Separate optional axis-constrained mode
        const isConstrained = axisLockRef.current || e.shiftKey;
        if(isConstrained){
          if(Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }

        // Soft 1mm grid snapping
        const snapGrid = 0.001;
        let newX = Math.round((drag.startObjPos[0] + dx) / snapGrid) * snapGrid;
        let newY = Math.round((drag.startObjPos[1] + dy) / snapGrid) * snapGrid;
        let newZ = drag.startObjPos[2];
        let newRot = targetObj.rotation || [0, 0, 0];
        let seatedSize = targetObj.size;
        let seatedCandidate = null;

        // If targetObj is an LED: deliberate breadboard hole snapping
        if (targetObj.type === "led") {
          const breadboards = sceneStateRef.current.filter(o => o.type === "breadboard");
          let bestPair = null;
          for (const bb of breadboards) {
            const pair = findNearestBreadboardPair([newX, newY, newZ], bb, { maxDistance: 0.025 });
            if (pair && (!bestPair || pair.distance < bestPair.distance)) {
              bestPair = pair;
            }
          }

          if (bestPair) {
            newX = bestPair.seatedPosition[0];
            newY = bestPair.seatedPosition[1];
            newZ = bestPair.seatedPosition[2];
            newRot = bestPair.seatedRotation;
            seatedCandidate = bestPair;
            showDualSnapIndicator(bestPair.anodeWorldPos, bestPair.cathodeWorldPos);
          } else {
            // Free placement on workbench plane
            const defaultZ = (targetObj.size ? targetObj.size[2] : 0.018) / 2;
            newZ = defaultZ;
            hideDualSnapIndicator();
          }
          drag.seatedCandidate = seatedCandidate;
        } else if (targetObj.type === "resistor") {
          const breadboards = sceneStateRef.current.filter(o => o.type === "breadboard");
          let bestSpan = null;
          for (const bb of breadboards) {
            const span = findNearestBreadboardResistorSpan([newX, newY, newZ], bb, { maxDistance: 0.025 });
            if (span && (!bestSpan || span.distance < bestSpan.distance)) {
              bestSpan = span;
            }
          }

          if (bestSpan) {
            newX = bestSpan.seatedPosition[0];
            newY = bestSpan.seatedPosition[1];
            newZ = bestSpan.seatedPosition[2];
            newRot = bestSpan.seatedRotation;
            seatedSize = bestSpan.size;
            seatedCandidate = bestSpan;
          } else {
            // Free placement on workbench plane
            const defaultZ = (targetObj.size ? targetObj.size[2] : 0.006) / 2;
            newZ = defaultZ;
          }
          drag.seatedCandidate = seatedCandidate;
        }

        const isBreadboard = targetObj.type === "breadboard";
        const actualDeltaX = newX - drag.startObjPos[0];
        const actualDeltaY = newY - drag.startObjPos[1];

        setScene(prevScene => prevScene.map(o => {
          if(o.id === drag.objectId){
            return {
              ...o,
              position: [newX, newY, newZ],
              rotation: newRot,
              size: seatedSize,
              ...(targetObj.type === "led" ? {
                seatedBreadboardId: seatedCandidate?.breadboardId || null,
                seatedHoles: seatedCandidate ? { anode: seatedCandidate.anodeHole, cathode: seatedCandidate.cathodeHole } : null,
                seated: seatedCandidate ? {
                  breadboardId: seatedCandidate.breadboardId,
                  anodeHole: seatedCandidate.anodeHole,
                  cathodeHole: seatedCandidate.cathodeHole
                } : null
              } : {}),
              ...(targetObj.type === "resistor" ? {
                seatedBreadboardId: seatedCandidate?.breadboardId || null,
                seatedHoles: seatedCandidate ? { t1: seatedCandidate.holeA, t2: seatedCandidate.holeB, holeA: seatedCandidate.holeA, holeB: seatedCandidate.holeB } : null,
                seated: seatedCandidate ? {
                  breadboardId: seatedCandidate.breadboardId,
                  holeA: seatedCandidate.holeA,
                  holeB: seatedCandidate.holeB,
                  t1Hole: seatedCandidate.holeA,
                  t2Hole: seatedCandidate.holeB
                } : null
              } : {})
            };
          }
          if(isBreadboard && (o.seatedBreadboardId === drag.objectId || o.seated?.breadboardId === drag.objectId)){
            const startChildPos = drag.childInitialPositions?.[o.id] || o.position;
            return {
              ...o,
              position: [
                Math.round((startChildPos[0] + actualDeltaX) * 100000) / 100000,
                Math.round((startChildPos[1] + actualDeltaY) * 100000) / 100000,
                startChildPos[2]
              ]
            };
          }
          return o;
        }));
      } else if(drag.mode === "object-rotate"){
        const dx = e.clientX - drag.startPointerX;
        let angle = drag.startObjRot[2] + dx * 0.02;
        if(e.shiftKey){
          const step = Math.PI / 12; // 15 deg snap
          angle = Math.round(angle / step) * step;
        }
        const deltaAngle = angle - drag.startObjRot[2];
        const bbCenterX = drag.startObjPos?.[0] || 0;
        const bbCenterY = drag.startObjPos?.[1] || 0;

        setScene(prevScene => prevScene.map(o => {
          if(o.id === drag.objectId) return { ...o, rotation: [o.rotation[0], o.rotation[1], angle] };
          if(drag.childInitialStates && (o.seatedBreadboardId === drag.objectId || o.seated?.breadboardId === drag.objectId)){
            const initial = drag.childInitialStates[o.id];
            if(initial){
              const relX = initial.position[0] - bbCenterX;
              const relY = initial.position[1] - bbCenterY;
              const cos = Math.cos(deltaAngle);
              const sin = Math.sin(deltaAngle);
              const newChildX = bbCenterX + relX * cos - relY * sin;
              const newChildY = bbCenterY + relX * sin + relY * cos;
              const newChildRotZ = initial.rotation[2] + deltaAngle;
              return {
                ...o,
                position: [
                  Math.round(newChildX * 100000) / 100000,
                  Math.round(newChildY * 100000) / 100000,
                  initial.position[2]
                ],
                rotation: [initial.rotation[0], initial.rotation[1], newChildRotZ]
              };
            }
          }
          return o;
        }));
      }
    };

    const onPointerUp = (e) => {
      // Release pointer capture
      if(container && e?.pointerId && container.hasPointerCapture(e.pointerId)){
        try { container.releasePointerCapture(e.pointerId); } catch(_) {}
      }

      // Re-enable OrbitControls only if in orbit mode and not in free-look
      const controls = controlsRef.current;
      if(controls && cameraModeRef.current === "orbit" && !freeFlyRef.current?.isLooking){
        controls.enabled = true;
      }

      hidePinMarkers();
      hideSnapIndicator();
      hideDualSnapIndicator();
      potentialDragRef.current = null;

      if(dragRef.current){
        const drag = dragRef.current;
        const currentScene = sceneStateRef.current;

        if(drag.mode === "wire-handle"){
          const candidate = snapCandidateRef.current;
          if(candidate){
            setStatus(`Connected wire to ${candidate.objectName} (${candidate.pinName}).`);
          } else {
            setStatus("Wire endpoint released (free in workspace).");
          }
          changeScene(currentScene);
        } else if(drag.mode === "wire-body"){
          if(drag.fromAttached && drag.toAttached){
            setStatus("Wire endpoints remain anchored to connected pins.");
          } else if(drag.fromAttached || drag.toAttached){
            setStatus("Moved free wire endpoint; pin connection preserved.");
          } else {
            setStatus("Translated wire.");
          }
          changeScene(currentScene);
        } else if(drag.mode === "object-move"){
          if(drag.seatedCandidate){
            setStatus(`Seated LED into breadboard holes ${drag.seatedCandidate.anodeHole} and ${drag.seatedCandidate.cathodeHole}.`);
          } else {
            setStatus("Moved object across workbench.");
          }
          changeScene(currentScene);
        } else if(drag.mode === "object-rotate"){
          setStatus("Rotated object.");
          changeScene(currentScene);
        }

        dragRef.current = null;
        setSnapCandidate(null);
      }
    };

    // Double-click navigation: navigate toward clicked point or frame component without moving or deleting it
    const onDoubleClick = (e) => {
      if(e.button !== 0) return;
      e.preventDefault();

      // Immediately cancel any drag that was triggered by the clicks to prevent moving components
      dragRef.current = null;
      potentialDragRef.current = null;
      hidePinMarkers();
      hideSnapIndicator();

      const camera = cameraRef.current;
      const group = groupRef.current;
      const freeFly = freeFlyRef.current;
      if(!camera || !group || !freeFly) return;

      const rect = container.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(x, y), camera);

      // Check if a component was double-clicked
      const intersects = raycaster.intersectObjects(group.children, true);
      const objectHit = intersects.find(hit => {
        let cur = hit.object;
        while(cur && cur !== group){
          if(cur.userData?.objectId) return true;
          cur = cur.parent;
        }
        return false;
      });

      if(objectHit){
        let cur = objectHit.object;
        while(cur && !cur.userData?.objectId) cur = cur.parent;
        const objId = cur.userData.objectId;
        const obj = sceneStateRef.current.find(o => o.id === objId);
        if(obj){
          setSelected(objId);
          const isEcad = mode === "ECAD";
          const compPos = new THREE.Vector3(...obj.position);

          if(freeFly.mode === "free"){
            let curDir = camera.position.clone().sub(compPos);
            if(curDir.lengthSq() < 0.0001) curDir.set(0, -1, 0.6);
            curDir.normalize();
            const dist = isEcad ? 0.16 : 1.2;
            const destPos = compPos.clone().addScaledVector(curDir, dist);
            destPos.z = Math.max(destPos.z, compPos.z + (isEcad ? 0.06 : 0.4));
            freeFly.animateTo(destPos, compPos, 0.38);
          } else {
            let curOffset = camera.position.clone().sub(controlsRef.current?.target || compPos);
            const dist = Math.min(isEcad ? 0.35 : 4.0, Math.max(isEcad ? 0.12 : 0.8, curOffset.length()));
            if(curOffset.lengthSq() < 0.0001) curOffset.set(0.1, -0.1, 0.1);
            curOffset.normalize();
            const destPos = compPos.clone().addScaledVector(curOffset, dist);
            freeFly.animateTo(destPos, compPos, 0.38);
          }
          setStatus(`Focused view on ${obj.name}.`);
          return;
        }
      }

      // Empty space -> navigate toward clicked point on workbench plane
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
      const hitPoint = new THREE.Vector3();
      if(raycaster.ray.intersectPlane(plane, hitPoint)){
        const isEcad = mode === "ECAD";
        if(freeFly.mode === "free"){
          let curDir = camera.position.clone().sub(hitPoint);
          if(curDir.lengthSq() < 0.0001) curDir.set(0, -1, 0.6);
          curDir.normalize();
          const dist = isEcad ? 0.20 : 1.5;
          const destPos = hitPoint.clone().addScaledVector(curDir, dist);
          destPos.z = Math.max(destPos.z, isEcad ? 0.08 : 0.6);
          freeFly.animateTo(destPos, hitPoint, 0.38);
        } else {
          const offset = camera.position.clone().sub(controlsRef.current?.target || hitPoint);
          const destPos = hitPoint.clone().add(offset);
          freeFly.animateTo(destPos, hitPoint, 0.38);
        }
        setStatus(`Navigated to (${hitPoint.x.toFixed(2)}, ${hitPoint.y.toFixed(2)}).`);
      }
    };

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);

    return ()=>{
      container.removeEventListener("pointermove", onCanvasPointerMove);
      container.removeEventListener("pointerleave", onCanvasPointerLeave);
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  },[]);

  // Keyboard shortcuts: Delete, Duplicate (Ctrl+D), Undo (Ctrl+Z), Redo (Ctrl+Y), Deselect (Esc), Tools (V, M, R, W)
  useEffect(()=>{
    const onKeyDown = (e) => {
      if(["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;

      if(e.key === "Delete" || e.key === "Backspace"){
        if(selected){
          e.preventDefault();
          changeScene(s => s.filter(o => o.id !== selected));
          setSelected(null);
          setStatus("Deleted selected object.");
        }
      } else if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d"){
        e.preventDefault();
        if(selectedObj){
          const isEcad = mode === "ECAD" || (selectedObj.size && selectedObj.size[0] < 0.3);
          const targetPos = findAvailableWorkbenchPlacement(selectedObj.position, selectedObj.size || [0.05, 0.05, 0.01], sceneStateRef.current, isEcad);
          const dup = makeObject(selectedObj.type, {
            ...selectedObj,
            name: `${selectedObj.name} (Copy)`,
            position: targetPos
          });
          changeScene(s => [...s, dup]);
          setSelected(dup.id);
          setStatus(`Duplicated ${selectedObj.name}.`);
        }
      } else if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z"){
        e.preventDefault();
        if(e.shiftKey) redoScene();
        else undoScene();
      } else if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y"){
        e.preventDefault();
        redoScene();
      } else if(e.key === "Escape"){
        setSelected(null);
        setSelectedPin(null);
        hidePinMarkers();
        hideSnapIndicator();
        setStatus("Deselected.");
      } else if(e.key.toLowerCase() === "l" && !e.ctrlKey && !e.metaKey){
        setShowPinLabels(v => !v);
        setStatus(`Pin labels ${!showPinLabelsRef.current ? "visible" : "hidden"}.`);
      } else if(e.key.toLowerCase() === "v"){
        setTool("select");
      } else if(e.key.toLowerCase() === "m"){
        setTool("move");
      } else if(e.key.toLowerCase() === "r"){
        setTool("rotate");
      } else if(e.key.toLowerCase() === "w"){
        const flightActive = cameraModeRef.current === "free" || freeFlyRef.current?.isLooking;
        if(!flightActive){
          setTool("wire");
        }
      } else if(e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey){
        changeView("fit");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return ()=>window.removeEventListener("keydown", onKeyDown);
  },[selected,selectedObj]);

  const applyResult=r=>{
    setStatus(r.message);
    if(r.kind==="create"){changeScene(s=>[...s,r.object]);setSelected(r.object.id);}
    if(r.kind==="update"){
      changeScene(s=>s.map(o=>{
        if(o.id!==r.id)return o;
        const patch={...r.patch};
        if(patch.size)patch.position=[o.position[0],o.position[1],o.position[2]+(patch.size[2]-o.size[2])/2];
        return {...o,...patch};
      }));
      setSelected(r.id);
    }
    if(r.kind==="delete"){changeScene(s=>s.filter(o=>o.id!==r.id));setSelected(null);}
    if(r.kind==="select")setSelected(r.id);
    if(r.kind==="clear"){changeScene([]);changeConnections([]);setSelected(null);}
    if(r.kind==="connect"){
      const validation=validateConnection(r.connection,sceneStateRef.current,connectionsStateRef.current);
      if(!validation.valid){
        setStatus(`Cannot connect: ${validation.error}`);
        return;
      }
      const wireObj = makeObject("wire", {
        id: validation.connection.id,
        name: `Wire (${validation.connection.from.terminal} → ${validation.connection.to.terminal})`,
        color: validation.connection.color,
        from: validation.connection.from,
        to: validation.connection.to
      });
      changeScene(s=>[...s, wireObj]);
      setSelected(wireObj.id);
      setStatus(r.message||"Created wire connection.");
    }
    if(r.kind==="disconnect"){
      changeScene(s=>s.filter(o=>o.id!==r.id));
      changeConnections(c=>c.filter(conn=>conn.id!==r.id));
      setStatus(r.message||"Removed wire connection.");
    }
    if(r.kind==="build_circuit"){
      const plan = r.plan;
      const currentScene = sceneStateRef.current;
      const newObjects = [];
      const existingMap = new Map();

      for (const comp of plan.components) {
        const existing = currentScene.find(o => o.id === comp.id || (comp.reused && o.type === comp.type));
        if (existing) {
          existingMap.set(comp.role || comp.type, existing.id);
        } else {
          const newObj = makeObject(comp.type, {
            id: comp.id,
            name: comp.name,
            position: comp.position,
            rotation: comp.rotation,
            size: comp.size,
            color: comp.color,
            resistance: comp.resistance,
            material: comp.material,
            seated: comp.seated,
            seatedBreadboardId: comp.seatedBreadboardId || comp.seated?.breadboardId,
            seatedHoles: comp.seatedHoles || (comp.seated ? { anode: comp.seated.anodeHole, cathode: comp.seated.cathodeHole } : null)
          });
          newObjects.push(newObj);
          existingMap.set(comp.role || comp.type, newObj.id);
        }
      }

      // Map connections to actual object IDs
      const newWires = [];
      for (const conn of plan.connections) {
        const fromId = conn.from.objectId || existingMap.get(conn.from.componentRole);
        const toId = conn.to.objectId || existingMap.get(conn.to.componentRole);
        const wireObj = makeObject("wire", {
          id: conn.id,
          name: conn.name,
          color: conn.color,
          from: { objectId: fromId, terminal: conn.from.terminal },
          to: { objectId: toId, terminal: conn.to.terminal }
        });
        newWires.push(wireObj);
      }

      // Merge into scene
      const nextScene = [
        ...currentScene.filter(o => o.type !== "wire" || !newWires.some(w => w.id === o.id)),
        ...newObjects,
        ...newWires
      ];
      const nextConns = deriveConnectionsFromScene(nextScene);

      changeScene(nextScene);
      changeConnections(nextConns);

      // Run circuit validation
      const validation = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
      setValidationResult(validation);
      setShowValidationPanel(true);

      // Store circuit state & Arduino code
      setArduinoCode(plan.code);
      const stateObj = {
        plan,
        parameters: { ...plan.parameters },
        components: plan.components.map(c => ({ ...c, id: existingMap.get(c.role || c.type) || c.id })),
        wires: newWires.map(w => w.id)
      };
      setCircuitState(stateObj);
      circuitStateRef.current = stateObj;

      if (validation.hasErrors) {
        setStatus(`Circuit assembled with ${validation.summary.errorCount} electrical error(s). Review validation panel.`);
      } else {
        setStatus(`Assembled 3D blinking LED circuit (Pin ${plan.parameters.pin}, ${plan.parameters.resistorOhms}Ω). Electrical validation: PASSED. Generated matching Arduino C++ sketch. Visual 3D circuit modeled & validated; physical hardware upload or simulation not run.`);
      }
      return;
    }

    if(r.kind==="diagnose_circuit"){
      const diag = r.diagnosis;
      if (diag) {
        setStatus(diag.explanation || r.message);
        setShowValidationPanel(true);
      } else {
        setStatus(r.message);
      }
      return;
    }

    if(r.kind==="explain" || r.kind==="clarify"){
      setStatus(r.message);
      return;
    }

    if(r.kind==="modify_circuit"){
      const mod = r.modification;
      const mType = mod.type || mod.kind;

      if (mType === "timing") {
        setArduinoCode(mod.code);
        setCircuitState(s => {
          const next = { ...(s || {}), parameters: { ...mod.parameters } };
          circuitStateRef.current = next;
          return next;
        });
        setStatus(mod.message);
        return;
      }

      if (mType === "update_resistor_value") {
        const currentScene = sceneStateRef.current;
        const nextScene = currentScene.map(o => {
          if (o.type === "resistor" || o.id === mod.componentId) {
            return {
              ...o,
              resistance: mod.newResistance,
              name: `${mod.newResistance}Ω Resistor`
            };
          }
          return o;
        });
        if (mod.updatedCode) setArduinoCode(mod.updatedCode);
        if (mod.updatedParams) {
          setCircuitState(s => {
            const next = { ...(s || {}), parameters: { ...mod.updatedParams } };
            circuitStateRef.current = next;
            return next;
          });
        }
        changeScene(nextScene);
        const nextConns = deriveConnectionsFromScene(nextScene);
        const validation = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
        setValidationResult(validation);
        setShowValidationPanel(true);
        setStatus(mod.message);
        return;
      }

      if (mType === "move_wire_endpoint") {
        const currentScene = sceneStateRef.current;
        const targetWire = currentScene.find(o => o.id === mod.wireId);
        if (targetWire) {
          const updatedFrom = mod.movingEndpoint === "from" ? { ...mod.newEndpoint } : { ...mod.preservedEndpoint };
          const updatedTo = mod.movingEndpoint === "to" ? { ...mod.newEndpoint } : { ...mod.preservedEndpoint };
          const nextScene = currentScene.map(o => {
            if (o.id === mod.wireId) {
              return {
                ...o,
                from: updatedFrom,
                to: updatedTo,
                name: `Wire (${updatedFrom.terminal} → ${updatedTo.terminal})`
              };
            }
            return o;
          });
          changeScene(nextScene);
          const nextConns = deriveConnectionsFromScene(nextScene);
          const validation = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
          setValidationResult(validation);
          setShowValidationPanel(true);
          setStatus(mod.message);
        }
        return;
      }

      if (mType === "add_button") {
        const currentScene = sceneStateRef.current;
        const newObjs = [];
        for (const comp of (mod.newComponents || [])) {
          if (!currentScene.some(o => o.id === comp.id)) {
            newObjs.push(makeObject(comp.type, comp));
          }
        }
        const newWires = [];
        for (const conn of (mod.newWires || [])) {
          newWires.push(makeObject("wire", {
            id: conn.id,
            name: conn.name,
            color: conn.color,
            from: conn.from,
            to: conn.to
          }));
        }
        const nextScene = [...currentScene, ...newObjs, ...newWires];
        changeScene(nextScene);

        const nextConns = deriveConnectionsFromScene(nextScene);
        const validation = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
        setValidationResult(validation);
        setShowValidationPanel(true);

        if (mod.code) setArduinoCode(mod.code);
        if (mod.parameters) {
          setCircuitState(s => {
            const next = { ...(s || {}), parameters: { ...mod.parameters } };
            circuitStateRef.current = next;
            return next;
          });
        }
        setStatus(mod.message);
        return;
      }

      if (mType === "add_component") {
        const currentScene = sceneStateRef.current;
        const newObjs = (mod.newComponents || []).map(comp => makeObject(comp.type, comp));
        const nextScene = [...currentScene, ...newObjs];
        changeScene(nextScene);
        const nextConns = deriveConnectionsFromScene(nextScene);
        const validation = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
        setValidationResult(validation);
        setStatus(mod.message);
        return;
      }

      if (mType === "remove_component") {
        const currentScene = sceneStateRef.current;
        const removedWireSet = new Set(mod.removedWires || []);
        const nextScene = currentScene.filter(o => o.id !== mod.componentId && !removedWireSet.has(o.id));
        changeScene(nextScene);
        const nextConns = deriveConnectionsFromScene(nextScene);
        const validation = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
        setValidationResult(validation);

        if (mod.updatedCode) setArduinoCode(mod.updatedCode);
        if (mod.updatedParams) {
          setCircuitState(s => {
            const next = { ...(s || {}), parameters: { ...mod.updatedParams } };
            circuitStateRef.current = next;
            return next;
          });
        }
        setStatus(mod.message);
        return;
      }

      if (mType === "move_led") {
        const currentScene = sceneStateRef.current;
        const nextScene = currentScene.map(o => {
          if (o.id === mod.componentId) {
            return {
              ...o,
              position: mod.position,
              rotation: mod.rotation,
              seated: {
                ...(o.seated || {}),
                breadboardId: mod.breadboardId || o.seated?.breadboardId || o.seatedBreadboardId,
                anodeHole: mod.anodeHole,
                cathodeHole: mod.cathodeHole
              },
              seatedBreadboardId: mod.breadboardId || o.seated?.breadboardId || o.seatedBreadboardId,
              seatedHoles: {
                anode: mod.anodeHole,
                cathode: mod.cathodeHole
              }
            };
          }
          return o;
        });

        // Update wire endpoints connected to the LED
        const updatedLed = nextScene.find(o => o.id === mod.componentId);
        const finalScene = nextScene.map(o => {
          if (o.type !== "wire") return o;
          let changed = false;
          let newFrom = o.from;
          let newTo = o.to;
          if (o.from?.objectId === mod.componentId) {
            newFrom = { ...o.from, position: getTerminalWorldPosition(updatedLed, o.from.terminal) };
            changed = true;
          }
          if (o.to?.objectId === mod.componentId) {
            newTo = { ...o.to, position: getTerminalWorldPosition(updatedLed, o.to.terminal) };
            changed = true;
          }
          return changed ? { ...o, from: newFrom, to: newTo } : o;
        });

        changeScene(finalScene);
        const nextConns = deriveConnectionsFromScene(finalScene);
        const validation = validateCircuit({ scene: finalScene, connections: nextConns }, { profile: "circuit" });
        setValidationResult(validation);
        setStatus(mod.message);
        return;
      }

      if (mType === "move_resistor") {
        const currentScene = sceneStateRef.current;
        const nextScene = currentScene.map(o => {
          if (o.id === mod.componentId) {
            return {
              ...o,
              position: mod.position,
              rotation: mod.rotation,
              size: mod.size || o.size,
              seated: {
                ...(o.seated || {}),
                breadboardId: mod.breadboardId || o.seated?.breadboardId || o.seatedBreadboardId,
                holeA: mod.holeA,
                holeB: mod.holeB,
                t1Hole: mod.holeA,
                t2Hole: mod.holeB
              },
              seatedBreadboardId: mod.breadboardId || o.seated?.breadboardId || o.seatedBreadboardId,
              seatedHoles: {
                t1: mod.holeA,
                t2: mod.holeB,
                holeA: mod.holeA,
                holeB: mod.holeB
              }
            };
          }
          return o;
        });

        const updatedRes = nextScene.find(o => o.id === mod.componentId);
        const finalScene = nextScene.map(o => {
          if (o.type !== "wire") return o;
          let changed = false;
          let newFrom = o.from;
          let newTo = o.to;
          if (o.from?.objectId === mod.componentId) {
            newFrom = { ...o.from, position: getTerminalWorldPosition(updatedRes, o.from.terminal) };
            changed = true;
          }
          if (o.to?.objectId === mod.componentId) {
            newTo = { ...o.to, position: getTerminalWorldPosition(updatedRes, o.to.terminal) };
            changed = true;
          }
          return changed ? { ...o, from: newFrom, to: newTo } : o;
        });

        changeScene(finalScene);
        const nextConns = deriveConnectionsFromScene(finalScene);
        const validation = validateCircuit({ scene: finalScene, connections: nextConns }, { profile: "circuit" });
        setValidationResult(validation);
        setStatus(mod.message);
        return;
      }

      if (mType === "route_wire") {
        const currentScene = sceneStateRef.current;
        const nextScene = currentScene.map(o => {
          if (o.id === mod.wireId) {
            return { ...o, routing: mod.routing };
          }
          return o;
        });
        changeScene(nextScene);
        setStatus(mod.message);
        return;
      }

      if (mType === "update_component_property") {
        const currentScene = sceneStateRef.current;
        const nextScene = currentScene.map(o => {
          if (o.id === mod.componentId) {
            return { ...o, [mod.property]: mod.value };
          }
          return o;
        });
        changeScene(nextScene);
        setStatus(mod.message);
        return;
      }

      if (mType === "connect_terminals") {
        const currentScene = sceneStateRef.current;
        const newWireObj = makeObject("wire", mod.newWire);
        const nextScene = [...currentScene, newWireObj];
        changeScene(nextScene);
        const nextConns = deriveConnectionsFromScene(nextScene);
        const validation = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
        setValidationResult(validation);
        setStatus(mod.message);
        return;
      }

      if (mType === "execute_repair") {
        const currentScene = sceneStateRef.current;
        let nextScene = [...currentScene];

        if (mod.repairType === "reconnect_misrouted_wire") {
          nextScene = currentScene.map(o => {
            if (o.id === mod.wireId) {
              const updatedFrom = mod.movingEndpoint === "from" ? { ...mod.newEndpoint } : { ...o.from };
              const updatedTo = mod.movingEndpoint === "to" ? { ...mod.newEndpoint } : { ...o.to };
              return {
                ...o,
                from: updatedFrom,
                to: updatedTo,
                name: `Wire (${updatedFrom.terminal} → ${updatedTo.terminal})`
              };
            }
            return o;
          });
        } else if (mod.repairType === "add_ground_wire" && mod.newWires) {
          const wireObjs = mod.newWires.map(w => makeObject("wire", w));
          nextScene = [...nextScene, ...wireObjs];
        }

        changeScene(nextScene);
        const nextConns = deriveConnectionsFromScene(nextScene);
        const validation = validateCircuit({ scene: nextScene, connections: nextConns }, { profile: "circuit" });
        setValidationResult(validation);
        setShowValidationPanel(true);
        setStatus(mod.message);
        return;
      }

      if (mType === "repair_unnecessary") {
        setStatus(mod.message);
        return;
      }

      setStatus(mod.message || "Applied circuit modification.");
      return;
    }

    if(r.kind==="undo")undoScene();
    if(r.kind==="redo")redoScene();
    if(r.kind==="mode")setMode(r.mode);
    if(r.kind==="view")changeView(r.view);
    if(r.kind==="camera_mode")toggleCameraMode(r.mode);
    if(r.kind==="export")runExport(r.format);
  };

  const executeCommand=async(text)=>{
    const currentScene = sceneStateRef.current;
    const context={
      allowAI: aiOn,
      selectedId: selected,
      connections: connectionsStateRef.current,
      circuitState: circuitStateRef.current
    };
    let r=interpretCommand(text,currentScene,makeObject,context);
    if(r.kind==="ask-ai"){
      setStatus(r.message);
      const intent=await askFallback(text);
      r=intent
        ? interpretCommand(text,sceneStateRef.current,makeObject,{...context,intent})
        : {kind:"none",message:"I'm not sure what you meant. Try “help”."};
    }
    applyResult(r);
  };
  executeCommandRef.current = executeCommand;

  const runPrompt=async()=>{
    await executeCommand(prompt);
    setPrompt("");
  };

  const startVoice=()=>{
    const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!SR){setStatus("Speech recognition is not supported by this browser. Try Chrome/Edge.");return;}
    const rec=new SR(); rec.lang=navigator.language||"en-US"; rec.interimResults=false;
    rec.onstart=()=>setStatus("Listening…");
    rec.onresult=e=>{const t=e.results[0][0].transcript;setPrompt(t);setStatus("Voice captured. Press Generate.");};
    rec.onerror=e=>setStatus(`Voice input failed: ${e.error||"permission or network error"}.`);
    try{rec.start();}catch(error){setStatus(`Voice input could not start: ${error.message}`);}
  };

  const updateSelected=(patch)=>{
    if(!selectedObj)return;
    if(patch.size&&(!patch.size.every(Number.isFinite)||patch.size.some(v=>v<=0||v>100))){
      setStatus("Dimensions must be positive values no larger than 100 m.");
      return;
    }
    if(patch.position&&(!patch.position.every(Number.isFinite)||patch.position.some(v=>Math.abs(v)>10000))){
      setStatus("Position values must be finite and within 10,000 m.");
      return;
    }
    if(patch.rotation&&!patch.rotation.every(Number.isFinite)){
      setStatus("Rotation values must be finite.");
      return;
    }
    if(patch.name!==undefined&&!patch.name.trim()){
      setStatus("Object names cannot be empty.");
      return;
    }
    changeScene(s=>s.map(o=>{
      if(o.id!==selectedObj.id)return o;
      const nextPatch={...patch};
      if(nextPatch.size)nextPatch.position=[o.position[0],o.position[1],o.position[2]+(nextPatch.size[2]-o.size[2])/2];
      return {...o,...nextPatch};
    }));
  };

  const saveProject=()=>downloadText(JSON.stringify({format:"CADVoice",version:1,mode,scene,connections},null,2),"design.cadvoice","application/json");
  const openProject=(e)=>{
    const file=e.target.files?.[0]; if(!file)return;
    if(file.size>10*1024*1024){setStatus("Project files must be smaller than 10 MB.");e.target.value="";return;}
    const r=new FileReader();
    r.onerror=()=>setStatus("Could not read the selected project file.");
    r.onload=()=>{
      try{
        const project=validateProject(JSON.parse(r.result));
        changeScene(project.scene);
        connectionsStateRef.current=project.connections||[];
        setConnections(project.connections||[]);
        setMode(project.mode);setSelected(null);setStatus("Project opened locally.");
        setTimeout(()=>changeView("fit"), 50);
      }catch(error){setStatus(`Invalid .cadvoice project file: ${error.message}`);}
    };
    r.readAsText(file);
    e.target.value="";
  };

  const loadSample=async()=>{
    try{
      const response=await fetch("/examples/arduino-demo.cadvoice");
      if(!response.ok)throw new Error(`Sample request failed (${response.status}).`);
      const project=validateProject(await response.json());
      changeScene(project.scene);
      connectionsStateRef.current=project.connections||[];
      setConnections(project.connections||[]);
      setMode(project.mode);setSelected(project.scene[0]?.id||null);setStatus("Loaded Arduino UNO R3 sample scene.");
      setTimeout(()=>changeView("fit"), 50);
    }catch(error){setStatus(`Could not load sample: ${error.message}`);}
  };

  const exportFile=async(kind)=>{
    setExportOpen(false);
    if(kind==="openscad"){downloadText(sceneToOpenSCAD(scene),"design.scad");return;}
    if(kind==="cadquery"){downloadText(sceneToCadQuery(scene),"design.py");return;}
    if(kind==="openjscad"){downloadText(sceneToOpenJSCAD(scene),"design.js");return;}
    if(kind==="json"){downloadText(JSON.stringify({format:"CADVoice",version:1,scene,connections},null,2),"design.cadvoice","application/json");return;}
    if(kind==="bom"){
      const counts={}; scene.filter(o=>["arduino","pcb","resistor","led","mcu","wire"].includes(o.type)).forEach(o=>counts[o.name]=(counts[o.name]||0)+1);
      const csvField=value=>`"${String(value).replace(/^[=+\-@]/,"'$&").replace(/"/g,'""')}"`;
      const csv="Part,Quantity\r\n"+Object.entries(counts).map(([k,v])=>`${csvField(k)},${v}`).join("\r\n");
      downloadText(csv, "bom.csv","text/csv");return;
    }
    if(kind==="stl"){
      const {STLExporter}=await import("three/examples/jsm/exporters/STLExporter.js");
      const group=new THREE.Group(); scene.filter(o=>o.type!=="wire").forEach(o=>group.add(createMesh(o, scene))); const data=new STLExporter().parse(group,{binary:true}); downloadBlob(new Blob([data],{type:"model/stl"}),"design.stl");return;
    }
    if(kind==="obj"){
      const {OBJExporter}=await import("three/examples/jsm/exporters/OBJExporter.js");
      const group=new THREE.Group(); scene.filter(o=>o.type!=="wire").forEach(o=>group.add(createMesh(o, scene))); downloadText(new OBJExporter().parse(group),"design.obj");return;
    }
    if(kind==="glb"){
      const {GLTFExporter}=await import("three/examples/jsm/exporters/GLTFExporter.js");
      const group=new THREE.Group(); scene.filter(o=>o.type!=="wire").forEach(o=>group.add(createMesh(o, scene)));
      try{
        new GLTFExporter().parse(group,(result)=>downloadBlob(new Blob([result],{type:"model/gltf-binary"}),"design.glb"),error=>setStatus(`GLB export failed: ${error.message}`),{binary:true});
      }catch(error){setStatus(`GLB export failed: ${error.message}`);}
      return;
    }
    if(kind==="png"){
      const canvas=rendererRef.current?.domElement; if(canvas){const a=document.createElement("a");a.href=canvas.toDataURL("image/png");a.download="design.png";a.click();}return;
    }
    if(kind==="pdf"){
      const {jsPDF}=await import("jspdf");
      const pdf=new jsPDF(); pdf.setFontSize(20);pdf.text("CADVoice Design",20,25);pdf.setFontSize(11);
      pdf.text(`Objects: ${scene.length}`,20,38); pdf.text(`Mode: ${mode}`,20,46);
      scene.forEach((o,i)=>{
        const index=i%24;
        if(i>0&&index===0)pdf.addPage();
        const y=(index===0&&i>0?18:58)+index*9;
        const line=pdf.splitTextToSize(`${o.name} | ${o.type} | ${o.size.map(v=>Math.round(v*1000)).join(" × ")} mm | ${o.material}`,170);
        pdf.text(line,20,y);
      });
      pdf.save("design.pdf");return;
    }
    if(kind==="ecad-json"){
      downloadText(JSON.stringify({
        format:"CADVoice-ECAD",
        version:1,
        board:scene.find(o=>["pcb","arduino"].includes(o.type))||null,
        components:scene.filter(o=>["resistor","led","mcu"].includes(o.type)),
        wires:scene.filter(o=>o.type==="wire"),
        connections
      },null,2),"ecad.json","application/json");
    }
  };
  const runExport=kind=>exportFile(kind).catch(error=>setStatus(`Export failed: ${error.message}`));

  useEffect(()=>{
    if(scriptLang==="openscad")setScript(sceneToOpenSCAD(scene));
    if(scriptLang==="cadquery")setScript(sceneToCadQuery(scene));
    if(scriptLang==="openjscad")setScript(sceneToOpenJSCAD(scene));
    if(scriptLang==="autolisp")setScript("; CADVoice AutoLISP export placeholder\n; Use the scene dimensions/coordinates below as input for AutoCAD automation.\n"+scene.map(o=>`; ${o.name}: ${o.size.map(v=>Math.round(v*1000)).join(" x ")} mm @ ${o.position.map(v=>Math.round(v*1000)).join(", ")} mm`).join("\n"));
  },[scene,scriptLang]);

  const clear=()=>{changeScene([]);changeConnections([]);setSelected(null);setStatus("New empty scene.");};

  useEffect(()=>{
    if(new URLSearchParams(window.location.search).get("example")==="arduino")loadSample();
  },[]);

  // Calculate length for wire in properties
  const wireLengthMm = useMemo(()=>{
    if(!selectedObj || selectedObj.type !== "wire") return null;
    const coords = getWireWorldCoordinates(selectedObj, scene);
    if(!coords) return null;
    const p1 = new THREE.Vector3(...coords.from);
    const p2 = new THREE.Vector3(...coords.to);
    return (p1.distanceTo(p2) * 1000).toFixed(1);
  },[selectedObj, scene]);

  return <div className="app">
    <header className="topbar">
      <div className="brand"><span className="logo">⌁</span><div><b>CADVoice</b><small>Spatial CAD / ECAD Workbench</small></div></div>
      <div className="top-actions">
        <button onClick={clear}>New</button>
        <button onClick={loadSample}>Example</button>
        <label className="button">Open<input type="file" accept=".cadvoice,.json" hidden onChange={openProject}/></label>
        <button onClick={saveProject}>Save</button>
        <div className="export-wrap"><button className="primary" onClick={()=>setExportOpen(v=>!v)}>Export ▾</button>{exportOpen&&<div className="export-menu">
          <strong>CAD / 3D</strong><button onClick={()=>runExport("stl")}>STL — 3D printing</button><button onClick={()=>runExport("obj")}>OBJ — 3D model</button><button onClick={()=>runExport("glb")}>GLB — web/3D</button>
          <strong>Code</strong><button onClick={()=>runExport("openscad")}>OpenSCAD (.scad)</button><button onClick={()=>runExport("cadquery")}>Python / CadQuery (.py)</button><button onClick={()=>runExport("openjscad")}>OpenJSCAD (.js)</button><button onClick={()=>runExport("autolisp")}>AutoLISP notes (.lsp)</button>
          <strong>Document</strong><button onClick={()=>runExport("pdf")}>PDF — design summary</button><button onClick={()=>runExport("png")}>PNG — canvas</button>
          <strong>ECAD / Project</strong><button onClick={()=>runExport("ecad-json")}>ECAD JSON</button><button onClick={()=>runExport("bom")}>BOM CSV</button><button onClick={()=>runExport("json")}>CADVoice project</button>
        </div>}</div>
      </div>
    </header>

    <div className="modebar">
      <div className="mode-switch">
        <button className={mode==="CAD"?"active":""} onClick={()=>setMode("CAD")}>📐 CAD</button>
        <button className={mode==="ECAD"?"active":""} onClick={()=>setMode("ECAD")}>⚡ ECAD</button>
      </div>
      <span className="status" role="status" aria-live="polite">{status}</span>
    </div>

    <main className="workspace">
      <aside className="left-panel">
        <h3>Tools</h3>
        <button onClick={undoScene} aria-label="Undo the last scene change">↶ Undo</button>
        <button onClick={redoScene} aria-label="Redo the last scene change">↷ Redo</button>
        <button onClick={()=>spawnComponent("cube")}>＋ Cube</button>
        <button onClick={()=>spawnComponent("cylinder")}>＋ Cylinder</button>
        <button onClick={()=>spawnComponent("sphere")}>＋ Sphere</button>
        <hr/>
        <h3>Presets</h3>
        {["laptop","table","chair","desk","lamp","wall"].map(t=><button key={t} onClick={()=>spawnComponent(t)}>＋ {t[0].toUpperCase()+t.slice(1)}</button>)}
        {mode==="ECAD"&&<>
          <hr/>
          <h3>ECAD Workbench</h3>
          {["arduino","breadboard","resistor","led","pcb","mcu"].map(t=><button key={t} onClick={()=>spawnComponent(t)}>＋ {t==="arduino"?"Arduino UNO R3":t==="breadboard"?"Breadboard":t.toUpperCase()}</button>)}
          <button onClick={()=>spawnComponent("wire")}>＋ Jumper Wire</button>
          <button
            className="validate-circuit-btn"
            onClick={()=>runCircuitValidation()}
            title="Analyze circuit topology and validate electrical rules"
          >
            <span>⚡ Validate Circuit</span>
            {validationResult && (
              <span className={`validation-badge ${validationResult.hasErrors ? "badge-error" : validationResult.hasWarnings ? "badge-warning" : "badge-ok"}`}>
                {validationResult.hasErrors ? `${validationResult.summary.errorCount} ERR` : validationResult.hasWarnings ? `${validationResult.summary.warningCount} WARN` : "PASS"}
              </span>
            )}
          </button>
        </>}
        <hr/>
        <h3>Objects ({scene.length})</h3>
        <div className="object-list">
          {scene.map(o=><button className={selected===o.id?"selected":""} key={o.id} onClick={()=>setSelected(o.id)}>
            {o.type === "wire" ? `⌁ ${o.name}` : o.name}
          </button>)}
        </div>
      </aside>

      <section className="center">
        <div className="viewport" ref={canvasRef}>
          <div className="viewport-toolbar">
            <button className={tool==="select"?"active":""} onClick={()=>setTool("select")} title="Select Object (V)">🖱️ Select</button>
            <button className={tool==="move"?"active":""} onClick={()=>setTool("move")} title="Move Object across Workbench (M)">✥ Move</button>
            <button className={tool==="rotate"?"active":""} onClick={()=>setTool("rotate")} title="Rotate Object (R)">↻ Rotate</button>
            <button className={tool==="wire"?"active":""} onClick={()=>setTool("wire")} title="Draw Jumper Wire (W)">⌁ Wire</button>
            <button className={axisLock?"active":""} onClick={()=>setAxisLock(v=>!v)} title="Toggle Axis Lock (X or Y only, or hold Shift while dragging)">{axisLock ? "🔒 Axis Lock" : "🌐 Free Plane"}</button>
            <div className="sep"/>
            <button
              className={`cam-mode-btn ${cameraMode==="free"?"active":""}`}
              onClick={()=>toggleCameraMode()}
              title="Toggle Camera Navigation Mode (Orbit / Free-Fly)"
            >
              {cameraMode === "free" ? "🚀 Free-Fly" : "🎥 Orbit"}
            </button>
            <div className="sep"/>
            <button
              className={`pin-labels-btn ${showPinLabels ? "active" : ""}`}
              onClick={() => setShowPinLabels(v => !v)}
              title="Toggle Physical Pin Labels (L)"
            >
              🏷️ Pin Labels
            </button>
            <div className="sep"/>
            <button onClick={()=>changeView("fit")} title="Fit View (F)">Fit</button>
            <button onClick={()=>changeView("top")} title="Top View">Top</button>
            <button onClick={()=>changeView("front")} title="Front View">Front</button>
            <button onClick={()=>changeView("side")} title="Side View">Side</button>
            <button onClick={()=>changeView("3d")} title="Perspective 3D View">3D</button>

            {simUiState && (
              <>
                <div className="sep"/>
                <div className="sim-viewport-widget" title="Live Circuit Simulation Quick Controls">
                  <button
                    className={`sim-tool-btn ${simUiState.isRunning ? "btn-tool-running" : "btn-tool-paused"}`}
                    onClick={simUiState.isRunning ? handlePause : handlePlay}
                    title={simUiState.isRunning ? "Pause Simulation" : "Resume Simulation"}
                  >
                    {simUiState.isRunning ? "⏸ Pause" : "▶ Play"}
                  </button>
                  <button
                    className="sim-tool-btn sim-tool-reset"
                    onClick={handleReset}
                    title="Reset Simulation Clock & Pin to Start (Preserves Circuit)"
                  >
                    ⏹ Reset
                  </button>
                  <div className="sim-tool-readout" onClick={() => setShowSimPanel(v => !v)} title="Click to toggle Simulation Panel in sidebar">
                    <span className={`sim-live-indicator ${simUiState.pinState === "HIGH" && simUiState.isRunning ? "live-high" : "live-low"}`} />
                    <span className="sim-tool-pin">{simUiState.pin}: <b>{simUiState.pinState} ({(simUiState.voltage || 0).toFixed(1)}V)</b></span>
                    <span className="sim-tool-current">{simUiState.totalCurrentMa} mA</span>
                  </div>
                  <button
                    className={`sim-tool-toggle ${showSimPanel ? "active" : ""}`}
                    onClick={() => setShowSimPanel(v => !v)}
                    title="Toggle Detailed Simulation Monitor"
                  >
                    ⚡
                  </button>
                </div>
              </>
            )}
          </div>

          {cameraMode === "free" && (
            <div className="cam-hint">
              <span>🚀 <b>Free-Fly:</b> Hold Right-Mouse to look • W/S/A/D fly • E/Q vertical • Double-click navigate</span>
            </div>
          )}

          {snapCandidate && (
            <div className="snap-badge">
              <span className="snap-badge-dot"/>
              Snap target: <b>{snapCandidate.objectName}</b> ({snapCandidate.pinName})
            </div>
          )}

          {hoveredPin && (
            <div
              className="pin-hover-tooltip"
              style={{
                left: Math.min(window.innerWidth - 240, Math.max(10, hoverPos.x + 14)),
                top: Math.min(window.innerHeight - 80, Math.max(10, hoverPos.y - 36))
              }}
            >
              <div className="pin-tooltip-header">
                <span className="pin-dot" style={{ background: getCategoryColor(hoveredPin.category) }} />
                <strong>{hoveredPin.pinName}</strong>
                <span className="pin-id-tag">{hoveredPin.terminal}</span>
              </div>
              <div className="pin-tooltip-body">
                <span>{hoveredPin.functionDescription}</span>
                {hoveredPin.connectionStatus?.isConnected ? (
                  hoveredPin.connectionStatus.isSharedOnly ? (
                    <span className="tooltip-connected">⚡ Shared Node: Connected to {hoveredPin.connectionStatus.otherEnd?.objectName}</span>
                  ) : (
                    <span className="tooltip-connected">⚡ Connected to {hoveredPin.connectionStatus.otherEnd?.objectName}</span>
                  )
                ) : (
                  <span className="tooltip-free">○ Available pin</span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="promptbar">
          <textarea
            aria-label="Natural-language design command"
            value={prompt}
            onChange={e=>setPrompt(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();runPrompt()}}}
            placeholder='Try: "Connect Arduino pin 13 to one terminal of the resistor" or "Add a 220-ohm resistor".'
          />
          <button className="voice" aria-label="Dictate a command" title="Dictate a command" onClick={startVoice}>🎙️</button>
          <button className="generate" onClick={runPrompt}>Generate</button>
        </div>

        <div className="tabs">
          <button className={tab==="visual"?"active":""} onClick={()=>setTab("visual")}>Visual</button>
          <button className={tab==="ai"?"active":""} onClick={()=>setTab("ai")}>AI</button>
          <button className={tab==="script"?"active":""} onClick={()=>setTab("script")}>Script</button>
        </div>

        {tab==="ai"&&<div className="info-panel">
          <b>On-device NLP Intent Engine</b>
          <p>Classifies spatial CAD and ECAD commands locally. Parses pins, terminals, resistance, and wire connections without requiring a network connection.</p>
          <p>Try: “Connect Arduino pin 13 to one terminal of the resistor,” “Connect the other resistor terminal to the LED anode,” or “Move the Arduino to the left.”</p>
        </div>}

        {tab==="script"&&<div className="script-panel">
          <div className="script-toolbar">
            <select value={scriptLang} onChange={e=>setScriptLang(e.target.value)}>
              <option value="openscad">OpenSCAD</option>
              <option value="cadquery">Python / CadQuery</option>
              <option value="openjscad">OpenJSCAD</option>
              <option value="autolisp">AutoLISP</option>
            </select>
            <button onClick={()=>downloadText(script,scriptLang==="cadquery"?"design.py":scriptLang==="openscad"?"design.scad":scriptLang==="openjscad"?"design.js":"design.lsp")}>Download code</button>
          </div>
          <textarea value={script} onChange={e=>setScript(e.target.value)} spellCheck={false}/>
        </div>}
      </section>

      <aside className="right-panel">
        <h3>Properties</h3>

        {showSimPanel && simUiState && (
          <div className="simulation-panel">
            <div className="simulation-panel-header">
              <span className="sim-panel-title">
                ⚡ Circuit Simulation
              </span>
              <div className="sim-panel-header-actions">
                <span className="sim-time-tag">t = {simUiState.timeSeconds}s</span>
                <button
                  onClick={() => setShowSimPanel(false)}
                  title="Hide simulation monitor"
                  className="close-panel-btn"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Play, Pause, Reset Controls Row */}
            <div className="sim-controls-row">
              <button
                className={`sim-btn ${simUiState.isRunning ? "btn-running" : "btn-paused"}`}
                onClick={simUiState.isRunning ? handlePause : handlePlay}
                title={simUiState.isRunning ? "Pause Simulation" : "Resume Simulation"}
              >
                {simUiState.isRunning ? "⏸ Pause" : "▶ Play"}
              </button>
              <button
                className="sim-btn sim-btn-reset"
                onClick={handleReset}
                title="Reset Simulation Clock & Pin to Start (Preserves Circuit)"
              >
                ⏹ Reset
              </button>
              <span className="sim-clock-rate">
                ⏱ {simUiState.delayMs || 1000} ms period
              </span>
            </div>

            {/* Live Pin & Voltage Readout Card */}
            <div className="sim-readout-card">
              <div className="sim-readout-row">
                <div className="sim-readout-item">
                  <span className="sim-label">MCU Pin</span>
                  <span className="sim-val-pin">Arduino {simUiState.pin}</span>
                </div>
                <div className="sim-readout-item">
                  <span className="sim-label">Logic State</span>
                  <span className={`sim-val-state state-${(simUiState.pinState || "low").toLowerCase()}`}>
                    {simUiState.pinState}
                  </span>
                </div>
                <div className="sim-readout-item">
                  <span className="sim-label">Pin Voltage</span>
                  <span className="sim-val-voltage">{(simUiState.voltage || 0).toFixed(1)} V</span>
                </div>
              </div>
            </div>

            {/* Circuit Fault / Health Status Banner */}
            {(() => {
              const hasShort = simUiState.hasShortCircuit || simUiState.powerGndShort;
              const hasOver = simUiState.status === "OVERCURRENT" || (simUiState.overcurrentLeds && simUiState.overcurrentLeds > 0);
              const hasRev = simUiState.status === "REVERSED" || simUiState.leds?.some(l => l.status === "REVERSED");
              const hasDisc = simUiState.status === "DISCONNECTED" || simUiState.leds?.some(l => l.status === "DISCONNECTED");
              const hasShortedLed = simUiState.status === "SHORTED" || simUiState.leds?.some(l => l.status === "SHORTED");

              let bannerClass = "status-running";
              if (hasShort) bannerClass = "status-error";
              else if (hasOver) bannerClass = "status-overcurrent";
              else if (hasRev) bannerClass = "status-reversed";
              else if (hasShortedLed) bannerClass = "status-reversed";
              else if (hasDisc) bannerClass = "status-disconnected";
              else if (!simUiState.isRunning) bannerClass = "status-off";

              return (
                <div className={`sim-status-banner ${bannerClass}`}>
                  {hasShort ? (
                    <span>🚨 Short Circuit Detected — Breaker Tripped</span>
                  ) : hasOver ? (
                    <span>⚠️ Overcurrent Condition — Resistor Missing / Exceeds Rating</span>
                  ) : hasRev ? (
                    <span>⚠️ Reversed Polarity — Diode Blocking Current</span>
                  ) : hasShortedLed ? (
                    <span>⚠️ LED Shorted — Both Leads in Same Node</span>
                  ) : hasDisc ? (
                    <span>○ Open Loop — Incomplete Circuit Path</span>
                  ) : !simUiState.isRunning ? (
                    <span>⏸ Simulation Paused • Total Current: <b>{simUiState.totalCurrentMa} mA</b></span>
                  ) : (
                    <span>✓ Circuit Healthy • Total Current: <b>{simUiState.totalCurrentMa} mA</b></span>
                  )}
                </div>
              );
            })()}

            {/* Live Component Readings */}
            <div className="sim-components-list">
              <div className="sim-section-label">Component Readings</div>
              {simUiState.leds && simUiState.leds.map(led => (
                <div key={led.id} className="sim-comp-row">
                  <div className="sim-comp-header">
                    <span className="sim-led-dot" style={{ background: led.color || "#ef4444" }} />
                    <span className="sim-comp-name">{led.name || "LED"}</span>
                    <span className={`sim-status-pill status-${(led.status || "off").toLowerCase()}`}>
                      {led.isLit ? `ON (${led.currentMa} mA)` : (led.status || "OFF")}
                    </span>
                  </div>
                  <div className="sim-comp-details">
                    <span>Drop: <b>{(led.voltageDrop || 0).toFixed(2)}V</b></span>
                    <span>Series R: <b>{led.seriesResistanceOhms || 0}Ω</b></span>
                  </div>
                </div>
              ))}

              {simUiState.resistors && simUiState.resistors.map(res => (
                <div key={res.id} className="sim-comp-row">
                  <div className="sim-comp-header">
                    <span className="sim-res-badge">R</span>
                    <span className="sim-comp-name">{res.resistance}Ω Resistor</span>
                    <span className="sim-res-current">{res.currentMa} mA</span>
                  </div>
                  <div className="sim-comp-details">
                    <span>Drop: <b>{(res.voltageDrop || 0).toFixed(2)}V</b></span>
                    <span>Dissipation: <b>{res.powerMilliwatts} mW</b></span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {showValidationPanel && validationResult && (
          <div className="validation-panel">
            <div className="validation-panel-header">
              <span style={{ fontWeight: 700, fontSize: "13px", color: "#0f172a", display: "flex", alignItems: "center", gap: "6px" }}>
                ⚡ Circuit Validation
              </span>
              <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
                <button
                  onClick={() => runCircuitValidation()}
                  title="Re-run validation"
                  className="recheck-btn"
                >
                  🔄
                </button>
                <button
                  onClick={() => setShowValidationPanel(false)}
                  title="Close validation panel"
                  className="close-panel-btn"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="validation-profile-bar">
              <span className="detail-label">Profile</span>
              <select
                value={validationProfile}
                onChange={e => {
                  setValidationProfile(e.target.value);
                  runCircuitValidation(e.target.value);
                }}
                className="profile-select"
              >
                <option value="circuit">Circuit Checks (Default)</option>
                <option value="strict">Strict Electrical</option>
                <option value="structural">Structural Only</option>
              </select>
            </div>

            <div className={`validation-summary-bar ${validationResult.hasErrors ? "summary-error" : validationResult.hasWarnings ? "summary-warning" : "summary-ok"}`}>
              {validationResult.hasErrors
                ? `✗ ${validationResult.summary.errorCount} Error(s) Found`
                : validationResult.hasWarnings
                ? `⚠ ${validationResult.summary.warningCount} Warning(s)`
                : `✓ Circuit Sound (${validationResult.summary.totalCount} Findings)`}
            </div>

            <div className="validation-findings-list">
              {validationResult.findings.map((f, i) => (
                <div
                  key={i}
                  className={`validation-finding-item finding-${f.severity}`}
                  onClick={() => {
                    if (f.componentIds && f.componentIds.length > 0) {
                      const targetId = f.componentIds[0];
                      if (sceneStateRef.current.some(o => o.id === targetId)) {
                        setSelected(targetId);
                        if (f.terminalIds && f.terminalIds.length > 0) {
                          const termObj = f.terminalIds[0];
                          setSelectedPin({ objectId: termObj.componentId, terminal: termObj.terminalId });
                        }
                      }
                    }
                  }}
                  title="Click to focus component on workbench"
                >
                  <div className="finding-header">
                    <span className={`finding-sev-pill sev-${f.severity}`}>{f.severity.toUpperCase()}</span>
                    <span className="finding-code">{f.code}</span>
                  </div>
                  <div className="finding-message">{f.message}</div>
                  {f.suggestion && (
                    <div className="finding-suggestion">💡 {f.suggestion}</div>
                  )}
                  {f.componentIds && f.componentIds.length > 0 && (
                    <div className="finding-target">
                      Target: {f.componentIds.map(id => sceneStateRef.current.find(o => o.id === id)?.name || id).join(", ")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {arduinoCode && (
          <div className="arduino-code-panel">
            <div className="arduino-code-header">
              <span style={{ fontWeight: 700, fontSize: "13px", color: "#0f172a", display: "flex", alignItems: "center", gap: "6px" }}>
                ⚡ Arduino Firmware Sketch
              </span>
              <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
                <button
                  onClick={() => {
                    if (navigator.clipboard?.writeText) {
                      navigator.clipboard.writeText(arduinoCode);
                    }
                    setCodeCopied(true);
                    setTimeout(() => setCodeCopied(false), 2000);
                  }}
                  title="Copy sketch to clipboard"
                  className="recheck-btn copy-code-btn"
                >
                  {codeCopied ? "✓ Copied" : "📋 Copy"}
                </button>
                <button
                  onClick={() => setArduinoCode(null)}
                  title="Hide sketch panel"
                  className="close-panel-btn"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="arduino-code-meta">
              <span className="code-pill">Pin {circuitState?.parameters?.pin || "D13"}</span>
              <span className="code-pill">{circuitState?.parameters?.delayMs || 1000} ms</span>
              <span className="code-pill">{circuitState?.parameters?.resistorOhms || 220}Ω</span>
              {circuitState?.parameters?.hasButton && (
                <span className="code-pill button-pill">Button: Pin {circuitState?.parameters?.buttonPin || "D2"}</span>
              )}
            </div>
            <pre className="arduino-code-block">
              <code>{arduinoCode}</code>
            </pre>
          </div>
        )}
        {selectedPin && (() => {
          const pinInfo = getPinDetails(selectedPin.objectId, selectedPin.terminal, scene, connections);
          if (!pinInfo) return null;
          return (
            <div className="pin-inspector-panel">
              <div className="pin-inspector-header">
                <span className="pin-badge" style={{ background: getCategoryColor(pinInfo.category) }}>{pinInfo.terminal}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: "14px", color: "#0f172a" }}>{pinInfo.pinName}</div>
                  <div style={{ fontSize: "11px", color: "#64748b" }}>{pinInfo.objectName} ({pinInfo.componentType})</div>
                </div>
                <button
                  onClick={() => setSelectedPin(null)}
                  title="Deselect pin (Esc)"
                  style={{ border: 0, background: "transparent", cursor: "pointer", fontSize: "16px", color: "#64748b", padding: "2px 6px" }}
                >
                  ✕
                </button>
              </div>

              <div className="pin-details-grid">
                <div className="pin-detail-item">
                  <span className="detail-label">Type / Role</span>
                  <span className="detail-value">{pinInfo.category ? pinInfo.category.toUpperCase() : "GENERAL"}</span>
                </div>
                <div className="pin-detail-item">
                  <span className="detail-label">Voltage</span>
                  <span className="detail-value">{pinInfo.capabilities?.voltage !== undefined ? `${pinInfo.capabilities.voltage}V` : "N/A"}</span>
                </div>
                <div className="pin-detail-item">
                  <span className="detail-label">Status</span>
                  <span className={`detail-value ${pinInfo.connectionStatus?.isConnected ? "status-connected" : "status-free"}`}>
                    {pinInfo.connectionStatus?.isConnected ? (pinInfo.connectionStatus.isSharedOnly ? "Shared Node" : "Connected") : "Available"}
                  </span>
                </div>
                <div className="pin-detail-item">
                  <span className="detail-label">Direction</span>
                  <span className="detail-value">{pinInfo.capabilities?.direction || "Bidirectional"}</span>
                </div>
                {pinInfo.capabilities?.nodeId && (
                  <div className="pin-detail-item" style={{ gridColumn: "span 2" }}>
                    <span className="detail-label">Internal Node</span>
                    <span className="detail-value" style={{ fontFamily: "monospace", fontSize: "11px", color: "#0284c7" }}>
                      {pinInfo.capabilities.nodeId}
                    </span>
                  </div>
                )}
              </div>

              {pinInfo.capabilitiesList && pinInfo.capabilitiesList.length > 0 && (
                <div style={{ marginTop: "6px", marginBottom: "8px" }}>
                  <div className="detail-label" style={{ marginBottom: "3px" }}>Capabilities</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                    {pinInfo.capabilitiesList.map(cap => (
                      <span key={cap} style={{ background: "#e2e8f0", color: "#334155", fontSize: "10px", padding: "2px 6px", borderRadius: "4px", fontWeight: 500 }}>
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {pinInfo.connectionStatus?.isConnected && !pinInfo.connectionStatus.isSharedOnly && (
                <div className="pin-connection-box">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                    <span style={{ fontWeight: 600, color: "#334155" }}>Connected via {pinInfo.connectionStatus.wireName}</span>
                    <button
                      className="disconnect-btn"
                      onClick={() => {
                        changeScene(s => s.filter(o => o.id !== pinInfo.connectionStatus.wireId));
                        changeConnections(c => c.filter(conn => conn.id !== pinInfo.connectionStatus.wireId));
                        setStatus(`Disconnected wire from ${pinInfo.pinName}.`);
                      }}
                    >
                      Unplug
                    </button>
                  </div>
                  <div style={{ fontSize: "11px", color: "#64748b" }}>
                    To: <b>{pinInfo.connectionStatus.otherEnd?.objectName}</b> ({pinInfo.connectionStatus.otherEnd?.terminal})
                  </div>
                </div>
              )}

              {pinInfo.connectionStatus?.sharedConnections && pinInfo.connectionStatus.sharedConnections.length > 0 && (
                <div style={{ marginTop: "6px", marginBottom: "8px", background: "#f0f9ff", border: "1px solid #bae6fd", borderRadius: "6px", padding: "6px 8px" }}>
                  <div className="detail-label" style={{ marginBottom: "4px", color: "#0369a1", fontWeight: 600 }}>
                    ⚡ Shared Node Connections ({pinInfo.capabilities?.nodeId})
                  </div>
                  {pinInfo.connectionStatus.sharedConnections.map((sc, idx) => (
                    <div key={idx} style={{ fontSize: "11px", color: "#334155", marginBottom: "2px" }}>
                      Hole <b>{sc.terminal}</b> → <b>{sc.otherEnd?.objectName}</b> ({sc.otherEnd?.terminal})
                    </div>
                  ))}
                </div>
              )}

              {!pinInfo.connectionStatus?.isConnected && (
                <div style={{ fontSize: "11px", color: "#64748b", fontStyle: "italic", background: "#f1f5f9", padding: "6px 8px", borderRadius: "5px" }}>
                  Ready to connect. Click "Wire" tool (W) or drag to another pin.
                </div>
              )}
            </div>
          );
        })()}
        {selectedObj ? (
          selectedObj.type === "wire" ? (
            <div className="properties">
              <label>Name<input value={selectedObj.name} onChange={e=>updateSelected({name:e.target.value})}/></label>
              <label>Type<input value="Jumper Wire" disabled/></label>
              {wireLengthMm && <small style={{color:"#64748b"}}>Length: {wireLengthMm} mm</small>}
              <label>Color<input type="color" value={selectedObj.color || "#3b82f6"} onChange={e=>updateSelected({color:e.target.value})}/></label>
              <div className="swatches">
                {["#111827","#ef4444","#eab308","#22c55e","#06b6d4","#3b82f6","#ffffff"].map(c=><button key={c} style={{background:c}} onClick={()=>updateSelected({color:c})} title={c}/>)}
              </div>
              <hr/>
              <label>Endpoint A (From)
                <div style={{display:"flex",gap:"6px",alignItems:"center"}}>
                  <input
                    value={selectedObj.from?.objectId
                      ? `${scene.find(o=>o.id===selectedObj.from.objectId)?.name || "Object"}: ${selectedObj.from.terminal}`
                      : "Free Endpoint"}
                    disabled
                    style={{flex:1}}
                  />
                  {selectedObj.from?.objectId && (
                    <button
                      onClick={() => {
                        const currentPos = getTerminalWorldPosition(scene.find(o=>o.id===selectedObj.from.objectId), selectedObj.from.terminal) || [-0.02, 0, 0.005];
                        updateSelected({
                          from: { objectId: null, terminal: null, position: currentPos }
                        });
                        setStatus("Unplugged wire endpoint A.");
                      }}
                      style={{padding:"5px 8px",fontSize:"11px",cursor:"pointer"}}
                    >
                      Unplug
                    </button>
                  )}
                </div>
              </label>
              <label>Endpoint B (To)
                <div style={{display:"flex",gap:"6px",alignItems:"center"}}>
                  <input
                    value={selectedObj.to?.objectId
                      ? `${scene.find(o=>o.id===selectedObj.to.objectId)?.name || "Object"}: ${selectedObj.to.terminal}`
                      : "Free Endpoint"}
                    disabled
                    style={{flex:1}}
                  />
                  {selectedObj.to?.objectId && (
                    <button
                      onClick={() => {
                        const currentPos = getTerminalWorldPosition(scene.find(o=>o.id===selectedObj.to.objectId), selectedObj.to.terminal) || [0.02, 0, 0.005];
                        updateSelected({
                          to: { objectId: null, terminal: null, position: currentPos }
                        });
                        setStatus("Unplugged wire endpoint B.");
                      }}
                      style={{padding:"5px 8px",fontSize:"11px",cursor:"pointer"}}
                    >
                      Unplug
                    </button>
                  )}
                </div>
              </label>
              <button className="danger" onClick={()=>{changeScene(s=>s.filter(o=>o.id!==selectedObj.id));setSelected(null);setStatus("Deleted wire.");}}>Delete wire</button>
            </div>
          ) : (
            <div className="properties">
              <label>Name<input value={selectedObj.name} onChange={e=>updateSelected({name:e.target.value})}/></label>
              <label>Type<input value={selectedObj.type} disabled/></label>
              <div className="grid3">
                <label>W<input type="number" step="0.01" value={(selectedObj.size[0]*1000).toFixed(1)} onChange={e=>updateSelected({size:[Number(e.target.value)/1000,selectedObj.size[1],selectedObj.size[2]]})}/></label>
                <label>D<input type="number" step="0.01" value={(selectedObj.size[1]*1000).toFixed(1)} onChange={e=>updateSelected({size:[selectedObj.size[0],Number(e.target.value)/1000,selectedObj.size[2]]})}/></label>
                <label>H<input type="number" step="0.01" value={(selectedObj.size[2]*1000).toFixed(1)} onChange={e=>updateSelected({size:[selectedObj.size[0],selectedObj.size[1],Number(e.target.value)/1000]})}/></label>
              </div>
              <small>Dimensions in mm</small>
              <label>Material<select value={selectedObj.material} onChange={e=>updateSelected({material:e.target.value,color:defaultColorFor(e.target.value)})}>{Object.keys(MATERIAL_COLORS).map(m=><option key={m}>{m}</option>)}</select></label>
              <label>Color<input type="color" value={selectedObj.color} onChange={e=>updateSelected({color:e.target.value})}/></label>
              {selectedObj.type==="laptop"&&<label>Screen angle (°)<input type="number" min="70" max="170" value={selectedObj.screenAngle??110} onChange={e=>updateSelected({screenAngle:Number(e.target.value)})}/></label>}
              {selectedObj.resistance!==undefined&&<label>Resistance<input value={selectedObj.value||`${selectedObj.resistance} Ω`} disabled/></label>}
              {selectedObj.forwardVoltage!==undefined&&<label>Forward Voltage<input value={`${selectedObj.forwardVoltage} V`} disabled/></label>}
              {selectedObj.type==="arduino"&&<small style={{display:"block",margin:"4px 0",color:"#64748b"}}>Pins: D0–D13, A0–A5, 5V, 3.3V, GND, VIN, RESET, AREF</small>}
              {selectedObj.type==="breadboard"&&<small style={{display:"block",margin:"4px 0",color:"#64748b"}}>400 Tie Points: Rows 1–30 (Cols A–E & F–J), Power Rails (+/-)</small>}
              <div className="swatches">{COLORS.map(c=><button key={c} style={{background:c}} onClick={()=>updateSelected({color:c})}/>)}</div>
              <button className="danger" onClick={()=>{changeScene(s=>s.filter(o=>o.id!==selectedObj.id));setSelected(null)}}>Delete object</button>
            </div>
          )
        ) : <p className="muted">Select an object or wire to edit dimensions, endpoints, and properties.</p>}

        <hr/>
        <h3>Spatial Scene</h3>
        <div className="scene-stats">
          <span>Objects <b>{scene.length}</b></span>
          <span>Wires <b>{connections.length}</b></span>
        </div>

        {connections.length>0&&<div className="connections-list" style={{marginTop:"8px",marginBottom:"8px"}}>
          <h4 style={{fontSize:"13px",margin:"6px 0"}}>Active Circuits ({connections.length})</h4>
          {connections.map(c=>{
            const fromObj = scene.find(o=>o.id===c.from.objectId);
            const toObj = scene.find(o=>o.id===c.to.objectId);
            const label = `${fromObj?.name||c.from.objectId}:${c.from.terminal} ⟷ ${toObj?.name||c.to.objectId}:${c.to.terminal}`;
            return <div key={c.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"3px 0",fontSize:"11px"}}>
              <span style={{display:"inline-flex",alignItems:"center",gap:"5px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={label}>
                <span style={{display:"inline-block",width:"8px",height:"8px",borderRadius:"50%",background:c.color||"#3b82f6",flexShrink:0}}/>
                {label}
              </span>
              <button
                style={{padding:"1px 5px",fontSize:"11px",background:"transparent",color:"#ef4444",border:"1px solid #ef4444",borderRadius:"3px",cursor:"pointer",marginLeft:"4px"}}
                title="Remove wire"
                onClick={()=>{
                  changeScene(s=>s.filter(item=>item.id!==c.id));
                  changeConnections(conns=>conns.filter(item=>item.id!==c.id));
                }}
              >
                ×
              </button>
            </div>;
          })}
        </div>}
      </aside>
    </main>
  </div>;
}

createRoot(document.getElementById("root")).render(<App />);
