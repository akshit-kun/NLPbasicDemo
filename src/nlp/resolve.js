// Stage 3: reference resolution. Turns a noun phrase into concrete scene objects using the
// discourse context — what was just mentioned, created, or selected.
//
//   "it"              -> the last single thing talked about (not something created in the same clause)
//   "them" / "both"   -> the last group
//   "the red one"     -> the object of the last-mentioned type that is red
//   "the second chair"-> chairs in creation order, #2
//   "the book on the table" -> books whose support is the table

import { CONTEXTUAL_TYPES } from "../cad/catalog.js";

export function createDiscourse() {
  return { lastMentioned: [], lastGroup: [], lastType: null, history: [] };
}

export function rememberMention(discourse, objects) {
  const ids = objects.map((o) => o.id);
  if (!ids.length) return;
  discourse.lastMentioned = ids;
  if (ids.length > 1) discourse.lastGroup = ids;
  discourse.lastType = objects[objects.length - 1].type;
  discourse.history.push(ids);
  if (discourse.history.length > 20) discourse.history.shift();
}

function typeMatches(obj, noun) {
  if (!noun || noun.type === "*") return true;
  if (noun.type === "lamp") return obj.type === "floor_lamp" || obj.type === "desk_lamp";
  if (obj.type === noun.type) return true;
  if (noun.alt && obj.type === noun.alt.type) return true;
  return false;
}

const ADJ_SORTS = {
  left: (a, b) => a.position[0] - b.position[0], leftmost: (a, b) => a.position[0] - b.position[0],
  right: (a, b) => b.position[0] - a.position[0], rightmost: (a, b) => b.position[0] - a.position[0],
  front: (a, b) => a.position[1] - b.position[1], back: (a, b) => b.position[1] - a.position[1], rear: (a, b) => b.position[1] - a.position[1],
  top: (a, b) => b.position[2] - a.position[2], upper: (a, b) => b.position[2] - a.position[2], highest: (a, b) => b.position[2] - a.position[2],
  bottom: (a, b) => a.position[2] - b.position[2], lower: (a, b) => a.position[2] - b.position[2], lowest: (a, b) => a.position[2] - b.position[2],
  biggest: (a, b) => vol(b) - vol(a), largest: (a, b) => vol(b) - vol(a), big: (a, b) => vol(b) - vol(a), large: (a, b) => vol(b) - vol(a),
  smallest: (a, b) => vol(a) - vol(b), small: (a, b) => vol(a) - vol(b), little: (a, b) => vol(a) - vol(b),
  new: (a, b) => b.seq - a.seq, newest: (a, b) => b.seq - a.seq, latest: (a, b) => b.seq - a.seq, old: (a, b) => a.seq - b.seq, oldest: (a, b) => a.seq - b.seq, original: (a, b) => a.seq - b.seq,
};
function vol(o) { return (o.size?.[0] || 0) * (o.size?.[1] || 0) * (o.size?.[2] || 0); }

/**
 * @param np        noun phrase from the parser
 * @param objects   candidate objects in the active domain (ordered by creation)
 * @param ctx       { discourse, selectedId, exclude:Set, resolveFilter(np, rel) }
 * @returns { objects, ambiguous, reason }
 */
export function resolveNP(np, objects, ctx) {
  const { discourse, selectedId, exclude = new Set() } = ctx;
  const byId = new Map(objects.map((o) => [o.id, o]));
  const pool = objects.filter((o) => !exclude.has(o.id));
  const recent = (ids) => ids.map((id) => byId.get(id)).filter((o) => o && !exclude.has(o.id));

  // Pronouns
  if (np.pronoun && !np.noun) {
    if (np.pronoun === "all") return { objects: np.filter && ctx.resolveFilter ? ctx.resolveFilter(pool, np.filter, true) : pool };
    if (np.pronoun === "group") {
      let group = recent(discourse.lastGroup.length ? discourse.lastGroup : discourse.lastMentioned);
      if (discourse.lastMentioned.length > 1) group = recent(discourse.lastMentioned);
      if (np.count && group.length > np.count) group = group.slice(-np.count);
      if (group.length) return { objects: group };
      return { objects: pool.slice(-2), reason: "guessed the last two objects" };
    }
    if (np.pronoun === "single") {
      const last = recent(discourse.lastMentioned);
      // People say "it" for a group they just made ("add 2 resistors and connect it")
      if (last.length > 1 && ctx.sloppyGroup) return { objects: last };
      if (last.length) return { objects: [last[last.length - 1]] };
      if (selectedId && byId.has(selectedId) && !exclude.has(selectedId)) return { objects: [byId.get(selectedId)] };
      if (pool.length) return { objects: [pool[pool.length - 1]], reason: "assumed the most recent object" };
      return { objects: [] };
    }
    if (np.pronoun === "one") {
      // "the red one", "the other one", "the second one", "the big one"
      const type = discourse.lastType;
      let candidates = pool.filter((o) => !type || o.type === type || (CONTEXTUAL_TYPES[type] && typeMatches(o, { type })));
      if (!candidates.length) candidates = pool;
      return pick(np, candidates, ctx, recent);
    }
  }

  let candidates = pool.filter((o) => typeMatches(o, np.noun));
  if (np.noun?.type === "wire" || np.noun?.type === "circuit") candidates = pool;
  return pick(np, candidates, ctx, recent);
}

