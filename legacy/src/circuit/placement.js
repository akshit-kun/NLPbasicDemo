/**
 * Circuit Component Placement and Collision Clearance Engine.
 * Ensures newly created or duplicated components receive deterministic, non-overlapping
 * locations on the workbench plane respecting physical dimensions.
 */

/**
 * Checks whether two 2D oriented bounding boxes overlap on the workbench XY plane.
 * Includes a safety clearance gap margin.
 * @param {[number, number]} posA [x, y]
 * @param {[number, number, number]} sizeA [w, d, h]
 * @param {[number, number, number]} rotA [rx, ry, rz] Euler rotation
 * @param {[number, number]} posB [x, y]
 * @param {[number, number, number]} sizeB [w, d, h]
 * @param {[number, number, number]} rotB [rx, ry, rz] Euler rotation
 * @param {number} gap Clearance margin in meters
 * @returns {boolean}
 */
export function isPlacementOverlapping(posA, sizeA, rotA = [0, 0, 0], posB, sizeB, rotB = [0, 0, 0], gap = 0.016) {
  if (!posA || !sizeA || !posB || !sizeB) return false;
  const rzA = rotA?.[2] || 0;
  const rzB = rotB?.[2] || 0;
  const rxA = (Math.abs(sizeA[0] * Math.cos(rzA)) + Math.abs(sizeA[1] * Math.sin(rzA))) / 2;
  const ryA = (Math.abs(sizeA[0] * Math.sin(rzA)) + Math.abs(sizeA[1] * Math.cos(rzA))) / 2;
  const rxB = (Math.abs(sizeB[0] * Math.cos(rzB)) + Math.abs(sizeB[1] * Math.sin(rzB))) / 2;
  const ryB = (Math.abs(sizeB[0] * Math.sin(rzB)) + Math.abs(sizeB[1] * Math.cos(rzB))) / 2;

  const dx = Math.abs(posA[0] - posB[0]);
  const dy = Math.abs(posA[1] - posB[1]);

  return dx < (rxA + rxB + gap) && dy < (ryA + ryB + gap);
}

/**
 * Finds the closest collision-free placement position on the workbench plane for a new object.
 * Searches outward from the anchor point in concentric rings if the anchor is occupied.
 * @param {[number, number]} anchorPos Desired target position [x, y]
 * @param {[number, number, number]} newSize Object dimensions [w, d, h]
 * @param {Array<object>} existingObjects Current scene objects
 * @param {boolean} isEcad Whether to use ECAD scale clearance and step
 * @returns {[number, number, number]} Non-overlapping 3D position [x, y, z] resting on floor z=0
 */
export function findAvailableWorkbenchPlacement(anchorPos, newSize, existingObjects = [], isEcad = true) {
  const targetZ = (newSize[2] || 0.01) / 2;
  const solidObjects = existingObjects.filter(o => o && o.type !== "wire" && Array.isArray(o.position) && Array.isArray(o.size));

  if (solidObjects.length === 0) {
    return [
      Math.round(anchorPos[0] * 1000) / 1000,
      Math.round(anchorPos[1] * 1000) / 1000,
      targetZ
    ];
  }

  const gap = isEcad ? 0.016 : 0.15;
  const step = isEcad ? 0.025 : 0.25;

  // 1. Check if anchor itself is collision-free
  const anchorFree = !solidObjects.some(o =>
    isPlacementOverlapping(anchorPos, newSize, [0, 0, 0], o.position, o.size, o.rotation || [0, 0, 0], gap)
  );
  if (anchorFree) {
    return [
      Math.round(anchorPos[0] * 1000) / 1000,
      Math.round(anchorPos[1] * 1000) / 1000,
      targetZ
    ];
  }

  // 2. Concentric square search around anchor
  let bestCandidate = null;
  let bestDistSq = Infinity;

  for (let ring = 1; ring <= 25; ring++) {
    const rDist = ring * step;
    const candidates = [];
    for (let i = -ring; i <= ring; i++) {
      candidates.push([anchorPos[0] + i * step, anchorPos[1] + rDist]);
      candidates.push([anchorPos[0] + i * step, anchorPos[1] - rDist]);
      candidates.push([anchorPos[0] + rDist, anchorPos[1] + i * step]);
      candidates.push([anchorPos[0] - rDist, anchorPos[1] + i * step]);
    }

    for (const [cx, cy] of candidates) {
      const collides = solidObjects.some(o =>
        isPlacementOverlapping([cx, cy], newSize, [0, 0, 0], o.position, o.size, o.rotation || [0, 0, 0], gap)
      );
      if (!collides) {
        const dSq = (cx - anchorPos[0]) ** 2 + (cy - anchorPos[1]) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestCandidate = [cx, cy];
        }
      }
    }

    if (bestCandidate) {
      break;
    }
  }

  if (bestCandidate) {
    return [
      Math.round(bestCandidate[0] * 1000) / 1000,
      Math.round(bestCandidate[1] * 1000) / 1000,
      targetZ
    ];
  }

  return [
    Math.round((anchorPos[0] + (newSize[0] + 0.05)) * 1000) / 1000,
    Math.round(anchorPos[1] * 1000) / 1000,
    targetZ
  ];
}

