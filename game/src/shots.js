// The screenshot scenes behind ?shot=grid|race|drift|finish&seed=N. Each builds a fresh
// race from the seed and drives it with the game's own autopilot in fixed steps, so the
// frame is a real moment of a real race and the same seed always gives the same frame.

import { CAR } from './config.js';
import {
  PLAYER_Z, SCREEN_FINISH, SCREEN_RACE, autopilotInput, createRace, startRace, stepRace,
} from './race.js';
import { findSegment } from './track.js';

const STEP = 1 / 60;

function blankInput() {
  return {
    left: false, right: false, gas: false, brake: false,
    steerTarget: null, mouseDown: false,
    startPressed: false, restartPressed: false, pausePressed: false, mutePressed: false,
    clearPresses() {},
  };
}

/** Drive the countdown out and race on the autopilot for up to `seconds`. */
function raceFor(state, seconds, stopWhen) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const input = state.screen === SCREEN_RACE || state.screen === SCREEN_FINISH
      ? autopilotInput(state)
      : blankInput();
    stepRace(state, input, STEP);
    state.events.length = 0;
    if (stopWhen && stopWhen(state)) return true;
  }
  return false;
}

/** Race until the frame is busy: flat-out, a rival alongside or just ahead, lap 1+. */
function raceUntilBusy(state) {
  const maxSteps = Math.floor(150 / STEP);
  for (let i = 0; i < maxSteps; i += 1) {
    const input = state.screen === SCREEN_RACE ? autopilotInput(state) : blankInput();
    stepRace(state, input, STEP);
    state.events.length = 0;
    if (state.screen !== SCREEN_RACE) continue;
    if (i < 20 / STEP) continue;
    const speedPct = state.speed / CAR.maxSpeed;
    const rivalNear = state.rivals.some((car) => {
      const gap = car.progress - state.progress;
      return gap > 1200 && gap < 8000;
    });
    const contact = state.popups.some((p) => p.kind === 'bad');
    if (speedPct > 0.72 && rivalNear && !contact) return;
  }
}

/** Race until the car is drifting hard through a corner: steering pinned, smoke up. */
function raceUntilDrift(state) {
  const maxSteps = Math.floor(240 / STEP);
  for (let i = 0; i < maxSteps; i += 1) {
    const input = state.screen === SCREEN_RACE ? autopilotInput(state) : blankInput();
    if (state.screen === SCREEN_RACE) {
      // The shot pilot steers harder than the racer would, to break the rear loose.
      if (input._steer !== undefined && Math.abs(input._steer) > 0.4) {
        input.left = input._steer < 0;
        input.right = input._steer > 0;
        input.gas = true;
        input.brake = false;
      }
    }
    stepRace(state, input, STEP);
    state.events.length = 0;
    if (state.screen !== SCREEN_RACE || state.raceTime < 14) continue;
    const here = findSegment(state.track, state.position + PLAYER_Z);
    const clearAhead = state.rivals.every((car) => {
      const gap = car.progress - state.progress;
      return gap < -400 || gap > 1600;
    });
    if (state.drifting && state.speed > CAR.maxSpeed * 0.55 && Math.abs(here.curve) > 2.2 && clearAhead) {
      // Let the smoke build for a few frames, then hold the frame.
      for (let j = 0; j < 7; j += 1) stepRace(state, input, STEP);
      return;
    }
  }
}

/**
 * Build the world a screenshot names:
 *  grid   — the field on the start line, lights lit, a breath before the off;
 *  race   — mid-race, flat out, a rival in reach and the HUD alive;
 *  drift  — sideways through a corner with the smoke up;
 *  finish — the results sheet of a race the autopilot really drove to the flag.
 */
export function buildShotScene(scene, seed) {
  const state = createRace(seed);
  if (scene === 'grid') {
    startRace(state);
    // Hold the grid for a moment of countdown: lights on, nobody moving.
    raceFor(state, 1.1, null);
    return state;
  }
  if (scene === 'race') {
    startRace(state);
    raceUntilBusy(state);
    return state;
  }
  if (scene === 'drift') {
    startRace(state);
    raceUntilDrift(state);
    return state;
  }
  if (scene === 'finish') {
    startRace(state);
    const done = raceFor(state, 900, (s) => s.screen === SCREEN_FINISH);
    if (!done) {
      // The autopilot had a nightmare race; settle the sheet from where it stands.
      state.finishedAt = state.raceTime;
      state.screen = SCREEN_FINISH;
    }
    return state;
  }
  // title: let the parade run a while so the road is alive behind the words.
  raceFor(state, 14, null);
  return state;
}
