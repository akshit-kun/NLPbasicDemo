// CAD object catalog: real-world default sizes (metres) and the spatial knowledge the
// placement engine needs — which surfaces can hold things, whether there is room underneath,
// whether the object is a container, and where its "front" is.
//
// Conventions (whole app): Z is up, X is right, Y points away from the default camera.
// size = [width (x), depth (y), height (z)]. An object's position is the centre of its
// bottom face, so position[2] is exactly the height it rests at. Every object faces -Y
// (toward the viewer) when its rotation is 0.
//
// surfaces[].z, .w, .d, .cx, .cy are fractions of the object's height / width / depth, so
// they stay correct when the object is resized.

export const CAD_CATALOG = {
  table: {
    label: "Table", names: ["table", "dining table", "kitchen table", "wooden table"],
    size: [1.2, 0.8, 0.75], color: "#9b6a3c", material: "wood",
    surfaces: [{ name: "top", z: 1, w: 0.96, d: 0.94 }], under: 0.9,
  },
  coffee_table: {
    label: "Coffee table", names: ["coffee table", "center table", "centre table", "tea table"],
    size: [1.0, 0.55, 0.42], color: "#6b4a2f", material: "wood",
    surfaces: [{ name: "top", z: 1, w: 0.95, d: 0.92 }], under: 0.8,
  },
  desk: {
    label: "Desk", names: ["desk", "study table", "office desk", "work desk", "computer desk", "writing desk"],
    size: [1.4, 0.7, 0.75], color: "#c9a47a", material: "wood",
    surfaces: [{ name: "top", z: 1, w: 0.97, d: 0.94 }], under: 0.85,
  },
  chair: {
    label: "Chair", names: ["chair", "dining chair", "wooden chair"],
    size: [0.46, 0.5, 0.9], color: "#7a5230", material: "wood", seat: true,
    surfaces: [{ name: "seat", z: 0.5, w: 0.86, d: 0.72, cy: -0.1 }], under: 0,
  },
  office_chair: {
    label: "Office chair", names: ["office chair", "gaming chair", "swivel chair", "computer chair"],
    size: [0.62, 0.62, 1.1], color: "#1f2937", material: "fabric", seat: true,
    surfaces: [{ name: "seat", z: 0.44, w: 0.75, d: 0.7, cy: -0.08 }], under: 0,
  },
  stool: {
    label: "Stool", names: ["stool", "bar stool"],
    size: [0.38, 0.38, 0.65], color: "#8b5e34", material: "wood", seat: true,
    surfaces: [{ name: "top", z: 1, w: 0.9, d: 0.9 }], under: 0,
  },
  sofa: {
    label: "Sofa", names: ["sofa", "couch", "settee", "loveseat"],
    size: [2.0, 0.9, 0.85], color: "#55708f", material: "fabric", seat: true,
    surfaces: [{ name: "seat", z: 0.52, w: 0.8, d: 0.62, cy: -0.12 }], under: 0,
  },
  armchair: {
    label: "Armchair", names: ["armchair", "arm chair", "recliner", "lounge chair"],
    size: [0.85, 0.85, 0.85], color: "#a34f3f", material: "fabric", seat: true,
    surfaces: [{ name: "seat", z: 0.52, w: 0.62, d: 0.6, cy: -0.1 }], under: 0,
  },
  bed: {
    label: "Bed", names: ["bed", "double bed", "single bed", "king bed", "queen bed"],
    size: [1.6, 2.1, 1.0], color: "#e8e2d6", material: "fabric",
    surfaces: [{ name: "mattress", z: 0.55, w: 0.94, d: 0.86, cy: -0.05 }], under: 0,
  },
  bookshelf: {
    label: "Bookshelf", names: ["bookshelf", "book shelf", "bookcase", "shelf", "shelves", "shelving unit", "rack"],
    size: [0.8, 0.32, 1.8], color: "#a87b4f", material: "wood",
    // shelf boards from the bottom up, then the top
    surfaces: [
      { name: "bottom shelf", z: 0.035, w: 0.92, d: 0.85, cap: 0.33 },
      { name: "second shelf", z: 0.235, w: 0.92, d: 0.85, cap: 0.33 },
      { name: "third shelf", z: 0.435, w: 0.92, d: 0.85, cap: 0.33 },
      { name: "fourth shelf", z: 0.635, w: 0.92, d: 0.85, cap: 0.33 },
      { name: "top shelf", z: 0.835, w: 0.92, d: 0.85, cap: 0.15 },
      { name: "top", z: 1, w: 0.98, d: 0.95 },
    ], under: 0,
  },
  cabinet: {
    label: "Cabinet", names: ["cabinet", "cupboard", "drawer", "dresser", "chest of drawers"],
    size: [0.9, 0.45, 0.85], color: "#d8cbb5", material: "wood",
    surfaces: [{ name: "top", z: 1, w: 0.97, d: 0.95 }], under: 0,
  },
  nightstand: {
    label: "Nightstand", names: ["nightstand", "night stand", "bedside table", "side table", "end table"],
    size: [0.45, 0.4, 0.55], color: "#8a6a4a", material: "wood",
    surfaces: [{ name: "top", z: 1, w: 0.95, d: 0.95 }], under: 0,
  },
  tv_stand: {
    label: "TV stand", names: ["tv stand", "tv unit", "media console", "tv cabinet", "entertainment unit"],
    size: [1.6, 0.42, 0.5], color: "#3b3b3b", material: "wood",
    surfaces: [{ name: "top", z: 1, w: 0.98, d: 0.95 }], under: 0,
  },
  wardrobe: {
    label: "Wardrobe", names: ["wardrobe", "closet", "almirah", "armoire"],
    size: [1.0, 0.6, 2.0], color: "#efe6d8", material: "wood",
    surfaces: [{ name: "top", z: 1, w: 0.98, d: 0.96 }], under: 0,
  },
  floor_lamp: {
    label: "Floor lamp", names: ["floor lamp", "standing lamp", "tall lamp"],
    size: [0.4, 0.4, 1.65], color: "#f2e6c9", material: "fabric", light: true,
    surfaces: [], under: 0,
  },
  desk_lamp: {
    label: "Desk lamp", names: ["desk lamp", "table lamp", "reading lamp", "study lamp"],
    size: [0.18, 0.22, 0.45], color: "#2f3542", material: "metal", light: true,
    surfaces: [], under: 0,
  },
  tv: {
    label: "TV", names: ["tv", "television", "smart tv", "telly"],
    size: [1.23, 0.25, 0.76], color: "#111111", material: "plastic",
    surfaces: [], under: 0,
  },
  monitor: {
    label: "Monitor", names: ["monitor", "screen", "display", "computer monitor", "computer"],
    size: [0.55, 0.2, 0.46], color: "#1b1d22", material: "plastic",
    surfaces: [], under: 0,
  },
  laptop: {
    label: "Laptop", names: ["laptop", "notebook computer", "macbook"],
    size: [0.33, 0.24, 0.22], color: "#c7ccd4", material: "metal",
    surfaces: [], under: 0,
  },
  keyboard: {
    label: "Keyboard", names: ["keyboard"],
    size: [0.44, 0.14, 0.03], color: "#2a2d34", material: "plastic", surfaces: [], under: 0,
  },
  mouse: {
    label: "Mouse", names: ["mouse", "computer mouse"],
    size: [0.065, 0.11, 0.038], color: "#2a2d34", material: "plastic", surfaces: [], under: 0,
  },
  book: {
    label: "Book", names: ["book", "novel", "textbook", "notebook", "diary"],
    size: [0.16, 0.23, 0.035], color: "#b83b3b", material: "paper",
    surfaces: [{ name: "cover", z: 1, w: 1, d: 1 }], under: 0,
  },
  mug: {
    label: "Mug", names: ["mug", "cup", "coffee mug", "coffee cup", "tea cup", "teacup"],
    size: [0.115, 0.085, 0.1], color: "#f4f1ea", material: "ceramic", surfaces: [], under: 0,
  },
  plate: {
    label: "Plate", names: ["plate", "dish"],
    size: [0.26, 0.26, 0.025], color: "#f7f7f2", material: "ceramic",
    surfaces: [{ name: "plate", z: 0.6, w: 0.7, d: 0.7 }], under: 0,
  },
  bowl: {
    label: "Bowl", names: ["bowl", "fruit bowl"],
    size: [0.2, 0.2, 0.085], color: "#e9e4da", material: "ceramic", container: 0.15, surfaces: [], under: 0,
  },
  bottle: {
    label: "Bottle", names: ["bottle", "water bottle", "wine bottle"],
    size: [0.075, 0.075, 0.28], color: "#2f7d5b", material: "glass", surfaces: [], under: 0,
  },
  vase: {
    label: "Vase", names: ["vase", "flower vase", "flowers"],
    size: [0.15, 0.15, 0.32], color: "#3a6ea5", material: "ceramic", surfaces: [], under: 0,
  },
  plant: {
    label: "Plant", names: ["plant", "potted plant", "houseplant", "pot plant", "flower pot", "tree"],
    size: [0.36, 0.36, 0.7], color: "#c4683d", material: "ceramic", surfaces: [], under: 0,
  },
  rug: {
    label: "Rug", names: ["rug", "carpet", "mat"],
    size: [2.0, 1.4, 0.012], color: "#b9a38a", material: "fabric", flat: true,
    surfaces: [{ name: "top", z: 1, w: 1, d: 1 }], under: 0,
  },
  box: {
    label: "Box", names: ["box", "crate", "carton", "storage box", "basket", "bin"],
    size: [0.4, 0.3, 0.3], color: "#c29a62", material: "cardboard", container: 0.94,
    surfaces: [{ name: "lid", z: 1, w: 0.98, d: 0.98 }], under: 0,
  },
  ball: {
    label: "Ball", names: ["ball", "football", "soccer ball", "basketball"],
    size: [0.22, 0.22, 0.22], color: "#f97316", material: "rubber", round: true, surfaces: [], under: 0,
  },
  phone: {
    label: "Phone", names: ["phone", "mobile", "smartphone", "cellphone", "cell phone", "iphone"],
    size: [0.075, 0.155, 0.009], color: "#111827", material: "glass", surfaces: [], under: 0,
  },
  clock: {
    label: "Clock", names: ["clock", "alarm clock", "table clock"],
    size: [0.14, 0.07, 0.14], color: "#e5e7eb", material: "plastic", surfaces: [], under: 0,
  },
  frame: {
    label: "Photo frame", names: ["photo frame", "picture frame", "frame", "photo", "picture"],
    size: [0.2, 0.08, 0.25], color: "#2b2b2b", material: "wood", surfaces: [], under: 0,
  },
  candle: {
    label: "Candle", names: ["candle"],
    size: [0.07, 0.07, 0.14], color: "#fff5e1", material: "wax", light: true, surfaces: [], under: 0,
  },
  apple: {
    label: "Apple", names: ["apple", "fruit"],
    size: [0.08, 0.08, 0.085], color: "#c81e1e", material: "organic", round: true, surfaces: [], under: 0,
  },
  pen: {
    label: "Pen", names: ["pen", "pencil", "marker"],
    size: [0.145, 0.012, 0.012], color: "#1d4ed8", material: "plastic", surfaces: [], under: 0,
  },
  cube: {
    label: "Cube", names: ["cube", "block", "brick"],
    size: [0.3, 0.3, 0.3], color: "#6366f1", material: "plastic", primitive: true,
    surfaces: [{ name: "top", z: 1, w: 1, d: 1 }], under: 0,
  },
  cylinder: {
    label: "Cylinder", names: ["cylinder", "pillar", "column", "tube", "can"],
    size: [0.25, 0.25, 0.4], color: "#14b8a6", material: "plastic", primitive: true,
    surfaces: [{ name: "top", z: 1, w: 0.7, d: 0.7 }], under: 0,
  },
  sphere: {
    label: "Sphere", names: ["sphere", "orb", "globe"],
    size: [0.3, 0.3, 0.3], color: "#ec4899", material: "plastic", primitive: true, round: true, surfaces: [], under: 0,
  },
  cone: {
    label: "Cone", names: ["cone", "pyramid", "traffic cone"],
    size: [0.3, 0.3, 0.4], color: "#f59e0b", material: "plastic", primitive: true, surfaces: [], under: 0,
  },
};

