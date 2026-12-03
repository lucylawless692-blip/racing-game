// The race itself: the state machine (title, countdown, racing, finished), the player's
// physics — throttle, brake, steering, the curve throwing the car wide, sand, drift and
// contact — and the bookkeeping: laps, times, positions, overtakes, near misses, score.

import { CAMERA, CAR, RACE, ROAD, SCORE } from './config.js';
import { clamp, lerp } from './random.js';
import { buildTrack, findSegment } from './track.js';
import { PLAYER_DEF, cornerSpeed, createField, stepRival } from './cars.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_RACE = 'race';
export const SCREEN_FINISH = 'finish';

export const CAMERA_DEPTH = 1 / Math.tan(((CAMERA.fieldOfView / 2) * Math.PI) / 180);
export const PLAYER_Z = CAMERA.height * CAMERA_DEPTH;

/** A fresh race world on the title screen, the field dealt and the demo ready. */
export function createRace(seed) {
  const track = buildTrack(seed);
  const rivals = createField(track, seed);
  return {
    seed,
    screen: SCREEN_TITLE,
    track,
    rivals,
    time: 0,
    raceTime: 0,
    countdown: RACE.countdownSeconds,
    countStage: -1,
    // the player's car
    progress: 0,
    position: 0,           // wrapped distance along the track (camera z)
    playerX: 0,            // -1..1 across the road, beyond is sand
    speed: 0,
    steerVisual: 0,
    drifting: false,
    offRoad: false,
    // results bookkeeping
    lap: 1,
    lapStartedAt: 0,
    lastLap: null,
    bestLap: null,
    lapTimes: [],
    finishedAt: null,
    place: RACE.rivalCount + 1,
    score: 0,
    overtakes: 0,
    nearMisses: 0,
    passedIds: new Set(),
    popups: [],
    particles: [],
    events: [],
    shake: 0,
    playerDef: PLAYER_DEF,
  };
}

/** Lights out soon: reset the run and start the countdown. */
export function startRace(state) {
  const fresh = createRace(state.seed ?? 1);
  Object.assign(state, fresh);
  state.screen = SCREEN_COUNTDOWN;
  state.countdown = RACE.countdownSeconds;
  state.countStage = -1;
}

/** Where every car stands: sorted by progress, the player included as an entry. */
export function standings(state) {
  const entries = state.rivals.map((car) => ({ car, progress: car.progress, isPlayer: false }));
  entries.push({ car: state.playerDef, progress: state.progress, isPlayer: true });
  entries.sort((a, b) => b.progress - a.progress);
  return entries;
}

function playerPlace(state) {
  let place = 1;
  for (const car of state.rivals) if (car.progress > state.progress) place += 1;
  return place;
}

function addPopup(state, text, kind) {
  state.popups.push({ text, kind, age: 0 });
  if (state.popups.length > 3) state.popups.shift();
}

function spawnParticles(state, kind, count) {
  for (let i = 0; i < count; i += 1) {
    state.particles.push({
      kind,
      age: 0,
      life: 0.35 + Math.random() * 0.4,
      vx: (Math.random() - 0.5) * 130,
      vy: -40 - Math.random() * 110,
      x: (Math.random() - 0.5) * 210,
      size: 3 + Math.random() * 7,
    });
  }
}

/**
 * The player's physics for one step. Steering moves the car across the road in
 * proportion to speed; the segment's curve throws it outward (centrifugal); past the
 * rumble the sand drags; hard steering at speed breaks the rear loose into a drift.
 */
