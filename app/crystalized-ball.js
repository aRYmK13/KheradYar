/* خردیار — CrystalizedBall
   پورتِ بدون‌وابستگی از کامپوننت React Bits به جاوااسکریپت خالص.
   بدون شبکه، بدون کتابخانه، سازگار با file://

   تفاوت‌های عمدی با نسخهٔ اصلی:
   • وابستگی `ogl` حذف شده؛ RenderTarget، Texture، Program، Mesh و MRT مستقیم با WebGL2 خام.
   • props به‌صورت options یک سازندهٔ ساده پاس داده می‌شوند، نه JSX.
   • اگر بافت ممیز شناور در دسترس نباشد، حالت ۸بیتی با encode=0.25 جای‌گزین می‌شود
     و پاسِ «هم‌زدن گرد و غبار» (MRT) کامل حذف می‌شود. */
(function (global) {
  "use strict";

  var MOTIONS = { rise: 0, fall: 1, drift: 2, orbit: 3 };
  var SHAPES = { square: 0, round: 1 };
  var MAX_STRANDS = 8;
  var MAX_ARCS = 4;
  var MAX_PARTICLES = 40000;
  var STATE_WIDTH = 256;
  var PIXEL_BUDGET = 4.5e6;
  var INTRO_SECONDS = 2.2;
  var SETTLE_SECONDS = 7;
  var WHITE = [1, 1, 1];
  var BLACK = [0, 0, 0];

  var BALL_PRESETS = {
    plasma: { color: "#313799", strands: 6, crackle: 0.85, flares: 0.65, glow: 0.9, sparks: 0.6, particleCount: 15000, fill: 0.5, motion: "rise", particleShape: "square", depth: 0.6, sway: 0.5, twinkle: 0.5, haze: 0.7, dustSpeed: 1 },
    aurora: { color: "#5CFFC8", strands: 5, crackle: 0.6, flares: 0.5, glow: 0.8, sparks: 0.45, particleCount: 15000, fill: 0.5, motion: "rise", particleShape: "square", depth: 0.6, sway: 0.5, twinkle: 0.5, haze: 0.7, dustSpeed: 1 },
    nebula: { color: "#6267b1", strands: 6, crackle: 1, flares: 0.5, glow: 0.9, sparks: 0.6, particleCount: 18000, fill: 0.45, motion: "rise", particleShape: "square", depth: 0.5, sway: 0.4, twinkle: 0.6, haze: 0.8, dustSpeed: 1.2 },
    ember: { color: "#FF8A2A", strands: 5, crackle: 0.9, flares: 0.8, glow: 1, sparks: 0.8, particleCount: 12000, fill: 0.35, motion: "rise", particleShape: "round", depth: 0.7, sway: 0.3, twinkle: 0.7, haze: 0.9, dustSpeed: 1.6 },
    frost: { color: "#b5b7da", strands: 3, crackle: 0.3, flares: 0.3, glow: 0.6, sparks: 0.2, particleCount: 16000, fill: 0.6, motion: "fall", particleShape: "round", depth: 0.8, sway: 0.4, twinkle: 0.4, haze: 0.5, dustSpeed: 0.7 },
    solar: { color: "#FFD36E", strands: 6, crackle: 0.7, flares: 1, glow: 1.1, sparks: 0.5, particleCount: 15000, fill: 0.55, motion: "orbit", particleShape: "square", depth: 0.6, sway: 0.7, twinkle: 0.5, haze: 0.8, dustSpeed: 1 },
    eclipse: { color: "#FFFFFF", strands: 4, crackle: 0.5, flares: 0.4, glow: 0.7, sparks: 0.35, particleCount: 14000, fill: 0.5, motion: "drift", particleShape: "square", depth: 0.7, sway: 0.5, twinkle: 0.5, haze: 0.5, dustSpeed: 0.8 },
    abyss: { color: "#2e3492", strands: 5, crackle: 0.55, flares: 0.6, glow: 0.9, sparks: 0.4, particleCount: 20000, fill: 0.8, motion: "orbit", particleShape: "round", depth: 0.8, sway: 0.8, twinkle: 0.5, haze: 0.6, dustSpeed: 0.9 }
  };

  /* ------------------------------------------------------------- ابزارها */
  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }
  function smooth(edge0, edge1, value) {
    var t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function easeOut(t) {
    return 1 - Math.pow(1 - t, 3);
  }
  function mixColor(a, b, t) {
    return a.map(function (v, i) {
      return v + (b[i] - v) * t;
    });
  }
  function wrapAngle(a) {
    return a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
  }
  function parseColor(value, fallback) {
    try {
      var ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return fallback;
      ctx.fillStyle = "#000000";
      ctx.fillStyle = value;
      var resolved = ctx.fillStyle;
      if (resolved.charAt(0) === "#") {
        var n = parseInt(resolved.slice(1), 16);
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
      }
      var parts = resolved.match(/[\d.]+/g);
      if (!parts || parts.length < 3) return fallback;
      return [Number(parts[0]) / 255, Number(parts[1]) / 255, Number(parts[2]) / 255];
    } catch (err) {
      return fallback;
    }
  }
  function toLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function toGamma(c) {
    return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }
  function toOklab(rgb) {
    var r = toLinear(rgb[0]);
    var g = toLinear(rgb[1]);
    var b = toLinear(rgb[2]);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    ];
  }
  function fromOklab(lab) {
    var L = lab[0];
    var a = lab[1];
    var b = lab[2];
    var l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    var m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    var s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ].map(function (v) {
      return clamp(toGamma(clamp(v, 0, 1)), 0, 1);
    });
  }
  function blend(a, b, t) {
    return fromOklab(mixColor(toOklab(a), toOklab(b), t));
  }
  function shift(rgb, hue, lightness, chroma) {
    var lab = toOklab(rgb);
    var c = Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]) * chroma;
    var h = Math.atan2(lab[2], lab[1]) + (hue * Math.PI) / 180;
    return fromOklab([clamp(lab[0] + lightness, 0, 1), c * Math.cos(h), c * Math.sin(h)]);
  }
  function withLightness(rgb, hue, lightness, chroma) {
    var lab = toOklab(rgb);
    var c = Math.max(Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]) * chroma, 0.02);
    var h = Math.atan2(lab[2], lab[1]) + (hue * Math.PI) / 180;
    return fromOklab([clamp(lightness, 0, 1), c * Math.cos(h), c * Math.sin(h)]);
  }
  function buildPalette(color, light) {
    if (light) {
      var ink = withLightness(color, 0, Math.min(toOklab(color)[0], 0.62), 1.15);
      return {
        rim: ink,
        rimHot: ink,
        rimMid: ink,
        rimDeep: withLightness(color, 0, 0.72, 0.8),
        spark: withLightness(color, 0, 0.6, 1.2),
        sparkGlow: withLightness(color, 0, 0.78, 0.8),
        haze: withLightness(color, 0, 0.8, 0.6),
        edge: withLightness(color, 0, 0.72, 0.8),
        tones: [
          withLightness(color, 0, 0.56, 1.1),
          withLightness(color, 16, 0.6, 1.05),
          withLightness(color, -16, 0.5, 1.1),
          withLightness(color, 0, 0.66, 0.9),
          withLightness(color, 0, 0.74, 0.7)
        ]
      };
    }
    return {
      rim: color,
      rimHot: mixColor(color, WHITE, 0.72),
      rimMid: mixColor(color, BLACK, 0.15),
      rimDeep: mixColor(color, BLACK, 0.45),
      spark: mixColor(color, WHITE, 0.45),
      sparkGlow: shift(color, 0, -0.15, 1),
      haze: mixColor(color, BLACK, 0.6),
      edge: shift(color, 0, -0.3, 0.9),
      tones: [
        shift(color, 0, -0.06, 1),
        shift(color, 16, -0.02, 1),
        shift(color, -16, -0.12, 1.05),
        shift(blend(color, WHITE, 0.25), 0, 0.04, 1),
        blend(color, WHITE, 0.7)
      ]
    };
  }
  function seeded(start) {
    var state = start >>> 0;
    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildStrands() {
    var random = seeded(99);
    var bands = [
      [6, 12, 0.6, 1.6],
      [18, 34, 1.5, 3.5],
      [40, 70, 3, 7],
      [80, 130, 6, 12]
    ];
    var data = { harmonics: [], rates: [], phases: [], flareHarmonics: [], flareRates: [], flarePhases: [] };
    for (var s = 0; s < MAX_STRANDS; s++) {
      bands.forEach(function (band) {
        data.harmonics.push(Math.round(band[0] + random() * (band[1] - band[0])));
        data.rates.push((band[2] + random() * (band[3] - band[2])) * (random() < 0.5 ? -1 : 1));
        data.phases.push(random() * Math.PI * 2);
      });
      for (var j = 0; j < 3; j++) {
        data.flareHarmonics.push(4 + Math.floor(random() * 6));
        data.flareRates.push((0.4 + random() * 0.8) * (random() < 0.5 ? -1 : 1));
        data.flarePhases.push(random() * Math.PI * 2);
      }
      var lead = s === 0;
      data.flareHarmonics.push(lead ? 0.75 : 0.95 + random() * 0.3);
      data.flareRates.push(lead ? 1.15 : 0.8 + random() * 0.2);
      data.flarePhases.push(lead ? 1 : 0.7 + random() * 0.25);
    }
    return data;
  }

  function buildDust(count) {
    var random = seeded(1337);
    var rows = Math.max(1, Math.ceil(count / STATE_WIDTH));
    var home = new Float32Array(STATE_WIDTH * rows * 4);
    var seed = new Float32Array(STATE_WIDTH * rows * 4);
    var k = 0;
    var guard = 0;
    while (k < count && guard < count * 80) {
      guard++;
      var x;
      var y;
      var tone;
      if (random() < 0.28) {
        var angle = random() * Math.PI * 2;
        var radius = 0.87 + Math.sqrt(random()) * 0.105;
        x = Math.cos(angle) * radius;
        y = Math.sin(angle) * radius;
        if (random() > smooth(-0.6, 0.3, -y)) continue;
        var q = random();
        tone = q < 0.5 ? 3 : q < 0.8 ? 2 : 1;
      } else {
        x = random() * 2 - 1;
        y = random() * 2 - 1;
        var r = Math.sqrt(x * x + y * y);
        if (r > 0.975) continue;
        var bowl = Math.pow(smooth(-0.25, 0.85, -y), 1.3);
        var band = smooth(0.66, 0.96, r) * smooth(-0.7, 0.3, -y);
        var weight = Math.max(bowl, band * 0.9);
        if (random() > 0.012 + 0.988 * weight) continue;
        if (weight < 0.12) {
          tone = 4;
        } else {
          var qq = random();
          tone = qq < 0.32 ? 0 : qq < 0.52 ? 1 : qq < 0.8 ? 2 : 3;
        }
      }
      var chord = Math.sqrt(Math.max(0, 0.95 - x * x - y * y));
      home[k * 4] = x;
      home[k * 4 + 1] = y;
      home[k * 4 + 2] = (random() * 2 - 1) * chord;
      home[k * 4 + 3] = tone;
      seed[k * 4] = tone === 4 ? 1.8 : random() < 0.22 ? 2.1 : 1.3;
      seed[k * 4 + 1] = random();
      seed[k * 4 + 2] = 2.5 + random() * 3.5;
      seed[k * 4 + 3] = 0.16 + random() * 0.26;
      k++;
    }
    return { home: home, seed: seed, count: k, rows: rows };
  }

  /* --------------------------------------------------------------- شیدرها */
  var passVertex = `#version 300 es
in vec2 position;
in vec2 uv;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

  var hashChunk = `
uint scramble(uint v) {
  v = v * 747796405u + 2891336453u;
  uint w = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  return (w >> 22u) ^ w;
}

float random(uint v) {
  return float(scramble(v)) * (1.0 / 4294967295.0);
}
`;

  var dustChunk = `
uniform float uDustTime;
uniform vec2 uTurn;
uniform float uMotion;
uniform float uFill;

vec3 settle(vec3 p, out float spread) {
  float bend = exp2((0.5 - uFill) * 1.8);
  float h = clamp((p.y + 1.0) * 0.5, 0.0, 1.0);
  float y = 2.0 * pow(h, bend) - 1.0;
  float from = sqrt(max(1.0 - p.y * p.y, 1e-4));
  float to = sqrt(max(1.0 - y * y, 0.0));
  spread = clamp(bend * pow(max(h, 1e-3), bend - 1.0) * to / from, 0.25, 1.0);
  return vec3(p.xz * (to / from), y).xzy;
}

vec3 drift(vec4 home, vec4 seed, uint id, out float life, out float spread) {
  vec3 p = settle(home.xyz, spread);
  float t = uDustTime;
  float u = fract(t / seed.z + seed.y);
  life = sin(3.14159265 * u);
  float travel = seed.w;
  if (uMotion < 0.5) {
    p.y += travel * (u - 0.5);
  } else if (uMotion < 1.5) {
    p.y -= travel * (u - 0.5);
  } else if (uMotion < 2.5) {
    p += 0.045 * vec3(
      sin(t * 0.37 + seed.y * 17.0) + 0.5 * sin(t * 0.83 + seed.z * 5.0),
      sin(t * 0.29 + seed.z * 11.0) + 0.5 * sin(t * 0.61 + seed.w * 7.0),
      sin(t * 0.33 + seed.w * 23.0)
    );
  } else {
    float loop = t * (0.6 + 0.9 * random(id * 7u + 3u)) * (random(id * 7u + 10u) < 0.5 ? -1.0 : 1.0) + seed.y * 6.2831853;
    p.xy += (0.025 + 0.05 * random(id * 7u + 16u)) * vec2(cos(loop), sin(loop));
  }
  float wobble = 0.002 + 0.006 * random(id * 7u + 1u);
  float w1 = 0.8 + 2.4 * random(id * 7u + 2u);
  float w2 = 0.8 + 2.4 * random(id * 7u + 4u);
  p += wobble * vec3(sin(t * w1 + seed.y * 40.0), cos(t * w2 + seed.z * 30.0), sin(t * (w1 + w2) * 0.5 + seed.w * 20.0));
  float cy = cos(uTurn.x);
  float sy = sin(uTurn.x);
  p.xz = mat2(cy, -sy, sy, cy) * p.xz;
  float cx = cos(uTurn.y);
  float sx = sin(uTurn.y);
  p.yz = mat2(cx, -sx, sx, cx) * p.yz;
  return p;
}
`;

  var fieldFragment = `#version 300 es
precision highp float;

uniform vec2 uCenter;
uniform float uRadius;
uniform float uDpr;
uniform float uLine;
uniform float uTime;
uniform float uFrame;
uniform float uBins;
uniform float uStrands;
uniform float uCrackle;
uniform float uFlares;
uniform float uGlow;
uniform float uHaze;
uniform float uFill;
uniform float uPresence;
uniform float uUnfold;
uniform float uBloom;
uniform float uInside;
uniform float uEncode;
uniform vec3 uRim;
uniform vec3 uRimHot;
uniform vec3 uRimMid;
uniform vec3 uRimDeep;
uniform vec3 uSpark;
uniform vec3 uSparkGlow;
uniform vec3 uHazeColor;
uniform vec3 uEdgeColor;
uniform vec4 uHeat;
uniform vec4 uHarmonics[8];
uniform vec4 uRates[8];
uniform vec4 uPhases[8];
uniform vec4 uFlareHarmonics[8];
uniform vec4 uFlareRates[8];
uniform vec4 uFlarePhases[8];
uniform vec4 uArcs[4];

out vec4 fragColor;
${hashChunk}
const float PI = 3.14159265;
const float TAU = 6.28318531;
const vec4 AMPS = vec4(0.35, 0.3, 0.22, 0.13);

float bell(float d, float w) {
  float x = d / w;
  return exp(-x * x);
}

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h);
}