function pick(np, candidatesIn, ctx, recent) {
  let candidates = candidatesIn;
  if (np.index != null) {
    const hit = candidates.filter((o) => Number((o.name.match(/(\d+)\s*$/) || [])[1]) === np.index);
    if (hit.length) return { objects: hit.slice(0, 1) };
  }
  if (np.colors?.length) {
    const wanted = np.colors[np.colors.length - 1];
    const colored = candidates.filter((o) => o.colorName === wanted || o.attrs?.color === wanted);
    if (colored.length) candidates = colored;
    else if (np.det === "def") return { objects: [], reason: `no ${wanted} ${np.noun?.type || "object"}` };
  }
  if (np.material) {
    const m = candidates.filter((o) => o.material === np.material);
    if (m.length) candidates = m;
  }
  if (np.filter && ctx.resolveFilter) candidates = ctx.resolveFilter(candidates, np.filter);
  if (np.adjectives?.length) {
    for (const adj of np.adjectives) {
      const sorter = ADJ_SORTS[adj];
      if (sorter && candidates.length > 1) candidates = [...candidates].sort(sorter).slice(0, 1);
    }
  }
  if (np.sizeWord && candidates.length > 1 && np.det === "def") {
    const sorted = [...candidates].sort((a, b) => (np.sizeWord > 1 ? vol(b) - vol(a) : vol(a) - vol(b)));
    candidates = sorted.slice(0, 1);
  }
  if (!candidates.length) return { objects: [] };

  if (np.det === "other") {
    const mentioned = new Set(ctx.discourse.lastMentioned);
    const others = candidates.filter((o) => !mentioned.has(o.id));
    if (others.length) candidates = others;
    return { objects: np.plural ? candidates : [candidates[candidates.length - 1]] };
  }
  if (np.ordinal != null) {
    const ordered = [...candidates].sort((a, b) => a.seq - b.seq);
    const idx = np.ordinal === -1 ? ordered.length - 1 : np.ordinal - 1;
    return { objects: ordered[idx] ? [ordered[idx]] : [] };
  }
  if (np.det === "all" || (np.plural && np.count == null) || np.pronoun === "group") {
    return { objects: candidates };
  }
  if (np.count != null && np.count >= 1) {
    // prefer the most recently mentioned ones
    const mentioned = recent(ctx.discourse.lastMentioned).filter((o) => candidates.includes(o));
    const rest = candidates.filter((o) => !mentioned.includes(o));
    const ordered = [...mentioned, ...rest.reverse()];
    return { objects: ordered.slice(0, np.count) };
  }
  if (candidates.length === 1) return { objects: candidates };
  // Several candidates for a singular definite phrase: most recently mentioned, then selected, then newest.
  const mentioned = recent(ctx.discourse.lastMentioned).filter((o) => candidates.includes(o));
  if (mentioned.length) return { objects: [mentioned[mentioned.length - 1]] };
  for (const ids of [...ctx.discourse.history].reverse()) {
    const hit = recent(ids).filter((o) => candidates.includes(o));
    if (hit.length) return { objects: [hit[hit.length - 1]] };
  }
  const selected = candidates.find((o) => o.id === ctx.selectedId);
  if (selected) return { objects: [selected] };
  return { objects: [candidates[candidates.length - 1]], ambiguous: candidates.length };
}
