// The shell: owns the canvas, the clock and the wiring. It feeds input to the race,
// plays the race's events as sound, keeps the engine note tied to the speedometer, and
// hands each frame to the renderer. With ?shot=<scene> in the address it instead builds
// that deterministic scene and draws one frame, for screenshots.

import { CAR } from './config.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { drawFrame } from './render.js';
import { buildShotScene } from './shots.js';
import {
  SCREEN_COUNTDOWN, SCREEN_FINISH, SCREEN_RACE, SCREEN_TITLE,
  createRace, startRace, stepRace,
} from './race.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');
const params = new URLSearchParams(window.location.search);
const shotScene = params.get('shot');

if (shotScene) {
  const seed = Number(params.get('seed') ?? 1) || 1;
  const state = buildShotScene(shotScene, seed);
  drawFrame(ctx, state);
  window.__dustlineShotReady = true;
} else {
  const input = createInput(canvas);
  const audio = createAudio();
  let state = createRace((Date.now() % 2147483647) || 1);
  let paused = false;
  let last = performance.now();
  let announced = '';

  function announce(message) {
    if (message !== announced) {
      announced = message;
      if (status) status.textContent = message;
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (input.anyGesture) audio.wake();
    if (input.mutePressed) audio.toggleMute();
    if (input.pausePressed && state.screen === SCREEN_RACE) paused = !paused;

    if ((state.screen === SCREEN_TITLE || state.screen === SCREEN_FINISH) && (input.startPressed || input.restartPressed)) {
      startRace(state);
      paused = false;
    } else if (state.screen === SCREEN_RACE && input.restartPressed) {
      startRace(state);
      paused = false;
    }

    if (!paused) {
      stepRace(state, input, dt);
      for (const event of state.events) audio.play(event);
      state.events.length = 0;
    }
    audio.tickEngine(
      state.speed / CAR.maxSpeed,
      state.drifting,
      state.offRoad,
      state.screen === SCREEN_RACE || state.screen === SCREEN_COUNTDOWN,
    );
    drawFrame(ctx, state);
    if (paused) {
      ctx.font = '700 40px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('PAUSED', canvas.width / 2, canvas.height / 2);
    }
    announce(
      state.screen === SCREEN_TITLE ? 'DUSTLINE GP. Press Enter or click to race.'
        : state.screen === SCREEN_FINISH ? `Finished. Final score ${state.score}. Press R to race again.`
          : `Lap ${state.lap} of 3. Place ${state.place} of 8. Speed ${Math.round((state.speed / CAR.maxSpeed) * 287)} kilometres per hour.`,
    );
    input.clearPresses();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
