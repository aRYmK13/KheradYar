/* خردیار — GradientASCII
   پورتِ بدون‌وابستگی از کامپوننت React Bits به جاوااسکریپت خالص.
   بدون شبکه، بدون کتابخانه، سازگار با file://

   تفاوت‌های عمدی با نسخهٔ اصلی:
   • props به‌صورت options یک سازندهٔ ساده پاس داده می‌شوند، نه JSX.
   • کامپایل شیدرها همگام است (بدون مسیر KHR_parallel_shader_compile).
   • اگر WebGL2 یا framebuffer چندرنگی در دسترس نباشد، بی‌صدا رها می‌کند.
   • در prefers-reduced-motion فقط یک فریم ثابت رسم می‌شود. */
(function (global) {
  "use strict";

  var MAX_COLORS = 8;
  var MAX_CLICKS = 4;
  var MAX_TRAIL = 24;
  var CLICK_LIFE = 1.2;
  var TRAIL_LIFE = 0.7;
  var TRAIL_STEP = 0.015;
  var INTRO_SECONDS = 2.4;
  var ATLAS_CELL_W = 60;
  var ATLAS_CELL_H = 100;
  var ATLAS_COLUMNS = 16;
  var FONT_SCALE = 0.78;

  var DEFAULT_COLORS = ["#242871", "#f5f5fa", "#9699cb", "#2c318b"];
  var DEFAULT_CHARACTERS = " =+xX0S8#@";
  var DEFAULT_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Courier New", monospace';

  var SHAPES = { horizon: 0, pinch: 1, rise: 2, eclipse: 3 };
  var CLICK_EFFECTS = { none: 0, wave: 1, burst: 2 };

  var VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  var COMMON = `
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

  var FIELD = `#version 300 es
precision highp float;
precision highp int;
uniform float uAspect;
uniform float uTime;
uniform int uShape;
uniform vec3 uRamp[8];
uniform int uCount;
uniform float uScale;
uniform float uSoftness;
uniform float uFlow;
uniform vec2 uSeed;
uniform vec4 uTrail[24];
uniform float uRadius;
uniform vec4 uClicks[4];
uniform int uClickEffect;
uniform float uIntro;
uniform float uFrame;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outAux;
${COMMON}
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0;
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(hash22(i), f);
  float b = dot(hash22(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(hash22(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(hash22(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec3 labToRgb(vec3 lab) {
  float l = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 encode(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 horizon(vec2 p, float time, out float order) {
  float span = 0.5 * max(uAspect, 1.0);
  float x = p.x / span;
  float arch = -0.17 - 0.2 * x * x + 0.02 * sin(time * 0.6);
  float soft = mix(0.05, 0.22, uSoftness);
  float edge = p.y - arch;
  float rim = 0.38 * smoothstep(-soft, 0.42, edge);
  vec2 sun = vec2(0.08 * sin(time * 0.31) * span, 0.58);
  float spread = length((p - sun) / vec2(0.95 * span, 0.75));
  float sky = mix(0.55, 1.0, smoothstep(0.2, 0.95, spread));
  order = clamp(edge * 1.3, 0.0, 1.0);
  return vec3(rim, sky, smoothstep(0.18, 0.62, edge));
}

vec3 pinch(vec2 p, float time, out float order) {
  float span = 0.5 * max(uAspect, 0.75);
  float x = p.x / span;
  float sway = 0.02 * sin(x * 1.7 + time * 0.55);
  float breathe = 1.0 + 0.06 * sin(time * 0.8);
  float width = (0.13 + 0.22 * x * x) * breathe * mix(0.85, 1.2, uSoftness);
  float y = abs(p.y - sway) / width;
  float t = exp(-pow(y, 2.2)) * (0.42 + 0.58 * exp(-x * x * 1.8));
  order = clamp(abs(p.y - sway) * 2.4 + abs(x) * 0.3, 0.0, 1.0);
  return vec3(t, t, 0.0);
}

vec3 rise(vec2 p, float time, out float order) {
  float wide = max(uAspect, 0.9);
  vec2 center = vec2(0.05 * sin(time * 0.45) * wide, -0.7);
  vec2 radius = vec2(0.82 * wide, 0.64 * (1.0 + 0.04 * sin(time * 0.8)));
  float d = length((p - center) / radius);
  float soft = mix(0.6, 1.15, uSoftness);
  float t = clamp(pow(clamp(1.0 - d, 0.0, 1.0), soft) * 1.35, 0.0, 1.0);
  order = clamp((d - 0.2) * 1.3, 0.0, 1.0);
  return vec3(t, t, 0.0);
}

vec3 eclipse(vec2 p, float time, out float order) {
  float fit = min(1.0, uAspect * 1.25);
  float r = 0.23 * fit * (1.0 + 0.015 * sin(time * 0.9));
  float angle = atan(p.y, p.x);
  float rays = noise(vec2(cos(angle), sin(angle)) * 2.2 + time * 0.08) * 0.8 + 0.6;
  float d = length(p) - r;
  float reach = mix(0.07, 0.15, uSoftness) * rays * fit;
  float t = smoothstep(-0.006, 0.006 + 0.02 * uSoftness, d) * exp(-max(d, 0.0) / reach);
  order = clamp(d * 2.0, 0.0, 1.0);
  return vec3(t, t, 0.0);
}

vec4 tone(float t) {
  float x = smoothstep(0.3, 1.0, t) * float(uCount - 1);
  int index = int(floor(x));
  return vec4(mix(uRamp[index], uRamp[min(index + 1, uCount - 1)], fract(x)), smoothstep(0.0, 0.38, t));
}

void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float time = uTime;
  vec2 q = p / uScale;
  vec2 warp = vec2(
    noise(q * 1.6 + uSeed + vec2(0.0, time * 0.3)),
    noise(q * 1.6 + uSeed.yx + vec2(4.3, -time * 0.24))
  ) - 0.5;
  q += warp * uFlow * (uShape == 3 ? 0.04 : 0.18);
  float order = 0.0;
  vec3 shape;
  if (uShape == 0) shape = horizon(q, time, order);
  else if (uShape == 1) shape = pinch(q, time, order);
  else if (uShape == 2) shape = rise(q, time, order);
  else shape = eclipse(q, time, order);

  float reveal = clamp((uIntro * 1.45 - order) / 0.45, 0.0, 1.0);
  reveal = reveal * reveal * (3.0 - 2.0 * reveal);

  float scramble = 0.0;
  for (int i = 0; i < 24; i++) {
    vec4 point = uTrail[i];
    if (point.z <= 0.0) continue;
    vec2 d = p - point.xy;
    scramble = max(scramble, point.z * exp(-dot(d, d) / (uRadius * uRadius)));
  }
  for (int i = 0; i < 4; i++) {
    vec4 c = uClicks[i];
    if (c.w <= 0.0) continue;
    float d = length(p - c.xy);
    if (uClickEffect == 1) {
      scramble = max(scramble, exp(-pow((d - c.z * 0.75) / 0.06, 2.0)) * c.w);
    } else if (uClickEffect == 2) {
      float size = 0.08 + 0.22 * (1.0 - exp(-c.z * 5.0));
      scramble = max(scramble, (1.0 - smoothstep(size * 0.6, size, d)) * c.w);
    }
  }
  vec2 t = clamp(shape.xy * mix(0.7, 1.0, reveal), 0.0, 1.0);
  vec4 mixed = mix(tone(t.x), tone(t.y), shape.z);
  vec3 color = encode(labToRgb(mixed.rgb));
  float alpha = mixed.a * reveal;
  float dither = (hash12(gl_FragCoord.xy + uFrame * 13.7) - 0.5) / 255.0;
  outColor = clamp(vec4(color * alpha + dither, alpha + dither), 0.0, 1.0);
  outAux = vec4(reveal, scramble, 0.0, 1.0);
}`;

  var GLYPHS = `
uniform sampler2D uField;
uniform sampler2D uAux;
uniform sampler2D uAtlas;
uniform vec2 uResolution;
uniform vec2 uCell;
uniform vec2 uOffset;
uniform vec2 uAtlasGrid;
uniform float uCount;
uniform float uDensity;
uniform float uOpacity;
uniform float uFlicker;
uniform float uDepth;
uniform float uGlyphTime;
uniform float uSeedValue;
uniform float uLight;
${COMMON}
float sampleGlyph(float index, vec2 local, vec2 coord, float soft) {
  float column = mod(index, uAtlasGrid.x);
  float row = floor(index / uAtlasGrid.x);
  vec2 atlasUv = vec2((column + local.x) / uAtlasGrid.x, (row + 1.0 - local.y) / uAtlasGrid.y);
  vec2 continuous = coord / uAtlasGrid;
  float scale = exp2(soft);
  return textureGrad(uAtlas, atlasUv, dFdx(continuous) * scale, dFdy(continuous) * scale).a;
}

vec4 glyphAt(vec2 px) {
  vec2 coord = (px - uOffset) / uCell;
  vec2 cell = floor(coord);
  vec2 local = coord - cell;
  vec2 uv = clamp(((cell + 0.5) * uCell + uOffset) / uResolution, vec2(0.0), vec2(1.0));
  vec4 field = texture(uField, uv);
  vec4 aux = texture(uAux, uv);
  vec3 visible = uLight > 0.5 ? field.rgb + (1.0 - field.a) : field.rgb;
  float luma = dot(visible, vec3(0.2126, 0.7152, 0.0722));
  float value = uLight > 0.5 ? clamp((1.0 - luma) * 1.5, 0.0, 1.0) : luma;
  float pick = hash12(cell + uSeedValue * 7.31);
  float level = hash12(cell * 1.73 + 4.1 + uSeedValue);
  float tick = floor(uGlyphTime * 9.0 + level * 9.0);
  float wobble = (hash12(cell * 2.31 + tick * 17.7) - 0.5) * uFlicker * 0.4 + (level - 0.5) * 0.1;
  float tone = clamp(pow(value, 0.75) + wobble, 0.0, 1.0);
  float index = floor(tone * (uCount - 1.0) + 0.5);
  float decode = max(aux.g, 1.0 - aux.r);
  if (decode > 0.02) {
    float frame = floor(uGlyphTime * 20.0);
    if (hash12(cell * 3.7 + frame * 5.3) < decode * 1.25) index = 1.0 + floor(hash12(cell + frame * 1.37) * (uCount - 1.0));
  }
  float present = step(pick, uDensity * mix(1.0, 0.3 + tone * 1.1, 0.55));
  float cutoff = smoothstep(0.03, 0.1, value);
  float focus = step(hash12(cell * 0.71 + 9.2 + uSeedValue), uDepth);
  float coverage = sampleGlyph(index, local, coord, focus * 1.2);
  float alpha = uOpacity * present * cutoff * coverage * mix(1.0, 0.35 + 0.65 * level, 0.55) * (1.0 - focus * 0.5);
  if (uLight < 0.5) {
    vec3 light = field.rgb * 0.55 + vec3(0.03) * field.a;
    return vec4(light * alpha, 0.6 * field.a * alpha);
  }
  vec3 ink = visible * 0.8;
  return vec4(ink * alpha, alpha);
}
`;

  var HALO = `#version 300 es
precision highp float;
uniform float uDownscale;
in vec2 vUv;
out vec4 outColor;
${GLYPHS}
void main() {
  outColor = glyphAt(gl_FragCoord.xy * uDownscale);
}`;

  var BLUR = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uStep;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec4 sum = texture(uSource, vUv) * 0.2270270270;
  sum += texture(uSource, vUv + uStep * 1.3846153846) * 0.3162162162;
  sum += texture(uSource, vUv - uStep * 1.3846153846) * 0.3162162162;
  sum += texture(uSource, vUv + uStep * 3.2307692308) * 0.0702702703;
  sum += texture(uSource, vUv - uStep * 3.2307692308) * 0.0702702703;
  outColor = sum;
}`;

  var COMPOSITE = `#version 300 es
precision highp float;
uniform sampler2D uHalo;
uniform float uGlow;
uniform float uGradient;
uniform float uGrain;
uniform float uFrame;
in vec2 vUv;
out vec4 outColor;
${GLYPHS}
void main() {
  vec4 base = texture(uField, vUv) * uGradient;
  vec4 glyph = glyphAt(gl_FragCoord.xy);
  vec4 halo = texture(uHalo, vUv) * uGlow;
  vec4 color;
  if (uLight < 0.5) {
    color = base + glyph + halo;
  } else {
    color = glyph + base * (1.0 - glyph.a);
    color += halo * 0.6 * (1.0 - color.a);
  }
  float grain = (hash12(gl_FragCoord.xy + uFrame * vec2(17.0, 59.0)) + hash12(gl_FragCoord.xy * 1.31 + uFrame * 7.0) - 1.0) * uGrain;
  float body = clamp(color.a, 0.0, 1.0);
  color.rgb += grain * (0.25 + body) * 0.5;
  color.a = clamp(color.a, 0.0, 1.0);
  color.rgb = clamp(color.rgb, 0.0, color.a);
  outColor = color;
}`;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function toLinear(value) {
    return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  }

  function toLab(rgb) {
    var lr = toLinear(rgb[0]);
    var lg = toLinear(rgb[1]);
    var lb = toLinear(rgb[2]);
    var l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    var m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    var s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    ];
  }

  function compileShader(gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  }

  function link(gl, fragmentSource) {
    var vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX);
    var fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertex || !fragment) return null;
    var program = gl.createProgram();
    if (!program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.warn("GradientASCII:", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    var uniforms = {};
    var count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < count; i += 1) {
      var info = gl.getActiveUniform(program, i);
      if (!info) continue;
      var name = info.name.replace(/\[0\]$/, "");
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    return { program: program, uniforms: uniforms };
  }

  function createTarget(gl, count) {
    var textures = [];
    for (var i = 0; i < count; i += 1) {
      var texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      textures.push(texture);
    }
    return { textures: textures, framebuffer: gl.createFramebuffer(), width: 0, height: 0 };
  }

  function sizeTarget(gl, target, width, height) {
    if (target.width === width && target.height === height) return;
    target.width = width;
    target.height = height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    target.textures.forEach(function (texture, index) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + index, gl.TEXTURE_2D, texture, 0);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function buildAtlas(gl, characters, fontFamily) {
    var list = [];
    var seen = {};
    characters.split("").forEach(function (char) {
      if (char === "\n" || char === "\r" || seen[char]) return;
      seen[char] = true;
      list.push(char);
    });
    if (!list.length) list.push(" ");

    var font = "300 " + Math.round(ATLAS_CELL_H * FONT_SCALE) + "px " + fontFamily;
    var columns = Math.min(ATLAS_COLUMNS, list.length);
    var rows = Math.ceil(list.length / columns);
    var canvas = document.createElement("canvas");
    canvas.width = ATLAS_CELL_W * columns;
    canvas.height = ATLAS_CELL_H * rows;

    var context = canvas.getContext("2d");
    if (context) {
      context.font = font;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = "#fff";
      list.forEach(function (char, index) {
        var column = index % columns;
        var row = Math.floor(index / columns);
        context.fillText(char, column * ATLAS_CELL_W + ATLAS_CELL_W / 2, row * ATLAS_CELL_H + ATLAS_CELL_H / 2 + 3);
      });
    }

    var texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    return { texture: texture, count: list.length, grid: [columns, rows] };
  }

  function GradientASCII(container, options) {
    this.container = container;
    this.options = options || {};
    this.settings = this._settings();
    this.canvas = null;
    this.gl = null;
    this.raf = 0;
    this.last = 0;
    this.visible = true;
    this.disposed = false;
    this.time = 0;
    this.glyphTime = 0;
    this.frameSeed = 0;
    this.grainClock = 0;
    this.view = { width: 1, height: 1, ratio: 1 };
    this.ramp = new Float32Array(MAX_COLORS * 3);
    this.clickData = new Float32Array(MAX_CLICKS * 4);
    this.trailData = new Float32Array(MAX_TRAIL * 4);
    this.clicks = [];
    this.trail = [];
    this.pointer = { x: 0, y: 0, inside: false };
    this.atlas = null;
    this.atlasKey = "";
    this.paletteKey = "";
    this.reduce = false;
    this._frame = this._frame.bind(this);

    this._init();
  }

  GradientASCII.prototype._settings = function () {
    var opts = this.options;
    var palette = Array.isArray(opts.colors) && opts.colors.length ? opts.colors.slice(0, MAX_COLORS) : DEFAULT_COLORS;
    var colors = palette.length > 1 ? palette : [palette[0], palette[0]];

    return {
      colors: colors,
      shape: SHAPES[opts.shape] === undefined ? 0 : SHAPES[opts.shape],
      characters: opts.characters || DEFAULT_CHARACTERS,
      cellSize: clamp(Number(opts.cellSize) || 18, 6, 64),
      density: clamp(opts.density === undefined ? 0.8 : Number(opts.density), 0, 1),
      glyphOpacity: clamp(opts.glyphOpacity === undefined ? 0.85 : Number(opts.glyphOpacity), 0, 1),
      glow: clamp(opts.glow === undefined ? 0.2 : Number(opts.glow), 0, 2),
      depthOfField: clamp(Number(opts.depthOfField) || 0, 0, 1),
      flicker: clamp(opts.flicker === undefined ? 0.2 : Number(opts.flicker), 0, 1),
      softness: clamp(opts.softness === undefined ? 0.5 : Number(opts.softness), 0, 1),
      scale: clamp(opts.scale === undefined ? 1 : Number(opts.scale), 0.4, 2.5),
      flow: clamp(opts.flow === undefined ? 0.5 : Number(opts.flow), 0, 2),
      speed: Math.max(0, opts.speed === undefined ? 1 : Number(opts.speed)),
      gradientOpacity: clamp(opts.gradientOpacity === undefined ? 0.9 : Number(opts.gradientOpacity), 0, 1),
      grain: clamp(opts.grain === undefined ? 0.08 : Number(opts.grain), 0, 0.4),
      variation: Math.max(0, Number(opts.variation) || 0),
      mouseInteraction: opts.mouseInteraction !== false,
      scrambleRadius: clamp(opts.scrambleRadius === undefined ? 0.1 : Number(opts.scrambleRadius), 0.02, 0.4),
      clickEffect: CLICK_EFFECTS[opts.clickEffect] === undefined ? 1 : CLICK_EFFECTS[opts.clickEffect],
      intro: opts.intro !== false,
      lightMode: opts.lightMode === true,
      fontFamily: opts.fontFamily || DEFAULT_FONT,
      dpr: opts.dpr
    };
  };

  GradientASCII.prototype._init = function () {
    var self = this;
    var container = this.container;
    if (!container) return;

    var canvas = container.querySelector("canvas.gradient-ascii-canvas");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "gradient-ascii-canvas";
      canvas.setAttribute("aria-hidden", "true");
      container.appendChild(canvas);
    }
    this.canvas = canvas;

    var gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false
    });
    if (!gl) {
      container.setAttribute("data-ascii", "off");
      return;
    }
    this.gl = gl;

    this.field = link(gl, FIELD);
    this.halo = link(gl, HALO);
    this.blur = link(gl, BLUR);
    this.composite = link(gl, COMPOSITE);

    if (!this.field || !this.halo || !this.blur || !this.composite) {
      container.setAttribute("data-ascii", "off");
      return;
    }

    this.vao = gl.createVertexArray();
    this.fieldTarget = createTarget(gl, 2);
    this.haloA = createTarget(gl, 1);
    this.haloB = createTarget(gl, 1);

    this.probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    this.colorCache = {};

    var query = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    this.reduce = query ? query.matches : false;
    this.introClock = this.settings.intro && !this.reduce ? 0 : 1;

    this._onPointerMove = function (event) {
      self._locate(event);
      var s = self.settings;
      if (!self.pointer.inside || !s.mouseInteraction || self.reduce) return;
      var head = self.trail[0];
      var gap = head ? Math.hypot(self.pointer.x - head.x, self.pointer.y - head.y) : Infinity;
      if (gap < TRAIL_STEP) return;
      if (head && head.age < 0.1) {
        var steps = Math.min(6, Math.floor(gap / (TRAIL_STEP * 2)));
        for (var i = 1; i <= steps; i += 1) {
          var k = i / (steps + 1);
          self.trail.unshift({ x: head.x + (self.pointer.x - head.x) * k, y: head.y + (self.pointer.y - head.y) * k, age: 0 });
        }
      }
      self.trail.unshift({ x: self.pointer.x, y: self.pointer.y, age: 0 });
      self.trail.length = Math.min(self.trail.length, MAX_TRAIL);
      self._wake();
    };

    this._onPointerDown = function (event) {
      self._locate(event);
      var s = self.settings;
      if (!self.pointer.inside || !s.clickEffect || self.reduce) return;
      self.clicks.unshift({ x: self.pointer.x, y: self.pointer.y, age: 0 });
      if (self.clicks.length > MAX_CLICKS) self.clicks.pop();
      self._wake();
    };

    this._onVisibility = function () {
      self.last = 0;
      self._wake();
    };

    this._onResize = function () {
      self._measure();
    };

    this.resizeObserver = new ResizeObserver(this._onResize);
    this.resizeObserver.observe(container);

    this.intersection = new IntersectionObserver(function (entries) {
      self.visible = entries.some(function (entry) {
        return entry.isIntersecting;
      });
      if (self.visible) {
        self.last = 0;
        self._wake();
      }
    });
    this.intersection.observe(container);

    window.addEventListener("pointermove", this._onPointerMove, { passive: true });
    window.addEventListener("pointerdown", this._onPointerDown, { passive: true });
    document.addEventListener("visibilitychange", this._onVisibility);

    this._measure();
    this._wake();
  };

  GradientASCII.prototype._parse = function (value) {
    var key = String(value);
    if (this.colorCache[key]) return this.colorCache[key];
    var rgb = [0, 0, 0];
    if (this.probe) {
      this.probe.clearRect(0, 0, 1, 1);
      this.probe.fillStyle = "#000000";
      this.probe.fillStyle = key;
      this.probe.fillRect(0, 0, 1, 1);
      var data = this.probe.getImageData(0, 0, 1, 1).data;
      rgb = [data[0] / 255, data[1] / 255, data[2] / 255];
    }
    this.colorCache[key] = rgb;
    return rgb;
  };

  GradientASCII.prototype._syncAtlas = function () {
    var self = this;
    var gl = this.gl;
    var s = this.settings;
    var key = s.fontFamily + "|" + s.characters;
    if (key === this.atlasKey && this.atlas) return;
    this.atlasKey = key;
    if (this.atlas) gl.deleteTexture(this.atlas.texture);
    this.atlas = buildAtlas(gl, s.characters, s.fontFamily);

    if (document.fonts && document.fonts.load) {
      document.fonts.load("300 64px " + s.fontFamily, s.characters).then(
        function () {
          if (self.disposed || self.atlasKey !== key) return;
          if (self.atlas) gl.deleteTexture(self.atlas.texture);
          self.atlas = buildAtlas(gl, s.characters, s.fontFamily);
          self._draw();
        },
        function () {}
      );
    }
  };

  GradientASCII.prototype._syncPalette = function () {
    var s = this.settings;
    var key = s.colors.join(",");
    if (key === this.paletteKey) return;
    this.paletteKey = key;
    for (var i = 0; i < s.colors.length; i += 1) {
      this.ramp.set(toLab(this._parse(s.colors[i])), i * 3);
    }
  };

  GradientASCII.prototype._bindGlyphs = function (program, width, height) {
    var gl = this.gl;
    var atlas = this.atlas;
    if (!atlas) return;

    var s = this.settings;
    var u = program.uniforms;
    var cellH = s.cellSize * this.view.ratio;
    var cellW = cellH * (ATLAS_CELL_W / ATLAS_CELL_H);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTarget.textures[0]);
    gl.uniform1i(u.uField, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTarget.textures[1]);
    gl.uniform1i(u.uAux, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    gl.uniform1i(u.uAtlas, 2);

    gl.uniform2f(u.uResolution, width, height);
    gl.uniform2f(u.uCell, cellW, cellH);
    gl.uniform2f(
      u.uOffset,
      (width - Math.ceil(width / cellW) * cellW) / 2,
      (height - Math.ceil(height / cellH) * cellH) / 2
    );
    gl.uniform2f(u.uAtlasGrid, atlas.grid[0], atlas.grid[1]);
    gl.uniform1f(u.uCount, atlas.count);
    gl.uniform1f(u.uDensity, s.density);
    gl.uniform1f(u.uOpacity, s.glyphOpacity);
    gl.uniform1f(u.uFlicker, this.reduce ? 0 : s.flicker);
    gl.uniform1f(u.uDepth, s.depthOfField);
    gl.uniform1f(u.uGlyphTime, this.glyphTime);
    gl.uniform1f(u.uSeedValue, s.variation);
    gl.uniform1f(u.uLight, s.lightMode ? 1 : 0);
  };

  GradientASCII.prototype._draw = function () {
    var gl = this.gl;
    if (!gl || !this.field) return;

    var s = this.settings;
    var canvas = this.canvas;
    var view = this.view;
    var aspect = view.width / Math.max(view.height, 1);

    this._syncAtlas();
    this._syncPalette();

    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);

    /* ۱) میدان نور و لایهٔ کمکی، نصف اندازه */
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fieldTarget.framebuffer);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, this.fieldTarget.width, this.fieldTarget.height);
    gl.useProgram(this.field.program);

    var fu = this.field.uniforms;
    gl.uniform1f(fu.uAspect, aspect);
    gl.uniform1f(fu.uTime, this.time);
    gl.uniform1i(fu.uShape, s.shape);
    gl.uniform3fv(fu.uRamp, this.ramp);
    gl.uniform1i(fu.uCount, s.colors.length);
    gl.uniform1f(fu.uScale, s.scale);
    gl.uniform1f(fu.uSoftness, s.softness);
    gl.uniform1f(fu.uFlow, s.flow);
    gl.uniform2f(fu.uSeed, s.variation * 3.17, s.variation * 1.91);
    gl.uniform4fv(fu.uTrail, this.trailData);
    gl.uniform1f(fu.uRadius, s.scrambleRadius);
    gl.uniform4fv(fu.uClicks, this.clickData);
    gl.uniform1i(fu.uClickEffect, s.clickEffect);
    gl.uniform1f(fu.uIntro, this.introClock);
    gl.uniform1f(fu.uFrame, this.frameSeed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    /* ۲) هالهٔ نرم */
    var glowing = s.glow > 0.001;
    if (glowing) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.haloA.framebuffer);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.viewport(0, 0, this.haloA.width, this.haloA.height);
      gl.useProgram(this.halo.program);
      this._bindGlyphs(this.halo, canvas.width, canvas.height);
      gl.uniform1f(this.halo.uniforms.uDownscale, canvas.width / this.haloA.width);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.useProgram(this.blur.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(this.blur.uniforms.uSource, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.haloB.framebuffer);
      gl.bindTexture(gl.TEXTURE_2D, this.haloA.textures[0]);
      gl.uniform2f(this.blur.uniforms.uStep, 1 / this.haloA.width, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.haloA.framebuffer);
      gl.bindTexture(gl.TEXTURE_2D, this.haloB.textures[0]);
      gl.uniform2f(this.blur.uniforms.uStep, 0, 1 / this.haloA.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /* ۳) ترکیب روی صفحه */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(this.composite.program);
    this._bindGlyphs(this.composite, canvas.width, canvas.height);

    var cu = this.composite.uniforms;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.haloA.textures[0]);
    gl.uniform1i(cu.uHalo, 3);
    gl.uniform1f(cu.uGlow, glowing ? s.glow : 0);
    gl.uniform1f(cu.uGradient, s.gradientOpacity);
    gl.uniform1f(cu.uGrain, s.grain);
    gl.uniform1f(cu.uFrame, this.frameSeed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(null);
  };

  GradientASCII.prototype._measure = function () {
    var gl = this.gl;
    if (!gl || this.disposed) return;

    var s = this.settings;
    var view = this.view;
    var canvas = this.canvas;

    view.width = Math.max(1, this.container.clientWidth);
    view.height = Math.max(1, this.container.clientHeight);
    view.ratio = Math.min(s.dpr || window.devicePixelRatio || 1, 2);

    canvas.width = Math.max(1, Math.round(view.width * view.ratio));
    canvas.height = Math.max(1, Math.round(view.height * view.ratio));

    sizeTarget(gl, this.fieldTarget, Math.max(1, Math.round(canvas.width / 2)), Math.max(1, Math.round(canvas.height / 2)));
    var haloWidth = Math.max(1, Math.round(canvas.width / 4));
    var haloHeight = Math.max(1, Math.round(canvas.height / 4));
    sizeTarget(gl, this.haloA, haloWidth, haloHeight);
    sizeTarget(gl, this.haloB, haloWidth, haloHeight);

    this._draw();
    this._wake();
  };

  GradientASCII.prototype._locate = function (event) {
    var rect = this.container.getBoundingClientRect();
    var x = (event.clientX - rect.left) / Math.max(1, rect.width);
    var y = 1 - (event.clientY - rect.top) / Math.max(1, rect.height);
    var aspect = rect.width / Math.max(1, rect.height);
    this.pointer.inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    this.pointer.x = (x - 0.5) * aspect;
    this.pointer.y = y - 0.5;
  };

  GradientASCII.prototype._updateInput = function (dt) {
    var i;

    for (i = 0; i < this.trail.length; i += 1) this.trail[i].age += dt;
    while (this.trail.length && this.trail[this.trail.length - 1].age > TRAIL_LIFE) this.trail.pop();

    for (i = 0; i < MAX_TRAIL; i += 1) {
      var point = this.trail[i];
      if (!point) {
        this.trailData[i * 4 + 2] = 0;
        continue;
      }
      var k = 1 - point.age / TRAIL_LIFE;
      this.trailData[i * 4] = point.x;
      this.trailData[i * 4 + 1] = point.y;
      this.trailData[i * 4 + 2] = k * k;
      this.trailData[i * 4 + 3] = 0;
    }

    for (i = 0; i < this.clicks.length; i += 1) this.clicks[i].age += dt;
    while (this.clicks.length && this.clicks[this.clicks.length - 1].age > CLICK_LIFE) this.clicks.pop();

    for (i = 0; i < MAX_CLICKS; i += 1) {
      var click = this.clicks[i];
      if (!click) {
        this.clickData[i * 4 + 3] = 0;
        continue;
      }
      var t = click.age / CLICK_LIFE;
      var envelope = Math.min(1, click.age / 0.08) * (1 - t) * (1 - t);
      this.clickData[i * 4] = click.x;
      this.clickData[i * 4 + 1] = click.y;
      this.clickData[i * 4 + 2] = click.age;
      this.clickData[i * 4 + 3] = envelope;
    }
  };

  GradientASCII.prototype._frame = function (now) {
    this.raf = 0;
    if (this.disposed || !this.visible || document.hidden) return;

    var s = this.settings;
    var dt = this.last ? clamp((now - this.last) / 1000, 0.001, 0.05) : 1 / 60;
    this.last = now;

    if (!this.reduce) {
      this.time += dt * s.speed * 0.5;
      this.glyphTime += dt * Math.max(s.speed, 0.15);
    }
    if (this.introClock < 1) this.introClock = Math.min(1, this.introClock + dt / INTRO_SECONDS);

    this.grainClock += dt;
    if (!this.reduce && this.grainClock > 1 / 24) {
      this.grainClock = 0;
      this.frameSeed = (this.frameSeed + 1) % 97;
    }

    this._updateInput(dt);
    this._draw();

    var busy = !this.reduce || this.introClock < 1 || this.clicks.length > 0 || this.trail.length > 0;
    if (busy) this.raf = global.requestAnimationFrame(this._frame);
    else this.last = 0;
  };

  GradientASCII.prototype._wake = function () {
    if (!this.raf && !this.disposed && this.visible && !document.hidden) {
      this.raf = global.requestAnimationFrame(this._frame);
    }
  };

  GradientASCII.prototype.destroy = function () {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;

    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.intersection) this.intersection.disconnect();

    window.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerdown", this._onPointerDown);
    document.removeEventListener("visibilitychange", this._onVisibility);

    var gl = this.gl;
    if (!gl || gl.isContextLost()) return;

    var self = this;
    [this.fieldTarget, this.haloA, this.haloB].forEach(function (target) {
      if (!target) return;
      target.textures.forEach(function (texture) {
        gl.deleteTexture(texture);
      });
      gl.deleteFramebuffer(target.framebuffer);
    });
    if (this.atlas) gl.deleteTexture(this.atlas.texture);
    gl.deleteVertexArray(this.vao);
    [this.field, this.halo, this.blur, this.composite].forEach(function (item) {
      if (item) gl.deleteProgram(item.program);
    });

    var lose = gl.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
  };

  global.GradientASCII = GradientASCII;
})(window);
