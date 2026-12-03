// The renderer: projects the road segment by segment into the sunset, draws the desert
// dressing and every car as flat vector shapes told apart by silhouette, then lays the
// HUD over the corners — position and lap top-left, times top-right, the track minimap
// bottom-left, the speedometer bottom-right — so the interface stays off the road.

import { CAMERA, CAR, PALETTE, RACE, ROAD, VIEW } from './config.js';
import { clamp, lerp } from './random.js';
import { CAMERA_DEPTH, PLAYER_Z, SCREEN_COUNTDOWN, SCREEN_FINISH, SCREEN_RACE, SCREEN_TITLE, formatTime, placeSuffix, standings } from './race.js';
import { findSegment } from './track.js';

const W = VIEW.width;
const H = VIEW.height;

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function project(point, cameraX, cameraY, cameraZ) {
  point.camera.x = (point.world.x ?? 0) - cameraX;
  point.camera.y = (point.world.y ?? 0) - cameraY;
  point.camera.z = (point.world.z ?? 0) - cameraZ;
  point.screen.scale = CAMERA_DEPTH / Math.max(1, point.camera.z);
  point.screen.x = Math.round(W / 2 + (point.screen.scale * point.camera.x * W) / 2);
  point.screen.y = Math.round(H / 2 - (point.screen.scale * point.camera.y * H) / 2);
  point.screen.w = Math.round((point.screen.scale * ROAD.width * W) / 2);
}

function fogFactor(distancePercent) {
  const d = distancePercent * distancePercent;
  return 1 / Math.exp(d * CAMERA.fogDensity);
}

/** Blend a colour toward the horizon colour by the fog amount (0 clear, 1 lost). */
function fogged(hex, amount) {
  if (amount <= 0.01) return hex;
  const c = parseInt(hex.slice(1), 16);
  const f = parseInt(PALETTE.fog.slice(1), 16);
  const r = Math.round(lerp((c >> 16) & 255, (f >> 16) & 255, amount));
  const g = Math.round(lerp((c >> 8) & 255, (f >> 8) & 255, amount));
  const b = Math.round(lerp(c & 255, f & 255, amount));
  return `rgb(${r},${g},${b})`;
}

/** The sky: a dusk gradient, the low sun, and two mesa ridges sliding with the curves. */
function drawSky(ctx, state, curveShift) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(0.55, PALETTE.skyMid);
  grad.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const sunX = W / 2 - curveShift * 900;
  const sunY = H * 0.40;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 130);
  sunGrad.addColorStop(0, 'rgba(255,214,140,0.95)');
  sunGrad.addColorStop(0.35, 'rgba(255,179,71,0.55)');
  sunGrad.addColorStop(1, 'rgba(255,179,71,0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
  ctx.fillStyle = PALETTE.sun;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 44, 0, Math.PI * 2);
  ctx.fill();

  drawRidge(ctx, curveShift * 260, H * 0.52, PALETTE.mesaFar, 0.6);
  drawRidge(ctx, curveShift * 520, H * 0.585, PALETTE.mesaNear, 1);
}

function drawRidge(ctx, shift, baseY, color, scale) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-40, H);
  ctx.lineTo(-40, baseY - 26 * scale);
  const peaks = [[140, 64], [300, 30], [470, 78], [640, 38], [820, 70], [990, 34], [1150, 62], [1300, 30]];
  for (const [px, py] of peaks) ctx.lineTo(px - (shift % 1300), baseY - py * scale);
  ctx.lineTo(W + 40, baseY - 20 * scale);
  ctx.lineTo(W + 40, H);
  ctx.closePath();
  ctx.fill();
}