float pool(vec2 q) {
  float t = length(q - vec2(0.0, mix(-1.0, -0.66, uFill))) / mix(0.8, 1.35, uFill);
  return t < 0.6 ? mix(0.5, 0.22, t / 0.6) : mix(0.22, 0.0, clamp((t - 0.6) / 0.4, 0.0, 1.0));
}

void main() {
  vec2 p = gl_FragCoord.xy / uDpr - uCenter;
  float r = length(p);
  float R = uRadius;
  float theta = atan(p.y, p.x);
  float lift = p.y / max(r, 1e-3);
  float topDim = 1.0 - 0.35 * pow(max(lift, 0.0), 1.5);
  vec3 col = vec3(0.0);
  float hot = 0.0;
  uint frame = uint(uFrame);

  if (r < R) {
    vec2 q = p / R;
    float chord = sqrt(max(1.0 - dot(q, q), 0.0));
    float haze = pool(q) * (0.55 + 0.45 * chord);
    col += uHazeColor * haze * uHaze * uInside;
    float e = length(q - vec2(0.0, 0.2)) / 1.2;
    float edge = 0.5 * pow(smoothstep(0.62, 1.0, e), 1.4);
    col += uEdgeColor * edge * uInside * (0.5 + 0.5 * uHaze);
  }

  float dr = r - R;
  float halo = 1.0 - smoothstep(R * 0.05, R * 0.105, abs(dr - R * 0.0213));
  col += uRimDeep * 0.18 * halo * topDim * uGlow * uBloom;
  col += uRim * 0.12 * bell(dr + R * 0.0383, R * 0.032) * uGlow * uBloom;
  col += uRim * 0.32 * bell(dr, max(R * 0.0117, uLine)) * uPresence * uUnfold;

  float delta = mod(theta - uHeat.x + PI, TAU) - PI;
  float heat = uHeat.z * uHeat.y * exp(-delta * delta / 0.3);
  float crackle = uCrackle + heat * 0.9;
  float amp = R * 0.016 * (0.3 + 1.4 * crackle) * uUnfold;
  float jitterAmp = R * 0.0048 * (0.3 + 1.4 * uCrackle) * uUnfold * (1.0 + heat * 0.3);
  float flareAmp = R * 0.064 * (0.4 + 1.2 * crackle) * uFlares * 1.6 * uUnfold;

  if (abs(dr) < amp * 2.0 + flareAmp + R * 0.3) {
    float step = TAU / uBins;
    float binPos = (theta + PI) / step;
    float bin0 = floor(binPos);
    float binF = binPos - bin0;
    float th0 = bin0 * step - PI;
    float th1 = th0 + step;
    uint b0 = uint(mod(bin0, uBins));
    uint b1 = uint(mod(bin0 + 1.0, uBins));
    float gain = min(1.0, 2.4 / max(uStrands, 1.0));
    for (int k = 0; k < 8; k++) {
      if (float(k) >= uStrands) break;
      vec4 m = uHarmonics[k];
      vec4 lead = uRates[k] * uTime + uPhases[k];
      float wave0 = dot(AMPS, sin(m * th0 + lead));
      float wave1 = dot(AMPS, sin(m * th1 + lead));
      uint salt = uint(k) * 1013u + frame * 7919u;
      vec4 shape = uFlareHarmonics[k];
      vec4 look = uFlareRates[k];
      vec4 tone = uFlarePhases[k];
      float a = amp * shape.w;
      float off0 = a * wave0 + jitterAmp * (random(b0 + salt) - 0.5);
      float off1 = a * wave1 + jitterAmp * (random(b1 + salt) - 0.5);
      float rc = R + mix(off0, off1, binF);
      float grade = (off1 - off0) / (step * max(r, 1.0));
      float d = abs(r - rc) * inversesqrt(1.0 + grade * grade);
      float swell = 0.8 + 0.4 * (0.5 + 0.5 * sin(3.0 * theta + uTime * 0.7 + tone.x * 1.7));
      float width = uLine * look.w * swell * (1.0 + heat * 0.25);
      float core = exp(-d * d / (width * width));
      float sheath = exp(-d * d / (width * width * 3.0));
      float bright = tone.w * (1.0 + heat * 0.45) * uPresence;
      col += (uRimHot * core * 0.8 + uRim * sheath * 0.32) * bright;
      hot += core * bright;
      vec3 fargs = shape.xyz * theta + look.xyz * uTime + tone.xyz;
      float flare = max(0.0, (sin(fargs.x) + sin(fargs.y) + sin(fargs.z)) / 3.0);
      flare = (flare * flare + heat * 0.35) * flareAmp;
      float dw = abs(r - rc - flare);
      float dm = abs(r - rc - flare * 0.6);
      float dn = abs(r - rc - flare * 0.25);
      vec3 glow = uRimDeep * (0.07 * bell(dw, R * 0.09) + 0.16 * bell(dw, R * 0.05));
      glow += uRimMid * 0.28 * bell(dm, R * 0.027) + uRim * 0.38 * bell(dn, R * 0.013);
      col += glow * gain * topDim * uGlow * uBloom * (1.0 + heat * 1.4);
    }
  }

  for (int i = 0; i < 4; i++) {
    vec4 arc = uArcs[i];
    if (arc.w <= 0.002) continue;
    float mid = arc.x + arc.y * 0.5;
    vec2 center = R * 0.93 * vec2(cos(mid), sin(mid));
    if (distance(p, center) > R * (abs(arc.y) * 0.6 + 0.1) + 12.0) continue;
    float ar = R * 0.955;
    vec2 a0 = ar * vec2(cos(arc.x), sin(arc.x));
    vec2 a2 = ar * vec2(cos(arc.x + arc.y), sin(arc.x + arc.y));
    vec2 a1 = R * (0.955 - arc.z) * vec2(cos(mid), sin(mid));
    float dmin = 1e5;
    float along = 0.0;
    vec2 prev = a0;
    for (int s = 1; s <= 10; s++) {
      float u = float(s) / 10.0;
      vec2 b = mix(mix(a0, a1, u), mix(a1, a2, u), u);
      vec2 pa = p - prev;
      vec2 ba = b - prev;
      float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
      float dist = length(pa - ba * h);
      if (dist < dmin) {
        dmin = dist;
        along = (float(s) - 1.0 + h) / 10.0;
      }
      prev = b;
    }
    float taper = sqrt(max(sin(PI * along), 0.0));
    float arcWidth = uLine * (0.55 + 0.6 * taper);
    float arcCore = exp(-dmin * dmin / (arcWidth * arcWidth));
    float arcGlow = exp(-dmin * dmin / (arcWidth * arcWidth * 12.0));
    col += (uSpark * 0.95 * arcCore + uSparkGlow * 0.4 * arcGlow) * arc.w * taper;
    hot += arcCore * arc.w * taper * 0.6;
  }

  fragColor = vec4(col, hot) * uEncode;
}
`;

  var dustVertex = `#version 300 es