function stepPlayer(state, input, dt) {
  const track = state.track;
  const segment = findSegment(track, state.position + PLAYER_Z);
  const speedPercent = state.speed / CAR.maxSpeed;

  // Steering: keys set a rate; a mouse steer target (road units) overrides them.
  let steer = 0;
  if (input.left) steer -= 1;
  if (input.right) steer += 1;
  if (input.steerTarget !== null && input.steerTarget !== undefined) {
    steer = clamp((input.steerTarget - state.playerX) * 3.2, -1, 1);
  }
  const dx = dt * 2.1 * speedPercent;
  state.playerX += dx * steer * 1.9;
  state.playerX -= dx * speedPercent * segment.curve * CAR.centrifugal;
  state.steerVisual = lerp(state.steerVisual, steer, Math.min(1, dt * 10));

  // Drift: hard steering while fast and on the throttle breaks traction.
  const wasDrifting = state.drifting;
  state.drifting = Math.abs(steer) > 0.85 && speedPercent > 0.55 && input.gas;
  if (state.drifting) {
    state.score += SCORE.driftPerSecond * dt;
    if (Math.random() < dt * 30) spawnParticles(state, 'smoke', 2);
    if (!wasDrifting) state.events.push('drift');
  }

  // Throttle, brake and drag.
  if (input.gas || input.mouseDown) state.speed += CAR.accel * dt;
  else state.speed += CAR.coastDecel * dt;
  if (input.brake) state.speed += CAR.brakeDecel * dt;

  // Sand: beyond the rumble strips the car bogs down and throws dust.
  state.offRoad = Math.abs(state.playerX) > 1;
  if (state.offRoad) {
    if (state.speed > CAR.offRoadLimit) state.speed += CAR.offRoadDecel * dt;
    if (speedPercent > 0.25 && Math.random() < dt * 22) spawnParticles(state, 'dust', 2);
  }
  state.playerX = clamp(state.playerX, -2.3, 2.3);
  state.speed = clamp(state.speed, 0, CAR.maxSpeed);

  state.position += state.speed * dt;
  if (state.position >= track.length) state.position -= track.length;
  state.progress += state.speed * dt;

  // Contact with roadside dressing while off the road: a scrape and a speed cut.
  const playerSegment = findSegment(track, state.position + PLAYER_Z);
  if (Math.abs(state.playerX) > 1.05) {
    for (const sprite of playerSegment.sprites) {
      const spriteX = sprite.offset;
      if (Math.abs(spriteX - state.playerX) < 0.35 && Math.abs(spriteX) > 1.2 && state.speed > 1500) {
        state.speed = Math.min(state.speed, 1500);
        state.shake = Math.max(state.shake, 7);
        state.events.push('scrape');
        spawnParticles(state, 'spark', 8);
      }
    }
  }

  // Contact with rivals: overlap in the same stretch of road trades paint and speed.
  for (const car of state.rivals) {
    const gap = car.progress - state.progress;
    if (gap > -260 && gap < 340 && Math.abs(car.offset - state.playerX) < 0.42) {
      const kept = Math.min(state.speed, Math.max(car.speed * 0.92, 900));
      if (state.speed - kept > 500) {
        state.shake = Math.max(state.shake, 9);
        state.events.push('scrape');
        spawnParticles(state, 'spark', 10);
        addPopup(state, 'CONTACT!', 'bad');
      }
      state.speed = kept;
      state.playerX += (state.playerX <= car.offset ? -1 : 1) * dt * 2.4;
    }
    // Passing bookkeeping: an overtake, and a near miss if it was close and fast.
    const id = car.name;
    const wasAhead = state.passedIds.has(id);
    if (gap < -340 && !wasAhead) {
      state.passedIds.add(id);
      state.overtakes += 1;
      state.score += SCORE.overtake;
      state.events.push('overtake');
      const lateral = Math.abs(car.offset - state.playerX);
      if (lateral < 0.62 && speedPercent > 0.68) {
        state.nearMisses += 1;
        state.score += SCORE.nearMiss;
        addPopup(state, `NEAR MISS +${SCORE.nearMiss}`, 'good');
      } else {
        addPopup(state, `OVERTAKE +${SCORE.overtake}`, 'good');
      }
    } else if (gap > 420 && wasAhead) {
      state.passedIds.delete(id);
    }
  }

  // Lap line: crossing the start with a full lap of progress banks the lap time.
  const lapNow = Math.floor(state.progress / track.length) + 1;
  if (lapNow > state.lap) {
    const lapTime = state.raceTime - state.lapStartedAt;
    state.lapTimes.push(lapTime);
    state.lastLap = lapTime;
    if (state.bestLap === null || lapTime < state.bestLap) state.bestLap = lapTime;
    state.lapStartedAt = state.raceTime;
    state.score += SCORE.lapBonus;
    state.events.push('lap');
    if (lapNow <= RACE.laps) addPopup(state, lapNow === RACE.laps ? 'FINAL LAP' : `LAP ${lapNow}`, 'info');
  }
  state.lap = Math.min(lapNow, RACE.laps);
  state.place = playerPlace(state);
}

