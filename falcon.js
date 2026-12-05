/* Falcon Flappy: drawing, sound and controls. The rules live in falcon-core.js. */
(function () {
  'use strict';

  var CONFIG = {
    FALCON_IMAGE: 'falcon-sprite.png',     // the player: transparent picture facing right, with a 10 px margin
    FALCON_HEIGHT: 60,                     // drawn height in world units (the hit area in falcon-core.js matches this)
    SHARE_URL: 'splendidvision.com/falcon'
  };

  var Core = window.FalconCore;
  var stage = document.getElementById('stage');
  var canvas = document.getElementById('game');
  if (!Core || !stage || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var R = Core.RULES;
  var DT = 1 / 120;                        // fixed time step: the game plays the same on 60 Hz and 120 Hz screens
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function load(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function save(key, v) { try { window.localStorage.setItem(key, v); } catch (e) { /* private mode: lasts this visit only */ } }
  function track(name, params) {
    try { if (window.svAnalytics && window.svAnalytics.track) window.svAnalytics.track(name, params); } catch (e) { /* never break the game */ }
  }

  /* ---------- State ---------- */
  var mode = 'menu';                       // 'menu' | 'armed' (waiting for a tap) | 'playing' | 'paused' | 'dead' | 'results'
  var view = { w: 390, h: 640, scale: 1, offY: 0, dpr: 1, cssW: 390, cssH: 640 };
  var game = null;
  var best = Math.max(0, parseInt(load('sv_falcon_best'), 10) || 0);
  var soundOn = load('sv_falcon_sound') !== 'off';
  var anim = { t: 0, flapT: 9, tuck: 0, angle: 0, scroll: 0, shake: 0, deadT: 0, resume: false };
  var particles = [], floats = [];

  var BIRD_HEIGHT = CONFIG.FALCON_HEIGHT;
  var sprite = null;
  var picture = new Image();
  picture.onload = function () { sprite = picture; };
  picture.src = CONFIG.FALCON_IMAGE;

  /* ---------- Sound (made in the browser, no files) ---------- */
  var ac = null;
  function audio() {
    if (!soundOn) return null;
    try {
      if (!ac) { var A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A(); }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    } catch (e) { return null; }
  }
  function tone(from, to, dur, type, vol, delay) {
    var a = audio(); if (!a) return;
    var t0 = a.currentTime + (delay || 0);
    var o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t0);
    o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(a.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function whoosh(dur, vol, freq) {
    var a = audio(); if (!a) return;
    var n = Math.floor(a.sampleRate * dur);
    var buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / n);
    var s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.9; g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(a.destination); s.start();
  }
  var sfx = {
    flap: function () { whoosh(0.13, 0.22, 620); },
    gate: function () { tone(520, 540, 0.06, 'sine', 0.05); },
    ticker: function (mult, gold) {
      var base = 660 * (1 + (mult - 1) * 0.18);
      tone(base, base * 1.02, 0.09, 'triangle', 0.14);
      tone(base * 1.5, base * 1.52, 0.14, 'triangle', 0.12, 0.07);
      if (gold) tone(base * 2, base * 2.02, 0.22, 'triangle', 0.1, 0.15);
    },
    crash: function () { tone(190, 48, 0.34, 'sawtooth', 0.16); whoosh(0.3, 0.45, 240); }
  };

  /* ---------- Scenery ---------- */
  function ridge(rnd, rough) {
    var pts = [0.5, 0.5], d = 0.9, i, j, next;
    for (i = 0; i < 7; i++) {
      next = [];
      for (j = 0; j < pts.length - 1; j++) { next.push(pts[j]); next.push((pts[j] + pts[j + 1]) / 2 + (rnd() - 0.5) * d); }
      next.push(pts[pts.length - 1]); pts = next; d *= rough;
    }
    var mn = Math.min.apply(null, pts), mx = Math.max.apply(null, pts);
    return pts.map(function (v) { return (v - mn) / ((mx - mn) || 1); });
  }
  var art = Core.makeRandom(20261205);
  var farRidge = ridge(art, 0.52), nearRidge = ridge(art, 0.5);
  var stars = [], i;
  for (i = 0; i < 150; i++) stars.push({ x: art(), y: Math.pow(art(), 1.25) * 0.86, r: 0.3 + art() * 1.0, a: 0.3 + art() * 0.7, p: art() * 6.28, s: 0.6 + art() * 1.6 });
  var backChart = [], level = 0.5;
  for (i = 0; i < 90; i++) {
    var open = level;
    level = clamp(level + (art() - 0.5) * 0.17 + (0.5 - level) * 0.05, 0.08, 0.92);
    if (i > 74) level = lerp(level, 0.5, (i - 74) / 15);          // meet the start again, so the strip repeats cleanly
    backChart.push({ o: open, c: level, hi: Math.max(open, level) + art() * 0.07, lo: Math.min(open, level) - art() * 0.07 });
  }

  var sky = document.createElement('canvas');
  function paintSky() {
    sky.width = canvas.width; sky.height = canvas.height;
    var s = sky.getContext('2d'), W = sky.width, H = sky.height;
    var g = s.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#03050a'); g.addColorStop(0.6, '#0a1022'); g.addColorStop(1, '#1b1720');
    s.fillStyle = g; s.fillRect(0, 0, W, H);
    s.save();
    s.translate(W * 0.72, H * 0.26); s.rotate(-0.55); s.scale(1, 0.18);
    var m = s.createRadialGradient(0, 0, 0, 0, 0, Math.max(W, H) * 0.6);
    m.addColorStop(0, 'rgba(200,210,255,0.22)'); m.addColorStop(0.5, 'rgba(150,165,230,0.08)'); m.addColorStop(1, 'rgba(150,165,230,0)');
    s.fillStyle = m; s.beginPath(); s.arc(0, 0, Math.max(W, H) * 0.6, 0, 6.2832); s.fill();
    s.restore();
    var gl = s.createRadialGradient(W * 0.5, H * 0.9, 0, W * 0.5, H * 0.9, Math.max(W * 0.7, H * 0.4));
    gl.addColorStop(0, 'rgba(229,183,111,0.24)'); gl.addColorStop(1, 'rgba(229,183,111,0)');
    s.fillStyle = gl; s.fillRect(0, 0, W, H);
  }

  /* ---------- Screen size ---------- */
  function size() {
    var box = canvas.getBoundingClientRect();
    var cssW = Math.max(200, box.width), cssH = Math.max(240, box.height);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var scale = Math.min(cssH / R.HEIGHT, cssW / 360);
    view = { cssW: cssW, cssH: cssH, dpr: dpr, scale: scale, w: cssW / scale, h: cssH / scale, offY: Math.max(0, (cssH / scale - R.HEIGHT) / 2) };
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    paintSky();
    if (game) Core.resize(game, view.w);
  }

  /* ---------- Drawing helpers ---------- */
  function roundRect(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  var DISPLAY = "'Playfair Display', Georgia, serif";
  var BODY = "'Source Sans 3', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

  function drawScenery() {
    var t = anim.t, k;
    for (k = 0; k < stars.length; k++) {
      var s = stars[k];
      ctx.globalAlpha = s.a * (reduce ? 1 : 0.76 + 0.24 * Math.sin(t * s.s + s.p));
      ctx.fillStyle = '#eef1ff';
      ctx.beginPath(); ctx.arc(s.x * view.w, s.y * view.h - view.offY, s.r, 0, 6.2832); ctx.fill();
    }

    /* faint chart far behind */
    var step = 17, total = backChart.length * step;
    var shift = (anim.scroll * 0.24) % total;
    ctx.globalAlpha = 0.13;
    for (k = 0; k < backChart.length * 2; k++) {
      var x = k * step - shift;
      if (x < -step || x > view.w + step) continue;
      var c = backChart[k % backChart.length];
      var yy = function (v) { return 470 - v * 250; };
      ctx.fillStyle = c.c >= c.o ? '#6fd8a4' : '#f0907f';
      ctx.fillRect(x - 0.75, yy(c.hi), 1.5, yy(c.lo) - yy(c.hi));
      ctx.fillRect(x - 5, yy(Math.max(c.o, c.c)), 10, Math.max(2, Math.abs(yy(c.o) - yy(c.c))));
    }
    ctx.globalAlpha = 1;

    drawRidge(farRidge, 0.07, 118, '#0c1326');
    drawRidge(nearRidge, 0.16, 70, '#080c18');
  }
  function drawRidge(pts, speed, amp, color) {
    var span = 900, shift = (anim.scroll * speed) % span;
    ctx.beginPath();
    ctx.moveTo(-4, R.FLOOR + 2);
    for (var tile = 0; tile * span - shift < view.w + 4; tile++) {
      for (var k = 0; k < pts.length; k++) ctx.lineTo(tile * span - shift + k / (pts.length - 1) * span, R.FLOOR - 6 - pts[k] * amp);
    }
    ctx.lineTo(view.w + span, R.FLOOR + 2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawGround() {
    var bottom = view.h - view.offY;
    ctx.fillStyle = '#060912';
    ctx.fillRect(0, R.FLOOR, view.w, bottom - R.FLOOR + 2);
    ctx.fillStyle = 'rgba(229,183,111,0.75)';
    ctx.fillRect(0, R.FLOOR, view.w, 1.5);
    ctx.fillStyle = 'rgba(154,165,189,0.35)';
    var shift = anim.scroll % 50;
    for (var x = -shift; x < view.w; x += 50) ctx.fillRect(x, R.FLOOR + 6, 1.5, 7);
  }

  var CANDLE = {
    up: { light: '#8ff0bf', mid: '#4cc98d', dark: '#1f7453', glow: 'rgba(111,216,164,0.16)' },
    down: { light: '#ffb1a1', mid: '#e8705e', dark: '#93362c', glow: 'rgba(240,144,127,0.16)' }
  };
  function drawGate(q) {
    if (q.x < -60 || q.x > view.w + 60) return;
    var col = q.up ? CANDLE.up : CANDLE.down;
    var rects = Core.gateRects(q);
    var edgeTop = -view.offY - 12;
    for (var k = 0; k < rects.length; k++) {
      var r = rects[k], body = k % 2 === 1;
      var x = r[0], y = Math.max(r[1], edgeTop), w = r[2] - r[0], h = r[3] - y;
      if (h <= 0) continue;
      if (!body) { ctx.fillStyle = col.mid; ctx.fillRect(x, y, w, h); continue; }
      ctx.fillStyle = col.glow; roundRect(x - 5, y - 5, w + 10, h + 10, 10); ctx.fill();
      var g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, col.mid); g.addColorStop(0.28, col.light); g.addColorStop(0.55, col.mid); g.addColorStop(1, col.dark);
      ctx.fillStyle = g; roundRect(x, y, w, h, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1; roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 6); ctx.stroke();
    }
  }

  var CHIP = {
    stock: { fill: '#121c36', line: '#9fb3e0', text: '#f2f5ff', glow: 'rgba(159,179,224,0.18)', spark: '#b9ccff' },
    index: { fill: '#0c2d33', line: '#68e0e6', text: '#e4feff', glow: 'rgba(104,224,230,0.24)', spark: '#8ff3f7' },
    gold: { fill: '#e9bd65', line: '#fff0c8', text: '#221502', glow: 'rgba(255,210,110,0.36)', spark: '#ffe19a' }
  };
  function drawTicker(t) {
    if (t.done && !t.missed) return;
    if (t.x < -40 || t.x > view.w + 40) return;
    var c = CHIP[t.tier], y = t.y + (reduce ? 0 : Math.sin(anim.t * 3.2 + t.phase) * 2.5);
    ctx.globalAlpha = t.missed ? 0.35 : 1;
    ctx.fillStyle = c.glow; roundRect(t.x - R.TICKER_HW - 5, y - R.TICKER_HH - 5, R.TICKER_HW * 2 + 10, R.TICKER_HH * 2 + 10, 19); ctx.fill();
    ctx.fillStyle = c.fill; roundRect(t.x - R.TICKER_HW, y - R.TICKER_HH, R.TICKER_HW * 2, R.TICKER_HH * 2, 14); ctx.fill();
    ctx.strokeStyle = c.line; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = c.text; ctx.font = '700 13.5px ' + BODY; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(t.sym, t.x, y + 0.8);
    ctx.globalAlpha = 1;
  }

  /* ---------- The peregrine ---------- */
  /* The head and shoulders are the Splendidvision falcon artwork. The wings and tail are drawn behind it, feather by
     feather, in the same navy and cream, so they can move. Each is painted once and then reused. */
  var PEN = 6;                                              // picture pixels per world unit
  var CREAM = '#f7e2bc';

  function leaf(c, f) {                                     // one feather from (x0,y0) to its tip (x1,y1)
    var dx = f[2] - f[0], dy = f[3] - f[1], len = Math.sqrt(dx * dx + dy * dy), nx = -dy / len, ny = dx / len, w = f[4] / 2;
    c.beginPath();
    c.moveTo(f[0] + nx * w * 0.7, f[1] + ny * w * 0.7);
    c.bezierCurveTo(f[0] + dx * 0.4 + nx * w * 1.25, f[1] + dy * 0.4 + ny * w * 1.25, f[0] + dx * 0.82 + nx * w, f[1] + dy * 0.82 + ny * w, f[2], f[3]);
    c.bezierCurveTo(f[0] + dx * 0.8 - nx * w * 0.8, f[1] + dy * 0.8 - ny * w * 0.8, f[0] + dx * 0.38 - nx * w * 1.15, f[1] + dy * 0.38 - ny * w * 1.15, f[0] - nx * w * 0.7, f[1] - ny * w * 0.7);
    c.closePath();
  }

  function paintFeathers(list, box, dim) {
    var el = document.createElement('canvas');
    el.width = Math.ceil((box[2] - box[0]) * PEN); el.height = Math.ceil((box[3] - box[1]) * PEN);
    var c = el.getContext('2d');
    c.scale(PEN, PEN); c.translate(-box[0], -box[1]);
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.strokeStyle = CREAM; c.lineWidth = 3;                   // cream rim round the whole shape, like the head
    list.forEach(function (f) { leaf(c, f); c.stroke(); });
    var grain = Core.makeRandom(77);
    list.forEach(function (f) {
      var dx = f[2] - f[0], dy = f[3] - f[1], len = Math.sqrt(dx * dx + dy * dy), nx = -dy / len, ny = dx / len, covert = f[5];
      var g = c.createLinearGradient(f[0], f[1], f[2], f[3]);
      g.addColorStop(0, covert ? '#243150' : '#44536f'); g.addColorStop(0.6, covert ? '#34425f' : '#26324e'); g.addColorStop(1, covert ? '#67738c' : '#121a2f');
      leaf(c, f); c.fillStyle = g; c.fill();
      c.save(); c.clip();
      c.lineWidth = 0.32;
      for (var h = 0; h < len * 1.5; h++) {                   // fine engraved strokes
        var u = 0.12 + grain() * 0.82, v = (grain() - 0.5) * f[4] * 0.85;
        var px = f[0] + dx * u + nx * v, py = f[1] + dy * u + ny * v;
        c.strokeStyle = grain() < 0.6 ? 'rgba(214,196,164,0.5)' : 'rgba(8,12,26,0.55)';
        c.beginPath(); c.moveTo(px, py); c.lineTo(px + dx / len * 2.2 + nx * v * 0.16, py + dy / len * 2.2 + ny * v * 0.16); c.stroke();
      }
      c.restore();
      leaf(c, f); c.strokeStyle = covert ? 'rgba(226,208,174,0.85)' : 'rgba(196,181,154,0.75)'; c.lineWidth = covert ? 0.65 : 0.55; c.stroke();
      c.strokeStyle = 'rgba(224,208,178,0.45)'; c.lineWidth = 0.45;
      c.beginPath(); c.moveTo(f[0] + dx * 0.15, f[1] + dy * 0.15); c.lineTo(f[0] + dx * 0.86, f[1] + dy * 0.86); c.stroke();
      if (dim) { leaf(c, f); c.fillStyle = 'rgba(6,10,22,0.42)'; c.fill(); }
    });
    return { img: el, x: box[0], y: box[1], w: el.width / PEN, h: el.height / PEN };
  }

  /* Raised wing, shoulder at (0,0), sweeping back to a long pointed tip. [from x, from y, tip x, tip y, width, is covert] */
  var WING = [
    [-6, -17, -45, -50, 7], [-6, -15, -44, -41, 7.6], [-5, -13, -42, -33, 8], [-4, -11, -39, -26, 8.4], [-3, -9, -36, -19, 8.6],
    [-1, -7, -31, -13, 8.8], [1, -5, -27, -7, 8.8], [3, -3, -23, -2, 8.8], [5, -1, -18, 3, 8.8],
    [-9, -19, -29, -32, 6, true], [-6, -15, -27, -23, 6.4, true], [-3, -11, -23, -15, 6.6, true], [0, -8, -19, -8, 6.8, true], [3, -5, -15, -2, 6.8, true],
    [4, -14, -15, -30, 7, true], [6, -9, -12, -21, 7.4, true], [8, -5, -8, -13, 7.6, true], [9, -1, -5, -6, 8, true],
    [9, -5, -6, -25, 7, true], [11, 1, 0, -17, 8, true]
  ];
  var TAIL = [[0, -4, -33, -6, 7], [0, 5, -32, 10, 7], [1, -2, -36, -1, 7.5], [1, 2, -36, 5, 7.5]];
  var art_ = null;
  function featherArt() {
    if (!art_) art_ = { near: paintFeathers(WING, [-50, -55, 18, 10], false), far: paintFeathers(WING, [-50, -55, 18, 10], true), tail: paintFeathers(TAIL, [-41, -13, 8, 17], false) };
    return art_;
  }
  function stamp(part) { ctx.drawImage(part.img, part.x, part.y, part.w, part.h); }

  /* wing: +1 raised ... -1 fully down. tuck: 1 when diving, wings swept back. */
  function drawWing(part, wing, tuck) {
    var lift = wing >= 0 ? 0.34 + wing * 0.72 : 0.34 + wing * 1.28;
    lift = lerp(lift, 0.32, tuck);
    if (Math.abs(lift) < 0.17) lift = lift < 0 ? -0.17 : 0.17;
    ctx.scale(1 + 0.2 * tuck, lift);
    stamp(part);
  }

  function drawFalcon(x, y, angle, wing, tuck) {
    var parts = featherArt();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(BIRD_HEIGHT / 52, BIRD_HEIGHT / 52);          // the parts below are laid out for a bird 52 tall
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';

    var halo = ctx.createRadialGradient(-6, 0, 6, -6, 0, 62);
    halo.addColorStop(0, 'rgba(229,183,111,0.28)'); halo.addColorStop(1, 'rgba(229,183,111,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(-6, 0, 62, 0, 6.2832); ctx.fill();

    ctx.save(); ctx.translate(-6, -2); ctx.rotate(lerp(0.24, 0.07, tuck)); ctx.scale(0.92, 0.92);
    drawWing(parts.far, wing * 0.94, tuck);
    ctx.restore();

    ctx.save(); ctx.translate(-9, 14); ctx.rotate(-0.2 - 0.05 * wing); stamp(parts.tail); ctx.restore();

    ctx.save(); ctx.translate(-12, 5);
    drawWing(parts.near, wing, tuck);
    ctx.restore();

    if (sprite) {
      var k = 52 / (sprite.height - 20);                    // the picture has a 10 px margin all round
      var w = sprite.width * k, h = sprite.height * k;
      ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
    } else {                                                 // only until the picture has loaded
      ctx.fillStyle = '#1f2b47'; ctx.beginPath(); ctx.arc(0, 0, 22, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#f09a12'; ctx.beginPath(); ctx.arc(8, -8, 5, 0, 6.2832); ctx.fill();
    }
    ctx.restore();
  }

  function wingNow() {
    if (mode === 'menu' || mode === 'armed') return Math.sin(anim.t * 8) * 0.75;
    if (mode === 'dead' || mode === 'results') return 0.55;
    var f = anim.flapT;
    if (f < 0.09) return lerp(0.85, -0.9, f / 0.09);
    if (f < 0.27) return lerp(-0.9, 0.7, (f - 0.09) / 0.18);
    return lerp(0.7, 0.05, Math.min(1, (f - 0.27) / 0.24));
  }

  /* ---------- Effects ---------- */
  function sparks(x, y, color, n) {
    if (reduce) n = Math.ceil(n / 3);
    for (var k = 0; k < n; k++) {
      var a = Math.random() * 6.283, v = 60 + Math.random() * 150;
      particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.35, max: 0.7, color: color, size: 1.5 + Math.random() * 2, feather: false, a: 0, spin: 0 });
    }
  }
  function feathers(x, y) {
    var n = reduce ? 5 : 16, colors = ['#829cc8', '#f4ead6', '#43577f'];
    for (var k = 0; k < n; k++) {
      var a = Math.random() * 6.283, v = 50 + Math.random() * 140;
      particles.push({ x: x, y: y, vx: Math.cos(a) * v - 40, vy: Math.sin(a) * v - 60, life: 1 + Math.random() * 0.5, max: 1.5, color: colors[k % 3], size: 5 + Math.random() * 4, feather: true, a: Math.random() * 6.283, spin: (Math.random() - 0.5) * 9 });
    }
  }
  function updateEffects(dt) {
    particles = particles.filter(function (p) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.spin * dt;
      if (p.feather) { p.vx *= 0.96; p.vy = p.vy * 0.95 + 110 * dt; } else { p.vx *= 0.92; p.vy *= 0.92; }
      return p.life > 0;
    });
    floats = floats.filter(function (f) { f.life -= dt; f.y -= 46 * dt; return f.life > 0; });
  }
  function drawEffects() {
    particles.forEach(function (p) {
      ctx.globalAlpha = clamp(p.life / p.max * 1.6, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.feather) ctx.ellipse(p.x, p.y, p.size, p.size * 0.34, p.a, 0, 6.2832); else ctx.arc(p.x, p.y, p.size, 0, 6.2832);
      ctx.fill();
    });
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '700 18px ' + BODY;
    floats.forEach(function (f) {
      ctx.globalAlpha = clamp(f.life * 2.2, 0, 1);
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(5,7,13,0.8)'; ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
    });
    ctx.globalAlpha = 1;
  }

  function shadowText(text, x, y, color) {
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(5,7,13,0.75)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }
  function drawHud() {
    if (mode === 'menu' || mode === 'results') return;
    var top = -view.offY;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '600 44px ' + DISPLAY;
    shadowText(String(game.score), 14, top + 36, '#ffffff');
    var n = game.caught.length, label = n + (n === 1 ? ' ticker' : ' tickers');
    ctx.font = '700 14px ' + BODY;
    shadowText(label, 15, top + 72, '#aeb8cf');
    var mult = Core.multiplier(game.streak);
    if (mult > 1) shadowText('x' + mult + ' STREAK', 15, top + 94, '#e5b76f');
    if (mode === 'armed') {
      ctx.textAlign = 'center';
      ctx.font = '600 26px ' + DISPLAY; shadowText(anim.resume ? 'Tap to carry on' : 'Tap to flap', view.w / 2, 420, '#f3dcb4');
      ctx.font = '600 15px ' + BODY; shadowText('or press Space', view.w / 2, 448, '#cdd5e6');
    }
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sky, 0, 0);
    var k = view.dpr * view.scale;
    var sx = 0, sy = 0;
    if (anim.shake > 0 && !reduce) { sx = (Math.random() - 0.5) * anim.shake * 26; sy = (Math.random() - 0.5) * anim.shake * 26; }
    ctx.setTransform(k, 0, 0, k, sx * k, (view.offY + sy) * k);
    drawScenery();
    game.gates.forEach(drawGate);
    drawGround();
    game.tickers.forEach(drawTicker);
    var b = game.bird;
    var hover = (mode === 'menu' || (mode === 'armed' && !anim.resume)) ? Math.sin(anim.t * 3.4) * 6 : 0;
    drawFalcon(b.x, b.y + hover, anim.angle, wingNow(), anim.tuck);
    drawEffects();
    drawHud();
  }

  /* ---------- Flow ---------- */
  var screens = { menu: $('screen-start'), paused: $('screen-pause'), results: $('screen-over') };
  function setMode(next) {
    mode = next;
    Object.keys(screens).forEach(function (k) { screens[k].hidden = k !== next; });
    var live = next === 'armed' || next === 'playing' || next === 'paused' || next === 'dead';
    stage.classList.toggle('live', live);
    $('btn-pause').hidden = !(next === 'playing' || next === 'armed');
    stage.setAttribute('data-mode', next);
  }
  function focusStage() { try { stage.focus({ preventScroll: true }); } catch (e) { /* old browser */ } }
  function bringIntoView() {
    if (stage.classList.contains('full')) return;
    var r = stage.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) stage.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }

  function newFlight() {
    game = Core.createGame({ width: view.w });
    particles = []; floats = [];
    anim.flapT = 9; anim.tuck = 0; anim.angle = 0; anim.shake = 0; anim.deadT = 0; anim.resume = false;
  }
  function arm() {
    audio();
    newFlight();
    setMode('armed');
    focusStage();
    bringIntoView();
  }
  function flap() {
    if (mode === 'armed') {
      if (!anim.resume) track('game_start', { label: 'falcon' });
      anim.resume = false;
      setMode('playing');
    }
    if (mode !== 'playing') return;
    if (Core.flap(game)) { anim.flapT = 0; sfx.flap(); }
  }
  function pause() {
    if (mode === 'playing' || (mode === 'armed' && anim.resume)) setMode('paused');
  }
  function resume() {
    if (mode !== 'paused') return;
    anim.resume = true;
    setMode('armed');
    focusStage();
  }

  function rankFor(score) {
    if (score >= 250) return 'Apex peregrine';
    if (score >= 120) return 'Sharp-eyed hunter';
    if (score >= 40) return 'Hunter';
    return 'Fledgling';
  }
  function shareText() {
    var n = game.caught.length;
    return 'I scored ' + game.score + ' on Falcon Flappy: ' + game.cleared + (game.cleared === 1 ? ' candle gate' : ' candle gates') + ' cleared, ' + n + (n === 1 ? ' ticker' : ' tickers') + ' caught. Can you beat it? ' + CONFIG.SHARE_URL;
  }
  function showResults() {
    var isBest = game.score > best;
    if (isBest) { best = game.score; save('sv_falcon_best', String(best)); }
    $('over-score').textContent = String(game.score);
    $('over-rank').textContent = rankFor(game.score);
    $('over-new').hidden = !isBest;
    $('over-gates').textContent = String(game.cleared);
    $('over-tickers').textContent = String(game.caught.length);
    $('over-best').textContent = String(best);
    var counts = {}, order = [];
    game.caught.forEach(function (s) { if (!counts[s]) { counts[s] = 0; order.push(s); } counts[s]++; });
    order.sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); });
    var list = $('over-caught');
    list.textContent = '';
    order.slice(0, 8).forEach(function (s) {
      var li = document.createElement('li');
      li.textContent = counts[s] > 1 ? s + ' ×' + counts[s] : s;
      list.appendChild(li);
    });
    if (order.length > 8) { var more = document.createElement('li'); more.textContent = '+' + (order.length - 8) + ' more'; list.appendChild(more); }
    list.hidden = !order.length;
    $('btn-share').textContent = 'Share score';
    $('share-text').hidden = true;
    setMode('results');
    resultsAt = Date.now();
    paintBest();
    $('announce').textContent = 'Flight over. Score ' + game.score + '. Best ' + best + '.';
    window.setTimeout(function () {
      if (mode === 'results') try { $('btn-again').focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }, SETTLE);
  }
  /* A tap or key still being hammered when the flight ends must not skip past the score. */
  var SETTLE = 500, resultsAt = 0;
  function again() { if (mode !== 'results' || Date.now() - resultsAt >= SETTLE) arm(); }
  function paintBest() { $('start-best').textContent = best ? 'Your best: ' + best : ''; }

  function handle(ev) {
    if (ev.type === 'ticker') {
      var c = CHIP[ev.tier];
      sparks(ev.x, ev.y, c.spark, ev.tier === 'gold' ? 26 : 14);
      floats.push({ x: ev.x, y: ev.y - 20, text: '+' + ev.points + ' ' + ev.sym, color: c.spark, life: 0.9 });
      sfx.ticker(ev.mult, ev.tier === 'gold');
    } else if (ev.type === 'gate') {
      sfx.gate();
    } else if (ev.type === 'miss' && ev.streak >= R.STREAK_STEP) {
      floats.push({ x: game.bird.x + 40, y: game.bird.y - 34, text: 'streak lost', color: '#f0907f', life: 0.9 });
    } else if (ev.type === 'crash') {
      feathers(ev.x, ev.y);
      anim.shake = 0.35; anim.deadT = 0;
      sfx.crash();
      try { if (navigator.vibrate && !reduce) navigator.vibrate(60); } catch (e) { /* ignore */ }
      setMode('dead');
      track('game_over', { label: 'falcon', score: game.score, value: game.score });
    }
  }

  /* ---------- Loop ---------- */
  var lastTime = 0, owed = 0, frozen = false;
  function update(dt) {
    if (mode === 'paused') return;
    anim.t += dt;
    anim.flapT += dt;
    anim.shake = Math.max(0, anim.shake - dt);
    if (mode === 'playing' || mode === 'dead') {
      owed += dt;
      while (owed >= DT) {
        var events = Core.step(game, DT);
        for (var k = 0; k < events.length; k++) handle(events[k]);
        owed -= DT;
      }
    } else owed = 0;

    if (mode === 'playing') anim.scroll += Core.speedFor(game.cleared) * dt;
    else if (mode === 'menu' || (mode === 'armed' && !anim.resume)) anim.scroll += 60 * dt;

    var vy = game.bird.vy;
    var tuckGoal = mode === 'playing' && vy > 330 ? 1 : 0;
    anim.tuck += (tuckGoal - anim.tuck) * Math.min(1, dt * 10);
    var angleGoal = mode === 'playing' ? clamp(vy / 820, -0.4, 0.72) : mode === 'dead' || mode === 'results' ? (game.bird.landed ? 1.35 : 1.15) : 0;
    anim.angle += (angleGoal - anim.angle) * Math.min(1, dt * 11);

    updateEffects(dt);
    if (mode === 'dead') { anim.deadT += dt; if (anim.deadT > 1.05) showResults(); }
  }
  function frame(now) {
    var dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0;
    lastTime = now;
    if (!document.hidden && !frozen) { update(dt); render(); }
    window.requestAnimationFrame(frame);
  }

  /* ---------- Controls ---------- */
  stage.addEventListener('pointerdown', function (e) {
    if (e.target.closest('button, a, textarea')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (mode === 'armed' || mode === 'playing') { e.preventDefault(); focusStage(); flap(); }
  });
  /* The opening screen uses "click", so swiping past the game on a phone does not start it. */
  stage.addEventListener('click', function (e) {
    if (e.target.closest('button, a, textarea')) return;
    if (mode === 'menu') arm();
    else if (mode === 'paused') resume();
  });
  stage.addEventListener('contextmenu', function (e) { if (stage.classList.contains('live')) e.preventDefault(); });

  var stageShare = 1;
  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var key = e.key;
    var onControl = e.target && e.target.closest && e.target.closest('button, a, input, select, textarea, [role="menu"], .menu');
    var inPlay = mode === 'armed' || mode === 'playing' || mode === 'dead';
    if (key === 'Escape') {
      if (mode === 'playing') pause();
      else if (stage.classList.contains('full')) setFull(false);
      return;
    }
    if (onControl) return;
    if (key === 'p' || key === 'P') { if (mode === 'paused') resume(); else pause(); return; }
    if (key === ' ' || key === 'ArrowUp' || key === 'w' || key === 'W' || key === 'Enter') {
      if (!inPlay && stageShare < 0.5) return;                    // scrolled away: leave the keys to the page
      if (!inPlay && key !== ' ' && key !== 'Enter') return;
      e.preventDefault();
      if (e.repeat) return;
      if (mode === 'menu') arm();
      else if (mode === 'paused') resume();
      else if (mode === 'results') again();
      else flap();
    }
  });

  $('btn-start').addEventListener('click', arm);
  $('btn-again').addEventListener('click', again);
  $('btn-resume').addEventListener('click', resume);
  $('btn-pause').addEventListener('click', function () {
    if (mode === 'armed' && !anim.resume) { setMode('menu'); return; }
    pause();
  });

  function paintSound() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    b.setAttribute('aria-label', soundOn ? 'Sound on. Turn sound off' : 'Sound off. Turn sound on');
    b.classList.toggle('off', !soundOn);
  }
  $('btn-sound').addEventListener('click', function () {
    soundOn = !soundOn;
    save('sv_falcon_sound', soundOn ? 'on' : 'off');
    paintSound();
    if (soundOn) sfx.ticker(1, false);
    if (mode === 'playing') focusStage();
  });

  function setFull(on) {
    stage.classList.toggle('full', on);
    document.documentElement.classList.toggle('game-full', on);
    var b = $('btn-full');
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
    size();
    if (!on) bringIntoView();
  }
  $('btn-full').addEventListener('click', function () {
    setFull(!stage.classList.contains('full'));
    focusStage();
  });

  $('btn-share').addEventListener('click', function () {
    var text = shareText(), b = $('btn-share'), box = $('share-text');
    track('game_share', { label: 'falcon' });
    function manual() { box.value = text; box.hidden = false; box.focus(); box.select(); b.textContent = 'Select and copy below'; }
    function copy() {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { b.textContent = 'Copied ✓'; }, manual);
      else manual();
    }
    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.share) navigator.share({ text: text }).catch(function (err) { if (!err || err.name !== 'AbortError') copy(); });
    else copy();
  });

  document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); lastTime = 0; });
  window.addEventListener('blur', pause);
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) {
      stageShare = entries[entries.length - 1].intersectionRatio;
      if (stageShare < 0.4) pause();
    }, { threshold: [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1] }).observe(stage);
  }
  if (window.ResizeObserver) new ResizeObserver(size).observe(canvas);
  window.addEventListener('resize', size);

  /* ---------- Start ---------- */
  size();
  newFlight();
  setMode('menu');
  paintBest();
  paintSound();
  render();
  window.requestAnimationFrame(frame);

  if (/[?&]test=1(&|$)/.test(window.location.search)) {
    window.SVFalcon = { game: function () { return game; }, mode: function () { return mode; }, view: function () { return view; }, flap: flap, share: shareText,
      poses: function () {
        frozen = true;
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(sky, 0, 0);
        var k = view.dpr * 2.1;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        [[0.85, 0, -0.35], [0.05, 0, 0], [-0.9, 0, 0.1], [0.05, 1, 0.65]].forEach(function (q, i) { drawFalcon(96, 50 + i * 74, q[2], q[0], q[1]); });
      } };
  }
})();