precision highp float;

in float aIndex;

uniform sampler2D tHome;
uniform sampler2D tSeed;
uniform sampler2D tOffset;
uniform float uStirred;
uniform vec2 uCenter;
uniform vec2 uViewport;
uniform float uRadius;
uniform float uDpr;
uniform float uDepth;
uniform float uTwinkle;
uniform float uPointScale;
uniform float uReveal;
uniform float uEncode;
uniform vec3 uTones[5];
uniform vec3 uRimTone;

out vec3 vColor;
out float vSize;
${hashChunk}
${dustChunk}
void main() {
  ivec2 cell = ivec2(int(mod(aIndex, ${STATE_WIDTH}.0)), int(floor(aIndex / ${STATE_WIDTH}.0)));
  uint id = uint(aIndex);
  vec4 home = texelFetch(tHome, cell, 0);
  vec4 seed = texelFetch(tSeed, cell, 0);
  float life;
  float spread;
  vec3 p = drift(home, seed, id, life, spread);
  if (uStirred > 0.5) p += texelFetch(tOffset, cell, 0).xyz;
  float len = length(p);
  float inside = 1.0 - smoothstep(0.955, 0.985, length(p.xy));
  if (len > 0.975) p *= 0.975 / len;

  float front = p.z * 0.5 + 0.5;
  float depthSize = mix(1.0, 0.7 + 0.6 * front, uDepth);
  float depthLight = mix(1.0, 0.35 + 0.8 * front, uDepth);
  float blink = sin(uDustTime * (2.0 + 6.0 * random(id * 7u + 5u)) + random(id * 7u + 6u) * 6.2831853);
  float twinkle = mix(1.0, smoothstep(-0.9, -0.6, blink), uTwinkle);
  float fade = smoothstep(0.04, 0.12, life);
  float order = (home.y + 1.0) * 0.5 * 0.55 + random(id * 7u + 8u) * 0.25;
  float reveal = smoothstep(order, order + 0.2, uReveal * 1.0);
  float alpha = random(id * 7u + 9u) < 0.5 || home.w > 3.5 ? 1.0 : 0.6;

  float size = seed.x * uPointScale * (0.35 + 0.95 * life) * depthSize * mix(0.5, 1.0, reveal);
  vec2 screen = uCenter + p.xy * uRadius;
  gl_Position = vec4(screen / uViewport * 2.0 - 1.0, 0.0, 1.0);
  float px = size * uDpr;
  gl_PointSize = px + 2.0;
  vSize = px;

  int tone = int(home.w + 0.5);
  float rimLit = smoothstep(0.8, 0.97, length(p.xy));
  vec3 color = uTones[tone] + uRimTone * rimLit * rimLit * 0.12;
  vColor = color * alpha * fade * twinkle * depthLight * reveal * inside * sqrt(spread) * uEncode;
}
`;

  var dustFragment = `#version 300 es
