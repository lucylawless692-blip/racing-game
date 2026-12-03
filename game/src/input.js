// Keyboard and mouse input. Arrows or WASD drive; the mouse steers by where it sits
// across the canvas and its button is a second throttle. One-shot presses (start,
// restart, pause, mute) are latched until the shell clears them after each frame.

import { clamp } from './random.js';

export function createInput(canvas) {
  const input = {
    left: false, right: false, gas: false, brake: false,
    steerTarget: null,   // road units (-1.15..1.15) while the pointer is over the canvas
    mouseDown: false,
    startPressed: false, restartPressed: false, pausePressed: false, mutePressed: false,
    anyGesture: false,
    clearPresses() {
      this.startPressed = false;
      this.restartPressed = false;
      this.pausePressed = false;
      this.mutePressed = false;
    },
  };

  const down = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'gas', KeyW: 'gas',
    ArrowDown: 'brake', KeyS: 'brake',
  };

  window.addEventListener('keydown', (event) => {
    input.anyGesture = true;
    const field = down[event.code];
    if (field) {
      input[field] = true;
      event.preventDefault();
    }
    if (event.code === 'Enter' || event.code === 'Space') input.startPressed = true;
    if (event.code === 'KeyR') input.restartPressed = true;
    if (event.code === 'KeyP') input.pausePressed = true;
    if (event.code === 'KeyM') input.mutePressed = true;
  });
  window.addEventListener('keyup', (event) => {
    const field = down[event.code];
    if (field) input[field] = false;
  });

  function pointerRoadX(event) {
    const rect = canvas.getBoundingClientRect();
    const frac = (event.clientX - rect.left) / rect.width;
    return clamp(frac * 2.4 - 1.2, -1.15, 1.15);
  }
  canvas.addEventListener('pointermove', (event) => {
    input.anyGesture = true;
    input.steerTarget = pointerRoadX(event);
  });
  canvas.addEventListener('pointerdown', (event) => {
    input.anyGesture = true;
    input.mouseDown = true;
    input.steerTarget = pointerRoadX(event);
    input.startPressed = true;
  });
  window.addEventListener('pointerup', () => { input.mouseDown = false; });
  canvas.addEventListener('pointerleave', () => { input.steerTarget = null; });

  return input;
}