/** One road segment: sand, rumble strips, asphalt and the lane dashes. */
function drawSegment(ctx, x1, y1, w1, x2, y2, w2, band, isStart) {
  const sand = band === 'light' ? PALETTE.sandLight : PALETTE.sandDark;
  ctx.fillStyle = sand;
  ctx.fillRect(0, y2, W, y1 - y2);
  const r1 = w1 * 1.14;
  const r2 = w2 * 1.14;
  polygon(ctx, x1 - r1, y1, x1 + r1, y1, x2 + r2, y2, x2 - r2, y2, band === 'light' ? PALETTE.rumbleLight : PALETTE.rumbleDark);
  polygon(ctx, x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, band === 'light' ? PALETTE.roadLight : PALETTE.roadDark);
  if (isStart) {
    // The chequered start/finish line, drawn across the asphalt.
    const cells = 10;
    for (let i = 0; i < cells; i += 1) {
      const t0 = i / cells;
      const t1 = (i + 1) / cells;
      polygon(ctx,
        x1 - w1 + 2 * w1 * t0, y1, x1 - w1 + 2 * w1 * t1, y1,
        x2 - w2 + 2 * w2 * t1, y2, x2 - w2 + 2 * w2 * t0, y2,
        i % 2 === 0 ? '#f5f2ea' : '#191922');
    }
    return;
  }
  if (band === 'light') {
    const laneW1 = w1 / 42;
    const laneW2 = w2 / 42;
    for (const laneX of [-1 / 3, 1 / 3]) {
      polygon(ctx,
        x1 + w1 * laneX - laneW1, y1, x1 + w1 * laneX + laneW1, y1,
        x2 + w2 * laneX + laneW2, y2, x2 + w2 * laneX - laneW2, y2, PALETTE.lane);
    }
  }
}