precision highp float;

uniform float uShape;

in vec3 vColor;
in float vSize;

out vec4 fragColor;

void main() {
  vec2 q = (gl_PointCoord - 0.5) * (vSize + 2.0);
  float half_ = max(vSize * 0.5, 0.5);
  float cover;
  if (uShape < 0.5) {
    vec2 c = clamp(half_ - abs(q) + 0.5, 0.0, 1.0);
    cover = c.x * c.y;
  } else {
    cover = clamp(half_ - length(q) + 0.5, 0.0, 1.0);
  }
  if (cover <= 0.0) discard;
  fragColor = vec4(vColor * cover, 0.0);
}
`;

  var stirFragment = `#version 300 es
precision highp float;

uniform sampler2D tHome;
uniform sampler2D tSeed;
uniform sampler2D tOffset;
uniform sampler2D tVelocity;
uniform float uDt;
uniform float uReset;
uniform vec4 uBrush;
uniform float uBrushPower;
uniform vec4 uKick;

layout(location = 0) out vec4 outOffset;
layout(location = 1) out vec4 outVelocity;
${hashChunk}
${dustChunk}
vec3 swirl(vec3 p) {
  float t = uDustTime * 0.15;
  vec3 a = vec3(1.7, 1.9, 1.5) * p.yzx + vec3(t, 1.2, 2.1);
  vec3 b = vec3(2.3, 2.1, 2.7) * p.zxy + vec3(0.4, t * 1.3, 0.9);
  vec3 ca = cos(a) * vec3(1.7, 1.9, 1.5);
  vec3 cb = cos(b) * vec3(2.3, 2.1, 2.7);
  return vec3(ca.z - cb.x, cb.y - ca.x, ca.y - cb.z);
}

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  if (uReset > 0.5) {
    outOffset = vec4(0.0);
    outVelocity = vec4(0.0);
    return;
  }
  uint id = uint(cell.y * ${STATE_WIDTH} + cell.x);
  vec4 home = texelFetch(tHome, cell, 0);
  vec4 seed = texelFetch(tSeed, cell, 0);
  vec3 o = texelFetch(tOffset, cell, 0).xyz;
  vec3 v = texelFetch(tVelocity, cell, 0).xyz;
  float life;
  float spread;
  vec3 base = drift(home, seed, id, life, spread);
  vec3 p = base + o;

  float k = mix(0.8, 2.2, random(id * 7u + 11u));
  vec3 acc = -k * o - 1.5 * sqrt(k) * v;

  vec2 gap = p.xy - uBrush.xy;
  float touch = exp(-dot(gap, gap) / 0.07) * uBrushPower;
  acc += (vec3(uBrush.zw, 0.0) - v) * touch * 14.0;
  float pace = length(v);
  if (pace > 1e-4) {
    vec3 heading = v / pace;
    vec3 curl = swirl(p * 1.6);
    acc += (curl - heading * dot(curl, heading)) * min(pace, 2.0) * 1.8;
  }

  if (uKick.z > 0.0) {
    vec3 jolt = vec3(random(id * 7u + 12u), random(id * 7u + 13u), random(id * 7u + 14u)) - 0.5;
    float near = exp(-dot(p.xy - uKick.xy, p.xy - uKick.xy) / 0.4);
    vec3 spinKick = vec3(-p.z, 0.0, p.x) * 0.9;
    vec3 lift = vec3(0.0, 0.5 + 0.8 * random(id * 7u + 15u), 0.0) * (0.3 + 0.7 * smoothstep(0.2, -0.8, p.y));
    v += (jolt * 0.8 + spinKick + lift) * uKick.z * (0.4 + 0.45 * near);
  }

  v += acc * uDt;
  o += v * uDt;
  vec3 q = base + o;
  float len = length(q);
  if (len > 0.97) {
    vec3 n = q / len;
    o -= n * (len - 0.97);
    v -= n * max(dot(v, n), 0.0) * 1.5;
  }
  outOffset = vec4(o, 1.0);
  outVelocity = vec4(v, 1.0);
}
`;

  var compositeFragment = `#version 300 es
precision highp float;

