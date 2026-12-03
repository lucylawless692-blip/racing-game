// All sound is synthesised WebAudio: a two-oscillator engine whose pitch follows the
// speedometer, a noise skid under drift, and small blips for the race's events.
// Nothing loads; the context wakes on the first gesture, as browsers require.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let skidGain = null;
  let muted = false;

  function wake() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    const g2 = ctx.createGain();
    g2.gain.value = 0.4;
    engineOsc.connect(filter);
    engineOsc2.connect(g2);
    g2.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(ctx.destination);
    engineOsc.start();
    engineOsc2.start();

    // A looped noise buffer is the skid/dust bed; its gain is driven per frame.
    const len = ctx.sampleRate * 1;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 1400;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    noise.connect(noiseFilter);
    noiseFilter.connect(skidGain);
    skidGain.connect(ctx.destination);
    noise.start();
  }

  function beep(freq, seconds, type = 'square', volume = 0.12, when = 0) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  }

  function play(event) {
    if (!ctx || muted) return;
    if (event === 'count') beep(440, 0.14, 'square', 0.14);
    else if (event === 'go') beep(880, 0.4, 'square', 0.16);
    else if (event === 'overtake') { beep(660, 0.08, 'triangle', 0.12); beep(990, 0.12, 'triangle', 0.12, 0.07); }
    else if (event === 'lap') { beep(523, 0.1, 'triangle', 0.1); beep(784, 0.16, 'triangle', 0.1, 0.09); }
    else if (event === 'scrape') beep(140, 0.18, 'sawtooth', 0.16);
    else if (event === 'finish') {
      beep(523, 0.14, 'triangle', 0.13);
      beep(659, 0.14, 'triangle', 0.13, 0.13);
      beep(784, 0.14, 'triangle', 0.13, 0.26);
      beep(1046, 0.34, 'triangle', 0.15, 0.39);
    }
  }

  /** Per frame: engine pitch and volume from speed, skid from drift and sand. */
  function tickEngine(speedPercent, drifting, offRoad, running) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const rpm = 55 + speedPercent * 265;
    engineOsc.frequency.setTargetAtTime(rpm, t, 0.05);
    engineOsc2.frequency.setTargetAtTime(rpm * 1.5 + 3, t, 0.05);
    const engineVol = muted || !running ? 0 : 0.028 + speedPercent * 0.05;
    engineGain.gain.setTargetAtTime(engineVol, t, 0.08);
    const skidVol = muted || !running ? 0 : (drifting ? 0.06 : offRoad && speedPercent > 0.2 ? 0.035 : 0);
    skidGain.gain.setTargetAtTime(skidVol, t, 0.09);
  }

  return {
    wake,
    play,
    tickEngine,
    toggleMute() {
      muted = !muted;
      if (engineGain && ctx) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      return muted;
    },
    get muted() { return muted; },
  };
}
