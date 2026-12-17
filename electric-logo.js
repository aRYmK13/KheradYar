/* خردیار — ElectricLogo
   پورتِ بدون‌وابستگی از کامپوننت React Bits به جاوااسکریپت خالص.
   بدون شبکه، بدون کتابخانه، سازگار با file://

   تفاوت‌های عمدی با نسخهٔ اصلی:
   • وابستگی `ogl` حذف شده؛ رندرر، برنامه و بافت‌ها مستقیم با WebGL2 خام ساخته می‌شوند.
   • props به‌صورت options یک سازندهٔ ساده پاس داده می‌شوند، نه JSX.
   • شکلِ لوگو از یک data-URI خوانده می‌شود تا روی file:// هم canvas آلوده نشود.
   • traceShape نتیجه‌اش برای هر src کش می‌شود؛ دو نمونه با یک تصویر فقط یک‌بار ردیابی می‌کنند.
   • اگر WebGL2 نبود، رویداد `electric-logo:fail` روی میزبان می‌نشیند تا CSS جایگزین شود.
   • در prefers-reduced-motion زمان تقریباً می‌ایستد و جرقه‌ای ساخته نمی‌شود. */
(function (global) {
  "use strict";

  var RASTER = 560;
  var CELL = 4;
  var FAR = 1e20;
  var ARCS = 5;
  var PULSES = 3;
  var PIXEL_BUDGET = 2.6e6;

  var BOLT =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path d="M39 3 12 37h17l-4 24 27-34H35z" fill="#fff"/></svg>'
    );

  /* شکل‌های ردیابی‌شده، به‌ازای هر src یک‌بار */
  var shapes = {};

  /* ---------------------------------------------------------------- رنگ */
  function hexToRgb(hex) {
    var h = String(hex || "").replace("#", "");
    if (h.length === 3) h = h.replace(/./g, function (c) { return c + c; });
    var n = parseInt(h.slice(0, 6), 16);
    if (isNaN(n)) return [1, 1, 1];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  /* ------------------------------------------------- تبدیل فاصله (EDT) */
  function transformLine(f, d, v, z, n) {
    var k = 0;
    var q;
    v[0] = 0;
    z[0] = -FAR;
    z[1] = FAR;
    for (q = 1; q < n; q++) {
      var s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = FAR;
    }
    k = 0;
    for (q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  }

  function transformGrid(grid, w, h) {
    var n = Math.max(w, h);
    var f = new Float64Array(n);
    var d = new Float64Array(n);
    var v = new Int32Array(n);
    var z = new Float64Array(n + 1);
    var x;
    var y;
    for (x = 0; x < w; x++) {
      for (y = 0; y < h; y++) f[y] = grid[y * w + x];
      transformLine(f, d, v, z, h);
      for (y = 0; y < h; y++) grid[y * w + x] = d[y];
    }
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) f[x] = grid[y * w + x];
      transformLine(f, d, v, z, w);
      for (x = 0; x < w; x++) grid[y * w + x] = d[x];
    }
  }

  /* ------------------------------------------------------------ محو کردن */
  function blurLine(src, dst, offset, stride, n, r) {
    var scale = 1 / (2 * r + 1);
    var sum = 0;
    var i;
    for (i = 0; i <= r && i < n; i++) sum += src[offset + i * stride];
    for (i = 0; i < n; i++) {
      dst[offset + i * stride] = sum * scale;
      if (i + r + 1 < n) sum += src[offset + (i + r + 1) * stride];
      if (i - r >= 0) sum -= src[offset + (i - r) * stride];
    }
  }

  function blurGrid(grid, w, h, r) {
    var tmp = new Float32Array(w * h);
    var y;
    var x;
    for (var pass = 0; pass < 3; pass++) {
      for (y = 0; y < h; y++) blurLine(grid, tmp, y * w, 1, w, r);
      for (x = 0; x < w; x++) blurLine(tmp, grid, x, w, h, r);
    }
  }

  /* ------------------------------------------------------- پوشش تصویر */
  function readCoverage(data, w, h) {
    var coverage = new Float32Array(w * h);
    var clear = 0;
    var i;
    for (i = 0; i < w * h; i++) if (data[i * 4 + 3] < 250) clear++;
    if (clear > w * h * 0.01) {
      for (i = 0; i < w * h; i++) coverage[i] = data[i * 4 + 3] / 255;
      return coverage;
    }
    /* تصویر مات: رنگِ پس‌زمینه از لبه‌ها نمونه می‌شود و کلید می‌خورد */
    var r = 0;
    var g = 0;
    var b = 0;
    var n = 0;
    function sample(idx) {
      r += data[idx * 4];
      g += data[idx * 4 + 1];
      b += data[idx * 4 + 2];
      n++;
    }
    for (var x = 0; x < w; x++) {
      sample(x);
      sample((h - 1) * w + x);
    }
    for (var y = 0; y < h; y++) {
      sample(y * w);
      sample(y * w + w - 1);
    }
    r /= n;
    g /= n;
    b /= n;
    for (i = 0; i < w * h; i++) {
      var diff = Math.max(
        Math.abs(data[i * 4] - r),
        Math.abs(data[i * 4 + 1] - g),
        Math.abs(data[i * 4 + 2] - b)
      );
      coverage[i] = Math.min(1, Math.max(0, (diff - 24) / 48));
    }
    return coverage;
  }

  function sampleField(shape, x, y) {
    var field = shape.field;
    var width = shape.width;
    var height = shape.height;
    var cx = Math.min(Math.max(x, 0.5), width - 0.5);
    var cy = Math.min(Math.max(y, 0.5), height - 0.5);
    var x0 = Math.min(Math.floor(cx - 0.5), width - 2);
    var y0 = Math.min(Math.floor(cy - 0.5), height - 2);
    var tx = cx - 0.5 - x0;
    var ty = cy - 0.5 - y0;
    var i = y0 * width + x0;
    var top = field[i] + (field[i + 1] - field[i]) * tx;
    var bottom = field[i + width] + (field[i + width + 1] - field[i + width]) * tx;
    return top + (bottom - top) * ty + Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
  }

  /* ------------------------------------------------------ ردیابیِ شکل */
  function traceShape(image) {
    var iw = image.naturalWidth || image.width;
    var ih = image.naturalHeight || image.height;
    if (!iw || !ih) return null;

    var fit = RASTER / Math.max(iw, ih);
    var w = Math.max(2, Math.round(iw * fit));
    var h = Math.max(2, Math.round(ih * fit));

    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, w, h);

    var coverage = readCoverage(ctx.getImageData(0, 0, w, h).data, w, h);

    var left = w;
    var top = h;
    var right = -1;
    var bottom = -1;
    var x;
    var y;
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        if (coverage[y * w + x] <= 0.01) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    if (right < 0) return null;

    var logoWidth = right - left + 1;
    var logoHeight = bottom - top + 1;
    var pad = Math.ceil(Math.max(logoWidth, logoHeight) * 0.25) + 2;
    var width = logoWidth + pad * 2;
    var height = logoHeight + pad * 2;
    var outer = new Float32Array(width * height);
    var inner = new Float32Array(width * height);

    for (y = 0; y < height; y++) {
      for (x = 0; x < width; x++) {
        var sx = x - pad + left;
        var sy = y - pad + top;
        var a = sx >= 0 && sy >= 0 && sx < w && sy < h ? coverage[sy * w + sx] : 0;
        var i = y * width + x;
        if (a >= 1) {
          outer[i] = 0;
          inner[i] = FAR;
        } else if (a <= 0) {
          outer[i] = FAR;
          inner[i] = 0;
        } else {
          var e = 0.5 - a;
          outer[i] = e > 0 ? e * e : 0;
          inner[i] = e < 0 ? e * e : 0;
        }
      }
    }
    transformGrid(outer, width, height);
    transformGrid(inner, width, height);

    var field = new Float32Array(width * height);
    for (i = 0; i < width * height; i++) {
      field[i] = Math.sqrt(outer[i]) - Math.sqrt(inner[i]);
    }

    /* نقاطِ صفرِ میدان = خطِ بیرونیِ شکل (و خطوطِ داخلیِ تصویر) */
    var points = [];
    for (y = 1; y < height - 1; y++) {
      for (x = 1; x < width - 1; x++) {
        var idx = y * width + x;
        var d = field[idx];
        if (d > 0) continue;
        if (
          field[idx - 1] <= 0 &&
          field[idx + 1] <= 0 &&
          field[idx - width] <= 0 &&
          field[idx + width] <= 0
        )
          continue;
        var gx = field[idx + 1] - field[idx - 1];
        var gy = field[idx + width] - field[idx - width];
        var len = Math.sqrt(gx * gx + gy * gy) || 1;
        points.push(x + 0.5 - (d * gx) / len, y + 0.5 - (d * gy) / len);
      }
    }
    var stride = Math.max(1, Math.ceil(points.length / 2 / 3000)) * 2;
    var edges = [];
    for (i = 0; i < points.length; i += stride) edges.push(points[i], points[i + 1]);

    /* هالهٔ دو‌لایه روی یک شبکهٔ درشت */
    var size = Math.max(logoWidth, logoHeight);
    var glowPad = Math.ceil((size * 0.7) / CELL);
    var glowWidth = Math.ceil(logoWidth / CELL) + glowPad * 2;
    var glowHeight = Math.ceil(logoHeight / CELL) + glowPad * 2;
    var tight = new Float32Array(glowWidth * glowHeight);
    for (y = 0; y < height; y++) {
      var gy2 = Math.floor((y - pad) / CELL) + glowPad;
      for (x = 0; x < width; x++) {
        var gx2 = Math.floor((x - pad) / CELL) + glowPad;
        tight[gy2 * glowWidth + gx2] += Math.exp(-Math.abs(field[y * width + x]) / 1.5) / (CELL * CELL);
      }
    }
    var wide = tight.slice();
    var tightRadius = Math.max(1, Math.round((size * 0.035) / CELL));
    var wideRadius = Math.max(2, Math.round((size * 0.13) / CELL));
    blurGrid(tight, glowWidth, glowHeight, tightRadius);
    blurGrid(wide, glowWidth, glowHeight, wideRadius);
    var tightNorm = (Math.sqrt(2 * Math.PI * (tightRadius * tightRadius + tightRadius)) * CELL) / 3;
    var wideNorm = (Math.sqrt(2 * Math.PI * (wideRadius * wideRadius + wideRadius)) * CELL) / 3;
    var glow = new Float32Array(glowWidth * glowHeight * 2);
    for (i = 0; i < glowWidth * glowHeight; i++) {
      glow[i * 2] = tight[i] * tightNorm;
      glow[i * 2 + 1] = wide[i] * wideNorm;
    }

    return {
      field: field,
      edges: edges,
      width: width,
      height: height,
      pad: pad,
      logoWidth: logoWidth,
      logoHeight: logoHeight,
      glow: glow,
      glowWidth: glowWidth,
      glowHeight: glowHeight,
      glowOffset: pad - glowPad * CELL
    };
  }

  /* --------------------------------------------------------- جرقهٔ قوس */
  function spawnArc(shape, time, focus) {
    var edges = shape.edges;
    var logoWidth = shape.logoWidth;
    var logoHeight = shape.logoHeight;
    var count = edges.length / 2;
    if (count < 2) return null;

    var size = Math.max(logoWidth, logoHeight);
    var i = Math.floor(Math.random() * count);
    if (focus) {
      var found = false;
      for (var attempt = 0; attempt < 40 && !found; attempt++) {
        var j = Math.floor(Math.random() * count);
        var dx = edges[j * 2] - focus.x;
        var dy = edges[j * 2 + 1] - focus.y;
        if (Math.sqrt(dx * dx + dy * dy) < focus.radius) {
          i = j;
          found = true;
        }
      }
      if (!found) return null;
    }

    var ax = edges[i * 2];
    var ay = edges[i * 2 + 1];
    for (var t = 0; t < 24; t++) {
      var k = Math.floor(Math.random() * count);
      var bx = edges[k * 2];
      var by = edges[k * 2 + 1];
      var len = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
      if (len < size * 0.08 || len > size * 0.3) continue;
      var nx = -(by - ay) / len;
      var ny = (bx - ax) / len;
      var bow = len * (0.2 + Math.random() * 0.3);
      var mx = (ax + bx) / 2;
      var my = (ay + by) / 2;
      var l = sampleField(shape, mx + nx * bow, my + ny * bow);
      var r = sampleField(shape, mx - nx * bow, my - ny * bow);
      if (Math.max(l, r) <= 0) continue;
      return {
        ax: ax,
        ay: ay,
        bx: bx,
        by: by,
        bow: l >= r ? bow : -bow,
        seed: 1 + Math.random() * 60,
        born: time,
        life: 0.35 + Math.random() * 0.45
      };
    }
    return null;
  }

  /* ------------------------------------------------------------- شیدرها */
  var VERTEX = `#version 300 es
in vec2 position;
in vec2 uv;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

  var FRAGMENT = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D tFieldFrom;
uniform sampler2D tGlowFrom;
uniform sampler2D tFieldTo;
uniform sampler2D tGlowTo;
uniform vec4 uMapFrom;
uniform vec4 uSizeFrom;
uniform vec4 uMapTo;
uniform vec4 uSizeTo;
uniform float uMorph;
uniform vec2 uResolution;
uniform float uUnit;
uniform float uTime;
uniform float uPresence;
uniform vec3 uHover;
uniform float uHoverRadius;
uniform vec4 uPulses[${PULSES}];
uniform float uPulseBoost;
uniform float uFlash;
uniform vec3 uColor;
uniform vec3 uGlowColor;
uniform float uIntensity;
uniform float uGlow;
uniform float uThickness;
uniform float uStrands;
uniform float uBend;
uniform float uCrackle;
uniform float uFlicker;
uniform float uFill;
uniform float uInk;
uniform vec4 uArcEnds[${ARCS}];
uniform vec4 uArcShape[${ARCS}];
uniform float uEdgeFade;

in vec2 vUv;
out vec4 fragColor;

uint scramble(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

float fieldAt(sampler2D tex, vec4 map, vec4 size, vec2 p) {
  vec2 f = (p - map.xy) / map.z;
  vec2 c = clamp(f, vec2(0.5), size.xy - 0.5);
  return (textureLod(tex, c / size.xy, 0.0).r + length(f - c)) * map.z;
}

vec2 glowAt(sampler2D tex, vec4 map, vec4 size, vec2 p) {
  vec2 f = (p - map.xy) / map.z - map.w;
  return textureLod(tex, f / (size.zw * ${CELL}.0), 0.0).rg;
}

float shape(vec2 p, float k) {
  float to = fieldAt(tFieldTo, uMapTo, uSizeTo, p);
  if (k >= 1.0) return to;
  return mix(fieldAt(tFieldFrom, uMapFrom, uSizeFrom, p), to, k);
}

vec2 aura(vec2 p, float k) {
  vec2 to = glowAt(tGlowTo, uMapTo, uSizeTo, p);
  if (k >= 1.0) return to;
  return mix(glowAt(tGlowFrom, uMapFrom, uSizeFrom, p), to, k);
}

vec4 corner(ivec2 c, uint seed) {
  uint h = scramble(uint(c.x) * 0x8da6b343u + uint(c.y) * 0xd8163841u + seed * 0xcb1ab31fu);
  return vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 127.5 - 1.0;
}

vec2 drift(vec2 p, uint seed, out mat2 jac) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  ivec2 c = ivec2(i);
  vec4 ga = corner(c, seed);
  vec4 gb = corner(c + ivec2(1, 0), seed);
  vec4 gc = corner(c + ivec2(0, 1), seed);
  vec4 gd = corner(c + ivec2(1, 1), seed);
  vec2 fb = f - vec2(1.0, 0.0);
  vec2 fc = f - vec2(0.0, 1.0);
  vec2 fd = f - vec2(1.0);
  vec2 va = vec2(dot(ga.xy, f), dot(ga.zw, f));
  vec2 vb = vec2(dot(gb.xy, fb), dot(gb.zw, fb));
  vec2 vc = vec2(dot(gc.xy, fc), dot(gc.zw, fc));
  vec2 vd = vec2(dot(gd.xy, fd), dot(gd.zw, fd));
  vec2 k = va - vb - vc + vd;
  vec4 g = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd);
  jac = mat2(
    g.xy + du * (u.yx * k.x + vec2(vb.x - va.x, vc.x - va.x)),
    g.zw + du * (u.yx * k.y + vec2(vb.y - va.y, vc.y - va.y))
  );
  return va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k;
}

float wobble(vec2 p, uint seed) {
  mat2 jac;
  return drift(p, seed, jac).x;
}

vec2 ripple(vec2 p, out float surge) {
  vec2 push = vec2(0.0);
  surge = 0.0;
  float width = uUnit * 10.0;
  for (int i = 0; i < ${PULSES}; i++) {
    vec4 pulse = uPulses[i];
    if (pulse.w <= 0.0) continue;
    vec2 d = p - pulse.xy;
    float dist = length(d);
    float front = (dist - pulse.z * uUnit * 150.0) / width;
    float env = exp(-front * front) * pulse.w * exp(-pulse.z * 1.7) * smoothstep(0.0, uUnit * 8.0, dist);
    push += d / max(dist, 1.0) * env * cos(front * 2.2) * uUnit * 7.5;
    surge += env;
  }
  return push;
}

vec2 wander(vec2 p, float t, uint seed, float reachScale, out mat2 jac, out vec2 sway) {
  vec2 q = p / uUnit;
  mat2 ja;
  mat2 jb;
  mat2 jc;
  mat2 jd;
  vec2 a = drift(q * 0.028 + vec2(t * 0.29, t * 0.21), seed, ja);
  vec2 b = drift(q * 0.085 + a * 0.4 + vec2(t * 0.83, -t * 0.61) + 17.0, seed + 1u, jb);
  vec2 c = drift(p / 9.0 + b * 0.6 + vec2(t * 1.9, t * 1.3) + 5.0, seed + 2u, jc);
  vec2 d = drift(p / 4.1 + vec2(-t * 2.7, t * 2.2) + 11.0, seed + 3u, jd);
  float bendAmp = uBend * 8.0 * reachScale;
  float rippleAmp = uBend * 3.2 * reachScale;
  float crinkleAmp = uCrackle * 1.5 * reachScale;
  jac = ja * (0.028 * bendAmp) + jb * (0.085 * rippleAmp) + jc * (crinkleAmp / 9.0) + jd * (crinkleAmp * 0.35 / 4.1);
  sway = (a * bendAmp + b * rippleAmp) * uUnit;
  return sway + (c + d * 0.35) * crinkleAmp;
}

vec2 glowShape(float line, float spread, float w) {
  float x = abs(line);
  float y = abs(spread);
  return vec2(exp(-x * x / (w * w * 0.5)) + exp(-y / (w * 2.2)) * 0.6, exp(-y / (w * 4.5)) * 0.5);
}

void addArc(vec2 p, vec4 ends, vec4 info, float t, inout vec3 light, inout float energy, inout float hot) {
  if (info.y < 0.002) return;
  vec2 ab = ends.zw - ends.xy;
  float len = max(length(ab), 1.0);
  vec2 dir = ab / len;
  vec2 rel = p - ends.xy;
  float s = dot(rel, dir);
  float h = dot(rel, vec2(-dir.y, dir.x));
  float margin = abs(info.x) + uCrackle * (2.0 + len * 0.08) + uThickness * 12.0 + 10.0;
  if (s < -margin || s > len + margin || abs(h) > margin) return;
  float u = clamp(s / len, 0.0, 1.0);
  float taper = sin(3.14159265 * u);
  float bendSlope = s > 0.0 && s < len ? 3.14159265 / len * cos(3.14159265 * u) : 0.0;
  float beyond = max(-s, 0.0) + max(s - len, 0.0);
  for (int c = 0; c < 2; c++) {
    uint seed = uint(info.z * 131.0) + uint(c) * 29u + 7u;
    float jag = 0.0;
    float jagSlope = 0.0;
    float wave = max(len * 0.3, 14.0);
    float weight = uCrackle * (1.5 + len * 0.05) * (c == 0 ? 1.0 : 1.5);
    for (int o = 0; o < 3; o++) {
      mat2 jac;
      float n = drift(vec2(s / wave + info.z * 3.0, t * (1.4 + float(o) * 1.1)), seed + uint(o), jac).x;
      jag += n * weight;
      jagSlope += jac[0].x * weight / wave;
      wave *= 0.42;
      weight *= 0.4;
    }
    float offset = (info.x + jag) * taper;
    float offsetSlope = (info.x + jag) * bendSlope + jagSlope * taper;
    float across = (h - offset) / sqrt(1.0 + offsetSlope * offsetSlope);
    float gap = length(vec2(beyond, across));
    float w = uThickness * (c == 0 ? 0.9 : 0.6);
    vec2 g = glowShape(gap, gap, w);
    float k = info.y * (c == 0 ? 1.0 : 0.45);
    light += (uColor * g.x + uGlowColor * g.y * uGlow) * k;
    energy += (g.x + g.y * uGlow) * k;
    hot += exp(-gap * gap / (w * w * 0.16)) * k * (c == 0 ? 1.0 : 0.0);
  }
}

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uResolution;
  float t = uTime;
  vec3 light = vec3(0.0);
  float energy = 0.0;
  float hot = 0.0;

  float surge;
  vec2 pr = p - ripple(p, surge);
  float k = uMorph >= 1.0 ? 1.0 : smoothstep(0.0, 1.0, clamp(uMorph * 1.7 - 0.35 + 0.35 * wobble(p / uUnit * 0.018, 41u), 0.0, 1.0));
  float transit = uMorph >= 1.0 ? 0.0 : sin(3.14159265 * uMorph);
  float base = shape(pr, k);

  vec2 toHover = p - uHover.xy;
  float heat = min(uHover.z * exp(-dot(toHover, toHover) / (uHoverRadius * uHoverRadius)) + surge * 1.4 + transit * 0.5, 2.0);
  float heatCap = min(uHover.z + uPulseBoost * 1.4 + transit * 0.5, 2.0);
  float breath = 1.0 + uFlicker * 0.6 * wobble(vec2(t * 2.1, 7.0), 3u);
  float grow = uPresence;

  float edge = abs(base);
  vec2 halo = aura(pr, k);
  float ink = uInk;
  float bloom = (halo.x * 0.16 + halo.y * 0.08) * (1.0 - ink * 0.65) * uGlow * (1.0 + heat * 1.2);
  float body = smoothstep(0.75, -0.75, base) * uFill * (0.06 + 1.2 * min(halo.x, 1.0)) * (1.0 + heat * 0.5);
  light += uGlowColor * bloom * grow * grow;
  energy += bloom * grow * grow;

  float reachScale = mix(0.15, 1.0, grow) * (1.0 + heat * 0.9);
  float reach = (uUnit * uBend * 16.0 + uCrackle * 3.0) * (1.0 + heatCap * 0.9) + uThickness * 20.0 + 8.0;
  if (edge < reach && grow > 0.0) {
    float fade = smoothstep(reach, reach * 0.55, edge);
    vec2 q = pr / uUnit;
    float count = min(uStrands + heat * 2.5, 6.0);
    float limit = min(uStrands + heatCap * 2.5, 6.0);
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      if (fi >= limit) break;
      float present = clamp(count - fi, 0.0, 1.0);
      if (present <= 0.0) continue;
      uint seed = uint(i) * 7u + 3u;
      mat2 jac;
      vec2 sway;
      float lead = i == 0 ? 1.0 : 0.0;
      vec2 warped = pr + wander(pr, t * (1.0 + fi * 0.19), seed, reachScale * mix(0.6 + fi * 0.2, 0.7, lead), jac, sway);
      float dw = shape(warped, k);
      vec2 slope = vec2(shape(warped + vec2(1.0, 0.0), k), shape(warped + vec2(0.0, 1.0), k)) - dw;
      float d = dw / max(length(slope + jac * slope), 0.3);
      float spread = shape(pr + sway, k);
      float swell = 0.5 + 0.5 * wobble(q * 0.06 + vec2(t * 0.9, fi * 5.1 - t * 0.6), seed + 8u);
      float w = uThickness * mix(0.5, 1.0, lead) * (0.5 + swell);
      float vis = mix(0.3 + 0.45 * smoothstep(-0.25, 0.2, wobble(q * 0.035 + vec2(t * 0.21, fi * 3.7), seed + 5u)), 1.0, lead);
      float spark = 1.0 - uFlicker * 0.3 * (0.5 + 0.5 * wobble(vec2(t * 6.0, fi * 2.3), seed + 6u));
      float weight = max(vis, heat * 0.85) * spark * fade * present * (0.7 + 0.6 * swell);
      vec2 g = glowShape(d, spread, w) * weight;
      float soft = mix(1.0, mix(0.5, 1.0, lead), ink);
      vec3 stroke = mix(uColor, uGlowColor, ink * (1.0 - lead) * 0.65);
      float haze = uGlow * (1.0 + heat) * (1.0 - ink * 0.7);
      light += stroke * g.x * soft + uGlowColor * g.y * haze;
      energy += g.x * soft + g.y * haze;
      hot += exp(-d * d / (w * w * 0.16)) * lead * weight;
    }
    light *= grow;
    energy *= grow;
  }

  for (int i = 0; i < ${ARCS}; i++) addArc(pr, uArcEnds[i], uArcShape[i], t, light, energy, hot);

  float gain = uIntensity * breath * (1.0 + heat * 0.45) * (1.0 + uFlash * 0.3) * 1.4;
  float alpha = 1.0 - exp(-energy * gain);
  vec3 color = mix(1.0 - exp(-light * gain), alpha * light / max(energy, 1e-4), ink);
  color = mix(color, vec3(alpha), clamp(hot * grow, 0.0, 1.0) * ink * 0.85);
  float tint = (1.0 - exp(-body * gain * 1.2)) * grow * grow * (1.0 - ink * 0.82);
  color += uGlowColor * tint * (1.0 - alpha);
  alpha += tint * (1.0 - alpha);
  float grain = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  alpha = clamp(alpha + grain, 0.0, 1.0);
  /* لبهٔ بوم هرگز نباید بریده شود: هاله پیش از رسیدن به مرز، محو می‌شود */
  float vig = 1.0;
  if (uEdgeFade > 0.0) {
    float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    vig = smoothstep(0.0, uEdgeFade, edge);
  }
  fragColor = vec4(clamp(color + grain, 0.0, alpha) * vig, alpha * vig);
}
`;

  /* -------------------------------------------------------- ابزار WebGL */
  function compile(gl, type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(log || "shader compile failed");
    }
    return shader;
  }

  function buildProgram(gl) {
    var program = gl.createProgram();
    var vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
    var fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      var log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(log || "program link failed");
    }
    return program;
  }

  function makeTexture(gl, channels) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      channels === 2 ? gl.RG16F : gl.R16F,
      1,
      1,
      0,
      channels === 2 ? gl.RG : gl.RED,
      gl.FLOAT,
      channels === 2 ? new Float32Array([0, 0]) : new Float32Array([1000])
    );
    return tex;
  }

  function uploadTexture(gl, tex, w, h, channels, data) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      channels === 2 ? gl.RG16F : gl.R16F,
      w,
      h,
      0,
      channels === 2 ? gl.RG : gl.RED,
      gl.FLOAT,
      data
    );
  }

  /* ------------------------------------------------------------ تنظیمات */
  var DEFAULTS = {
    src: null,
    color: "#bec0df",
    glowColor: "#555aab",
    scale: 0.7,
    intensity: 1,
    glow: 1,
    thickness: 1.5,
    strands: 4,
    bend: 0.6,
    crackle: 1.5,
    arcs: 1,
    flicker: 0.6,
    fill: 0,
    speed: 2.5,
    interactive: true,
    cursorIntensity: 0.75,
    cursorRadius: 100,
    theme: "dark",
    bleed: 0,
    pixelBudget: PIXEL_BUDGET,
    maxDpr: 2,
    onRender: null,
    onFail: null
  };

  /* ------------------------------------------------------------ سازنده */
  function ElectricLogo(host, options) {
    if (!host) throw new Error("ElectricLogo: host element is required");
    this.host = host;
    this.options = {};
    var key;
    for (key in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) this.options[key] = DEFAULTS[key];
    }
    if (options) {
      for (key in options) {
        if (Object.prototype.hasOwnProperty.call(options, key) && options[key] !== undefined) {
          this.options[key] = options[key];
        }
      }
    }

    this.shape = null;
    this.dead = false;
    this._boot();
    this._load();
  }

  ElectricLogo.prototype.setOptions = function (next) {
    if (!next) return;
    for (var key in next) {
      if (Object.prototype.hasOwnProperty.call(next, key) && next[key] !== undefined) {
        this.options[key] = next[key];
      }
    }
  };

  ElectricLogo.prototype._fail = function (reason) {
    if (this.dead) return;
    this.dead = true;
    this.host.setAttribute("data-electric-failed", reason || "unknown");
    if (typeof this.options.onFail === "function") this.options.onFail(reason);
    var event;
    try {
      event = new CustomEvent("electric-logo:fail", { bubbles: true, detail: { reason: reason } });
    } catch (err) {
      event = document.createEvent("CustomEvent");
      event.initCustomEvent("electric-logo:fail", true, false, { reason: reason });
    }
    this.host.dispatchEvent(event);
  };

  ElectricLogo.prototype._load = function () {
    var self = this;
    if (this.dead) return;
    var logos = global.KH_LOGOS || {};
    var src = this.options.src || logos.crest || BOLT;
    if (!src) {
      this._fail("no-src");
      return;
    }
    if (shapes[src]) {
      this.shape = shapes[src];
      return;
    }
    var image = new Image();
    image.decoding = "async";
    image.onload = function () {
      if (self.dead) return;
      var traced = null;
      try {
        traced = traceShape(image);
      } catch (err) {
        traced = null;
      }
      if (!traced) {
        self._fail("trace");
        return;
      }
      shapes[src] = traced;
      self.shape = traced;
    };
    image.onerror = function () {
      self._fail("image");
    };
    image.src = src;
  };

  ElectricLogo.prototype._boot = function () {
    var self = this;
    var host = this.host;
    /* bleed: بوم به همان اندازه از هر طرف بیرون می‌زند تا هاله جا داشته باشد */
    var bleed = Math.max(0, Math.min(0.6, Number(this.options.bleed) || 0));
    var grow = 1 + 2 * bleed;

    var canvas = document.createElement("canvas");
    var gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance"
    });
    if (!gl) {
      this._fail("webgl2");
      return;
    }

    var program;
    try {
      program = buildProgram(gl);
    } catch (err) {
      this._fail("shader");
      return;
    }

    gl.useProgram(program);
    gl.clearColor(0, 0, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    canvas.className = "electric-logo__canvas";
    if (bleed > 0) {
      if (window.getComputedStyle(host).position === "static") host.style.position = "relative";
      canvas.style.position = "absolute";
      canvas.style.left = -bleed * 100 + "%";
      canvas.style.top = -bleed * 100 + "%";
      canvas.style.width = grow * 100 + "%";
      canvas.style.height = grow * 100 + "%";
    }
    host.appendChild(canvas);

    /* یک مثلث سراسری: بدون بافر ایندکس، سه رأس کل صفحه را می‌پوشاند */
    var posBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(program, "position");
    if (aPos >= 0) {
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    }

    var uvBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW);
    var aUv = gl.getAttribLocation(program, "uv");
    if (aUv >= 0) {
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    }

    var uniformNames = [
      "uMapFrom", "uSizeFrom", "uMapTo", "uSizeTo",
      "uMorph", "uResolution", "uUnit", "uTime", "uPresence",
      "uHover", "uHoverRadius", "uPulses", "uPulseBoost", "uFlash",
      "uColor", "uGlowColor", "uIntensity", "uGlow", "uThickness",
      "uStrands", "uBend", "uCrackle", "uFlicker", "uFill", "uInk",
      "uArcEnds", "uArcShape", "uEdgeFade"
    ];
    var u = {};
    var i;
    for (i = 0; i < uniformNames.length; i++) {
      var name = uniformNames[i];
      var isArray = name === "uPulses" || name === "uArcEnds" || name === "uArcShape";
      u[name] = gl.getUniformLocation(program, isArray ? name + "[0]" : name);
    }

    /* بافت‌های شکل */
    var makeSlot = function () {
      return {
        shape: null,
        field: makeTexture(gl, 1),
        glow: makeTexture(gl, 2)
      };
    };
    var slots = [makeSlot(), makeSlot()];

    gl.uniform1i(gl.getUniformLocation(program, "tFieldFrom"), 0);
    gl.uniform1i(gl.getUniformLocation(program, "tGlowFrom"), 1);
    gl.uniform1i(gl.getUniformLocation(program, "tFieldTo"), 2);
    gl.uniform1i(gl.getUniformLocation(program, "tGlowTo"), 3);
    gl.uniform1f(u.uEdgeFade, bleed > 0 ? 0.06 : 0);

    /* بافرهای یونیفرم — یک‌بار ساخته می‌شوند، هر فریم فقط مقدار می‌گیرند */
    var mapFrom = new Float32Array([0, 0, 1, 0]);
    var sizeFrom = new Float32Array([1, 1, 1, 1]);
    var mapTo = new Float32Array([0, 0, 1, 0]);
    var sizeTo = new Float32Array([1, 1, 1, 1]);
    var resolution = new Float32Array([1, 1]);
    var hoverVec = new Float32Array([0, 0, 0]);
    var colorVec = new Float32Array([1, 1, 1]);
    var glowVec = new Float32Array([0.43, 0.48, 1]);
    var pulseData = new Float32Array(PULSES * 4);
    var arcEnds = new Float32Array(ARCS * 4);
    var arcShape = new Float32Array(ARCS * 4);

    var reducedMotion = false;
    try {
      reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (err) {
      reducedMotion = false;
    }

    var pointer = { x: 0, y: 0, over: false };
    var hover = { x: 0, y: 0, vx: 0, vy: 0, power: 0 };
    var sparks = [];
    var pulses = [];
    var target = 0;
    var pending = null;
    var morph = 1;
    var burst = null;
    var progress = 0;
    var startedAt = 0;
    var ink = 0;
    var hues = [
      [1, 1, 1],
      [1, 1, 1]
    ];
    var settled = false;
    var time = 0;
    var width = 1;
    var height = 1;
    var raf = 0;
    var last = 0;
    var visible = true;
    var resizePending = true;

    var load = function (slot, next) {
      slot.shape = next;
      uploadTexture(gl, slot.field, next.width, next.height, 1, next.field);
      uploadTexture(gl, slot.glow, next.glowWidth, next.glowHeight, 2, next.glow);
    };

    var place = function (shape, s) {
      var fit = Math.max(
        1e-4,
        Math.min((width * s.scale) / shape.logoWidth, (height * s.scale) / shape.logoHeight)
      );
      return {
        fit: fit,
        ox: width / 2 - (shape.pad + shape.logoWidth / 2) * fit,
        oy: height / 2 - (shape.pad + shape.logoHeight / 2) * fit,
        unit: (Math.max(shape.logoWidth, shape.logoHeight) * fit) / 100
      };
    };

    var applyResize = function () {
      width = Math.max(1, host.clientWidth * grow);
      height = Math.max(1, host.clientHeight * grow);
      var budget = Math.max(1.6e5, self.options.pixelBudget);
      var dpr = Math.min(
        window.devicePixelRatio || 1,
        self.options.maxDpr,
        Math.sqrt(budget / (width * height))
      );
      dpr = Math.max(0.55, dpr);
      var pw = Math.max(1, Math.round(width * dpr));
      var ph = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      gl.viewport(0, 0, pw, ph);
      resolution[0] = width;
      resolution[1] = height;
    };

    var frame = function (now) {
      raf = 0;
      if (resizePending) {
        resizePending = false;
        applyResize();
      }
      if (self.dead) return;

      var s = self.options;
      if (!last) last = now;
      var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;

      var incoming = self.shape;
      if (incoming && incoming !== slots[target].shape) pending = incoming;
      if (pending && morph >= 1) {
        if (slots[target].shape) {
          target = 1 - target;
          morph = 0;
          sparks.length = 0;
        }
        load(slots[target], pending);
        pending = null;
      }
      if (morph < 1) morph = Math.min(1, morph + dt / (pending ? 0.3 : 1.6));

      var to = slots[target].shape;
      var from = morph < 1 ? slots[1 - target].shape : null;
      /* ورود با ساعتِ دیواری اندازه‌گیری می‌شود، نه با شمارش فریم؛
         روی دستگاهِ کند هم در همان ۱٫۴ ثانیه کامل می‌شود. */
      if (to) {
        if (!startedAt) startedAt = now;
        progress = Math.min(1, (now - startedAt) / 1400);
      }
      var presence = progress * progress * (3 - 2 * progress);

      if (to) {
        var near = place(to, s);
        var far = from ? place(from, s) : near;
        var blend = morph * morph * (3 - 2 * morph);
        var unit = far.unit + (near.unit - far.unit) * blend;

        var engaged = s.interactive && pointer.over;
        if (engaged && hover.power < 0.01) {
          hover.x = pointer.x;
          hover.y = pointer.y;
          hover.vx = 0;
          hover.vy = 0;
        }
        hover.vx += ((pointer.x - hover.x) * 120 - hover.vx * 19) * dt;
        hover.vy += ((pointer.y - hover.y) * 120 - hover.vy * 19) * dt;
        hover.x += hover.vx * dt;
        hover.y += hover.vy * dt;
        hover.power += ((engaged ? 1 : 0) - hover.power) * (1 - Math.exp(-dt / (engaged ? 0.3 : 0.55)));

        var motion = reducedMotion ? 0.2 : 1;
        time += dt * s.speed * motion;

        var n;
        for (n = sparks.length - 1; n >= 0; n--) {
          if (time - sparks[n].born > sparks[n].life) sparks.splice(n, 1);
        }
        var focus = function (spot) {
          return {
            x: (spot.x - near.ox) / near.fit,
            y: (spot.y - near.oy) / near.fit,
            radius: Math.max(1, s.cursorRadius) / near.fit
          };
        };
        if (burst && morph >= 1 && s.arcs > 0) {
          for (n = 0; n < 3 && sparks.length < ARCS; n++) {
            var fresh = spawnArc(to, time, focus(burst));
            if (fresh) sparks.push(fresh);
          }
        }
        burst = null;
        if (!reducedMotion && presence > 0.8 && morph >= 1 && sparks.length < ARCS) {
          var chance = dt * s.speed * s.arcs;
          if (Math.random() < chance * 6 * hover.power * s.cursorIntensity) {
            var near1 = spawnArc(to, time, focus(hover));
            if (near1) sparks.push(near1);
          } else if (Math.random() < chance * 2.2) {
            var loose = spawnArc(to, time, null);
            if (loose) sparks.push(loose);
          }
        }

        for (n = 0; n < ARCS; n++) {
          var o = n * 4;
          var spark = sparks[n];
          if (!spark) {
            arcShape[o + 1] = 0;
            continue;
          }
          var life = (time - spark.born) / spark.life;
          arcEnds[o] = near.ox + spark.ax * near.fit;
          arcEnds[o + 1] = near.oy + spark.ay * near.fit;
          arcEnds[o + 2] = near.ox + spark.bx * near.fit;
          arcEnds[o + 3] = near.oy + spark.by * near.fit;
          arcShape[o] = spark.bow * near.fit;
          arcShape[o + 1] = Math.sin(Math.PI * Math.min(1, Math.max(0, life))) * presence;
          arcShape[o + 2] = spark.seed;
        }

        var boost = 0;
        var flash = 0;
        for (n = pulses.length - 1; n >= 0; n--) {
          if ((now - pulses[n].born) / 1000 > 2) pulses.splice(n, 1);
        }
        for (n = 0; n < PULSES; n++) {
          var po = n * 4;
          var pulse = pulses[n];
          if (!pulse) {
            pulseData[po + 3] = 0;
            continue;
          }
          var age = (now - pulse.born) / 1000;
          pulseData[po] = pulse.x;
          pulseData[po + 1] = pulse.y;
          pulseData[po + 2] = age;
          pulseData[po + 3] = 1;
          boost = Math.max(boost, Math.exp(-age * 1.7));
          flash += Math.exp(-age * 7);
        }

        var fromSlot = slots[1 - target];
        var toSlot = slots[target];

        mapTo[0] = near.ox;
        mapTo[1] = near.oy;
        mapTo[2] = near.fit;
        mapTo[3] = to.glowOffset;
        sizeTo[0] = to.width;
        sizeTo[1] = to.height;
        sizeTo[2] = to.glowWidth;
        sizeTo[3] = to.glowHeight;
        if (from) {
          mapFrom[0] = far.ox;
          mapFrom[1] = far.oy;
          mapFrom[2] = far.fit;
          mapFrom[3] = from.glowOffset;
          sizeFrom[0] = from.width;
          sizeFrom[1] = from.height;
          sizeFrom[2] = from.glowWidth;
          sizeFrom[3] = from.glowHeight;
        }

        var targets = [hexToRgb(s.color), hexToRgb(s.glowColor)];
        var shift = settled ? 1 - Math.exp(-dt / 0.35) : 1;
        settled = true;
        for (n = 0; n < 2; n++) {
          for (var c = 0; c < 3; c++) hues[n][c] += (targets[n][c] - hues[n][c]) * shift;
        }
        colorVec[0] = hues[0][0];
        colorVec[1] = hues[0][1];
        colorVec[2] = hues[0][2];
        glowVec[0] = hues[1][0];
        glowVec[1] = hues[1][1];
        glowVec[2] = hues[1][2];

        ink += ((s.theme === "light" ? 1 : 0) - ink) * (1 - Math.exp(-dt / 0.25));

        gl.uniform4fv(u.uMapFrom, mapFrom);
        gl.uniform4fv(u.uSizeFrom, sizeFrom);
        gl.uniform4fv(u.uMapTo, mapTo);
        gl.uniform4fv(u.uSizeTo, sizeTo);
        gl.uniform1f(u.uMorph, morph);
        gl.uniform2fv(u.uResolution, resolution);
        gl.uniform1f(u.uUnit, unit);
        gl.uniform1f(u.uTime, time);
        gl.uniform1f(u.uPresence, presence);
        hoverVec[0] = hover.x;
        hoverVec[1] = hover.y;
        hoverVec[2] = hover.power * Math.max(0, s.cursorIntensity);
        gl.uniform3fv(u.uHover, hoverVec);
        gl.uniform1f(u.uHoverRadius, Math.max(1, s.cursorRadius));
        gl.uniform4fv(u.uPulses, pulseData);
        gl.uniform1f(u.uPulseBoost, boost);
        gl.uniform1f(u.uFlash, flash);
        gl.uniform3fv(u.uColor, colorVec);
        gl.uniform3fv(u.uGlowColor, glowVec);
        gl.uniform1f(u.uIntensity, s.intensity);
        gl.uniform1f(u.uGlow, s.glow);
        gl.uniform1f(u.uThickness, s.thickness);
        gl.uniform1f(u.uStrands, Math.max(1, Math.min(6, Math.round(s.strands))));
        gl.uniform1f(u.uBend, s.bend);
        gl.uniform1f(u.uCrackle, s.crackle);
        gl.uniform1f(u.uFlicker, reducedMotion ? 0 : s.flicker);
        gl.uniform1f(u.uFill, s.fill);
        gl.uniform1f(u.uInk, ink);
        gl.uniform4fv(u.uArcEnds, arcEnds);
        gl.uniform4fv(u.uArcShape, arcShape);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, fromSlot.field);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, fromSlot.glow);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, toSlot.field);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, toSlot.glow);

        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        if (typeof s.onRender === "function") s.onRender(canvas);
      }

      if (visible && !self.dead) raf = requestAnimationFrame(frame);
    };

    var start = function () {
      if (raf || !visible || self.dead) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };

    var onMove = function (event) {
      var rect = host.getBoundingClientRect();
      pointer.x = event.clientX - rect.left + host.clientWidth * bleed;
      pointer.y = event.clientY - rect.top + host.clientHeight * bleed;
      pointer.over = true;
    };
    var onDown = function (event) {
      onMove(event);
      if (!self.options.interactive || reducedMotion) return;
      pulses.push({ x: pointer.x, y: pointer.y, born: performance.now() });
      if (pulses.length > PULSES) pulses.shift();
      burst = { x: pointer.x, y: pointer.y };
    };
    var onLeave = function () {
      pointer.over = false;
    };

    host.addEventListener("pointermove", onMove, { passive: true });
    host.addEventListener("pointerdown", onDown, { passive: true });
    host.addEventListener("pointerleave", onLeave, { passive: true });
    host.addEventListener("pointercancel", onLeave, { passive: true });

    var resizeObserver = null;
    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(function () {
        resizePending = true;
        start();
      });
      resizeObserver.observe(host);
    }

    var intersectionObserver = null;
    if (typeof IntersectionObserver === "function") {
      intersectionObserver = new IntersectionObserver(function (entries) {
        visible = entries[0] ? entries[0].isIntersecting : true;
        if (visible) start();
      });
      intersectionObserver.observe(host);
    }

    var onVisibility = function () {
      if (document.hidden) {
        visible = false;
      } else {
        visible = true;
        start();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    var onContextLost = function (event) {
      event.preventDefault();
      visible = false;
    };
    canvas.addEventListener("webglcontextlost", onContextLost);

    this.destroy = function () {
      if (self.dead) return;
      self.dead = true;
      visible = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (resizeObserver) resizeObserver.disconnect();
      if (intersectionObserver) intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointercancel", onLeave);
      var lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    };

    start();
  };

  ElectricLogo.traceShape = traceShape;
  global.ElectricLogo = ElectricLogo;
})(window);