uniform sampler2D tScene;
uniform float uLight;
uniform float uDecode;

in vec2 vUv;
out vec4 fragColor;

vec3 soften(vec3 x) {
  vec3 over = max(x - 0.6, 0.0);
  return min(x, 0.6) + 0.4 * (1.0 - exp(-over / 0.4));
}

void main() {
  vec4 scene = texture(tScene, vUv) * uDecode;
  vec3 light = max(scene.rgb, 0.0);
  float peak = max(light.r, max(light.g, light.b));
  if (uLight > 0.5) {
    vec3 hue = light / max(peak, 1e-4);
    float cover = 1.0 - exp(-peak * 2.4);
    vec3 ink = hue * mix(0.92, 0.72, cover);
    float core = clamp(scene.a * 0.7, 0.0, 1.0) * cover;
    vec3 tint = mix(vec3(1.0), hue, 0.22);
    fragColor = vec4(tint * core + ink * cover * (1.0 - core), core + cover * (1.0 - core));
    return;
  }
  light += vec3(max(peak - 1.8, 0.0) * 0.25);
  vec3 shown = soften(light);
  fragColor = vec4(shown, max(shown.r, max(shown.g, shown.b)));
}
`;

  /* ---------------------------------------------------------- لایهٔ WebGL */
  function compile(gl, type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    var log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(log || "shader");
  }

  function buildProgram(gl, vertexSource, fragmentSource) {
    var program = gl.createProgram();
    var vs = compile(gl, gl.VERTEX_SHADER, vertexSource);
    var fs = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      var log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(log || "link");
    }
    return program;
  }

  function makeTarget(gl, width, height, count, internalFormat, format, type) {
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    var textures = [];
    var buffers = [];
    for (var i = 0; i < count; i++) {
      var tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, tex, 0);
      textures.push(tex);
      buffers.push(gl.COLOR_ATTACHMENT0 + i);
    }
    if (count > 1) gl.drawBuffers(buffers);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { buffer: fbo, textures: textures, width: width, height: height, drawBuffers: buffers };
  }

  function resizeTarget(gl, target, width, height, internalFormat, format, type) {
    if (target.width === width && target.height === height) return;
    target.width = width;
    target.height = height;
    for (var i = 0; i < target.textures.length; i++) {
      gl.bindTexture(gl.TEXTURE_2D, target.textures[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null);
    }
  }

  function makeDataTexture(gl, data, width, height) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  function makeBlank(gl) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array([0, 0, 0, 0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  function uniformMap(gl, program) {
    var map = {};
    var count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < count; i++) {
      var info = gl.getActiveUniform(program, i);
      if (!info) continue;
      var name = info.name.replace(/\[0\]$/, "");
      map[name] = gl.getUniformLocation(program, info.name);
    }
    return map;
  }

  var DEFAULTS = {
    preset: "plasma",
    color: null,
    theme: "dark",
    size: 0.7,
    strands: null,
    crackle: null,
    flares: null,
    glow: null,
    sparks: null,
    particleCount: null,
    fill: null,
    motion: null,
    particleShape: null,
    depth: null,
    sway: null,
    twinkle: null,
    haze: null,
    speed: 1,
    dustSpeed: null,
    interactive: true,
    hoverStrength: 0.7,
    intro: true,
    paused: false,
    maxDpr: 2
  };

  function CrystalizedBall(host, options) {
    this.host = host;
    this.options = {};
    for (var key in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) this.options[key] = DEFAULTS[key];
    }
    if (options) {
      for (key in options) {
        if (Object.prototype.hasOwnProperty.call(options, key) && options[key] !== undefined) {
          this.options[key] = options[key];
        }
      }
    }
    this.dead = false;
    this._resolve();
    this._boot();
  }

  CrystalizedBall.prototype._resolve = function () {
    var o = this.options;
    var base = BALL_PRESETS[o.preset] || BALL_PRESETS.plasma;
    var pick = function (value, key) {
      return value === undefined || value === null ? base[key] : value;
    };
    var tint = pick(o.color, "color");
    var light = o.theme === "light";
    this.settings = {
      light: light,
      palette: buildPalette(parseColor(tint, [0.95, 0.36, 0.82]), light),
      size: o.size,
      strands: pick(o.strands, "strands"),
      crackle: pick(o.crackle, "crackle"),
      flares: pick(o.flares, "flares"),
      glow: pick(o.glow, "glow"),
      sparks: pick(o.sparks, "sparks"),
      particleCount: pick(o.particleCount, "particleCount"),
      fill: pick(o.fill, "fill"),
      motion: pick(o.motion, "motion"),
      particleShape: pick(o.particleShape, "particleShape"),
      depth: pick(o.depth, "depth"),
      sway: pick(o.sway, "sway"),
      twinkle: pick(o.twinkle, "twinkle"),
      haze: pick(o.haze, "haze"),
      dustSpeed: pick(o.dustSpeed, "dustSpeed"),
      speed: o.speed,
      interactive: o.interactive,
      hoverStrength: o.hoverStrength,
      intro: o.intro,
      paused: o.paused
    };
  };

  CrystalizedBall.prototype.setOptions = function (next) {
    if (!next) return;
    for (var key in next) {
      if (Object.prototype.hasOwnProperty.call(next, key) && next[key] !== undefined) {
        this.options[key] = next[key];
      }
    }
    this._resolve();
    if (this._wake) this._wake();
  };

  CrystalizedBall.prototype._fail = function (reason) {
    this.dead = true;
    this.host.setAttribute("data-ball-failed", reason || "unknown");
    var event;
    try {
      event = new CustomEvent("crystal-ball:fail", { bubbles: true, detail: { reason: reason } });
    } catch (err) {
      event = document.createEvent("CustomEvent");
      event.initCustomEvent("crystal-ball:fail", true, false, { reason: reason });
    }
    this.host.dispatchEvent(event);
  };

  CrystalizedBall.prototype._boot = function () {
    var self = this;
    var container = this.host;
    var canvas = document.createElement("canvas");
    canvas.className = "crystalized-ball__canvas";
    canvas.setAttribute("aria-hidden", "true");
    var gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false
    });
    if (!gl) {
      this._fail("webgl2");
      return;
    }
    container.appendChild(canvas);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    var fullFloat = !!gl.getExtension("EXT_color_buffer_float");
    var halfFloat = fullFloat || !!gl.getExtension("EXT_color_buffer_half_float");
    var encode = halfFloat ? 1 : 0.25;
    var blank = makeBlank(gl);
    var strandData = buildStrands();

    /* هندسهٔ مثلث سراسری */
    var triBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, triBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var uvBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW);

    var fieldProgram;
    var dustProgram;
    var stirProgram = null;
    var compositeProgram;
    var uField;
    var uDust;
    var uStir;
    var uComposite;
    try {
      fieldProgram = buildProgram(gl, passVertex, fieldFragment);
      dustProgram = buildProgram(gl, dustVertex, dustFragment);
      compositeProgram = buildProgram(gl, passVertex, compositeFragment);
      if (halfFloat) stirProgram = buildProgram(gl, passVertex, stirFragment);
      uField = uniformMap(gl, fieldProgram);
      uDust = uniformMap(gl, dustProgram);
      uComposite = uniformMap(gl, compositeProgram);
      if (stirProgram) uStir = uniformMap(gl, stirProgram);
    } catch (err) {
      this._fail("shader");
      return;
    }
    function bindTriangle(prog) {
      var aPos = gl.getAttribLocation(prog, "position");
      var aUv = gl.getAttribLocation(prog, "uv");
      gl.bindBuffer(gl.ARRAY_BUFFER, triBuffer);
      if (aPos >= 0) {
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
      if (aUv >= 0) {
        gl.enableVertexAttribArray(aUv);
        gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
      }
    }

    /* بافت‌های صحنه و حالت */
    var sceneInternal = halfFloat ? gl.RGBA16F : gl.RGBA8;
    var sceneType = halfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    var sceneTarget = makeTarget(gl, 1, 1, 1, sceneInternal, gl.RGBA, sceneType);

    var stateInternal = fullFloat ? gl.RGBA32F : gl.RGBA16F;
    var stateType = fullFloat ? gl.FLOAT : gl.HALF_FLOAT;
    function makeStateTarget(rows) {
      return makeTarget(gl, STATE_WIDTH, rows, 2, stateInternal, gl.RGBA, stateType);
    }
    function disposeTarget(target) {
      if (!target) return;
      gl.deleteFramebuffer(target.buffer);
      target.textures.forEach(function (tex) {
        gl.deleteTexture(tex);
      });
    }

    var arcData = new Float32Array(MAX_ARCS * 4);
    var harmonics = new Float32Array(strandData.harmonics);
    var rates = new Float32Array(strandData.rates);
    var phases = new Float32Array(strandData.phases);
    var flareHarmonics = new Float32Array(strandData.flareHarmonics);
    var flareRates = new Float32Array(strandData.flareRates);
    var flarePhases = new Float32Array(strandData.flarePhases);
    var tones = new Float32Array(15);

    var dust = null;
    var stirIndexBuffer = null;
    var stirCount = 0;

    function disposeDust() {
      if (!dust) return;
      gl.deleteTexture(dust.home);
      gl.deleteTexture(dust.seed);
      disposeTarget(dust.read);
      disposeTarget(dust.write);
      if (stirIndexBuffer) gl.deleteBuffer(stirIndexBuffer);
      stirIndexBuffer = null;
      stirCount = 0;
      dust = null;
    }

    function resetStir() {
      if (!stirProgram || !dust || !dust.read || !dust.write) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, dust.read.buffer);
      gl.viewport(0, 0, STATE_WIDTH, dust.rows);
      gl.useProgram(stirProgram);
      bindTriangle(stirProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blank);
      gl.uniform1i(uStir.tHome, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, blank);
      gl.uniform1i(uStir.tSeed, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, blank);
      gl.uniform1i(uStir.tOffset, 2);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, blank);
      gl.uniform1i(uStir.tVelocity, 3);
      gl.uniform1f(uStir.uReset, 1);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dust.write.buffer);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function rebuildDust(requested) {
      var total = clamp(Math.round(requested / 100) * 100, 0, MAX_PARTICLES);
      if (dust && dust.requested === total) return;
      disposeDust();
      if (!total) return;
      var data = buildDust(total);
      var indices = new Float32Array(data.count);
      for (var i = 0; i < data.count; i++) indices[i] = i;
      stirIndexBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, stirIndexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      stirCount = data.count;
      dust = {
        requested: total,
        rows: data.rows,
        home: makeDataTexture(gl, data.home, STATE_WIDTH, data.rows),
        seed: makeDataTexture(gl, data.seed, STATE_WIDTH, data.rows),
        read: stirProgram ? makeStateTarget(data.rows) : null,
        write: stirProgram ? makeStateTarget(data.rows) : null
      };
      resetStir();
      stirring = 0;
    }

    var reducedMotion = false;
    try {
      reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (err) {
      reducedMotion = false;
    }
    var random = seeded(913);

    var width = 1;
    var height = 1;
    var dpr = 1;
    var raf = 0;
    var last = 0;
    var rimTime = 0;
    var dustTime = 0;
    var swayClock = 0;
    var introClock = 0;
    var startedAt = 0;
    var visible = true;
    var surge = 0;
    var stirring = 0;
    var stirEnergy = 0;
    var kick = null;
    var nextArc = 0.3;
    var arcs = [];
    var pointer = { x: 0, y: 0, inside: false, fresh: true };
    var heat = { angle: 0, velocity: 0, power: 0, near: 0 };
    var brush = { x: 0, y: 0, vx: 0, vy: 0 };
    var look = { x: 0, y: 0, vx: 0, vy: 0 };
    var turnX = 0;
    var turnY = 0;
    var resizePending = true;

    function applyResize() {
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      dpr = Math.min(
        window.devicePixelRatio || 1,
        self.options.maxDpr,
        Math.sqrt(PIXEL_BUDGET / (width * height))
      );
      dpr = Math.max(0.6, dpr);
      var pw = Math.max(1, Math.round(width * dpr));
      var ph = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      resizeTarget(gl, sceneTarget, pw, ph, sceneInternal, gl.RGBA, sceneType);
    }

    function spawnArc(angle, strength) {
      if (arcs.length >= MAX_ARCS) return;
      arcs.push({
        start: angle,
        span: (0.05 + random() * 0.07) * (random() < 0.5 ? -1 : 1),
        curl: 0.02 + random() * 0.04,
        life: 0,
        duration: 0.2 + random() * 0.2,
        drift: (random() - 0.5) * 0.3,
        strength: strength
      });
    }

    function frame(now) {
      raf = 0;
      if (resizePending) {
        resizePending = false;
        applyResize();
      }
      if (!visible || document.hidden || self.dead) return;
      var s = self.settings;
      if (!last) last = now;
      var dt = Math.min(0.05, Math.max(1 / 240, (now - last) / 1000));
      last = now;

      var moving = !s.paused && !reducedMotion;
      /* ورود با ساعتِ دیواری، نه شمارش فریم؛ روی دستگاه کند هم در ۲٫۲ ثانیه تمام می‌شود */
      if (s.intro && !reducedMotion) {
        if (!startedAt) startedAt = now;
        introClock = Math.min(1, (now - startedAt) / (INTRO_SECONDS * 1000));
      } else {
        introClock = 1;
      }
      var presence = easeOut(smooth(0, 0.42, introClock));
      var unfold = easeOut(smooth(0, 0.32, introClock));
      var charge = Math.sin(Math.PI * smooth(0.22, 0.78, introClock)) * 0.35;
      var radius = Math.max(8, (clamp(s.size, 0.1, 1.5) * Math.min(width, height)) / 2);

      var strength = s.interactive && !reducedMotion ? clamp(s.hoverStrength, 0, 1) : 0;
      var px = pointer.x - width / 2;
      var py = height / 2 - pointer.y;
      var reach = Math.sqrt(px * px + py * py);
      var target = pointer.inside ? strength : 0;
      if (heat.power < 0.02) {
        heat.angle = Math.atan2(py, px);
        heat.velocity = 0;
      }
      var turn = wrapAngle(Math.atan2(py, px) - heat.angle);
      heat.velocity += (120 * turn - 19 * heat.velocity) * dt;
      heat.angle = wrapAngle(heat.angle + heat.velocity * dt);
      heat.power += (target - heat.power) * (1 - Math.exp(-dt / (target > heat.power ? 0.3 : 0.55)));
      var nearTarget = Math.exp(-Math.pow((reach - radius) / (radius * 0.45), 2));
      heat.near += (nearTarget - heat.near) * (1 - Math.exp(-dt / 0.15));
      surge *= Math.exp(-dt / 0.7);

      var bx = px / radius;
      var by = py / radius;
      if (Math.sqrt((bx - brush.x) * (bx - brush.x) + (by - brush.y) * (by - brush.y)) > 0.6) pointer.fresh = true;
      if (pointer.fresh) {
        brush.x = bx;
        brush.y = by;
        brush.vx = 0;
        brush.vy = 0;
        pointer.fresh = false;
      }
      var follow = 1 - Math.exp(-dt / 0.05);
      brush.vx += ((bx - brush.x) / dt - brush.vx) * follow;
      brush.vy += ((by - brush.y) / dt - brush.vy) * follow;
      brush.x = bx;
      brush.y = by;
      var brushSpeed = Math.sqrt(brush.vx * brush.vx + brush.vy * brush.vy);
      var cap = brushSpeed > 4 ? 4 / brushSpeed : 1;
      var inBall = Math.exp(-Math.max(0, Math.sqrt(bx * bx + by * by) - 1) * 6);
      var brushPower = pointer.inside ? strength * inBall * presence : 0;
      stirEnergy = stirEnergy * Math.exp(-dt / 1.2) + brushPower * Math.min(brushSpeed, 4) * dt;

      /* نگاه و چرخشِ گرد و غبار */
      var gaze = pointer.inside ? strength * presence : 0;
      var lookX = clamp(bx, -1.6, 1.6) * gaze;
      var lookY = clamp(by, -1.6, 1.6) * gaze;
      look.vx += (40 * (lookX - look.x) - 11 * look.vx) * dt;
      look.vy += (40 * (lookY - look.y) - 11 * look.vy) * dt;
      look.x += look.vx * dt;
      look.y += look.vy * dt;
      var swing = clamp(s.sway, 0, 1);
      turnX = swing * 0.42 * Math.sin(swayClock * 0.23) + look.x * 0.3;
      turnY = swing * 0.12 * Math.sin(swayClock * 0.17 + 1.3) - look.y * 0.16;

      if (moving) {
        var pace = 1 + surge * 0.6 + heat.power * heat.near * 0.3;
        var step = dt * Math.max(0, s.speed) * 2 * pace;
        rimTime += step;
        dustTime += dt * Math.max(0, s.dustSpeed) * (1 + surge * 0.4);
        swayClock += dt * Math.max(0, s.dustSpeed);
        var crackleNow = clamp(s.crackle + surge * 0.5, 0, 1.5);
        if (s.sparks > 0.01 && introClock > 0.55) {
          nextArc -= step * s.sparks * 2 * (0.6 + crackleNow * 0.6);
          if (nextArc <= 0) {
            var local = heat.power * heat.near;
            var angle =
              random() < local * 0.7
                ? heat.angle + (random() - 0.5) * 0.8
                : random() < 0.7
                  ? Math.PI / 2 + (random() - 0.5) * 1.5
                  : random() * Math.PI * 2;
            spawnArc(angle, 0.8 + local * 0.6 + surge * 0.4);
            nextArc = 0.15 + random() * 0.6;
          }
        }
        for (var i = arcs.length - 1; i >= 0; i--) {
          var arc = arcs[i];
          arc.life += step;
          arc.start += arc.drift * step;
          if (arc.life >= arc.duration) arcs.splice(i, 1);
        }
      } else {
        arcs.length = 0;
      }
      for (var a = 0; a < MAX_ARCS; a++) {
        var item = arcs[a];
        arcData[a * 4] = item ? item.start : 0;
        arcData[a * 4 + 1] = item ? item.span : 0;
        arcData[a * 4 + 2] = item ? item.curl : 0;
        arcData[a * 4 + 3] = item ? Math.sin((Math.PI * item.life) / item.duration) * item.strength : 0;
      }

      rebuildDust(s.particleCount);
      var palette = s.palette;

      /* --- پاسِ هم‌زدن گرد و غبار (MRT) --- */
      var layer = dust;
      if (layer && stirProgram && (stirEnergy > 0.002 || kick)) stirring = SETTLE_SECONDS;
      var stirred = false;
      if (layer && layer.read && layer.write && stirProgram && stirring > 0) {
        gl.useProgram(stirProgram);
        bindTriangle(stirProgram);
        gl.bindFramebuffer(gl.FRAMEBUFFER, layer.write.buffer);
        gl.viewport(0, 0, STATE_WIDTH, layer.rows);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, layer.home);
        gl.uniform1i(uStir.tHome, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, layer.seed);
        gl.uniform1i(uStir.tSeed, 1);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, layer.read.textures[0]);
        gl.uniform1i(uStir.tOffset, 2);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, layer.read.textures[1]);
        gl.uniform1i(uStir.tVelocity, 3);
        gl.uniform1f(uStir.uDustTime, dustTime);
        gl.uniform2f(uStir.uTurn, turnX, turnY);
        gl.uniform1f(uStir.uMotion, MOTIONS[s.motion] || 0);
        gl.uniform1f(uStir.uFill, clamp(s.fill, 0, 1));
        gl.uniform1f(uStir.uDt, Math.min(dt, 1 / 30));
        gl.uniform1f(uStir.uReset, 0);
        gl.uniform4f(uStir.uBrush, brush.x, brush.y, brush.vx * cap, brush.vy * cap);
        gl.uniform1f(uStir.uBrushPower, brushPower);
        gl.uniform4f(uStir.uKick, kick ? kick.x : 0, kick ? kick.y : 0, kick ? kick.strength : 0, 0);
        gl.disable(gl.BLEND);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        var swap = layer.read;
        layer.read = layer.write;
        layer.write = swap;
        stirring -= dt;
        stirred = stirring > 0;
        if (!stirred) {
          stirring = 0;
          resetStir();
        }
      }
      kick = null;

      /* --- پاسِ میدان --- */
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneTarget.buffer);
      gl.viewport(0, 0, sceneTarget.width, sceneTarget.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(fieldProgram);
      bindTriangle(fieldProgram);
      gl.uniform2f(uField.uCenter, width / 2, height / 2);
      gl.uniform1f(uField.uRadius, radius);
      gl.uniform1f(uField.uDpr, dpr);
      gl.uniform1f(uField.uLine, Math.max(0.6, radius * 0.0035));
      gl.uniform1f(uField.uTime, rimTime);
      gl.uniform1f(uField.uFrame, Math.floor(rimTime * 24) % 100000);
      gl.uniform1f(uField.uBins, clamp(Math.round((Math.PI * 2 * radius) / 2.6), 240, 900));
      gl.uniform1f(uField.uStrands, Math.round(clamp(s.strands, 1, MAX_STRANDS)));
      gl.uniform1f(uField.uCrackle, clamp(s.crackle, 0, 1) + surge * 0.5 + charge);
      gl.uniform1f(uField.uFlares, clamp(s.flares, 0, 1));
      gl.uniform1f(uField.uGlow, clamp(s.glow, 0, 2) * (1 + surge * 0.5 + charge) * (s.light ? 0.35 : 1));
      gl.uniform1f(uField.uHaze, clamp(s.haze, 0, 2) * (s.light ? 0.6 : 1));
      gl.uniform1f(uField.uFill, clamp(s.fill, 0, 1));
      gl.uniform1f(uField.uPresence, presence);
      gl.uniform1f(uField.uUnfold, unfold);
      gl.uniform1f(uField.uBloom, presence * presence);
      gl.uniform1f(uField.uInside, smooth(0.2, 0.95, introClock));
      gl.uniform1f(uField.uEncode, encode);
      gl.uniform3fv(uField.uRim, palette.rim);
      gl.uniform3fv(uField.uRimHot, palette.rimHot);
      gl.uniform3fv(uField.uRimMid, palette.rimMid);
      gl.uniform3fv(uField.uRimDeep, palette.rimDeep);
      gl.uniform3fv(uField.uSpark, palette.spark);
      gl.uniform3fv(uField.uSparkGlow, palette.sparkGlow);
      gl.uniform3fv(uField.uHazeColor, palette.haze);
      gl.uniform3fv(uField.uEdgeColor, palette.edge);
      gl.uniform4f(uField.uHeat, heat.angle, heat.near, heat.power * presence, 0);
      gl.uniform4fv(uField.uHarmonics, harmonics);
      gl.uniform4fv(uField.uRates, rates);
      gl.uniform4fv(uField.uPhases, phases);
      gl.uniform4fv(uField.uFlareHarmonics, flareHarmonics);
      gl.uniform4fv(uField.uFlareRates, flareRates);
      gl.uniform4fv(uField.uFlarePhases, flarePhases);
      gl.uniform4fv(uField.uArcs, arcData);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      /* --- پاسِ گرد و غبار --- */
      if (layer) {
        gl.useProgram(dustProgram);
        var aIndex = gl.getAttribLocation(dustProgram, "aIndex");
        gl.bindBuffer(gl.ARRAY_BUFFER, stirIndexBuffer);
        gl.enableVertexAttribArray(aIndex);
        gl.vertexAttribPointer(aIndex, 1, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, layer.home);
        gl.uniform1i(uDust.tHome, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, layer.seed);
        gl.uniform1i(uDust.tSeed, 1);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, layer.read ? layer.read.textures[0] : blank);
        gl.uniform1i(uDust.tOffset, 2);
        gl.uniform1f(uDust.uStirred, stirred ? 1 : 0);
        gl.uniform2f(uDust.uCenter, width / 2, height / 2);
        gl.uniform2f(uDust.uViewport, width, height);
        gl.uniform1f(uDust.uRadius, radius);
        gl.uniform1f(uDust.uDpr, dpr);
        gl.uniform1f(uDust.uDepth, clamp(s.depth, 0, 1));
        gl.uniform1f(uDust.uTwinkle, clamp(s.twinkle, 0, 1));
        gl.uniform1f(uDust.uPointScale, Math.max(1, radius / 491));
        gl.uniform1f(uDust.uReveal, smooth(0.18, 1, introClock));
        gl.uniform1f(uDust.uEncode, encode);
        gl.uniform1f(uDust.uShape, SHAPES[s.particleShape] || 0);
        gl.uniform1f(uDust.uDustTime, dustTime);
        gl.uniform2f(uDust.uTurn, turnX, turnY);
        gl.uniform1f(uDust.uMotion, MOTIONS[s.motion] || 0);
        gl.uniform1f(uDust.uFill, clamp(s.fill, 0, 1));
        gl.uniform3fv(uDust.uRimTone, palette.rim);
        for (var t = 0; t < 5; t++) {
          tones[t * 3] = palette.tones[t][0];
          tones[t * 3 + 1] = palette.tones[t][1];
          tones[t * 3 + 2] = palette.tones[t][2];
        }
        gl.uniform3fv(uDust.uTones, tones);
        gl.drawArrays(gl.POINTS, 0, stirCount);
        gl.disableVertexAttribArray(aIndex);
      }

      /* --- پاسِ ترکیب --- */
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.BLEND);
      gl.useProgram(compositeProgram);
      bindTriangle(compositeProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneTarget.textures[0]);
      gl.uniform1i(uComposite.tScene, 0);
      gl.uniform1f(uComposite.uLight, s.light ? 1 : 0);
      gl.uniform1f(uComposite.uDecode, 1 / encode);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      var settling =
        Math.abs(target - heat.power) > 0.002 ||
        surge > 0.002 ||
        stirring > 0 ||
        Math.abs(heat.velocity) > 0.01 ||
        Math.sqrt(look.vx * look.vx + look.vy * look.vy) > 0.001;
      if (visible && (moving || introClock < 1 || settling)) raf = requestAnimationFrame(frame);
    }

    function wake() {
      if (raf || !visible || self.dead) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    }

    function locate(event) {
      var rect = container.getBoundingClientRect();
      var x = event.clientX - rect.left;
      var y = event.clientY - rect.top;
      return { x: x, y: y, inside: x >= 0 && y >= 0 && x <= rect.width && y <= rect.height };
    }

    function onMove(event) {
      var spot = locate(event);
      if (spot.inside && !pointer.inside) pointer.fresh = true;
      pointer.x = spot.x;
      pointer.y = spot.y;
      pointer.inside = spot.inside;
      if (spot.inside) wake();
    }

    function onDown(event) {
      var s = self.settings;
      var spot = locate(event);
      if (!s || !s.interactive || reducedMotion || !spot.inside) return;
      if (!pointer.inside) pointer.fresh = true;
      pointer.x = spot.x;
      pointer.y = spot.y;
      pointer.inside = true;
      var radius = Math.max(8, (clamp(s.size, 0.1, 1.5) * Math.min(width, height)) / 2);
      var kx = (spot.x - width / 2) / radius;
      var ky = (height / 2 - spot.y) / radius;
      var distance = Math.sqrt(kx * kx + ky * ky);
      if (distance > 1.3) return;
      var strength = clamp(s.hoverStrength, 0, 1);
      kick = { x: kx, y: ky, strength: strength * 1.2 };
      surge = Math.max(surge, strength);
      var angle = Math.atan2(ky, kx);
      spawnArc(angle + (random() - 0.5) * 0.5, 1.3);
      spawnArc(angle + Math.PI + (random() - 0.5) * 1.2, 1.1);
      wake();
    }

    function onLeave() {
      pointer.inside = false;
      wake();
    }

    function onOut(event) {
      if (!event.relatedTarget) onLeave();
    }

    function onUp(event) {
      if (event.pointerType === "touch") onLeave();
    }

    function onVisibility() {
      if (!document.hidden) wake();
    }

    container.addEventListener("pointermove", onMove, { passive: true });
    container.addEventListener("pointerdown", onDown, { passive: true });
    container.addEventListener("pointerleave", onLeave, { passive: true });
    container.addEventListener("pointercancel", onLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    var resizeObserver = null;
    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(function () {
        resizePending = true;
        wake();
      });
      resizeObserver.observe(container);
    }
    var intersection = null;
    if (typeof IntersectionObserver === "function") {
      intersection = new IntersectionObserver(function (entries) {
        visible = entries[0] ? entries[0].isIntersecting : true;
        if (visible) wake();
      });
      intersection.observe(container);
    }

    this._wake = wake;
    this.destroy = function () {
      if (self.dead) return;
      self.dead = true;
      visible = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (resizeObserver) resizeObserver.disconnect();
      if (intersection) intersection.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      container.removeEventListener("pointermove", onMove);
      container.removeEventListener("pointerdown", onDown);
      container.removeEventListener("pointerleave", onLeave);
      container.removeEventListener("pointercancel", onLeave);
      disposeDust();
      disposeTarget(sceneTarget);
      gl.deleteTexture(blank);
      gl.deleteBuffer(triBuffer);
      gl.deleteBuffer(uvBuffer);
      gl.deleteProgram(fieldProgram);
      gl.deleteProgram(dustProgram);
      gl.deleteProgram(compositeProgram);
      if (stirProgram) gl.deleteProgram(stirProgram);
      var lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    };

    wake();
  };

  global.CrystalizedBall = CrystalizedBall;
})(window);