/** A piece of desert dressing, drawn as a flat shape at a projected place. */
function drawSprite(ctx, kind, cx, groundY, scale, fogAmount) {
  const s = scale * 3400;
  if (s < 3 || s > 900 || groundY < -80) return;
  const ink = (hex) => fogged(hex, fogAmount);
  ctx.save();
  ctx.translate(cx, groundY);
  if (kind === 'cactus') {
    ctx.fillStyle = ink('#2e7d4f');
    const w = s * 0.16;
    ctx.fillRect(-w / 2, -s, w, s);
    ctx.fillRect(-s * 0.34, -s * 0.72, w * 0.8, s * 0.3);
    ctx.fillRect(-s * 0.34, -s * 0.72, w * 0.55, s * 0.42);
    ctx.fillRect(s * 0.2, -s * 0.86, w * 0.8, s * 0.34);
    ctx.fillRect(s * 0.2, -s * 0.86, w * 0.55, s * 0.52);
  } else if (kind === 'palm') {
    ctx.strokeStyle = ink('#7a4a21');
    ctx.lineWidth = Math.max(1.5, s * 0.07);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(s * 0.1, -s * 0.6, s * 0.24, -s * 0.95);
    ctx.stroke();
    ctx.strokeStyle = ink('#2e8b57');
    ctx.lineWidth = Math.max(1.5, s * 0.05);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI - 0.2;
      ctx.beginPath();
      ctx.moveTo(s * 0.24, -s * 0.95);
      ctx.quadraticCurveTo(s * 0.24 + Math.cos(a) * s * 0.3, -s * 0.95 - Math.sin(a) * s * 0.22, s * 0.24 + Math.cos(a) * s * 0.52, -s * 0.95 - Math.sin(a) * s * 0.1 + s * 0.16);
      ctx.stroke();
    }
  } else if (kind === 'rock') {
    ctx.fillStyle = ink('#8d6e63');
    ctx.beginPath();
    ctx.moveTo(-s * 0.4, 0);
    ctx.lineTo(-s * 0.18, -s * 0.4);
    ctx.lineTo(s * 0.14, -s * 0.55);
    ctx.lineTo(s * 0.42, 0);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'sign') {
    ctx.fillStyle = ink('#5d4037');
    ctx.fillRect(-s * 0.03, -s * 0.8, s * 0.06, s * 0.8);
    ctx.fillStyle = ink('#f2c230');
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.08);
    ctx.lineTo(s * 0.3, -s * 0.78);
    ctx.lineTo(0, -s * 0.48);
    ctx.lineTo(-s * 0.3, -s * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = ink('#191922');
    ctx.font = `700 ${Math.round(s * 0.34)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('!', 0, -s * 0.66);
  } else if (kind === 'arch') {
    ctx.fillStyle = ink('#a1887f');
    ctx.fillRect(-s * 0.08, -s * 0.7, s * 0.16, s * 0.7);
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, -s * 0.62);
    ctx.quadraticCurveTo(0, -s * 1.05, s * 0.5, -s * 0.62);
    ctx.lineTo(s * 0.42, -s * 0.5);
    ctx.quadraticCurveTo(0, -s * 0.85, -s * 0.42, -s * 0.5);
    ctx.closePath();
    ctx.fill();
  } else { // scrub
    ctx.strokeStyle = ink('#6d8f3a');
    ctx.lineWidth = Math.max(1, s * 0.045);
    for (let i = 0; i < 5; i += 1) {
      const a = -0.5 + i * 0.25;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.sin(a) * s * 0.4, -Math.cos(a) * s * 0.36);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * A car seen from behind, told apart by silhouette: wedge (low nose, big wing),
 * buggy (open roll cage, fat rear tyres), fin (tall shark fin), truck (tall cab).
 * Drawn centred at (cx, groundY) with the given width; height follows the shape.
 */
export function drawCar(ctx, cx, groundY, width, def, steerVisual, isPlayer, fogAmount) {
  const w = width;
  const h = w * (def.shape === 'truck' ? 0.62 : def.shape === 'buggy' ? 0.52 : 0.44);
  const ink = (hex) => fogged(hex, fogAmount);
  ctx.save();
  ctx.translate(cx, groundY);
  // shadow
  ctx.fillStyle = 'rgba(20,10,20,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.02, w * 0.52, h * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
  // wheels
  ctx.fillStyle = ink('#14141a');
  const wheelW = w * 0.13;
  const wheelH = h * 0.42;
  ctx.fillRect(-w * 0.5, -wheelH, wheelW, wheelH);
  ctx.fillRect(w * 0.5 - wheelW, -wheelH, wheelW, wheelH);
  ctx.fillRect(-w * 0.34, -wheelH * 0.7, wheelW * 0.8, wheelH * 0.7);
  ctx.fillRect(w * 0.34 - wheelW * 0.8, -wheelH * 0.7, wheelW * 0.8, wheelH * 0.7);
  // body
  ctx.fillStyle = ink(def.body);
  if (def.shape === 'truck') {
    ctx.fillRect(-w * 0.42, -h, w * 0.84, h * 0.86);
    ctx.fillStyle = ink(def.trim);
    ctx.fillRect(-w * 0.34, -h * 0.92, w * 0.68, h * 0.3);
  } else if (def.shape === 'buggy') {
    ctx.fillRect(-w * 0.44, -h * 0.52, w * 0.88, h * 0.4);
    ctx.strokeStyle = ink(def.trim);
    ctx.lineWidth = Math.max(1.5, w * 0.035);
    ctx.beginPath();
    ctx.moveTo(-w * 0.3, -h * 0.5);
    ctx.lineTo(-w * 0.22, -h * 0.98);
    ctx.lineTo(w * 0.22, -h * 0.98);
    ctx.lineTo(w * 0.3, -h * 0.5);
    ctx.stroke();
  } else if (def.shape === 'fin') {
    ctx.beginPath();
    ctx.moveTo(-w * 0.46, -h * 0.12);
    ctx.lineTo(-w * 0.4, -h * 0.5);
    ctx.lineTo(0, -h * 0.62);
    ctx.lineTo(w * 0.4, -h * 0.5);
    ctx.lineTo(w * 0.46, -h * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = ink(def.trim);
    ctx.beginPath();
    ctx.moveTo(-w * 0.05, -h * 0.6);
    ctx.lineTo(0, -h * 1.02);
    ctx.lineTo(w * 0.05, -h * 0.6);
    ctx.closePath();
    ctx.fill();
  } else { // wedge
    ctx.beginPath();
    ctx.moveTo(-w * 0.48, -h * 0.1);
    ctx.lineTo(-w * 0.42, -h * 0.52);
    ctx.lineTo(-w * 0.18, -h * 0.72);
    ctx.lineTo(w * 0.18, -h * 0.72);
    ctx.lineTo(w * 0.42, -h * 0.52);
    ctx.lineTo(w * 0.48, -h * 0.1);
    ctx.closePath();
    ctx.fill();
    // canopy
    ctx.fillStyle = 'rgba(16,20,34,0.9)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.17, -h * 0.7);
    ctx.lineTo(-w * 0.1, -h * 0.94);
    ctx.lineTo(w * 0.1, -h * 0.94);
    ctx.lineTo(w * 0.17, -h * 0.7);
    ctx.closePath();
    ctx.fill();
    // rear wing
    ctx.fillStyle = ink(def.trim);
    const tilt = isPlayer ? steerVisual * w * 0.02 : 0;
    ctx.fillRect(-w * 0.5, -h * 1.0 + tilt, w, h * 0.13);
    ctx.fillRect(-w * 0.46, -h * 0.9, w * 0.06, h * 0.3);
    ctx.fillRect(w * 0.4, -h * 0.9, w * 0.06, h * 0.3);
  }
  // tail lights
  ctx.fillStyle = ink('#ff3b30');
  ctx.fillRect(-w * 0.36, -h * 0.34, w * 0.16, h * 0.09);
  ctx.fillRect(w * 0.2, -h * 0.34, w * 0.16, h * 0.09);
  ctx.restore();
}

/** Project the world and draw road, dressing and rivals, far to near. */
function drawWorld(ctx, state) {
  const track = state.track;
  const baseSegment = findSegment(track, state.position);
  const basePercent = (state.position % ROAD.segmentLength) / ROAD.segmentLength;
  const playerSegment = findSegment(track, state.position + PLAYER_Z);
  const playerPercent = ((state.position + PLAYER_Z) % ROAD.segmentLength) / ROAD.segmentLength;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);

  // Place rivals into their segments for this frame.
  for (const seg of track.segments) seg.cars.length = 0;
  for (const car of state.rivals) {
    findSegment(track, car.z).cars.push(car);
  }

  let maxY = H;
  let x = 0;
  let dx = -(baseSegment.curve * basePercent);
  let curveShift = 0;

  const shakeX = state.shake ? (Math.random() - 0.5) * state.shake : 0;
  const shakeY = state.shake ? (Math.random() - 0.5) * state.shake * 0.6 : 0;

  const drawn = [];
  for (let n = 0; n < CAMERA.drawDistance; n += 1) {
    const segment = track.segments[(baseSegment.index + n) % track.segments.length];
    segment.looped = segment.index < baseSegment.index;
    segment.fog = fogFactor(n / CAMERA.drawDistance);
    segment.clip = maxY;
    const camZ = state.position - (segment.looped ? track.length : 0);
    project(segment.p1, state.playerX * ROAD.width - x, playerY + CAMERA.height, camZ);
    project(segment.p2, state.playerX * ROAD.width - x - dx, playerY + CAMERA.height, camZ);
    segment.p1.screen.x += shakeX;
    segment.p2.screen.x += shakeX;
    segment.p1.screen.y += shakeY;
    segment.p2.screen.y += shakeY;
    x += dx;
    dx += segment.curve;
    if (n < 40) curveShift += segment.curve * (1 - n / 40);

    if (segment.p1.camera.z <= CAMERA_DEPTH || segment.p2.screen.y >= segment.p1.screen.y || segment.p2.screen.y >= maxY) {
      continue;
    }
    drawSegment(ctx, segment.p1.screen.x, segment.p1.screen.y, segment.p1.screen.w,
      segment.p2.screen.x, segment.p2.screen.y, segment.p2.screen.w,
      segment.band, segment.index === 0);
    maxY = segment.p1.screen.y;
    drawn.push(segment);
  }

  // Dressing and rivals, near last so they paint over the far road correctly.
  for (let i = drawn.length - 1; i >= 0; i -= 1) {
    const segment = drawn[i];
    const scale = segment.p1.screen.scale;
    const clip = segment.clip;
    void clip;
    for (const sprite of segment.sprites) {
      const spriteX = segment.p1.screen.x + scale * sprite.offset * ROAD.width * (W / 2);
      const spriteY = segment.p1.screen.y;
      drawSprite(ctx, sprite.kind, spriteX, spriteY, scale * sprite.scale, segment.fog);
    }
    for (const car of segment.cars) {
      const percent = car.percent;
      const carScale = lerp(segment.p1.screen.scale, segment.p2.screen.scale, percent);
      const carX = lerp(segment.p1.screen.x, segment.p2.screen.x, percent) + carScale * car.offset * ROAD.width * (W / 2);
      const carY = lerp(segment.p1.screen.y, segment.p2.screen.y, percent);
      const carW = carScale * CAR.widthWorld * (W / 2) * 0.92;
      if (carW > 620) continue; // alongside the camera: too close to read as a car
      drawCar(ctx, carX, carY, carW, car, 0, false, segment.fog);
    }
  }
  return { curveShift, playerY };
}

/** Speed streaks at the frame edges when the car is really moving. */
function drawSpeedLines(ctx, state) {
  const pct = state.speed / CAR.maxSpeed;
  if (pct < 0.55 || state.screen !== SCREEN_RACE) return;
  ctx.strokeStyle = `rgba(255,240,214,${(pct - 0.5) * 0.5})`;
  ctx.lineWidth = 2;
  const rng = Math.random;
  for (let i = 0; i < 10; i += 1) {
    const left = rng() < 0.5;
    const y = H * 0.35 + rng() * H * 0.55;
    const x0 = left ? rng() * 130 : W - rng() * 130;
    const len = 40 + rng() * 90 * pct;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + (left ? -len : len), y + len * 0.12);
    ctx.stroke();
  }
}

/** The player's car, big at the bottom, leaning with the steering and bouncing. */
function drawPlayerCar(ctx, state) {
  if (state.screen === SCREEN_TITLE) return;
  const pct = state.speed / CAR.maxSpeed;
  const bounce = Math.sin(state.time * 31) * 2.2 * pct + (state.offRoad ? Math.sin(state.time * 57) * 3.4 : 0);
  const w = 330;
  const cx = W / 2 + state.steerVisual * 14 + (state.shake ? (Math.random() - 0.5) * state.shake : 0);
  drawCar(ctx, cx, H - 26 + bounce, w, state.playerDef, state.steerVisual, true, 0);
  // Exhaust flame licking out under the rear bumper while accelerating hard.
  if (state.screen === SCREEN_RACE && pct > 0.12 && pct < 0.97) {
    ctx.fillStyle = 'rgba(255,140,66,0.75)';
    const fl = 10 + Math.random() * 15 * pct;
    for (const ex of [-0.16, 0.16]) {
      ctx.beginPath();
      ctx.moveTo(cx + ex * w - 7, H - 30 + bounce);
      ctx.lineTo(cx + ex * w + 7, H - 30 + bounce);
      ctx.lineTo(cx + ex * w, H - 30 + fl + bounce);
      ctx.closePath();
      ctx.fill();
    }
  }
  // Drift smoke and sand dust from the rear wheels.
  for (const p of state.particles) {
    const alpha = Math.max(0, 1 - p.age / p.life) * 0.5;
    ctx.fillStyle = p.kind === 'spark'
      ? `rgba(255,190,80,${alpha + 0.25})`
      : p.kind === 'dust'
        ? `rgba(226,165,92,${alpha})`
        : `rgba(230,230,235,${alpha})`;
    ctx.beginPath();
    ctx.arc(cx + p.x + (p.kind === 'smoke' ? -state.steerVisual * 30 : 0), H - 34 + (p.y ?? 0) * 0.35, p.size + p.age * 22, 0, Math.PI * 2);
    ctx.fill();
  }
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(14,10,26,0.62)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
}

function drawMinimap(ctx, state) {
  const box = { x: 18, y: H - 168, w: 168, h: 150 };
  panel(ctx, box.x, box.y, box.w, box.h);
  const outline = state.track.outline;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of outline) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const scale = Math.min((box.w - 22) / (maxX - minX || 1), (box.h - 22) / (maxZ - minZ || 1));
  const toXY = (p) => [box.x + 11 + (p.x - minX) * scale, box.y + 11 + (p.z - minZ) * scale];
  ctx.strokeStyle = '#f7e8c9';
  ctx.lineWidth = 3;
  ctx.beginPath();
  outline.forEach((p, i) => {
    const [px, py] = toXY(p);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
  // Start line tick.
  const [sx, sy] = toXY(outline[0]);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(sx - 4, sy - 2, 8, 4);
  // Cars as dots; the player is the big teal one.
  for (const car of state.rivals) {
    const seg = findSegment(state.track, car.z);
    const [px, py] = toXY({ x: seg.mapX, z: seg.mapZ });
    ctx.fillStyle = car.body;
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  const pseg = findSegment(state.track, state.position + PLAYER_Z);
  const [px, py] = toXY({ x: pseg.mapX, z: pseg.mapZ });
  ctx.fillStyle = PALETTE.playerBody;
  ctx.beginPath();
  ctx.arc(px, py, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

/** The racing HUD: corners only, big and glanceable. */
function drawHud(ctx, state) {
  ctx.textBaseline = 'alphabetic';
  // Position and lap, top-left.
  panel(ctx, 18, 16, 196, 96);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.fillText(placeSuffix(state.place), 34, 62);
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = '#ffd9a0';
  ctx.fillText(`/ ${RACE.rivalCount + 1}   LAP ${Math.min(state.lap, RACE.laps)}/${RACE.laps}`, 34, 92);
  // Times, top-right.
  panel(ctx, W - 252, 16, 234, 96);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 25px system-ui, sans-serif';
  ctx.fillText(formatTime(state.raceTime), W - 34, 50);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = '#ffd9a0';
  const currentLap = state.raceTime - state.lapStartedAt;
  ctx.fillText(`LAP ${formatTime(currentLap)}`, W - 34, 76);
  ctx.fillText(`BEST ${formatTime(state.bestLap)}`, W - 34, 98);
  // Score, top-centre.
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 26px system-ui, sans-serif';
  ctx.fillText(`${Math.round(state.score)}`, W / 2, 44);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = '#ffd9a0';
  ctx.fillText('SCORE', W / 2, 62);
  // Speedometer, bottom-right.
  panel(ctx, W - 216, H - 118, 198, 100);
  const kmh = Math.round((state.speed / CAR.maxSpeed) * 287);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 52px system-ui, sans-serif';
  ctx.fillText(`${kmh}`, W - 108, H - 52);
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillStyle = '#ffd9a0';
  ctx.fillText('KM/H', W - 30, H - 52);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(W - 198, H - 40, 162, 8);
  ctx.fillStyle = state.offRoad ? '#cf3527' : PALETTE.playerBody;
  ctx.fillRect(W - 198, H - 40, 162 * clamp(state.speed / CAR.maxSpeed, 0, 1), 8);

  drawMinimap(ctx, state);

  // Popups: overtakes, near misses, lap calls.
  ctx.textAlign = 'center';
  state.popups.forEach((popup, i) => {
    const alpha = clamp(1.6 - popup.age, 0, 1);
    ctx.fillStyle = popup.kind === 'bad' ? `rgba(255,90,80,${alpha})` : popup.kind === 'info' ? `rgba(255,217,160,${alpha})` : `rgba(140,255,190,${alpha})`;
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(popup.text, W / 2, 150 + i * 38);
  });
}

function drawCountdown(ctx, state) {
  // Start lights: three reds, then green — and the number.
  const stage = Math.ceil(state.countdown);
  const lit = RACE.countdownSeconds - state.countdown;
  panel(ctx, W / 2 - 130, 120, 260, 92);
  for (let i = 0; i < 3; i += 1) {
    ctx.fillStyle = lit > i * 0.9 ? '#ff3b30' : 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.arc(W / 2 - 62 + i * 62, 166, 24, 0, Math.PI * 2);
    ctx.fill();
  }
  if (stage >= 1) {
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 120px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${stage}`, W / 2, H * 0.52);
  }
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillStyle = '#ffd9a0';
  ctx.textAlign = 'center';
  ctx.fillText('HOLD THE THROTTLE…', W / 2, H * 0.52 + 52);
}

