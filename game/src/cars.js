// The rival field: seven original cars, each with its own silhouette, colour, pace and
// temperament, plus the simple, honest AI that drives them — follow the road, hold a
// lane, lift for the car ahead, and lean on the rubber band just enough that the field
// stays close for the whole race without ever feeling rigged.

import { CAR, RACE, ROAD } from './config.js';
import { clamp, createRandom, lerp } from './random.js';
import { findSegment } from './track.js';

// name, body colour, trim colour, silhouette, top-speed factor, nerve (how late it brakes)
export const RIVAL_DEFS = [
  { name: 'Sable Vane', car: 'Kestrel', body: '#e23b3b', trim: '#ffd23e', shape: 'wedge', pace: 0.965, nerve: 0.9 },
  { name: 'Milo Okafor', car: 'Dune Buggy', body: '#f28c28', trim: '#3b2f2f', shape: 'buggy', pace: 0.94, nerve: 0.7 },
  { name: 'Petra Lindqvist', car: 'Nordlys', body: '#e8e6df', trim: '#2e6fb7', shape: 'fin', pace: 0.955, nerve: 0.85 },
  { name: 'Jax Moreau', car: 'Copperhead', body: '#8c5a2b', trim: '#ffe9c9', shape: 'wedge', pace: 0.93, nerve: 0.65 },
  { name: 'Ana Beltrán', car: 'Marigold', body: '#f2c230', trim: '#b72e6f', shape: 'buggy', pace: 0.945, nerve: 0.8 },
  { name: 'Theo Barrett', car: 'Longhaul', body: '#5b8c5a', trim: '#e8e6df', shape: 'truck', pace: 0.915, nerve: 0.55 },
  { name: 'Ines Duarte', car: 'Vesper', body: '#6f4fb7', trim: '#12c2b2', shape: 'fin', pace: 0.95, nerve: 0.75 },
];

export const PLAYER_DEF = { name: 'You', car: 'Vireo', body: '#12c2b2', trim: '#ff8c42', shape: 'wedge' };

/** Deal the starting grid: rivals ahead in pace order, the player at the back. */
export function createField(track, seed) {
  const rng = createRandom(seed ^ 0x9e3779b9);
  const rivals = RIVAL_DEFS.map((def, i) => {
    const slot = RIVAL_DEFS.length - i; // fastest rival furthest up the grid
    return {
      ...def,
      isPlayer: false,
      progress: slot * RACE.gridGap + 600,
      z: 0,
      offset: (i % 2 === 0 ? -0.45 : 0.45),
      laneBias: rng.range(-0.55, 0.55),
      speed: 0,
      percent: 0,
      finishedAt: null,
      wobble: rng.range(0, Math.PI * 2),
    };
  });
  for (const car of rivals) car.z = car.progress % track.length;
  return rivals;
}

/** The speed a stretch of road allows: full on straights, less as the curve bites. */
export function cornerSpeed(segment, nerve) {
  const bite = Math.abs(segment.curve);
  if (bite < 0.5) return CAR.maxSpeed;
  const limit = CAR.maxSpeed * (1 - Math.min(0.52, bite * 0.075));
  return lerp(limit, CAR.maxSpeed * 0.995, nerve * 0.25);
}

/**
 * Drive one rival for dt: chase the corner speed of the road a few segments ahead,
 * ease toward its lane, slow for a car in front, and let the rubber band breathe.
 */
export function stepRival(car, track, allCars, playerProgress, dt, raceTime) {
  const seg = findSegment(track, car.progress + ROAD.segmentLength * 4);
  let target = cornerSpeed(seg, car.nerve) * car.pace;

  // Rubber band, kept subtle: a long way back, find a little; a long way ahead, lose a little.
  const gap = car.progress - playerProgress;
  if (gap < -45000) target *= 1.045;
  else if (gap > 55000) target *= 0.965;

  // Traffic: a car close ahead caps the speed and invites a lane change.
  for (const other of allCars) {
    if (other === car) continue;
    const ahead = other.progress - car.progress;
    if (ahead > 0 && ahead < 1500 && Math.abs(other.offset - car.offset) < 0.55) {
      target = Math.min(target, other.speed * 0.985);
      car.offset = clamp(car.offset + (car.offset <= other.offset ? -dt * 0.9 : dt * 0.9), -0.85, 0.85);
    }
  }

  // Approach the target plainly: accelerate gently, brake firmly.
  if (target > car.speed) car.speed = Math.min(target, car.speed + CAR.accel * 0.82 * dt);
  else car.speed = Math.max(target, car.speed + CAR.brakeDecel * 0.55 * dt);

  car.wobble += dt * 0.7;
  const laneTarget = clamp(car.laneBias + Math.sin(car.wobble) * 0.12, -0.8, 0.8);
  car.offset = lerp(car.offset, laneTarget, Math.min(1, dt * 0.8));

  car.progress += car.speed * dt;
  car.z = car.progress % track.length;
  car.percent = (car.z % ROAD.segmentLength) / ROAD.segmentLength;
  if (car.finishedAt === null && car.progress >= RACE.laps * track.length) {
    car.finishedAt = raceTime;
  }
}