/** Advance the whole world one step, whatever screen it is on. */
export function stepRace(state, input, dt) {
  state.time += dt;
  for (const popup of state.popups) popup.age += dt;
  state.popups = state.popups.filter((p) => p.age < 1.6);
  for (const p of state.particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y = (p.y ?? 0) + p.vy * dt;
  }
  state.particles = state.particles.filter((p) => p.age < p.life);
  state.shake = Math.max(0, state.shake - dt * 22);

  if (state.screen === SCREEN_COUNTDOWN) {
    state.countdown -= dt;
    const stage = Math.ceil(state.countdown);
    if (stage !== state.countStage && stage >= 1) {
      state.countStage = stage;
      state.events.push('count');
    }
    // The field revs in place; wheels spin, nobody moves.
    for (const car of state.rivals) car.speed = 0;
    if (state.countdown <= 0) {
      state.screen = SCREEN_RACE;
      state.raceTime = 0;
      state.lapStartedAt = 0;
      state.events.push('go');
    }
    return;
  }

  if (state.screen === SCREEN_RACE || state.screen === SCREEN_FINISH) {
    state.raceTime += dt;
    const all = [...state.rivals, { progress: state.progress, speed: state.speed, offset: state.playerX }];
    for (const car of state.rivals) stepRival(car, state.track, all, state.progress, dt, state.raceTime);
    if (state.screen === SCREEN_RACE) {
      stepPlayer(state, input, dt);
      if (state.progress >= RACE.laps * state.track.length && state.finishedAt === null) {
        state.finishedAt = state.raceTime;
        state.place = playerPlace(state);
        if (state.place === 1) state.score += SCORE.winBonus;
        else if (state.place <= 3) state.score += SCORE.podiumBonus;
        else state.score += SCORE.finishBonus;
        state.score = Math.round(state.score);
        state.screen = SCREEN_FINISH;
        state.events.push('finish');
      }
    }
    return;
  }

  // Title screen: the field parades around the circuit behind the words, and the
  // camera rides a few lengths behind the leader so the road streams past.
  const midfield = state.rivals[Math.floor(state.rivals.length / 2)];
  for (const car of state.rivals) stepRival(car, state.track, state.rivals, midfield.progress, dt, state.time);
  const leader = Math.max(...state.rivals.map((c) => c.progress));
  state.position = (((leader - 2600) % state.track.length) + state.track.length) % state.track.length;
  state.speed = 5200;
  state.playerX = 0;
}

/** A demo autopilot used by the title screen and the screenshot scenes. */
export function autopilotInput(state) {
  const ahead = findSegment(state.track, state.position + PLAYER_Z + state.speed * 0.55);
  const here = findSegment(state.track, state.position + PLAYER_Z);
  const targetX = clamp(-ahead.curve * 0.16, -0.6, 0.6);
  let steer = clamp((targetX - state.playerX) * 2.4, -1, 1);
  // Give a rival ahead a wide berth.
  for (const car of state.rivals) {
    const gap = car.progress - state.progress;
    if (gap > 0 && gap < 1700 && Math.abs(car.offset - state.playerX) < 0.6) {
      steer = clamp(steer + (state.playerX <= car.offset ? -0.8 : 0.8), -1, 1);
    }
  }
  const limit = cornerSpeed(ahead, 0.72);
  return {
    left: steer < -0.12,
    right: steer > 0.12,
    gas: state.speed < limit,
    brake: state.speed > limit * 1.04,
    steerTarget: null,
    mouseDown: false,
    startPressed: false,
    restartPressed: false,
    pausePressed: false,
    mutePressed: false,
    clearPresses() {},
    _steer: steer,
  };
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

export function placeSuffix(place) {
  if (place === 1) return '1st';
  if (place === 2) return '2nd';
  if (place === 3) return '3rd';
  return `${place}th`;
}