// Generic words that resolve to a concrete type depending on context.
// "lamp" on a desk becomes a desk lamp, on the floor a floor lamp.
export const CONTEXTUAL_TYPES = {
  lamp: { names: ["lamp", "light lamp", "light"], resolve: (support) => (support && support.type !== "rug" ? "desk_lamp" : "floor_lamp") },
};

export const MATERIAL_COLORS = {
  wood: "#9b6a3c", wooden: "#9b6a3c", oak: "#b88a55", walnut: "#5d3d26", pine: "#d9b47c", mahogany: "#6b2f1f",
  metal: "#9aa3ad", metallic: "#9aa3ad", steel: "#7c8794", iron: "#5b6168", aluminium: "#c9ced6", aluminum: "#c9ced6",
  chrome: "#dfe3e8", gold: "#d4a537", golden: "#d4a537", brass: "#b5a642", copper: "#b87333",
  glass: "#a7c7e7", plastic: "#e5e7eb", marble: "#eeeae4", leather: "#5a3825", fabric: "#8b98a9", velvet: "#5b2a86",
  concrete: "#9ca3af", stone: "#8d8a85", ceramic: "#f1ede6", rubber: "#2b2b2b", cardboard: "#c29a62",
};

export function catalogEntry(type) {
  return CAD_CATALOG[type] || null;
}

// World-space support surfaces of a placed object, as axis-aligned rectangles (after yaw).
export function surfacesOf(obj) {
  const entry = CAD_CATALOG[obj.type];
  if (!entry) return [];
  const [w, d, h] = obj.size;
  return entry.surfaces.map((s, index) => {
    const lw = w * (s.w ?? 1);
    const ld = d * (s.d ?? 1);
    const ox = w * (s.cx ?? 0);
    const oy = d * (s.cy ?? 0);
    return {
      index,
      name: s.name,
      z: obj.position[2] + h * s.z,
      cap: s.cap != null ? s.cap * h : Infinity, // vertical clearance above the surface
      localCenter: [ox, oy],
      halfW: lw / 2,
      halfD: ld / 2,
    };
  });
}

export const ALL_CAD_TYPES = Object.keys(CAD_CATALOG);
