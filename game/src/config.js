// DUSTLINE GP tuning: every number that shapes how the race feels lives here, so the
// physics, the camera and the renderer all read the same track and the same car.

export const VIEW = { width: 1200, height: 750 };

export const ROAD = {
  segmentLength: 200,     // world units per road segment
  rumbleSegments: 3,      // segments per red/white rumble band
  width: 2200,            // half-width of the asphalt in world units
  lanes: 3,
};

export const CAMERA = {
  height: 1050,           // camera height above the road
  fieldOfView: 100,       // degrees; depth is derived from it in race.js
  drawDistance: 260,      // segments drawn ahead of the camera
  fogDensity: 5,
};

export const RACE = {
  laps: 3,
  rivalCount: 7,
  countdownSeconds: 3.2,
  gridGap: 1150,          // world units between grid slots
};

export const CAR = {
  maxSpeed: 12400,                    // world units per second at full throttle
  accel: 2500,
  brakeDecel: -9200,
  coastDecel: -2200,
  offRoadDecel: -10100,
  offRoadLimit: 3400,                 // top speed while in the sand
  centrifugal: 0.315,                 // how hard a curve throws the car outward
  widthWorld: 1080,                   // rival car width used for projection and contact
  playerZ: 0,                         // filled in race.js from the camera geometry
};

export const SCORE = {
  overtake: 150,
  nearMiss: 75,
  driftPerSecond: 60,
  lapBonus: 400,
  winBonus: 1500,
  podiumBonus: 700,
  finishBonus: 300,
};

// The sunset palette: dusk purple sky, burnt-orange horizon, pale sand, dark asphalt.
export const PALETTE = {
  skyTop: '#241243',
  skyMid: '#7a2d5e',
  skyLow: '#e2603c',
  sun: '#ffb347',
  mesaFar: '#4b2358',
  mesaNear: '#33173f',
  sandLight: '#e2a55c',
  sandDark: '#d1943f',
  roadLight: '#4c4c58',
  roadDark: '#43434e',
  rumbleLight: '#f2ede4',
  rumbleDark: '#cf3527',
  lane: '#f7e8c9',
  grassLine: '#8a5a24',
  fog: '#e2603c',
  playerBody: '#12c2b2',
  playerTrim: '#ff8c42',
};
