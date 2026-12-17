/* خردیار — PaperCrumple
   پورتِ بدون‌وابستگی از کامپوننت React Bits به جاوااسکریپت خالص.
   وابستگی: three.js (نسخهٔ محلی در assets/vendor/three.min.js)
   بدون شبکه، سازگار با file://

   تفاوت‌های عمدی با نسخهٔ اصلی:
   • props به‌صورت options یک سازندهٔ ساده پاس داده می‌شوند، نه JSX.
   • بافت کاغذ می‌تواند یک canvas آماده باشد (بدون بارگذاری تصویر و CORS).
   • مسیرِ چین‌خوردگی بین همهٔ نمونه‌ها با کلید یکسان مشترک است (cache سطح ماژول)،
     چون محاسبه‌اش سنگین است و کارت‌های هم‌اندازه مسیر یکسانی دارند.
   • رندر فقط وقتی لازم است انجام می‌شود؛ در حالت سکون هیچ فریمی اجرا نمی‌شود. */
(function (global) {
  "use strict";

  var THREE = global.THREE;
  if (!THREE) return;

  var PATH_CACHE = {};
  var PATH_ORDER = [];

  function spring(value) {
    return { value: value || 0, target: value || 0, velocity: 0 };
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function finite(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }

  function advance(s, dt, duration, instant) {
    if (instant || duration <= 0) {
      s.value = s.target;
      s.velocity = 0;
      return false;
    }
    var omega = 8 / Math.max(0.06, duration);
    var offset = s.value - s.target;
    var term = s.velocity + omega * offset;
    var decay = Math.exp(-omega * dt);
    s.value = s.target + (offset + term * dt) * decay;
    s.velocity = (s.velocity - omega * term * dt) * decay;
    if (Math.abs(s.value - s.target) < 0.0001 && Math.abs(s.velocity) < 0.001) {
      s.value = s.target;
      s.velocity = 0;
      return false;
    }
    return true;
  }

  function randomSource(seed) {
    var value = seed | 0;
    return function () {
      value |= 0;
      value = (value + 0x6d2b79f5) | 0;
      var n = Math.imul(value ^ (value >>> 15), 1 | value);
      n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------
     حل‌کنندهٔ کاغذ: از برگهٔ تخت تا گلولهٔ مچاله، و برگشت با خطِ تا
     ------------------------------------------------------------------ */
  function createPaperPath(rest, triangles, shortSide, density, sharpness, depth, seed) {
    var count = rest.length / 3;
    var points = Float64Array.from(rest);
    var previous = Float64Array.from(rest);
    var before = Float64Array.from(rest);
    var edges = [];
    var hinges = [];
    var adjacency = new Map();
    var random = randomSource(seed);
    var guides = [];
    var i;
    var t;
    var k;

    for (i = 0; i < density; i += 1) {
      var angle = random() * Math.PI * 2;
      guides.push({
        x: Math.cos(angle),
        y: Math.sin(angle),
        phase: random() * Math.PI * 2,
        weight: random() * 0.6 + 0.4
      });
    }

    for (t = 0; t < triangles.length; t += 3) {
      for (k = 0; k < 3; k += 1) {
        var a = triangles[t + k];
        var b = triangles[t + ((k + 1) % 3)];
        var opposite = triangles[t + ((k + 2) % 3)];
        var key = Math.min(a, b) * count + Math.max(a, b);
        var other = adjacency.get(key);
        if (!other) {
          adjacency.set(key, { a: a, b: b, opposite: opposite });
          var length = Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1]);
          edges.push(a * 3, b * 3, length);
        } else {
          var c = other.opposite * 3;
          var d = opposite * 3;
          var span = Math.hypot(rest[c] - rest[d], rest[c + 1] - rest[d + 1]);
          var mx = (rest[c] + rest[d]) * 0.5;
          var my = (rest[c + 1] + rest[d + 1]) * 0.5;
          var weakness = 0;
          for (var g = 0; g < guides.length; g += 1) {
            var guide = guides[g];
            var distance = Math.abs(Math.sin(((mx * guide.x + my * guide.y) / shortSide) * 4 + guide.phase));
            weakness = Math.max(weakness, Math.exp(-distance * distance * 80) * guide.weight);
          }
          hinges.push(c, d, span, 0.12 + (1 - weakness) * 0.75);
        }
      }
    }

    var spacing = Math.sqrt((shortSide * shortSide) / count);
    var thickness = shortSide * 0.008;
    var samples = [rest.slice()];
    var frameCount = 64;
    var stepsPerFrame = 3;
    var totalSteps = frameCount * stepsPerFrame;
    var initialRadius = 0;

    for (i = 0; i < rest.length; i += 3) {
      initialRadius = Math.max(initialRadius, Math.hypot(rest[i] / 0.94, rest[i + 1] / 1.02));
    }
    initialRadius *= 1.02;

    function constrain(list, stride, stiffness, reverse) {
      for (var n = 0; n < list.length; n += stride) {
        var edge = reverse ? list.length - stride - n : n;
        var pa = list[edge];
        var pb = list[edge + 1];
        var dx = points[pb] - points[pa];
        var dy = points[pb + 1] - points[pa + 1];
        var dz = points[pb + 2] - points[pa + 2];
        var length = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (length < 0.000001) continue;
        var weight = stride === 4 ? list[edge + 3] : 1;
        var amount = (1 - list[edge + 2] / length) * 0.5 * stiffness * weight;
        points[pa] += dx * amount;
        points[pb] -= dx * amount;
        points[pa + 1] += dy * amount;
        points[pb + 1] -= dy * amount;
        points[pa + 2] += dz * amount;
        points[pb + 2] -= dz * amount;
      }
    }

    function separateLayers() {
      var margin = thickness * 2;
      for (var tri = 0; tri < triangles.length; tri += 3) {
        var ia = triangles[tri] * 3;
        var ib = triangles[tri + 1] * 3;
        var ic = triangles[tri + 2] * 3;
        var ax = points[ia];
        var ay = points[ia + 1];
        var az = points[ia + 2];
        var bx = points[ib] - ax;
        var by = points[ib + 1] - ay;
        var bz = points[ib + 2] - az;
        var cx = points[ic] - ax;
        var cy = points[ic + 1] - ay;
        var cz = points[ic + 2] - az;
        var nx = by * cz - bz * cy;
        var ny = bz * cx - bx * cz;
        var nz = bx * cy - by * cx;
        var len = Math.hypot(nx, ny, nz);
        if (len < 0.0000001) continue;
        nx /= len;
        ny /= len;
        nz /= len;

        var minX = Math.min(ax, points[ib], points[ic]) - margin;
        var maxX = Math.max(ax, points[ib], points[ic]) + margin;
        var minY = Math.min(ay, points[ib + 1], points[ic + 1]) - margin;
        var maxY = Math.max(ay, points[ib + 1], points[ic + 1]) + margin;
        var minZ = Math.min(az, points[ib + 2], points[ic + 2]) - margin;
        var maxZ = Math.max(az, points[ib + 2], points[ic + 2]) + margin;

        var bb = bx * bx + by * by + bz * bz;
        var cc = cx * cx + cy * cy + cz * cz;
        var bc = bx * cx + by * cy + bz * cz;
        var determinant = bb * cc - bc * bc;
        if (determinant < 0.0000000001) continue;

        for (var p = 0; p < points.length; p += 3) {
          if (p === ia || p === ib || p === ic) continue;
          if (
            points[p] < minX ||
            points[p] > maxX ||
            points[p + 1] < minY ||
            points[p + 1] > maxY ||
            points[p + 2] < minZ ||
            points[p + 2] > maxZ
          ) {
            continue;
          }

          var rx = rest[p] - (rest[ia] + rest[ib] + rest[ic]) / 3;
          var ry = rest[p + 1] - (rest[ia + 1] + rest[ib + 1] + rest[ic + 1]) / 3;
          if (rx * rx + ry * ry < spacing * spacing * 6) continue;

          var dx = points[p] - ax;
          var dy = points[p + 1] - ay;
          var dz = points[p + 2] - az;
          var distance = dx * nx + dy * ny + dz * nz;
          var previousDistance =
            (before[p] - before[ia]) * nx + (before[p + 1] - before[ia + 1]) * ny + (before[p + 2] - before[ia + 2]) * nz;
          var side = previousDistance >= 0 ? 1 : -1;
          if (distance * side >= thickness || Math.abs(distance) > margin) continue;

          var pb2 = dx * bx + dy * by + dz * bz;
          var pc = dx * cx + dy * cy + dz * cz;
          var u = (cc * pb2 - bc * pc) / determinant;
          var v = (bb * pc - bc * pb2) / determinant;
          if (u < 0 || v < 0 || u + v > 1) continue;
          var w = 1 - u - v;
          var correction = (thickness * side - distance) / (1 + w * w + u * u + v * v);

          for (var axis = 0; axis < 3; axis += 1) {
            var normal = axis === 0 ? nx : axis === 1 ? ny : nz;
            var movement = normal * correction;
            points[p + axis] += movement;
            points[ia + axis] -= movement * w;
            points[ib + axis] -= movement * u;
            points[ic + axis] -= movement * v;
          }
        }
      }
    }

    for (var step = 1; step <= totalSteps; step += 1) {
      var progress = step / totalSteps;
      var compression = progress * progress * (3 - 2 * progress);
      var radius = initialRadius * (1 - compression) + shortSide * (0.19 - depth * 0.025) * compression;

      before.set(points);

      for (i = 0; i < points.length; i += 3) {
        var x = rest[i] / shortSide;
        var y = rest[i + 1] / shortSide;
        var buckle = 0;
        for (var gi = 0; gi < guides.length; gi += 1) {
          var gg = guides[gi];
          buckle += Math.sin((x * gg.x + y * gg.y) * 5 + gg.phase) * gg.weight;
        }
        for (var ax = 0; ax < 3; ax += 1) {
          var velocity = (points[i + ax] - previous[i + ax]) * 0.55;
          previous[i + ax] = points[i + ax];
          points[i + ax] += clamp(velocity, -spacing * 0.15, spacing * 0.15);
        }
        points[i + 2] += (buckle / density) * shortSide * 0.0007 * Math.sin(progress * Math.PI);
      }

      for (var pass = 0; pass < 18; pass += 1) {
        constrain(hinges, 4, 0.45 * (1 - sharpness * 0.4), pass % 2 === 0);

        for (i = 0; i < points.length; i += 3) {
          var nx2 = points[i] / 0.94;
          var ny2 = points[i + 1] / 1.02;
          var nz2 = points[i + 2] / 0.86;
          var dist = Math.hypot(nx2, ny2, nz2);
          if (dist > radius) {
            var push = (1 - radius / dist) * 0.55;
            points[i] -= points[i] * push;
            points[i + 1] -= points[i + 1] * push;
            points[i + 2] -= points[i + 2] * push;
          }
        }

        constrain(edges, 3, 1, pass % 2 !== 0);
        if (pass === 8 || pass === 17) separateLayers();
      }

      for (var h = 0; h < hinges.length; h += 4) {
        var ha = hinges[h];
        var hb = hinges[h + 1];
        var hlen = Math.hypot(points[ha] - points[hb], points[ha + 1] - points[hb + 1], points[ha + 2] - points[hb + 2]);
        if (hlen < hinges[h + 2] * 0.86) hinges[h + 2] += (hlen - hinges[h + 2]) * 0.12;
      }

      if (step % stepsPerFrame === 0) samples.push(Float32Array.from(points));
    }

    var folded = Float64Array.from(points);

    for (var ustep = 1; ustep <= 80; ustep += 1) {
      var ut = ustep / 80;
      var unfold = ut * ut * (3 - 2 * ut);
      for (var upass = 0; upass < 12; upass += 1) {
        for (var ui = 0; ui < points.length; ui += 1) {
          var target = folded[ui] + (rest[ui] - folded[ui]) * unfold;
          points[ui] += (target - points[ui]) * (ui % 3 === 2 ? 0.04 : 0.22);
        }
        constrain(hinges, 4, 0.7, upass % 2 === 0);
        constrain(edges, 3, 1, upass % 2 !== 0);
      }
    }

    return { samples: samples, creased: Float32Array.from(points) };
  }

  function paperPath(key, factory) {
    if (PATH_CACHE[key]) return PATH_CACHE[key];
    var value = factory();
    PATH_CACHE[key] = value;
    PATH_ORDER.push(key);
    while (PATH_ORDER.length > 6) {
      var old = PATH_ORDER.shift();
      if (old !== key) delete PATH_CACHE[old];
    }
    return value;
  }

  /* ------------------------------------------------------------------
     سازنده
     ------------------------------------------------------------------ */
  function PaperCrumple(host, options) {
    this.host = host;
    this.options = options || {};
    this.status = "loading";
    this.state = "flat";
    this.disposed = false;
    this.ready = false;
    this.inView = true;
    this.contextLost = false;
    this.frame = 0;
    this.lastTime = 0;
    this.peak = 0;
    this.held = false;
    this.keyboard = false;
    this.pointerId = null;
    this.pointerX = 0;
    this.pointerY = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.lastMove = 0;
    this.speedX = 0;
    this.speedY = 0;
    this.previousAmount = -1;
    this.previousMemory = -1;
    this._pending = null;
    this._holdTimer = 0;
    this.viewportWidth = 1;
    this.viewportHeight = 1;
    this.scale = 1;
    this.gripIndices = [0, 0, 0];
    this.textures = [];
    this.weights = new THREE.Vector3(1, 0, 0);
    this.anchor = new THREE.Vector3();
    this.world = new THREE.Vector3();
    this.corner = new THREE.Vector3();
    this.va = new THREE.Vector3();
    this.vb = new THREE.Vector3();
    this.vc = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this._render = this._render.bind(this);
    this._init();
  }

  PaperCrumple.prototype._init = function () {
    var self = this;
    var host = this.host;
    var opts = this.options;
    if (!host) return;

    host.classList.add("paper-crumple");
    host.style.height = (opts.sceneHeight || host.clientHeight || 240) + "px";
    host.setAttribute("data-status", "loading");

    var canvas = document.createElement("canvas");
    canvas.className = "paper-crumple-canvas";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.visibility = "hidden";
    host.appendChild(canvas);
    this.canvas = canvas;

    var hit = document.createElement("button");
    hit.type = "button";
    hit.className = "paper-crumple-hit";
    hit.disabled = true;
    hit.dataset.held = "false";
    hit.setAttribute("aria-pressed", "false");
    hit.setAttribute("aria-label", opts.label || "کاغذ چین‌خورده");
    hit.style.visibility = "hidden";
    /* با «نگه‌داشتن» لمس، کشیدن عمودی صفحه باید آزاد بماند. */
    if (finite(opts.touchHoldDelay, 0) > 0) hit.style.touchAction = "pan-y";
    host.appendChild(hit);
    this.hit = hit;

    var sr = document.createElement("span");
    sr.className = "paper-crumple-sr";
    sr.setAttribute("role", "status");
    host.appendChild(sr);
    this.sr = sr;

    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true, powerPreference: "low-power" });
    } catch (error) {
      this._fail(error);
      return;
    }
    this.renderer = renderer;

    var paperWidth = Math.max(1, finite(opts.width, 320));
    var paperHeight = Math.max(1, finite(opts.height, 400));
    var aspect = paperHeight / paperWidth;
    var shortSide = Math.min(1, aspect);
    var resolution = Math.round(clamp(finite(opts.detail, 56) / 4, 8, 24));
    var columns = Math.max(8, Math.round(resolution / Math.max(1, aspect)));
    var rows = Math.max(8, Math.round(resolution * Math.min(1, aspect)));
    var rng = randomSource(finite(opts.seed, 7));
    var sharpness = clamp(finite(opts.foldSharpness, 0.6), 0, 1);
    var foldTotal = Math.round(clamp(finite(opts.foldCount, 6), 3, 16));
    var depth = clamp(finite(opts.wrinkleDepth, 0.65), 0, 2);
    var count = (columns + 1) * (rows + 1);
    var original = new Float32Array(count * 3);
    var positions = new Float32Array(count * 3);
    var uvs = new Float32Array(count * 2);
    var indices = [];
    var row;
    var col;

    for (row = 0; row <= rows; row += 1) {
      for (col = 0; col <= columns; col += 1) {
        var index = row * (columns + 1) + col;
        var u = (col + (col > 0 && col < columns ? (rng() - 0.5) * 0.5 : 0)) / columns;
        var v = (row + (row > 0 && row < rows ? (rng() - 0.5) * 0.5 : 0)) / rows;
        original[index * 3] = u - 0.5;
        original[index * 3 + 1] = (v - 0.5) * aspect;
        uvs[index * 2] = u;
        uvs[index * 2 + 1] = v;
        if (col < columns && row < rows) {
          var a = index;
          var b = index + 1;
          var c = index + columns + 1;
          var d = c + 1;
          if (rng() > 0.5) indices.push(a, b, d, a, d, c);
          else indices.push(a, b, c, b, d, c);
        }
      }
    }

    var pathKey = JSON.stringify([aspect.toFixed(4), resolution, foldTotal, sharpness, depth, finite(opts.seed, 7)]);
    var paperPathValue = paperPath(pathKey, function () {
      return createPaperPath(original, indices, shortSide, foldTotal, sharpness, depth, finite(opts.seed, 7));
    });
    this.paperPath = paperPathValue;

    var renderPositions = new Float32Array(indices.length * 3);
    var renderNormals = new Float32Array(indices.length * 3);
    var renderUvs = new Float32Array(indices.length * 2);
    var faceNormals = new Float32Array(indices.length);
    var incidentFaces = [];
    var i;

    for (i = 0; i < count; i += 1) incidentFaces.push([]);
    for (i = 0; i < indices.length; i += 1) {
      renderUvs[i * 2] = uvs[indices[i] * 2];
      renderUvs[i * 2 + 1] = uvs[indices[i] * 2 + 1];
      incidentFaces[indices[i]].push(Math.floor(i / 3) * 3);
    }

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(renderPositions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("normal", new THREE.BufferAttribute(renderNormals, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("uv", new THREE.BufferAttribute(renderUvs, 2));
    this.geometry = geometry;

    /* وضعیت مش برای به‌روزرسانی شکل */
    this.indices = indices;
    this._original = original;
    this._positions = positions;
    this._faceNormals = faceNormals;
    this._incidentFaces = incidentFaces;
    this._sharpness = sharpness;
    this.aspect = aspect;

    var grainData = new Uint8Array(128 * 128 * 4);
    for (i = 0; i < grainData.length; i += 4) {
      var value = 100 + Math.floor(rng() * 155);
      grainData[i] = value;
      grainData[i + 1] = value;
      grainData[i + 2] = value;
      grainData[i + 3] = 255;
    }
    var grain = new THREE.DataTexture(grainData, 128, 128);
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
    grain.repeat.set(5, 5 * aspect);
    grain.magFilter = THREE.LinearFilter;
    grain.minFilter = THREE.LinearFilter;
    grain.needsUpdate = true;
    this.grain = grain;

    var lighting = { value: 0 };
    this.lighting = lighting;

    var materialOptions = {
      roughness: clamp(finite(opts.roughness, 0.92), 0, 1),
      metalness: 0,
      bumpMap: grain,
      bumpScale: clamp(finite(opts.paperTexture, 0.08), 0, 1) * 0.32,
      alphaTest: 0.04,
      alphaToCoverage: true,
      flatShading: false,
      defines: { USE_UV: "" }
    };

    var frontMaterial = new THREE.MeshStandardMaterial(Object.assign({}, materialOptions, { side: THREE.FrontSide }));
    var backMaterial = new THREE.MeshStandardMaterial(
      Object.assign({}, materialOptions, { side: THREE.BackSide, color: opts.paperColor || "#f4f0e8" })
    );

    [frontMaterial, backMaterial].forEach(function (material) {
      material.onBeforeCompile = function (shader) {
        shader.uniforms.paperLighting = lighting;
        shader.vertexShader = "varying vec2 vPaperUv;\n" + shader.vertexShader.replace(
          "#include <uv_vertex>",
          "#include <uv_vertex>\n  vPaperUv = uv;"
        );
        shader.fragmentShader = "uniform float paperLighting;\nvarying vec2 vPaperUv;\n" + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <map_fragment>",
          [
            "#include <map_fragment>",
            "#ifdef USE_MAP",
            "  if (vPaperUv.x < 0.0 || vPaperUv.x > 1.0 || vPaperUv.y < 0.0 || vPaperUv.y > 1.0) discard;",
            "#endif"
          ].join("\n")
        );
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          "outgoingLight = mix(diffuseColor.rgb, outgoingLight, paperLighting);\n#include <opaque_fragment>"
        );
      };
      material.customProgramCacheKey = function () {
        return "kh-paper";
      };
    });

    var depthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      alphaTest: 0.04,
      side: THREE.DoubleSide
    });
    this.depthMaterial = depthMaterial;
    this.frontMaterial = frontMaterial;
    this.backMaterial = backMaterial;

    var sheet = new THREE.Group();
    var front = new THREE.Mesh(geometry, frontMaterial);
    var back = new THREE.Mesh(geometry, backMaterial);
    var useShadow = opts.shadow !== false;
    front.castShadow = useShadow;
    front.receiveShadow = useShadow;
    back.receiveShadow = useShadow;
    front.customDepthMaterial = depthMaterial;
    sheet.add(front, back);
    this.sheet = sheet;
    this.front = front;
    this.back = back;

    var scene = new THREE.Scene();
    scene.add(sheet);
    this.scene = scene;

    var camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10000);
    this.camera = camera;

    scene.add(
      new THREE.HemisphereLight(
        0xffffff,
        0xa4a0b0,
        Math.max(0, finite(opts.ambientIntensity, 1.35))
      )
    );

    var light = new THREE.DirectionalLight(0xfffaf0, Math.max(0, finite(opts.lightIntensity, 1.8)));
    light.castShadow = useShadow;
    light.shadow.mapSize.set(512, 512);
    light.shadow.bias = -0.0002;
    light.shadow.normalBias = 0.6;
    light.shadow.radius = 3;
    scene.add(light, light.target);
    this.light = light;

    var floorMaterial = new THREE.ShadowMaterial({
      opacity: clamp(finite(opts.shadowOpacity, 0.08), 0, 1),
      depthWrite: false
    });
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), floorMaterial);
    floor.receiveShadow = true;
    floor.visible = useShadow;
    scene.add(floor);
    this.floor = floor;
    this.floorMaterial = floorMaterial;

    renderer.setClearColor(0x000000, 0);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = useShadow;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.amount = spring();
    this.memory = spring();
    this.posX = spring();
    this.posY = spring();
    this.tiltX = spring();
    this.tiltY = spring();
    this.springs = [this.amount, this.memory, this.posX, this.posY, this.tiltX, this.tiltY];

    this.media = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.reduceMotion = this.media.matches;
    this.baseRotation = THREE.MathUtils.degToRad(finite(opts.rotation, 0));

    this._deform = this._deform.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerCancel = this._onPointerCancel.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onCancel = this._onCancel.bind(this);
    this._onVisibility = this._onVisibility.bind(this);
    this._onMotionChange = this._onMotionChange.bind(this);
    this._onLost = this._onLost.bind(this);
    this._onRestored = this._onRestored.bind(this);

    hit.addEventListener("pointerdown", this._onPointerDown);
    hit.addEventListener("pointermove", this._onPointerMove);
    hit.addEventListener("pointerup", this._onPointerUp);
    hit.addEventListener("pointercancel", this._onPointerCancel);
    hit.addEventListener("lostpointercapture", this._onPointerUp);
    hit.addEventListener("keydown", this._onKeyDown);
    hit.addEventListener("keyup", this._onKeyUp);
    hit.addEventListener("blur", this._onBlur);
    window.addEventListener("blur", this._onCancel);
    document.addEventListener("visibilitychange", this._onVisibility);
    if (this.media.addEventListener) this.media.addEventListener("change", this._onMotionChange);
    canvas.addEventListener("webglcontextlost", this._onLost);
    canvas.addEventListener("webglcontextrestored", this._onRestored);

    this.resizeObserver = new ResizeObserver(function () {
      self._resize();
    });
    this.resizeObserver.observe(host);

    this.intersection = new IntersectionObserver(function (entries) {
      self.inView = entries[0].isIntersecting;
      self.lastTime = 0;
      if (!self.inView) self._finish(true);
      else self._wake();
    });
    this.intersection.observe(host);

    this._deform();
    this._resize();

    if (opts.texture) {
      this._applyTexture(opts.texture);
    } else if (opts.src) {
      var loader = new THREE.TextureLoader();
      loader.setCrossOrigin("anonymous");
      loader.load(
        opts.src,
        function (texture) {
          if (self.disposed) {
            texture.dispose();
            return;
          }
          self.textures.push(texture);
          self._applyTexture(texture);
        },
        undefined,
        function () {
          self._fail(new Error("بارگذاری تصویر کاغذ ناموفق بود."));
        }
      );
    } else {
      this._fail(new Error("PaperCrumple به تصویر یا canvas نیاز دارد."));
    }
  };

  PaperCrumple.prototype._applyTexture = function (source) {
    var self = this;
    var opts = this.options;
    var texture;

    if (source && source.isTexture) {
      texture = source;
    } else {
      texture = new THREE.CanvasTexture(source);
      this.textures.push(texture);
    }

    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    var image = texture.image;
    if (image && image.width) {
      var imageAspect = image.width / image.height;
      var targetAspect = Math.max(1, finite(opts.width, 320)) / Math.max(1, finite(opts.height, 400));
      var rx = 1;
      var ry = 1;
      if (opts.imageFit === "contain") {
        if (imageAspect > targetAspect) ry = imageAspect / targetAspect;
        else rx = targetAspect / imageAspect;
      } else if (imageAspect > targetAspect) {
        rx = targetAspect / imageAspect;
      } else {
        ry = imageAspect / targetAspect;
      }
      texture.repeat.set(rx, ry);
      texture.offset.set((1 - rx) / 2, (1 - ry) / 2);
    }

    this.frontMaterial.map = texture;
    this.backMaterial.map = texture;
    this.depthMaterial.map = texture;
    this.frontMaterial.needsUpdate = true;
    this.backMaterial.needsUpdate = true;
    this.depthMaterial.needsUpdate = true;

    this.ready = true;
    this._setStatus("ready");
    this.hit.disabled = this.options.disabled === true;
    this.canvas.style.visibility = "visible";
    this.hit.style.visibility = "visible";
    this.sr.textContent = "";
    this._wake();
    if (typeof this.options.onReady === "function") this.options.onReady(this);
  };

  PaperCrumple.prototype._setStatus = function (status) {
    this.status = status;
    this.host.setAttribute("data-status", status);
    if (status === "error") {
      this.canvas.style.visibility = "hidden";
      this.hit.style.visibility = "hidden";
      this.hit.disabled = true;
      if (this.sr) this.sr.textContent = "نسخهٔ تعاملی کاغذ در دسترس نیست؛ همان کارت معمولی نمایش داده می‌شود.";
    }
  };

  PaperCrumple.prototype._fail = function (error) {
    this._setStatus("error");
    if (typeof this.options.onError === "function") this.options.onError(error);
  };

  PaperCrumple.prototype._publish = function (next) {
    if (next === this.state) return;
    this.state = next;
    this.host.setAttribute("data-paper-state", next);
    if (typeof this.options.onStateChange === "function") this.options.onStateChange(next);
  };

  PaperCrumple.prototype._deform = function () {
    var amount = this.amount.value;
    var memory = this.memory.value;
    if (amount === this.previousAmount && memory === this.previousMemory) return;
    this.previousAmount = amount;
    this.previousMemory = memory;

    var path = this.paperPath;
    var geometry = this.geometry;
    var positionsAttr = geometry.attributes.position;
    var normalsAttr = geometry.attributes.normal;
    var renderPositions = positionsAttr.array;
    var renderNormals = normalsAttr.array;
    var indices = this.indices;
    var original = this._original;
    var positions = this._positions;
    var faceNormals = this._faceNormals;
    var incidentFaces = this._incidentFaces;
    var sharpness = this._sharpness;

    var fold = clamp(amount, 0, 1);
    var frame = fold * (path.samples.length - 1);
    var lower = Math.floor(frame);
    var upper = Math.min(lower + 1, path.samples.length - 1);
    var mix = frame - lower;
    var from = path.samples[lower];
    var to = path.samples[upper];
    var i;

    for (i = 0; i < positions.length; i += 1) {
      positions[i] = from[i] + (to[i] - from[i]) * mix;
      positions[i] += (path.creased[i] - original[i]) * memory * (1 - fold);
    }

    for (var face = 0; face < indices.length; face += 3) {
      var a = indices[face] * 3;
      var b = indices[face + 1] * 3;
      var c = indices[face + 2] * 3;
      var bx = positions[b] - positions[a];
      var by = positions[b + 1] - positions[a + 1];
      var bz = positions[b + 2] - positions[a + 2];
      var cx = positions[c] - positions[a];
      var cy = positions[c + 1] - positions[a + 1];
      var cz = positions[c + 2] - positions[a + 2];
      var nx = by * cz - bz * cy;
      var ny = bz * cx - bx * cz;
      var nz = bx * cy - by * cx;
      var length = Math.hypot(nx, ny, nz) || 1;
      faceNormals[face] = nx / length;
      faceNormals[face + 1] = ny / length;
      faceNormals[face + 2] = nz / length;
    }

    for (i = 0; i < indices.length; i += 1) {
      var source = indices[i] * 3;
      var faceIndex = Math.floor(i / 3) * 3;
      var fnx = 0;
      var fny = 0;
      var fnz = 0;
      var neighbors = incidentFaces[indices[i]];

      for (var n = 0; n < neighbors.length; n += 1) {
        var neighbor = neighbors[n];
        var dot =
          faceNormals[faceIndex] * faceNormals[neighbor] +
          faceNormals[faceIndex + 1] * faceNormals[neighbor + 1] +
          faceNormals[faceIndex + 2] * faceNormals[neighbor + 2];
        var weight = THREE.MathUtils.smoothstep(dot, 0.88 - (1 - sharpness) * 0.18, 0.98);
        fnx += faceNormals[neighbor] * weight;
        fny += faceNormals[neighbor + 1] * weight;
        fnz += faceNormals[neighbor + 2] * weight;
      }

      var flen = Math.hypot(fnx, fny, fnz) || 1;
      renderPositions[i * 3] = positions[source];
      renderPositions[i * 3 + 1] = positions[source + 1];
      renderPositions[i * 3 + 2] = positions[source + 2];
      renderNormals[i * 3] = fnx / flen;
      renderNormals[i * 3 + 1] = fny / flen;
      renderNormals[i * 3 + 2] = fnz / flen;
    }

    positionsAttr.needsUpdate = true;
    normalsAttr.needsUpdate = true;
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    this.lighting.value = THREE.MathUtils.smoothstep(fold + memory, 0, 0.4);
  };

  PaperCrumple.prototype._placeHitTarget = function () {
    var bounds = this.geometry.boundingBox;
    if (!bounds) return;
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;

    for (var i = 0; i < 8; i += 1) {
      this.corner.set(
        i & 1 ? bounds.max.x : bounds.min.x,
        i & 2 ? bounds.max.y : bounds.min.y,
        i & 4 ? bounds.max.z : bounds.min.z
      );
      this.corner.applyMatrix4(this.sheet.matrixWorld).project(this.camera);
      var x = ((this.corner.x + 1) * this.viewportWidth) / 2;
      var y = ((1 - this.corner.y) * this.viewportHeight) / 2;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }

    this.hit.style.transform = "translate3d(" + minX + "px, " + minY + "px, 0)";
    this.hit.style.width = Math.max(24, maxX - minX) + "px";
    this.hit.style.height = Math.max(24, maxY - minY) + "px";
  };

  PaperCrumple.prototype._setPointer = function (x, y) {
    this.pointer.set((x / this.viewportWidth) * 2 - 1, 1 - (y / this.viewportHeight) * 2);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  };

  PaperCrumple.prototype._render = function (time) {
    this.frame = 0;
    if (this.disposed || !this.ready || this.contextLost || !this.inView || document.hidden) return;

    var dt = this.lastTime ? Math.min(0.04, (time - this.lastTime) / 1000) : 1 / 60;
    this.lastTime = time;

    var opts = this.options;
    var moving = false;
    var duration = this.held ? finite(opts.crumpleDuration, 0.55) : finite(opts.releaseDuration, 0.4);
    var instant = this.reduceMotion || this.keyboard;

    for (var s = 0; s < this.springs.length; s += 1) {
      var item = this.springs[s];
      var settled = advance(item, dt, item === this.amount || item === this.memory ? duration : 0.42, instant);
      moving = settled || moving;
    }

    this.peak = Math.max(this.peak, this.amount.value);
    this._deform();

    this.sheet.rotation.set(this.tiltX.value, this.tiltY.value, this.baseRotation);

    if (this.held && !this.keyboard && opts.draggable !== false) {
      var attribute = this.geometry.attributes.position;
      this.anchor.set(0, 0, 0);
      for (var i = 0; i < 3; i += 1) {
        this.va.fromBufferAttribute(attribute, this.gripIndices[i]);
        this.anchor.addScaledVector(this.va, this.weights.getComponent(i));
      }
      this.anchor.multiplyScalar(this.scale).applyEuler(this.sheet.rotation);
      this.plane.constant = -this.anchor.z;
      this._setPointer(this.pointerX, this.pointerY);
      if (this.raycaster.ray.intersectPlane(this.plane, this.world)) {
        this.posX.value = this.posX.target = this.world.x - this.anchor.x;
        this.posY.value = this.posY.target = this.world.y - this.anchor.y;
        this.posX.velocity = this.posY.velocity = 0;
      }
    }

    this.sheet.position.set(this.posX.value, this.posY.value, 0);
    this.sheet.updateMatrixWorld(true);

    var bounds = this.geometry.boundingBox;
    if (bounds) {
      var backZ = Infinity;
      for (var c = 0; c < 8; c += 1) {
        this.corner.set(
          c & 1 ? bounds.max.x : bounds.min.x,
          c & 2 ? bounds.max.y : bounds.min.y,
          c & 4 ? bounds.max.z : bounds.min.z
        );
        this.corner.applyMatrix4(this.sheet.matrixWorld);
        backZ = Math.min(backZ, this.corner.z);
      }
      this.floor.position.z = backZ - this.scale * Math.min(1, this.aspect) * 0.08;
    }

    this.renderer.render(this.scene, this.camera);
    this._placeHitTarget();

    if (moving) this._wake();
  };

  PaperCrumple.prototype._wake = function () {
    if (!this.frame && !this.disposed && this.ready && this.inView && !document.hidden && !this.contextLost) {
      this.frame = global.requestAnimationFrame(this._render);
    }
  };

  PaperCrumple.prototype._resize = function () {
    var host = this.host;
    var opts = this.options;
    if (!host) return;

    var rect = host.getBoundingClientRect();
    this.viewportWidth = Math.max(1, rect.width);
    this.viewportHeight = Math.max(1, rect.height);

    var inset = finite(opts.inset, 48);
    this.scale =
      Math.max(1, finite(opts.width, 320)) *
      Math.min(
        1,
        Math.max(1, this.viewportWidth - inset) / Math.max(1, finite(opts.width, 320)),
        Math.max(1, this.viewportHeight - inset) / Math.max(1, finite(opts.height, 400))
      );

    this.sheet.scale.setScalar(this.scale);
    this.camera.aspect = this.viewportWidth / this.viewportHeight;
    this.camera.position.z = this.viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.viewportWidth, this.viewportHeight, false);

    var reach = Math.max(this.viewportWidth, this.viewportHeight);
    var angle = THREE.MathUtils.degToRad(finite(opts.lightAngle, -35));
    this.light.position.set(Math.sin(angle) * reach, Math.cos(angle) * reach, reach * 4);
    this.light.shadow.camera.left = this.light.shadow.camera.bottom = -reach;
    this.light.shadow.camera.right = this.light.shadow.camera.top = reach;
    this.light.shadow.camera.near = 1;
    this.light.shadow.camera.far = reach * 6;
    this.light.shadow.camera.updateProjectionMatrix();

    this.floor.position.z = -this.scale * Math.min(1, this.aspect) * 0.12;
    this.floor.scale.set(this.viewportWidth * 4, this.viewportHeight * 4, 1);

    if (!this.held) {
      var limitX = Math.max(0, (this.viewportWidth - this.scale) / 2 - 16);
      var limitY = Math.max(0, (this.viewportHeight - this.scale * this.aspect) / 2 - 16);
      this.posX.value = this.posX.target = clamp(this.posX.value, -limitX, limitX);
      this.posY.value = this.posY.target = clamp(this.posY.value, -limitY, limitY);
    }

    this._wake();
    if (this.ready) this.renderer.render(this.scene, this.camera);
  };

  PaperCrumple.prototype._finish = function (instant) {
    if (!this.held) return;
    var opts = this.options;
    this.held = false;
    this.hit.setAttribute("aria-pressed", "false");
    this.hit.dataset.held = "false";

    var captured = this.pointerId;
    this.pointerId = null;
    if (captured !== null && this.hit.hasPointerCapture(captured)) this.hit.releasePointerCapture(captured);

    if (opts.releaseBehavior === "stay") {
      this.amount.target = this.amount.value;
      this.amount.velocity = 0;
    } else {
      this.amount.target = 0;
      this.memory.target =
        opts.releaseBehavior === "creased"
          ? Math.max(this.memory.value, this.peak * clamp(finite(opts.creaseStrength, 0.18), 0, 1))
          : 0;
    }

    this.tiltX.target = this.tiltY.target = 0;

    if (opts.returnToOrigin !== false && opts.releaseBehavior !== "stay") {
      this.posX.target = this.posY.target = 0;
    } else {
      var bounds = this.geometry.boundingBox;
      var spanX = opts.releaseBehavior === "stay" && bounds ? bounds.max.x - bounds.min.x : 1;
      var spanY = opts.releaseBehavior === "stay" && bounds ? bounds.max.y - bounds.min.y : this.aspect;
      var halfWidth =
        ((Math.abs(Math.cos(this.baseRotation)) * spanX + Math.abs(Math.sin(this.baseRotation)) * spanY) * this.scale) / 2;
      var halfHeight =
        ((Math.abs(Math.sin(this.baseRotation)) * spanX + Math.abs(Math.cos(this.baseRotation)) * spanY) * this.scale) / 2;
      var limitX = Math.min(
        Math.max(0, finite(opts.dragRadius, 180)),
        Math.max(0, this.viewportWidth / 2 - halfWidth - 16)
      );
      var limitY = Math.min(
        Math.max(0, finite(opts.dragRadius, 180)),
        Math.max(0, this.viewportHeight / 2 - halfHeight - 16)
      );
      var coast = !this.reduceMotion && !this.keyboard && performance.now() - this.lastMove < 90 ? 0.06 : 0;
      this.posX.target = clamp(this.posX.value + this.speedX * coast, -limitX, limitX);
      this.posY.target = clamp(this.posY.value - this.speedY * coast, -limitY, limitY);
    }

    if (instant || this.keyboard || this.reduceMotion) {
      for (var i = 0; i < this.springs.length; i += 1) advance(this.springs[i], 0, 0, true);
    }
    this.keyboard = false;

    this._publish(
      opts.releaseBehavior === "stay" && this.amount.target > 0.001
        ? "crumpled"
        : this.memory.target > 0.001
          ? "creased"
          : "flat"
    );
    this._wake();
  };

  PaperCrumple.prototype.reset = function () {
    this._finish(true);
    for (var i = 0; i < this.springs.length; i += 1) {
      var s = this.springs[i];
      s.target = s.value = s.velocity = 0;
    }
    this.peak = 0;
    this._publish("flat");
    this._wake();
  };

  PaperCrumple.prototype._start = function () {
    this.held = true;
    this.peak = this.amount.value;
    this.amount.target = clamp(finite(this.options.crumpleAmount, 0.85), 0, 1);
    this.hit.setAttribute("aria-pressed", "true");
    this.hit.dataset.held = "true";
    this._publish("holding");
    this._wake();
  };

  PaperCrumple.prototype._onPointerDown = function (event) {
    var opts = this.options;
    if (!this.ready || opts.disabled || this.held || event.button !== 0 || !event.isPrimary) return;

    /* روی لمس، اول باید مطمئن شویم کاربر می‌خواهد کاغذ را بگیرد، نه صفحه را
       بکشد؛ پس تا تمام‌شدن «نگه‌داشتن» هیچ کاری نمی‌کنیم. */
    if (event.pointerType === "touch" && finite(opts.touchHoldDelay, 0) > 0) {
      var self = this;
      this._clearHold();
      this._pending = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this._holdTimer = window.setTimeout(function () {
        self._holdTimer = 0;
        var pending = self._pending;
        self._pending = null;
        if (pending && !self.held) self._begin(pending.x, pending.y, pending.id);
      }, Math.max(90, finite(opts.touchHoldDelay, 220)));
      return;
    }

    this._begin(event.clientX, event.clientY, event.pointerId);
  };

  PaperCrumple.prototype._clearHold = function () {
    if (this._holdTimer) {
      window.clearTimeout(this._holdTimer);
      this._holdTimer = 0;
    }
    this._pending = null;
  };

  PaperCrumple.prototype._begin = function (clientX, clientY, pointerId) {
    var rect = this.host.getBoundingClientRect();
    this.pointerX = this.lastX = clientX - rect.left;
    this.pointerY = this.lastY = clientY - rect.top;
    this._setPointer(this.pointerX, this.pointerY);
    this.sheet.updateMatrixWorld(true);

    var intersection = this.raycaster.intersectObjects([this.front, this.back], false)[0];
    if (!intersection || !intersection.face) return;

    this.hit.dataset.pointer = "true";
    this.hit.focus({ preventScroll: true });

    var face = intersection.face;
    this.gripIndices = [face.a, face.b, face.c];
    var attribute = this.geometry.attributes.position;
    this.va.fromBufferAttribute(attribute, face.a);
    this.vb.fromBufferAttribute(attribute, face.b);
    this.vc.fromBufferAttribute(attribute, face.c);
    THREE.Triangle.getBarycoord(
      this.sheet.worldToLocal(intersection.point.clone()),
      this.va,
      this.vb,
      this.vc,
      this.weights
    );

    this.keyboard = false;
    this.pointerId = pointerId;
    this.speedX = 0;
    this.speedY = 0;
    this.lastMove = performance.now();
    this.hit.setPointerCapture(pointerId);
    this._start();
  };

  PaperCrumple.prototype._onPointerMove = function (event) {
    if (this._pending && event.pointerId === this._pending.id) {
      var dx = event.clientX - this._pending.x;
      var dy = event.clientY - this._pending.y;
      var slop = Math.max(4, finite(this.options.touchSlop, 12));
      if (dx * dx + dy * dy > slop * slop) this._clearHold();
      return;
    }

    if (!this.held || event.pointerId !== this.pointerId || this.options.draggable === false) return;

    var rect = this.host.getBoundingClientRect();
    var now = performance.now();
    var x = event.clientX - rect.left;
    var y = event.clientY - rect.top;
    var dt = Math.max(0.008, (now - this.lastMove) / 1000);

    this.speedX = (x - this.lastX) / dt;
    this.speedY = (y - this.lastY) / dt;
    this.lastX = x;
    this.lastY = y;
    this.lastMove = now;

    this.pointerX = clamp(x, 12, this.viewportWidth - 12);
    this.pointerY = clamp(y, 12, this.viewportHeight - 12);

    var maxTilt = this.reduceMotion
      ? 0
      : THREE.MathUtils.degToRad(clamp(finite(this.options.dragRotation, 10), 0, 60));
    this.tiltX.target = clamp(this.speedY / 1800, -1, 1) * maxTilt;
    this.tiltY.target = clamp(this.speedX / 1800, -1, 1) * maxTilt;
    this._wake();
  };

  PaperCrumple.prototype._onPointerUp = function (event) {
    if (this._pending && event.pointerId === this._pending.id) {
      this._clearHold();
      return;
    }
    if (event.pointerId === this.pointerId) this._finish();
  };

  PaperCrumple.prototype._onPointerCancel = function (event) {
    if (this._pending && event.pointerId === this._pending.id) {
      this._clearHold();
      return;
    }
    if (event.pointerId === this.pointerId) this._finish(true);
  };

  PaperCrumple.prototype._onCancel = function () {
    this._finish(true);
  };

  PaperCrumple.prototype._onBlur = function () {
    this.hit.dataset.pointer = "false";
    this._finish(true);
  };

  PaperCrumple.prototype._onKeyDown = function (event) {
    if (this.options.disabled || !this.ready) return;
    this.hit.dataset.pointer = "false";

    if (event.key === "Escape") {
      event.preventDefault();
      this.reset();
      return;
    }

    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (event.repeat || this.held) return;
      this.keyboard = true;
      this._start();
      advance(this.amount, 0, 0, true);
      this.peak = Math.max(this.peak, this.amount.value);
    } else if (
      this.held &&
      this.keyboard &&
      this.options.draggable !== false &&
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].indexOf(event.key) !== -1
    ) {
      event.preventDefault();
      var step = event.shiftKey ? 30 : 12;
      var limit = Math.max(0, finite(this.options.dragRadius, 180));
      this.posX.target = clamp(
        this.posX.target + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0),
        -Math.min(limit, this.viewportWidth / 3),
        Math.min(limit, this.viewportWidth / 3)
      );
      this.posY.target = clamp(
        this.posY.target + (event.key === "ArrowUp" ? step : event.key === "ArrowDown" ? -step : 0),
        -Math.min(limit, this.viewportHeight / 3),
        Math.min(limit, this.viewportHeight / 3)
      );
      this._wake();
    }
  };

  PaperCrumple.prototype._onKeyUp = function (event) {
    if (this.keyboard && (event.key === " " || event.key === "Enter")) {
      event.preventDefault();
      this._finish(true);
    }
  };

  PaperCrumple.prototype._onVisibility = function () {
    this.lastTime = 0;
    if (document.hidden) this._finish(true);
    else this._wake();
  };

  PaperCrumple.prototype._onMotionChange = function () {
    this.reduceMotion = this.media.matches;
    if (this.reduceMotion) this.tiltX.target = this.tiltY.target = 0;
    this._wake();
  };

  PaperCrumple.prototype._onLost = function (event) {
    event.preventDefault();
    this.contextLost = true;
    this._finish(true);
    this.hit.disabled = true;
    this._fail(new Error("WebGL context lost"));
  };

  PaperCrumple.prototype._onRestored = function () {
    this.contextLost = false;
    if (this.ready) {
      this._setStatus("ready");
      this.hit.disabled = this.options.disabled === true;
      this._wake();
    }
  };

  PaperCrumple.prototype.setTexture = function (canvas) {
    if (!this.ready || !this.frontMaterial) return;
    var texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    var image = texture.image;
    var opts = this.options;
    if (image && image.width) {
      var imageAspect = image.width / image.height;
      var targetAspect = Math.max(1, finite(opts.width, 320)) / Math.max(1, finite(opts.height, 400));
      var rx = 1;
      var ry = 1;
      if (opts.imageFit === "contain") {
        if (imageAspect > targetAspect) ry = imageAspect / targetAspect;
        else rx = targetAspect / imageAspect;
      } else if (imageAspect > targetAspect) {
        rx = targetAspect / imageAspect;
      } else {
        ry = imageAspect / targetAspect;
      }
      texture.repeat.set(rx, ry);
      texture.offset.set((1 - rx) / 2, (1 - ry) / 2);
    }
    var previous = this.frontMaterial.map;
    this.frontMaterial.map = texture;
    this.backMaterial.map = texture;
    this.depthMaterial.map = texture;
    this.frontMaterial.needsUpdate = true;
    this.backMaterial.needsUpdate = true;
    this.depthMaterial.needsUpdate = true;
    if (previous) previous.dispose();
    this._wake();
    this.renderer.render(this.scene, this.camera);
  };

  PaperCrumple.prototype.destroy = function () {
    if (this.disposed) return;
    this.disposed = true;
    this._clearHold();
    cancelAnimationFrame(this.frame);

    if (this.pointerId !== null && this.hit.hasPointerCapture(this.pointerId)) {
      this.hit.releasePointerCapture(this.pointerId);
    }

    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.intersection) this.intersection.disconnect();

    this.hit.removeEventListener("pointerdown", this._onPointerDown);
    this.hit.removeEventListener("pointermove", this._onPointerMove);
    this.hit.removeEventListener("pointerup", this._onPointerUp);
    this.hit.removeEventListener("pointercancel", this._onPointerCancel);
    this.hit.removeEventListener("lostpointercapture", this._onPointerUp);
    this.hit.removeEventListener("keydown", this._onKeyDown);
    this.hit.removeEventListener("keyup", this._onKeyUp);
    this.hit.removeEventListener("blur", this._onBlur);
    window.removeEventListener("blur", this._onCancel);
    document.removeEventListener("visibilitychange", this._onVisibility);
    if (this.media && this.media.removeEventListener) this.media.removeEventListener("change", this._onMotionChange);
    this.canvas.removeEventListener("webglcontextlost", this._onLost);
    this.canvas.removeEventListener("webglcontextrestored", this._onRestored);

    this.geometry.dispose();
    this.floor.geometry.dispose();
    this.frontMaterial.dispose();
    this.backMaterial.dispose();
    this.depthMaterial.dispose();
    this.floorMaterial.dispose();
    this.grain.dispose();
    this.textures.forEach(function (texture) {
      texture.dispose();
    });
    if (this.light.shadow && this.light.shadow.dispose) this.light.shadow.dispose();
    this.renderer.dispose();

    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
    if (this.hit.parentNode) this.hit.parentNode.removeChild(this.hit);
    if (this.sr && this.sr.parentNode) this.sr.parentNode.removeChild(this.sr);
  };

  global.PaperCrumple = PaperCrumple;
})(window);