function drawTitle(ctx, state) {
  ctx.fillStyle = 'rgba(20,8,30,0.42)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.sun;
  ctx.font = '900 96px system-ui, sans-serif';
  ctx.fillText('DUSTLINE GP', W / 2, 208);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 30px system-ui, sans-serif';
  ctx.fillText('COYOTE LOOP · GRAND PRIX', W / 2, 258);
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillStyle = '#ffd9a0';
  ctx.fillText(state.track.blurb, W / 2, 296);
  panel(ctx, W / 2 - 330, H - 208, 660, 118);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText('↑ / W accelerate      ↓ / S brake      ← → / A D steer', W / 2, H - 158);
  ctx.fillText('Mouse steers too — hold the button for throttle', W / 2, H - 126);
  ctx.fillStyle = PALETTE.playerBody;
  ctx.font = '800 24px system-ui, sans-serif';
  if (Math.floor(state.time * 1.6) % 2 === 0) ctx.fillText('PRESS ENTER OR CLICK TO RACE', W / 2, H - 92);
}

function drawFinish(ctx, state) {
  ctx.fillStyle = 'rgba(16,8,26,0.66)';
  ctx.fillRect(0, 0, W, H);
  // Chequered banner.
  const cell = 26;
  for (let x = 0; x < W / cell; x += 1) {
    for (let y = 0; y < 2; y += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f5f2ea' : '#191922';
      ctx.fillRect(x * cell, 58 + y * cell, cell, cell);
    }
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.fillText(`FINISH — ${placeSuffix(state.place).toUpperCase()}`, W / 2, 178);
  ctx.fillStyle = PALETTE.sun;
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(`FINAL SCORE ${Math.round(state.score)}`, W / 2, 222);
  ctx.fillStyle = '#ffd9a0';
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText(`Best lap ${formatTime(state.bestLap)} · ${state.overtakes} overtakes · ${state.nearMisses} near misses`, W / 2, 254);

  // Standings table.
  const rows = standings(state);
  const total = RACE.laps * state.track.length;
  const x0 = W / 2 - 330;
  const y0 = 286;
  panel(ctx, x0 - 18, y0 - 12, 696, rows.length * 35 + 30);
  ctx.textAlign = 'left';
  rows.forEach((row, i) => {
    const y = y0 + 24 + i * 35;
    ctx.fillStyle = row.isPlayer ? PALETTE.playerBody : '#ffffff';
    ctx.font = row.isPlayer ? '800 20px system-ui, sans-serif' : '600 20px system-ui, sans-serif';
    const name = row.isPlayer ? 'YOU — Vireo' : `${row.car.name} — ${row.car.car}`;
    let timeText;
    if (row.isPlayer) timeText = formatTime(state.finishedAt);
    else if (row.car.finishedAt !== null && row.car.finishedAt !== undefined) timeText = formatTime(row.car.finishedAt);
    else {
      const remaining = Math.max(0, total - row.progress);
      const eta = state.raceTime + remaining / Math.max(2200, row.car.speed || 2200);
      timeText = `+${formatTime(Math.max(0, eta - (state.finishedAt ?? state.raceTime)))} est`;
    }
    ctx.fillText(`${i + 1}.  ${name}`, x0, y);
    ctx.textAlign = 'right';
    ctx.fillText(timeText, x0 + 660, y);
    ctx.textAlign = 'left';
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 22px system-ui, sans-serif';
  if (Math.floor(state.time * 1.6) % 2 === 0) ctx.fillText('PRESS R TO RACE AGAIN', W / 2, y0 + rows.length * 35 + 62);
}

/** Draw one whole frame: sky, world, the player's car, then the screen's furniture. */
export function drawFrame(ctx, state) {
  // Sky first, using the curve just ahead for the parallax shift.
  const ahead = findSegment(state.track, state.position + PLAYER_Z + 4000);
  const curveShift = ahead.curve * 0.14 + state.playerX * 0.02;
  drawSky(ctx, state, curveShift + state.steerVisual * 0.05);
  drawWorld(ctx, state);
  drawSpeedLines(ctx, state);
  drawPlayerCar(ctx, state);
  if (state.screen === SCREEN_TITLE) drawTitle(ctx, state);
  else if (state.screen === SCREEN_COUNTDOWN) { drawHud(ctx, state); drawCountdown(ctx, state); }
  else if (state.screen === SCREEN_RACE) drawHud(ctx, state);
  else if (state.screen === SCREEN_FINISH) drawFinish(ctx, state);
}
