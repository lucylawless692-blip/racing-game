// The Coyote Loop: one memorable desert circuit, built from straights, sweepers, a
// climbing S and a tight hairpin, then dressed with cacti, palms, rocks and signs.
// Also walks the circuit's outline so the HUD minimap can draw its true shape.

import { ROAD } from './config.js';
import { createRandom } from './random.js';

export const TRACK_NAME = 'Coyote Loop';
export const TRACK_BLURB = '3 laps · 8 cars · one hairpin with your name on it';

const LENGTH = { none: 0, short: 25, medium: 50, long: 100 };
const CURVE = { none: 0, gentle: 2, easy: 3, medium: 4, hard: 6, hairpin: 9 };
const HILL = { none: 0, low: 20, medium: 40, high: 60 };

function easeIn(t) { return t * t; }
function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

/**
 * Append a stretch of road to the plan: ease in for `enter` segments, hold the curve,
 * ease out over `leave`, climbing `dy` world units across the whole stretch.
 * The plan is a flat list of { curve, yEnd } rows; heights are stamped later.
 */
function addRoad(plan, enter, hold, leave, curve, dy) {
  const startY = plan.length === 0 ? 0 : plan[plan.length - 1].yEnd;
  const total = enter + hold + leave;
  let done = 0;
  for (let n = 0; n < enter; n += 1, done += 1) {
    plan.push({ curve: curve * easeIn(n / enter), yEnd: startY + dy * easeInOut(done / total) });
  }
  for (let n = 0; n < hold; n += 1, done += 1) {
    plan.push({ curve, yEnd: startY + dy * easeInOut(done / total) });
  }
  for (let n = 0; n < leave; n += 1, done += 1) {
    plan.push({ curve: curve * easeInOut(1 - n / leave), yEnd: startY + dy * easeInOut(done / total) });
  }
}

/** Lay the circuit: named stretches in order, so the outline reads like a story. */
function layCircuit(plan) {
  addRoad(plan, LENGTH.medium, LENGTH.medium, LENGTH.medium, CURVE.none, HILL.none);        // start/finish straight
  addRoad(plan, LENGTH.medium, LENGTH.long, LENGTH.medium, CURVE.easy, HILL.low);           // Sunrise sweeper (right)
  addRoad(plan, LENGTH.short, LENGTH.short, LENGTH.short, CURVE.none, -HILL.low);           // the dip
  addRoad(plan, LENGTH.medium, LENGTH.medium, LENGTH.medium, CURVE.medium, HILL.medium);    // Mesa climb (right)
  addRoad(plan, LENGTH.short, LENGTH.medium, LENGTH.short, -CURVE.hard, HILL.low);          // Ridge cut (the one hard left)
  addRoad(plan, LENGTH.medium, LENGTH.short, LENGTH.medium, CURVE.none, -HILL.high);        // the drop
  addRoad(plan, LENGTH.short, LENGTH.short, LENGTH.short, CURVE.hairpin, HILL.none);        // Coyote hairpin (right)
  addRoad(plan, LENGTH.medium, LENGTH.medium, LENGTH.medium, CURVE.easy, HILL.low);         // Cactus run (right)
  addRoad(plan, LENGTH.short, LENGTH.long, LENGTH.short, CURVE.gentle, -HILL.low);          // home bend (right)
  plan[plan.length - 1].yEnd = 0; // close the loop back at start height
}

/** Turn the plan into segments with chained heights: each p1 is the last p2. */
function buildSegments(plan) {
  return plan.map((row, index) => {
    const startY = index === 0 ? 0 : plan[index - 1].yEnd;
    return {
      index,
      curve: row.curve,
      p1: { world: { y: startY, z: index * ROAD.segmentLength }, camera: {}, screen: {} },
      p2: { world: { y: row.yEnd, z: (index + 1) * ROAD.segmentLength }, camera: {}, screen: {} },
      band: Math.floor(index / ROAD.rumbleSegments) % 2 === 0 ? 'light' : 'dark',
      sprites: [],
      cars: [],
      fog: 0,
      clip: 0,
      looped: false,
      mapX: 0,
      mapZ: 0,
    };
  });
}

/** Scatter desert dressing on both shoulders, kept clear of the start straight. */
function dressCircuit(segments, rng) {
  const kinds = ['cactus', 'cactus', 'palm', 'rock', 'scrub'];
  for (let i = 40; i < segments.length; i += 1) {
    const seg = segments[i];
    if (rng.chance(0.55)) {
      seg.sprites.push({ kind: rng.pick(kinds), offset: rng.range(2.2, 6.5) * (rng.chance(0.5) ? -1 : 1), scale: rng.range(0.7, 1.5) });
    }
    if (rng.chance(0.16)) {
      seg.sprites.push({ kind: rng.pick(kinds), offset: rng.range(2.4, 7) * (rng.chance(0.5) ? -1 : 1), scale: rng.range(0.6, 1.3) });
    }
    if (i % 47 === 0) seg.sprites.push({ kind: 'sign', offset: -2.6, scale: 1.1 });
    if (i % 61 === 0) seg.sprites.push({ kind: 'arch', offset: 3.4, scale: 1.2 });
  }
}

/**
 * Walk the segments accumulating heading, scaled so the walk turns exactly one full
 * circle: the minimap then draws the circuit's true closed outline.
 */
function walkOutline(segments) {
  let totalCurve = 0;
  for (const seg of segments) totalCurve += seg.curve;
  const turnPerUnit = (Math.PI * 2) / (totalCurve || 1);
  let heading = 0;
  let x = 0;
  let z = 0;
  const points = [{ x, z }];
  for (const seg of segments) {
    heading += seg.curve * turnPerUnit;
    x += Math.sin(heading) * ROAD.segmentLength;
    z -= Math.cos(heading) * ROAD.segmentLength;
    seg.mapX = x;
    seg.mapZ = z;
    points.push({ x, z });
  }
  // Loop closure: the walk ends a step away from where it began; share that gap
  // evenly over every point so the drawn outline meets itself exactly.
  const gapX = points[points.length - 1].x - points[0].x;
  const gapZ = points[points.length - 1].z - points[0].z;
  points.forEach((p, i) => {
    const t = i / (points.length - 1);
    p.x -= gapX * t;
    p.z -= gapZ * t;
  });
  for (const seg of segments) {
    const t = (seg.index + 1) / segments.length;
    seg.mapX -= gapX * t;
    seg.mapZ -= gapZ * t;
  }
  return points;
}

/** Build the whole track from a seed: segments, total length and outline points. */
export function buildTrack(seed) {
  const rng = createRandom(seed);
  const plan = [];
  layCircuit(plan);
  const segments = buildSegments(plan);
  dressCircuit(segments, rng);
  const outline = walkOutline(segments);
  return {
    segments,
    length: segments.length * ROAD.segmentLength,
    outline,
    name: TRACK_NAME,
    blurb: TRACK_BLURB,
  };
}

export function findSegment(track, z) {
  const n = track.segments.length;
  const index = Math.floor(z / ROAD.segmentLength) % n;
  return track.segments[(index + n) % n];
}
