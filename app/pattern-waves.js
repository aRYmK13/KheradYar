/* ==========================================================================
   pattern-waves.js — بک‌گراند موجی هیرو
   --------------------------------------------------------------------------
   پورت خالصِ WebGL2 از کامپوننت <PatternWaves /> از React Bits.
   بدون React، بدون ogl، بدون هیچ وابستگی. همان سه پاس شیدر:
     ۱) field   — سطح موج را روی یک شبکهٔ درشت می‌سازد (نرمال، نور، سایه)
     ۲) ripple  — شبیه‌سازی موج حلقه‌ای زیر نشانگر (ping-pong، نیم‌شناور)
     ۳) mark    — سطح را با نقطه می‌پوشاند و روی بوم می‌کشد
   اگر WebGL2 نباشد، هیچ کاری نمی‌کند و لایهٔ گرهِ SVG به‌عنوان جانشین می‌ماند.
   ========================================================================== */
(function (global) {
  "use strict";

  /* ------------------------------------------------------------ پیش‌فرض‌ها */

  var SILK = {
    pattern: "dot",
    wave: "silk",
    spacing: 9,
    markSize: 0.95,
    depth: 0.95,
    light: 0,
    shine: 0.8,
    contrast: 1.2,
    speed: 0.35,
    scale: 1,
    direction: 20
  };

  var PATTERNS = { dot: 0, square: 1, plus: 2, line: 3 };
  var WAVES = { silk: 0, swell: 1, ripple: 2 };
  var FADES = { none: 0, edges: 1, center: 2, bottom: 3, top: 4 };

  var WAVE_UNIT = 520;   /* مقیاس پایهٔ طول موج، پیکسل CSS */
  var RIPPLE_CELL = 8;   /* اندازهٔ خانهٔ شبکهٔ شبیه‌سازی */
  var RIPPLE_RATE = 60;  /* گام شبیه‌سازی در ثانیه */
  var PIXEL_BUDGET = 4.5e6;
  var INTRO_SECONDS = 2;

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function luminance(rgba) {
    return 0.2126 * rgba[0] + 0.7152 * rgba[1] + 0.0722 * rgba[2];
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
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
      }
      var parts = resolved.match(/[\d.]+/g);
      if (!parts || parts.length < 3) return fallback;
      return [
        Number(parts[0]) / 255,
        Number(parts[1]) / 255,
        Number(parts[2]) / 255,
        parts[3] !== undefined ? Number(parts[3]) : 1
      ];
    } catch (err) {
      return fallback;
    }
  }

  /* ---------------------------------------------------------------- شیدرها */

  var PASS_VERTEX = [
    "#version 300 es",
    "in vec2 position;",
    "void main() {",
    "  gl_Position = vec4(position, 0.0, 1.0);",
    "}"
  ].join("\n");

  /* پاس ۱ — سطح: ارتفاع، گرادیان، نرمال، نور، فِید */
  var FIELD_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "precision highp int;",
    "uniform vec2 uSize;",
    "uniform float uDpr;",
    "uniform vec2 uOrigin;",
    "uniform vec2 uPitch;",
    "uniform int uWave;",
    "uniform float uTime;",
    "uniform float uUnit;",
    "uniform vec2 uHeading;",
    "uniform float uAmp;",
    "uniform float uDepth;",
    "uniform vec3 uLight;",
    "uniform float uShine;",
    "uniform float uContrast;",
    "uniform float uInk;",
    "uniform float uOpacity;",
    "uniform int uFade;",
    "uniform float uFadeSize;",
    "uniform float uAppear;",
    "uniform sampler2D tRipple;",
    "uniform float uRipple;",
    "out vec4 fragColor;",
    "",
    "const float FOLDS = 5.5;",
    "",
    "uvec3 scramble(uvec3 v) {",
    "  v = v * 1664525u + 1013904223u;",
    "  v.x += v.y * v.z;",
    "  v.y += v.z * v.x;",
    "  v.z += v.x * v.y;",
    "  v ^= v >> 16u;",
    "  v.x += v.y * v.z;",
    "  v.y += v.z * v.x;",
    "  v.z += v.x * v.y;",
    "  return v;",
    "}",
    "",
    "vec3 lattice(vec3 corner) {",
    "  uvec3 h = scramble(uvec3(ivec3(corner) + 4096));",
    "  return vec3(h & 65535u) / 32767.5 - 1.0;",
    "}",
    "",
    "float gradientNoise(vec3 p) {",
    "  vec3 i = floor(p);",
    "  vec3 f = p - i;",
    "  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);",
    "  float n000 = dot(lattice(i), f);",
    "  float n100 = dot(lattice(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));",
    "  float n010 = dot(lattice(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));",
    "  float n110 = dot(lattice(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));",
    "  float n001 = dot(lattice(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));",
    "  float n101 = dot(lattice(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));",
    "  float n011 = dot(lattice(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));",
    "  float n111 = dot(lattice(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));",
    "  return mix(",
    "    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),",
    "    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),",
    "    u.z",
    "  );",
    "}",
    "",
    "vec2 turn(vec2 v, float angle) {",
    "  float c = cos(angle);",
    "  float s = sin(angle);",
    "  return vec2(c * v.x - s * v.y, s * v.x + c * v.y);",
    "}",
    "",
    "float surface(vec2 p, float t) {",
    "  if (uWave == 0) {",
    "    vec2 side = vec2(-uHeading.y, uHeading.x);",
    "    float u = dot(p, uHeading);",
    "    float v = dot(p, side);",
    "    float bend = gradientNoise(vec3(v * 0.85, u * 0.3, t * 0.05)) * 1.7 + 0.4 * sin(v * 1.6 + t * 0.2);",
    "    float phase = u * FOLDS + bend - t * 0.45;",
    "    float swell = 0.6 + 0.4 * gradientNoise(vec3(u * 0.55 + 3.0, v * 0.45, t * 0.04));",
    "    float fold = sin(phase) + 0.32 * sin(2.0 * phase + 1.3);",
    "    float ripple = 0.16 * sin(u * FOLDS * 2.5 + bend * 1.9 - t * 0.9 + 2.1);",
    "    return (fold + ripple) * swell;",
    "  }",
    "  if (uWave == 1) {",
    "    float bend = gradientNoise(vec3(p * 0.6, t * 0.05)) * 0.6;",
    "    float phase = dot(p, uHeading) * 15.0 + bend * 2.2 - t * 1.4;",
    "    float swell = sin(phase) + 0.3 * sin(2.0 * phase - 0.8);",
    "    float roll = 0.75 + 0.25 * gradientNoise(vec3(p * 0.9 + 11.0, t * 0.05));",
    "    return 0.8 * swell * roll;",
    "  }",
    "  float r = length(p + uHeading * 1.2);",
    "  float bend = gradientNoise(vec3(p * 1.2, t * 0.05)) * 0.1;",
    "  return sin((r + bend) * 9.0 - t * 1.8) * (0.45 + 0.55 * exp(-(r - 0.6) * 0.8));",
    "}",
    "",
    "float heightAt(vec2 css) {",
    "  float h = surface((css - 0.5 * uSize) / uUnit, uTime) * uAmp;",
    "  if (uRipple > 0.0) h += texture(tRipple, css / uSize).r * uRipple;",
    "  return h;",
    "}",
    "",
    "void main() {",
    "  vec2 cell = floor(gl_FragCoord.xy);",
    "  vec2 center = uOrigin + (cell + 0.5) * uPitch;",
    "  vec2 css = center / uDpr;",
    "  vec2 uv = css / uSize;",
    "  float e = max(uPitch.y / uDpr, 4.0);",
    "  float h = heightAt(css);",
    "  float hx = (heightAt(css + vec2(e, 0.0)) - heightAt(css - vec2(e, 0.0))) / (2.0 * e);",
    "  float hy = (heightAt(css + vec2(0.0, e)) - heightAt(css - vec2(0.0, e))) / (2.0 * e);",
    "  vec2 grad = vec2(hx, hy) * uUnit * uDepth * 0.4;",
    "  vec3 n = normalize(vec3(-grad, 1.0));",
    "",
    "  float diffuse = clamp(dot(n, uLight), 0.0, 1.0);",
    "  vec3 halfway = normalize(uLight + vec3(0.0, 0.0, 1.0));",
    "  float spec = pow(clamp(dot(n, halfway), 0.0, 1.0), 160.0) * uShine * 1.15;",
    "  float hollow = 0.7 + 0.3 * clamp(h * 0.5 + 0.5, 0.0, 1.0);",
    "  float tone = clamp(diffuse * hollow * 0.78 + spec, 0.0, 1.0);",
    "  tone = clamp((tone - 0.42) * uContrast + 0.42, 0.0, 1.0);",
    "",
    "  float level = uInk > 0.5 ? pow(clamp(1.0 - tone / 0.46, 0.0, 1.0), 2.4) * 0.72 : pow(tone, 2.2);",
    "  float emphasis = uInk > 0.5 ? smoothstep(0.55, 0.95, level) : clamp(spec * 1.6, 0.0, 1.0);",
    "",
    "  float fade = 1.0;",
    "  vec2 c = uv * 2.0 - 1.0;",
    "  if (uFade == 1) {",
    "    fade = 1.0 - smoothstep(1.0 - uFadeSize, 1.18, length(c));",
    "  } else if (uFade == 2) {",
    "    fade = mix(0.05, 1.0, smoothstep(0.08, 0.08 + uFadeSize, length(c * vec2(1.0, 1.35))));",
    "  } else if (uFade == 3) {",
    "    fade = smoothstep(0.0, uFadeSize, uv.y);",
    "  } else if (uFade == 4) {",
    "    fade = smoothstep(0.0, uFadeSize, 1.0 - uv.y);",
    "  }",
    "",
    "  float reach = length(css - 0.5 * uSize) / max(0.5 * length(uSize), 1.0);",
    "  float appear = smoothstep(reach - 0.05, reach + 0.3, uAppear * 1.35);",
    "",
    "  float alpha = uOpacity * fade * appear * (0.22 + 0.78 * level);",
    "  float lift = clamp(h * uDepth * 0.42, -0.48, 0.48);",
    "  fragColor = vec4(level, alpha, emphasis, lift + 0.5);",
    "}"
  ].join("\n");

  /* پاس ۲ — موج حلقه‌ای: یک گام از شبیه‌سازی موج روی بافت حالت */
  var RIPPLE_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "uniform sampler2D tState;",
    "uniform vec2 uTexel;",
    "uniform vec2 uSize;",
    "uniform vec2 uFrom;",
    "uniform vec2 uTo;",
    "uniform float uRadius;",
    "uniform float uImpulse;",
    "uniform float uDamping;",
    "out vec4 fragColor;",
    "",
    "void main() {",
    "  vec2 uv = gl_FragCoord.xy * uTexel;",
    "  vec2 state = texture(tState, uv).rg;",
    "  float left = texture(tState, uv - vec2(uTexel.x, 0.0)).r;",
    "  float right = texture(tState, uv + vec2(uTexel.x, 0.0)).r;",
    "  float below = texture(tState, uv - vec2(0.0, uTexel.y)).r;",
    "  float above = texture(tState, uv + vec2(0.0, uTexel.y)).r;",
    "  float next = ((left + right + below + above) * 0.5 - state.g) * uDamping;",
    "  vec2 p = uv * uSize;",
    "  vec2 segment = uTo - uFrom;",
    "  float along = clamp(dot(p - uFrom, segment) / max(dot(segment, segment), 1e-4), 0.0, 1.0);",
    "  float d = length(p - uFrom - segment * along) / uRadius;",
    "  next -= uImpulse * exp(-d * d * 2.0);",
    "  fragColor = vec4(next, state.r, 0.0, 1.0);",
    "}"
  ].join("\n");

  /* پاس ۳ — نشانه‌ها: هر خانهٔ شبکه را با یک نقطه روی بوم می‌کشد */
  var MARK_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "precision highp int;",
    "uniform sampler2D tField;",
    "uniform sampler2D tAtlas;",
    "uniform vec2 uOrigin;",
    "uniform vec2 uPitch;",
    "uniform vec2 uGrid;",
    "uniform int uPattern;",
    "uniform float uMarkSize;",
    "uniform float uStroke;",
    "uniform vec3 uColor;",
    "uniform vec3 uAccent;",
    "uniform vec4 uBackground;",
    "uniform vec3 uAtlas;",
    "out vec4 fragColor;",
    "",
    "float box(vec2 p, vec2 b, float r) {",
    "  vec2 q = abs(p) - b + r;",
    "  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;",
    "}",
    "",
    "float coverage(vec2 local, float level) {",
    "  float span = uPitch.y * uMarkSize;",
    "  float area = max(sqrt(level), 0.14);",
    "  if (uPattern == 0) {",
    "    return clamp(0.5 - (length(local) - 0.5 * span * area), 0.0, 1.0);",
    "  }",
    "  if (uPattern == 1) {",
    "    float extent = 0.5 * span * area;",
    "    return clamp(0.5 - box(local, vec2(extent), extent * 0.3), 0.0, 1.0);",
    "  }",
    "  if (uPattern == 2) {",
    "    float arm = 0.5 * span * mix(0.3, 1.0, level);",
    "    float width = 0.5 * uStroke;",
    "    return clamp(0.5 - min(box(local, vec2(arm, width), width), box(local, vec2(width, arm), width)), 0.0, 1.0);",
    "  }",
    "  if (uAtlas.z < 1.0) return 0.0;",
    "  vec2 g = local / span + 0.5;",
    "  if (g.x < 0.0 || g.y < 0.0 || g.x > 1.0 || g.y > 1.0) return 0.0;",
    "  float index = min(floor(level * uAtlas.z), uAtlas.z - 1.0);",
    "  vec2 tile = vec2(mod(index, uAtlas.x), floor(index / uAtlas.x));",
    "  vec2 atlasUv = (tile + vec2(g.x, 1.0 - g.y)) / uAtlas.xy;",
    "  vec2 texel = 1.0 / (span * uAtlas.xy);",
    "  return textureGrad(tAtlas, atlasUv, vec2(texel.x, 0.0), vec2(0.0, texel.y)).a;",
    "}",
    "",
    "vec4 lineInk(vec2 rel) {",
    "  float fx = rel.x / uPitch.x - 0.5;",
    "  float c0 = clamp(floor(fx), 0.0, uGrid.x - 1.0);",
    "  float c1 = min(c0 + 1.0, uGrid.x - 1.0);",
    "  float t = clamp(fx - c0, 0.0, 1.0);",
    "  float row = floor(rel.y / uPitch.y);",
    "  vec4 ink = vec4(0.0);",
    "  for (int k = -1; k <= 1; k++) {",
    "    float cy = row + float(k);",
    "    if (cy < 0.0 || cy >= uGrid.y) continue;",
    "    vec4 a = texelFetch(tField, ivec2(int(c0), int(cy)), 0);",
    "    vec4 b = texelFetch(tField, ivec2(int(c1), int(cy)), 0);",
    "    vec4 f = mix(a, b, t);",
    "    if (f.g < 0.002) continue;",
    "    float y = (cy + 0.5 + f.a - 0.5) * uPitch.y;",
    "    float slope = (b.a - a.a) * uPitch.y / uPitch.x;",
    "    float thickness = max(uStroke, uPitch.y * uMarkSize * f.r);",
    "    float d = abs(rel.y - y) / sqrt(1.0 + slope * slope) - 0.5 * thickness;",
    "    float alpha = clamp(0.5 - d, 0.0, 1.0) * f.g;",
    "    if (alpha > ink.a) ink = vec4(mix(uColor, uAccent, f.b) * alpha, alpha);",
    "  }",
    "  return ink;",
    "}",
    "",
    "void main() {",
    "  vec2 rel = gl_FragCoord.xy - uOrigin;",
    "  vec4 background = vec4(uBackground.rgb * uBackground.a, uBackground.a);",
    "  vec4 ink = vec4(0.0);",
    "  if (uPattern == 3) {",
    "    ink = lineInk(rel);",
    "  } else {",
    "    float cx = floor(rel.x / uPitch.x);",
    "    float row = floor(rel.y / uPitch.y);",
    "    if (cx >= 0.0 && cx < uGrid.x) {",
    "      for (int k = -1; k <= 1; k++) {",
    "        float cy = row + float(k);",
    "        if (cy < 0.0 || cy >= uGrid.y) continue;",
    "        vec4 f = texelFetch(tField, ivec2(int(cx), int(cy)), 0);",
    "        if (f.g < 0.002) continue;",
    "        vec2 center = (vec2(cx, cy) + 0.5) * uPitch + vec2(0.0, (f.a - 0.5) * uPitch.y);",
    "        float alpha = coverage(rel - center, f.r) * f.g;",
    "        if (alpha > ink.a) ink = vec4(mix(uColor, uAccent, f.b) * alpha, alpha);",
    "      }",
    "    }",
    "  }",
    "  fragColor = ink + background * (1.0 - ink.a);",
    "}"
  ].join("\n");

  /* ---------------------------------------------------------- ابزار WebGL */

  function compile(gl, type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error("pattern-waves: " + log);
    }
    return shader;
  }

  function buildProgram(gl, fragmentSource, uniformNames) {
    var program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, PASS_VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
    gl.bindAttribLocation(program, 0, "position");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error("pattern-waves: " + gl.getProgramInfoLog(program));
    }
    var locations = {};
    for (var i = 0; i < uniformNames.length; i += 1) {
      locations[uniformNames[i]] = gl.getUniformLocation(program, uniformNames[i]);
    }
    return { program: program, u: locations };
  }

  function makeTarget(gl, width, height, half) {
    var texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (half) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    var filter = half ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    var buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    return { texture: texture, buffer: buffer, width: width, height: height };
  }

  function disposeTarget(gl, target) {
    if (!target) return;
    gl.deleteFramebuffer(target.buffer);
    gl.deleteTexture(target.texture);
  }

  /* -------------------------------------------------------------- mount() */

  function mount(container, options) {
    if (!container) return null;
    var opts = options || {};

    function pick(key) {
      return opts[key] === undefined || opts[key] === null ? SILK[key] : opts[key];
    }

    var color = parseColor(opts.color || "#d6d7eb", [0.86, 0.91, 1, 1]);
    var background = parseColor(opts.backgroundColor || "transparent", [0, 0, 0, 0]);

    var settings = {
      pattern: pick("pattern"),
      wave: pick("wave"),
      spacing: pick("spacing"),
      markSize: pick("markSize"),
      depth: pick("depth"),
      light: pick("light"),
      shine: pick("shine"),
      contrast: pick("contrast"),
      speed: pick("speed"),
      scale: pick("scale"),
      direction: pick("direction"),
      opacity: opts.opacity === undefined ? 1 : opts.opacity,
      fade: opts.fade || "edges",
      fadeSize: opts.fadeSize === undefined ? 0.5 : opts.fadeSize,
      interactive: opts.interactive !== false,
      cursorSize: opts.cursorSize === undefined ? 50 : opts.cursorSize,
      cursorStrength: opts.cursorStrength === undefined ? 0.6 : opts.cursorStrength,
      intro: opts.intro !== false,
      paused: !!opts.paused,
      maxFps: opts.maxFps === undefined ? 30 : opts.maxFps,
      maxDpr: opts.maxDpr === undefined ? 1.75 : opts.maxDpr
    };

    var canvas = document.createElement("canvas");
    var gl = null;
    try {
      gl = canvas.getContext("webgl2", {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        powerPreference: "low-power"
      });
    } catch (err) {
      gl = null;
    }
    if (!gl) return null;

    var field, rippleProgram, mark;

    try {
      field = buildProgram(gl, FIELD_FRAGMENT, [
        "uSize", "uDpr", "uOrigin", "uPitch", "uWave", "uTime", "uUnit",
        "uHeading", "uAmp", "uDepth", "uLight", "uShine", "uContrast",
        "uInk", "uOpacity", "uFade", "uFadeSize", "uAppear", "tRipple", "uRipple"
      ]);
      rippleProgram = buildProgram(gl, RIPPLE_FRAGMENT, [
        "tState", "uTexel", "uSize", "uFrom", "uTo", "uRadius", "uImpulse", "uDamping"
      ]);
      mark = buildProgram(gl, MARK_FRAGMENT, [
        "tField", "tAtlas", "uOrigin", "uPitch", "uGrid", "uPattern",
        "uMarkSize", "uStroke", "uColor", "uAccent", "uBackground", "uAtlas"
      ]);
    } catch (err) {
      gl.getExtension("WEBGL_lose_context");
      return null;
    }

    gl.clearColor(0, 0, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.setAttribute("aria-hidden", "true");
    container.appendChild(canvas);

    /* یک مثلث سراسری که کل کلیپ‌اسپیس را می‌پوشاند */
    var quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    /* بافت خالی ۱×۱ برای سمپلرهای بی‌مصرف */
    var blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    var floatTargets = !!gl.getExtension("EXT_color_buffer_float");

    var fieldTarget = makeTarget(gl, 1, 1, false);
    var sim = null;

    var reduced = false;
    try {
      reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (err) {
      reduced = false;
    }

    var width = 1;
    var height = 1;
    var raf = 0;
    var last = performance.now();
    var lastDraw = 0;
    var time = 0;
    var introClock = 0;
    var visible = true;
    var alive = true;
    var dirty = true;
    var resizePending = false;
    var rippleUntil = 0;
    var rippleLive = false;
    var rippleClock = 0;
    var pointer = { x: 0, y: 0, inside: false, placed: false, lastX: 0, lastY: 0, burst: 0 };

    function buildRipple() {
      if (!floatTargets) return;
      var w = clamp(Math.ceil(width / RIPPLE_CELL), 4, 512);
      var h = clamp(Math.ceil(height / RIPPLE_CELL), 4, 512);
      if (sim && sim.width === w && sim.height === h) return;
      if (sim) {
        disposeTarget(gl, sim.read);
        disposeTarget(gl, sim.write);
      }
      sim = {
        width: w,
        height: h,
        read: makeTarget(gl, w, h, true),
        write: makeTarget(gl, w, h, true)
      };
      rippleLive = false;
    }

    function clearRipple() {
      if (!sim) return;
      [sim.read, sim.write].forEach(function (target) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
        gl.viewport(0, 0, target.width, target.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function applyResize() {
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      var dpr = Math.min(
        window.devicePixelRatio || 1,
        clamp(settings.maxDpr, 1, 2),
        2,
        Math.sqrt(PIXEL_BUDGET / (width * height))
      );
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      buildRipple();
      dirty = true;
    }

    function draw(layer, target) {
      gl.useProgram(layer.program);
      if (target) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
        gl.viewport(0, 0, target.width, target.height);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function stepRipple(dt) {
      rippleClock = Math.min(rippleClock + dt * RIPPLE_RATE, 4);
      var strength = clamp(settings.cursorStrength, 0, 1);
      var moved = Math.hypot(pointer.x - pointer.lastX, pointer.y - pointer.lastY);
      var impulse =
        (pointer.inside ? Math.min(moved / 14, 1) * 0.35 * strength : 0) + pointer.burst * strength;
      pointer.burst = 0;

      gl.useProgram(rippleProgram.program);
      gl.uniform2f(rippleProgram.u.uTexel, 1 / sim.width, 1 / sim.height);
      gl.uniform2f(rippleProgram.u.uSize, width, height);
      gl.uniform2f(rippleProgram.u.uFrom, pointer.lastX, height - pointer.lastY);
      gl.uniform2f(rippleProgram.u.uTo, pointer.x, height - pointer.y);
      gl.uniform1f(rippleProgram.u.uRadius, clamp(settings.cursorSize, 8, 400));
      gl.uniform1f(rippleProgram.u.uDamping, 0.975);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(rippleProgram.u.tState, 0);

      while (rippleClock >= 1) {
        rippleClock -= 1;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, sim.read.texture);
        gl.uniform1f(rippleProgram.u.uImpulse, impulse);
        draw(rippleProgram, sim.write);
        var next = sim.read;
        sim.read = sim.write;
        sim.write = next;
        impulse = 0;
      }

      pointer.lastX = pointer.x;
      pointer.lastY = pointer.y;
    }

    function frame(now) {
      raf = 0;
      if (resizePending) {
        resizePending = false;
        applyResize();
      }
      if (!alive) return;

      /* سطح به‌قدری آرام است که ۳۰ فریم در ثانیه از ۶۰ قابل تشخیص نیست،
         ولی نصفِ کارِ پردازنده و باتری را می‌برد. */
      var interval = 1000 / Math.max(1, settings.maxFps);
      if (now - lastDraw < interval - 1) {
        if (visible) raf = global.requestAnimationFrame(frame);
        return;
      }
      lastDraw = now;

      var dt = Math.min(0.05, Math.max(1 / 240, (now - last) / 1000));
      last = now;

      var moving = !settings.paused && !reduced && settings.speed !== 0;
      if (moving) time += dt * settings.speed;

      introClock = settings.intro && !reduced ? Math.min(1, introClock + dt / INTRO_SECONDS) : 1;
      var appear = 1 - Math.pow(1 - clamp(introClock / 0.75, 0, 1), 3);
      var rise = clamp((introClock - 0.1) / 0.9, 0, 1);
      var amp = rise * rise * (3 - 2 * rise);

      var rippling = settings.interactive && !reduced && !!sim && settings.cursorStrength > 0;
      if (rippling && pointer.inside && !pointer.placed) {
        pointer.lastX = pointer.x;
        pointer.lastY = pointer.y;
        pointer.placed = true;
      }
      if (rippling && (pointer.inside || pointer.burst > 0)) rippleUntil = now + 5000;
      var rippleActive = rippling && now < rippleUntil;

      if (rippleActive && sim) {
        stepRipple(dt);
        rippleLive = true;
      } else if (rippleLive) {
        clearRipple();
        rippleLive = false;
      }

      var patternIndex = PATTERNS[settings.pattern];
      if (patternIndex === undefined) patternIndex = 0;

      var canvasW = canvas.width;
      var canvasH = canvas.height;
      var dpr = canvasW / width;
      var pitchY = Math.max(4, Math.round(clamp(settings.spacing, 4, 120) * dpr));
      var pitchX = patternIndex === 3 ? Math.max(2, Math.round(pitchY / 4)) : pitchY;
      var cols = Math.min(4096, Math.ceil(canvasW / pitchX) + 1);
      var rows = Math.min(4096, Math.ceil(canvasH / pitchY) + 2);
      var origin = [Math.floor((canvasW - cols * pitchX) / 2), Math.floor((canvasH - rows * pitchY) / 2)];

      if (fieldTarget.width !== cols || fieldTarget.height !== rows) {
        disposeTarget(gl, fieldTarget);
        fieldTarget = makeTarget(gl, cols, rows, false);
      }

      var heading = (settings.direction * Math.PI) / 180;
      var lightAngle = ((settings.direction + 180 + clamp(settings.light, -90, 90)) * Math.PI) / 180;
      var ink = background[3] > 0.02 ? luminance(color) < luminance(background) : luminance(color) < 0.5;

      /* --- پاس ۱: سطح --- */
      gl.useProgram(field.program);
      gl.uniform2f(field.u.uSize, width, height);
      gl.uniform1f(field.u.uDpr, dpr);
      gl.uniform2f(field.u.uOrigin, origin[0], origin[1]);
      gl.uniform2f(field.u.uPitch, pitchX, pitchY);
      gl.uniform1i(field.u.uWave, WAVES[settings.wave] === undefined ? 0 : WAVES[settings.wave]);
      gl.uniform1f(field.u.uTime, time);
      gl.uniform1f(field.u.uUnit, WAVE_UNIT * clamp(settings.scale, 0.2, 5));
      gl.uniform2f(field.u.uHeading, Math.cos(heading), Math.sin(heading));
      gl.uniform1f(field.u.uAmp, amp);
      gl.uniform1f(field.u.uDepth, clamp(settings.depth, 0, 1.5));
      gl.uniform3f(field.u.uLight, Math.cos(lightAngle) * 0.78, Math.sin(lightAngle) * 0.78, 0.62);
      gl.uniform1f(field.u.uShine, clamp(settings.shine, 0, 2));
      gl.uniform1f(field.u.uContrast, clamp(settings.contrast, 0.3, 3));
      gl.uniform1f(field.u.uInk, ink ? 1 : 0);
      gl.uniform1f(field.u.uOpacity, clamp(settings.opacity, 0, 1));
      gl.uniform1i(field.u.uFade, FADES[settings.fade] === undefined ? 0 : FADES[settings.fade]);
      gl.uniform1f(field.u.uFadeSize, clamp(settings.fadeSize, 0.05, 1));
      gl.uniform1f(field.u.uAppear, appear);
      gl.uniform1f(field.u.uRipple, rippleLive ? 0.32 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, rippleLive && sim ? sim.read.texture : blank);
      gl.uniform1i(field.u.tRipple, 0);
      draw(field, fieldTarget);

      /* --- پاس ۳: نشانه‌ها روی بوم --- */
      gl.useProgram(mark.program);
      gl.uniform2f(mark.u.uOrigin, origin[0], origin[1]);
      gl.uniform2f(mark.u.uPitch, pitchX, pitchY);
      gl.uniform2f(mark.u.uGrid, cols, rows);
      gl.uniform1i(mark.u.uPattern, patternIndex);
      gl.uniform1f(mark.u.uMarkSize, clamp(settings.markSize, 0.05, 1));
      gl.uniform1f(mark.u.uStroke, patternIndex === 3 ? 0.9 * dpr : Math.max(1.1 * dpr, pitchY * 0.08));

      var tint = ink ? 0 : 1;
      var blend = ink ? 0.35 : 0.55;
      var accent = color.slice(0, 3).map(function (channel) {
        return channel + (tint - channel) * blend;
      });
      gl.uniform3f(mark.u.uColor, color[0], color[1], color[2]);
      gl.uniform3f(mark.u.uAccent, accent[0], accent[1], accent[2]);
      gl.uniform4f(mark.u.uBackground, background[0], background[1], background[2], background[3]);
      gl.uniform3f(mark.u.uAtlas, 1, 1, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fieldTarget.texture);
      gl.uniform1i(mark.u.tField, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, blank);
      gl.uniform1i(mark.u.tAtlas, 1);
      gl.activeTexture(gl.TEXTURE0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      var keepGoing = moving || introClock < 1 || rippleActive || dirty;
      dirty = false;
      if (visible && keepGoing) raf = global.requestAnimationFrame(frame);
    }

    function start() {
      if (raf || !visible || !alive) return;
      last = performance.now();
      raf = global.requestAnimationFrame(frame);
    }

    function locate(event) {
      var rect = container.getBoundingClientRect();
      var x = event.clientX - rect.left;
      var y = event.clientY - rect.top;
      return { x: x, y: y, inside: x >= 0 && y >= 0 && x <= rect.width && y <= rect.height };
    }

    function onPointerMove(event) {
      var spot = locate(event);
      pointer.x = spot.x;
      pointer.y = spot.y;
      if (spot.inside !== pointer.inside) pointer.placed = false;
      pointer.inside = spot.inside;
      if (spot.inside) start();
    }

    function onPointerDown(event) {
      var spot = locate(event);
      if (!spot.inside) return;
      pointer.x = spot.x;
      pointer.y = spot.y;
      if (!pointer.inside) {
        pointer.lastX = spot.x;
        pointer.lastY = spot.y;
      }
      pointer.burst = 1.2;
      start();
    }

    function onPointerLeave() {
      pointer.inside = false;
      pointer.placed = false;
      start();
    }

    function onPointerOut(event) {
      if (!event.relatedTarget) onPointerLeave();
    }

    function onPointerUp(event) {
      if (event.pointerType === "touch") onPointerLeave();
    }

    function onVisibility() {
      if (!document.hidden) start();
    }

    function onContextLost(event) {
      event.preventDefault();
      alive = false;
      visible = false;
      if (raf) global.cancelAnimationFrame(raf);
      raf = 0;
      container.classList.add("is-lost");
      if (container.parentNode) container.parentNode.classList.remove("has-waves");
    }

    global.addEventListener("pointermove", onPointerMove, { passive: true });
    global.addEventListener("pointerdown", onPointerDown, { passive: true });
    global.addEventListener("pointerout", onPointerOut, { passive: true });
    global.addEventListener("pointerup", onPointerUp, { passive: true });
    global.addEventListener("blur", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibility);
    canvas.addEventListener("webglcontextlost", onContextLost);

    var resizeObserver = new ResizeObserver(function () {
      resizePending = true;
      start();
    });
    resizeObserver.observe(container);

    var intersectionObserver = new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      start();
    });
    intersectionObserver.observe(container);

    resizePending = false;
    applyResize();
    start();

    return {
      destroy: function () {
        alive = false;
        visible = false;
        if (raf) global.cancelAnimationFrame(raf);
        raf = 0;
        resizeObserver.disconnect();
        intersectionObserver.disconnect();
        global.removeEventListener("pointermove", onPointerMove);
        global.removeEventListener("pointerdown", onPointerDown);
        global.removeEventListener("pointerout", onPointerOut);
        global.removeEventListener("pointerup", onPointerUp);
        global.removeEventListener("blur", onPointerLeave);
        document.removeEventListener("visibilitychange", onVisibility);
        canvas.removeEventListener("webglcontextlost", onContextLost);
        if (sim) {
          disposeTarget(gl, sim.read);
          disposeTarget(gl, sim.write);
        }
        disposeTarget(gl, fieldTarget);
        gl.deleteTexture(blank);
        gl.deleteBuffer(quad);
        var lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      },
      settings: settings
    };
  }

  /* ------------------------------------------------------------ راه‌اندازی */

  function boot() {
    var host = document.querySelector("[data-pattern-waves]");
    if (!host) return;

    var instance = mount(host, {
      color: host.getAttribute("data-color") || "#d6d7eb",
      backgroundColor: host.getAttribute("data-bg") || "transparent",
      opacity: 0.7,
      fade: "edges",
      fadeSize: 0.62,
      spacing: 9,
      markSize: 0.9,
      depth: 0.55,
      shine: 1.3,
      contrast: 0.9,
      speed: 0.3,
      scale: 1.1,
      direction: 22,
      interactive: true,
      cursorSize: 46,
      cursorStrength: 0.45,
      intro: true
    });

    if (instance) {
      host.classList.add("is-live");
      var hero = host.closest(".hero");
      if (hero) hero.classList.add("has-waves");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  global.KheradyarWaves = { mount: mount };
})(window);
