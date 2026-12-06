/* SPX Outbreak: drawing, sound and controls. The rules live in spx-outbreak-core.js. */
(function () {
  'use strict';

  var CONFIG = {
    SHARE_URL: 'splendidvision.com/spx-outbreak',
    HINT_SECONDS: 7           // how long the "how to aim" hint stays up in a first wave
  };

  var Core = window.SpxCore;
  var stage = document.getElementById('stage');
  var canvas = document.getElementById('game');
  if (!Core || !stage || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var R = Core.RULES, TIERS = Core.TIERS;
  var DT = 1 / 120;                        // fixed time step: the game plays the same on 60 Hz and 120 Hz screens
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var TAU = Math.PI * 2;

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function load(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function save(key, v) { try { window.localStorage.setItem(key, v); } catch (e) { /* private mode: lasts this visit only */ } }
  function track(name, params) {
    try { if (window.svAnalytics && window.svAnalytics.track) window.svAnalytics.track(name, params); } catch (e) { /* never break the game */ }
  }

  /* ---------- State ---------- */
  var mode = 'menu';                       // 'menu' (a demo plays behind it) | 'playing' | 'paused' | 'dead' | 'results'
  var view = { w: 390, h: 640, scale: 1, dpr: 1, cssW: 390, cssH: 640 };
  var game = null, demo = null;
  var best = Math.max(0, parseInt(load('sv_spx_best'), 10) || 0);
  var soundOn = load('sv_spx_sound') !== 'off';
  var anim = { t: 0, scroll: 0, shake: 0, deadT: 0, hint: 0, flash: 0, ring: 0, banner: null, hurt: 0 };
  var particles = [], rings = [], floats = [];
  var touchUser = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  var held = { pointer: false, key: false, pointerId: null, left: false, right: false };

  var SHIP_SCALE = 1.2;                    // how much bigger the ship is drawn than its design size
  var DISPLAY = "'Playfair Display', Georgia, serif";
  var BODY = "'Source Sans 3', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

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
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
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
    shot: function () { tone(940, 300, 0.09, 'square', 0.035); },
    pop: function (tier) {
      whoosh(0.1 + tier * 0.04, 0.22 + tier * 0.03, 1500 - tier * 260);
      tone(520 - tier * 90, 150 - tier * 20, 0.12 + tier * 0.03, 'triangle', 0.1);
    },
    bash: function () { tone(300, 600, 0.1, 'sine', 0.08); },
    hit: function () { tone(220, 40, 0.5, 'sawtooth', 0.17); whoosh(0.45, 0.5, 200); },
    wave: function () { tone(440, 445, 0.1, 'triangle', 0.09); tone(554, 559, 0.1, 'triangle', 0.09, 0.09); tone(659, 664, 0.18, 'triangle', 0.1, 0.18); },
    life: function () { tone(660, 670, 0.09, 'triangle', 0.12); tone(880, 890, 0.09, 'triangle', 0.12, 0.08); tone(1320, 1330, 0.2, 'triangle', 0.12, 0.16); },
    over: function () { tone(330, 300, 0.2, 'sawtooth', 0.12); tone(247, 220, 0.25, 'sawtooth', 0.12, 0.2); tone(165, 60, 0.7, 'sawtooth', 0.14, 0.45); whoosh(0.8, 0.4, 260); }
  };

  /* ---------- Scenery ---------- */
  var art = Core.makeRandom(20261206);
  var stars = [], i;
  for (i = 0; i < 170; i++) stars.push({ x: art(), y: art(), r: 0.3 + art() * 1.05, a: 0.25 + art() * 0.7, p: art() * TAU, s: 0.6 + art() * 1.6, d: 0.2 + art() * 0.8 });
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
    g.addColorStop(0, '#03050a'); g.addColorStop(0.55, '#08101f'); g.addColorStop(1, '#0d1220');
    s.fillStyle = g; s.fillRect(0, 0, W, H);
    var gl = s.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.62);
    gl.addColorStop(0, 'rgba(30,90,150,0.20)'); gl.addColorStop(0.55, 'rgba(20,55,110,0.07)'); gl.addColorStop(1, 'rgba(20,55,110,0)');
    s.fillStyle = gl; s.fillRect(0, 0, W, H);
  }

  /* ---------- Screen size ---------- */
  function size() {
    var box = canvas.getBoundingClientRect();
    var cssW = Math.max(200, box.width), cssH = Math.max(240, box.height);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var shortCss = Math.min(cssW, cssH), longCss = Math.max(cssW, cssH);
    var scale = Math.max(shortCss / R.SHORT_SIDE, longCss / (R.MAX_RATIO * R.SHORT_SIDE));
    view = { cssW: cssW, cssH: cssH, dpr: dpr, scale: scale, w: cssW / scale, h: cssH / scale };
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    paintSky();
    buildSprites();
    if (game) Core.resize(game, view.w, view.h);
    if (demo) Core.resize(demo, view.w, view.h);
  }

  /* ---------- The viruses ----------
     Round bodies with club-shaped spikes and pale dots, like the pictures everyone knows. Each size and variant is
     painted once (and again if the screen size changes), then stamped. */
  var sprites = [];
  var SPIKES = [0, 8, 10, 12, 14];
  function paintVirus(R0, tier, variant, k) {
    var pad = 1.4, px = Math.ceil(R0 * 2 * pad * k);
    var el = document.createElement('canvas'); el.width = el.height = px;
    var c = el.getContext('2d');
    c.translate(px / 2, px / 2); c.scale(k, k);
    var rnd = Core.makeRandom(4000 + tier * 97 + variant * 13);
    var b = R0 * 0.63, n = SPIKES[tier], j, a;

    var halo = c.createRadialGradient(0, 0, b * 0.8, 0, 0, R0 * pad);
    halo.addColorStop(0, 'rgba(70,185,255,0.30)'); halo.addColorStop(0.55, 'rgba(60,160,240,0.10)'); halo.addColorStop(1, 'rgba(60,160,240,0)');
    c.fillStyle = halo; c.beginPath(); c.arc(0, 0, R0 * pad, 0, TAU); c.fill();

    /* spikes standing out sideways: a stalk, then a club head with a cupped top */
    for (j = 0; j < n; j++) {
      a = j / n * TAU + variant * 0.37 + (rnd() - 0.5) * 0.14;
      var len = R0 * (0.92 + rnd() * 0.08), r0 = b * 0.8, r1 = len * 0.7, w0 = R0 * 0.05, w1 = R0 * 0.06, hw = R0 * (0.12 + rnd() * 0.02);
      c.save(); c.rotate(a);
      var sg = c.createLinearGradient(r0, 0, r1, 0);
      sg.addColorStop(0, '#0b4474'); sg.addColorStop(1, '#2c8cc2');
      c.fillStyle = sg;
      c.beginPath(); c.moveTo(r0, -w0); c.lineTo(r1, -w1); c.lineTo(r1, w1); c.lineTo(r0, w0); c.closePath(); c.fill();
      var hg = c.createLinearGradient(r1, 0, len, 0);
      hg.addColorStop(0, '#2181b7'); hg.addColorStop(0.65, '#7accea'); hg.addColorStop(1, '#d2f3fc');
      c.fillStyle = hg;
      c.beginPath();
      c.moveTo(r1, -w1);
      c.bezierCurveTo(r1 + (len - r1) * 0.3, -w1 * 1.2, len * 0.9, -hw * 0.8, len * 0.985, -hw);
      c.quadraticCurveTo(len * 1.03, -hw * 0.25, len * 0.93, 0);
      c.quadraticCurveTo(len * 1.03, hw * 0.25, len * 0.985, hw);
      c.bezierCurveTo(len * 0.9, hw * 0.8, r1 + (len - r1) * 0.3, w1 * 1.2, r1, w1);
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(224,248,255,0.65)'; c.lineWidth = Math.max(0.45, R0 * 0.02); c.stroke();
      c.fillStyle = 'rgba(10,70,115,0.7)';                          // the dark cup in the top of the head
      c.beginPath(); c.ellipse(len * 0.955, 0, Math.max(0.4, hw * 0.26), hw * 0.62, 0, 0, TAU); c.fill();
      c.restore();
    }

    /* the round body */
    var bg = c.createRadialGradient(-b * 0.32, -b * 0.34, b * 0.08, 0, 0, b);
    bg.addColorStop(0, '#5db7e3'); bg.addColorStop(0.4, '#217fba'); bg.addColorStop(0.82, '#0d4b80'); bg.addColorStop(1, '#072b50');
    c.fillStyle = bg; c.beginPath(); c.arc(0, 0, b, 0, TAU); c.fill();
    c.save(); c.beginPath(); c.arc(0, 0, b, 0, TAU); c.clip();
    for (j = 0; j < 36 + b * 1.4; j++) {                         // wrinkled surface
      var aa = rnd() * TAU, rr = Math.sqrt(rnd()) * b, sx = Math.cos(aa) * rr, sy = Math.sin(aa) * rr, ln = b * (0.16 + rnd() * 0.24), da = rnd() * TAU;
      c.strokeStyle = rnd() < 0.5 ? 'rgba(196,238,255,0.20)' : 'rgba(2,16,42,0.36)';
      c.lineWidth = Math.max(0.45, b * 0.055);
      c.beginPath(); c.moveTo(sx, sy);
      c.quadraticCurveTo(sx + Math.cos(da) * ln * 0.6, sy + Math.sin(da) * ln * 0.6 + ln * 0.3, sx + Math.cos(da) * ln, sy + Math.sin(da) * ln);
      c.stroke();
    }
    var shade = c.createRadialGradient(-b * 0.2, -b * 0.25, b * 0.45, 0, 0, b * 1.02);
    shade.addColorStop(0, 'rgba(2,14,40,0)'); shade.addColorStop(1, 'rgba(2,14,40,0.62)');
    c.fillStyle = shade; c.fillRect(-b, -b, b * 2, b * 2);

    /* spikes pointing at the viewer: rings with a dark middle */
    var front = tier === 1 ? 3 : tier === 2 ? 4 : tier === 3 ? 5 : 6;
    for (j = 0; j < front; j++) {
      var fa = rnd() * TAU, fr = Math.sqrt(rnd()) * b * 0.66, fx = Math.cos(fa) * fr, fy = Math.sin(fa) * fr, hr = R0 * (0.1 + rnd() * 0.04);
      var fg = c.createRadialGradient(fx - hr * 0.3, fy - hr * 0.3, hr * 0.1, fx, fy, hr * 1.1);
      fg.addColorStop(0, '#d8f6ff'); fg.addColorStop(0.6, '#79cbe9'); fg.addColorStop(1, '#2a86bb');
      c.fillStyle = fg; c.beginPath(); c.arc(fx, fy, hr, 0, TAU); c.fill();
      c.fillStyle = 'rgba(8,56,96,0.85)'; c.beginPath(); c.arc(fx + hr * 0.08, fy + hr * 0.1, hr * 0.5, 0, TAU); c.fill();
    }
    for (j = 0; j < 4 + tier; j++) {                              // small pale dots
      var da2 = rnd() * TAU, dr = Math.sqrt(rnd()) * b * 0.8, dx = Math.cos(da2) * dr, dy = Math.sin(da2) * dr;
      c.fillStyle = 'rgba(226,249,255,0.92)'; c.beginPath(); c.arc(dx, dy, Math.max(0.55, R0 * 0.036), 0, TAU); c.fill();
    }
    c.restore();
    c.strokeStyle = 'rgba(170,230,255,0.5)'; c.lineWidth = Math.max(0.5, R0 * 0.03);
    c.beginPath(); c.arc(0, 0, b - c.lineWidth / 2, Math.PI * 1.02, Math.PI * 1.62); c.stroke();
    return { img: el, size: px / k };
  }
  var spriteKey = '';
  function buildSprites() {
    var k = view.dpr * view.scale, key = k.toFixed(3);
    if (key === spriteKey && sprites.length) return;
    spriteKey = key;
    sprites = [null];
    for (var t = 1; t <= Core.MAX_TIER; t++) { sprites[t] = []; for (var v = 0; v < 3; v++) sprites[t][v] = paintVirus(TIERS[t].radius, t, v, k); }
  }
  function drawVirus(v) {
    var sp = sprites[v.tier] && sprites[v.tier][v.variant];
    if (!sp) return;
    if (v.x < -90 || v.x > view.w + 90 || v.y < -90 || v.y > view.h + 90) return;
    var grow = reduce || v.age > 0.25 ? 1 : 0.7 + (v.age / 0.25) * 0.3;
    ctx.save(); ctx.translate(v.x, v.y); ctx.rotate(v.angle); ctx.scale(grow, grow);
    ctx.drawImage(sp.img, -sp.size / 2, -sp.size / 2, sp.size, sp.size);
    ctx.restore();
  }

  /* ---------- The ship ---------- */
  function drawShip(x, y, angle, o) {
    o = o || {};
    var s = o.scale || 1, t = anim.t;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(angle); ctx.scale(s, s);
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;

    if (!o.icon) {                                                         // engine flame
      var fl = 11 + (reduce ? 3 : Math.sin(t * 47) * 2.5 + Math.sin(t * 29) * 2) + (o.boost || 0);
      var fg = ctx.createLinearGradient(-26, 0, -26 - fl, 0);
      fg.addColorStop(0, 'rgba(255,225,154,0.95)'); fg.addColorStop(0.5, 'rgba(255,170,70,0.7)'); fg.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(-26, -4.6); ctx.lineTo(-26 - fl, 0); ctx.lineTo(-26, 4.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(140,225,255,0.85)'; ctx.beginPath(); ctx.moveTo(-26, -2); ctx.lineTo(-26 - fl * 0.55, 0); ctx.lineTo(-26, 2); ctx.closePath(); ctx.fill();
    }

    var k;
    for (k = -1; k <= 1; k += 2) {                                         // swept wings
      var wg = ctx.createLinearGradient(0, 0, -20, 34 * k);
      wg.addColorStop(0, '#34456d'); wg.addColorStop(1, '#10182c');
      ctx.fillStyle = wg; ctx.strokeStyle = '#e5b76f'; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(9, 7 * k); ctx.lineTo(-7, 31 * k); ctx.lineTo(-22, 34 * k); ctx.lineTo(-18, 7 * k); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(229,183,111,0.55)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(1, 11 * k); ctx.lineTo(-13, 28 * k); ctx.stroke();
      ctx.fillStyle = k > 0 ? '#7fe8ff' : '#ffb870';                       // wing tip lights
      ctx.beginPath(); ctx.arc(-21, 33.5 * k, 1.9, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#1c2744';                                              // gun barrels
    ctx.fillRect(18, -8.6, 22, 2.8); ctx.fillRect(18, 5.8, 22, 2.8);

    var hg = ctx.createLinearGradient(0, -11, 0, 11);                       // the hull
    hg.addColorStop(0, '#fff6df'); hg.addColorStop(0.5, '#f4dfb8'); hg.addColorStop(1, '#c2a574');
    ctx.fillStyle = hg; ctx.strokeStyle = '#1b2644'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(41, 0); ctx.bezierCurveTo(32, -5, 20, -10.5, 5, -11);
    ctx.lineTo(-19, -9.5); ctx.quadraticCurveTo(-28, -9, -28, -4.5); ctx.lineTo(-28, 4.5); ctx.quadraticCurveTo(-28, 9, -19, 9.5);
    ctx.lineTo(5, 11); ctx.bezierCurveTo(20, 10.5, 32, 5, 41, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(27,38,68,0.35)'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(-20, -9.2); ctx.lineTo(-20, 9.2); ctx.moveTo(10, -10.6); ctx.lineTo(10, 10.6); ctx.stroke();
    ctx.fillStyle = '#1c2744'; ctx.fillRect(-31, -4, 4, 2.6); ctx.fillRect(-31, 1.4, 4, 2.6);   // nozzles

    var cg = ctx.createLinearGradient(14, -4, 26, 4);                       // cockpit
    cg.addColorStop(0, '#d9f8ff'); cg.addColorStop(0.5, '#47a9d2'); cg.addColorStop(1, '#17537d');
    ctx.fillStyle = cg; ctx.strokeStyle = '#1b2644'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(21, 0, 8.4, 4.4, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.ellipse(19, -1.6, 3.4, 1.1, 0, 0, TAU); ctx.fill();

    if (!o.icon) {                                                          // SPX on the side of the hull, kept the right way up
      ctx.save();
      ctx.translate(-8, 0.4);
      if (Math.cos(angle) < 0) ctx.rotate(Math.PI);
      ctx.fillStyle = '#16203c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '800 13.5px ' + BODY;
      try { ctx.letterSpacing = '1.4px'; } catch (e) { /* older browser: letters sit a little closer */ }
      ctx.fillText('SPX', 0.7, 0.4);
      try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawShield(S) {
    if (S.shield <= 0) return;
    var blink = S.shield < 0.8 && !reduce ? (Math.sin(anim.t * 30) > 0 ? 1 : 0.25) : 1;
    var rad = 47 * SHIP_SCALE + Math.sin(anim.t * 6) * 1.2;
    var g = ctx.createRadialGradient(S.x, S.y, rad * 0.6, S.x, S.y, rad);
    g.addColorStop(0, 'rgba(110,220,255,0)'); g.addColorStop(1, 'rgba(110,220,255,0.34)');
    ctx.globalAlpha = blink; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(S.x, S.y, rad, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(170,240,255,0.85)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /* ---------- Effects ---------- */
  var BURST = ['#5db7e3', '#217fba', '#9fe0f2', '#d8f6ff', '#0d4b80'];
  function burst(x, y, tier, radius) {
    var n = (6 + tier * 6) * (reduce ? 0.35 : 1);
    for (var k = 0; k < n; k++) {
      var a = Math.random() * TAU, v = 40 + Math.random() * (90 + radius * 3);
      particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.45, max: 0.85, color: BURST[k % BURST.length], size: 1.4 + Math.random() * (1.3 + tier * 0.7) });
    }
    rings.push({ x: x, y: y, r: radius * 0.6, to: radius * 1.9, life: 0.28, max: 0.28, color: '160,225,255', width: 2 });
  }
  function shipExplosion(x, y) {
    var colors = ['#fff6df', '#e5b76f', '#7fe8ff', '#34456d', '#ffb870'];
    var n = reduce ? 16 : 70;
    for (var k = 0; k < n; k++) {
      var a = Math.random() * TAU, v = 50 + Math.random() * 260;
      particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7 + Math.random() * 0.9, max: 1.6, color: colors[k % colors.length], size: 1.6 + Math.random() * 3.4 });
    }
    rings.push({ x: x, y: y, r: 10, to: 150, life: 0.7, max: 0.7, color: '255,225,154', width: 3 });
  }
  function updateEffects(dt) {
    particles = particles.filter(function (p) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; return p.life > 0; });
    rings = rings.filter(function (r) { r.life -= dt; return r.life > 0; });
    floats = floats.filter(function (f) { f.life -= dt; f.y -= 34 * dt; return f.life > 0; });
  }
  function drawEffects() {
    particles.forEach(function (p) {
      ctx.globalAlpha = clamp(p.life / p.max * 1.7, 0, 1); ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
    });
    rings.forEach(function (r) {
      var u = 1 - r.life / r.max;
      ctx.globalAlpha = clamp(1 - u, 0, 1) * 0.8; ctx.strokeStyle = 'rgb(' + r.color + ')'; ctx.lineWidth = r.width;
      ctx.beginPath(); ctx.arc(r.x, r.y, lerp(r.r, r.to, 1 - Math.pow(1 - u, 2)), 0, TAU); ctx.stroke();
    });
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '700 17px ' + BODY;
    floats.forEach(function (f) {
      ctx.globalAlpha = clamp(f.life * 2.2, 0, 1);
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(5,7,13,0.8)'; ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
    });
    ctx.globalAlpha = 1;
  }

  /* ---------- Drawing the field ---------- */
  function drawScenery(g) {
    var t = anim.t, k, W = view.w, H = view.h, cx = W / 2, cy = H / 2;
    for (k = 0; k < stars.length; k++) {
      var s = stars[k];
      ctx.globalAlpha = s.a * (reduce ? 1 : 0.76 + 0.24 * Math.sin(t * s.s + s.p));
      ctx.fillStyle = '#eef1ff';
      ctx.beginPath(); ctx.arc(((s.x * W + anim.scroll * s.d * 0.6) % W + W) % W, s.y * H, s.r, 0, TAU); ctx.fill();
    }
    /* a faint price chart drifting far behind everything */
    var step = 17, total = backChart.length * step, shift = (anim.scroll * 0.7) % total, base = H * 0.5 + 150;
    ctx.globalAlpha = 0.09;
    for (k = 0; k < backChart.length * 3; k++) {
      var x = k * step - shift;
      if (x < -step || x > W + step) continue;
      var c = backChart[k % backChart.length];
      var yy = function (v) { return base - v * 300; };
      ctx.fillStyle = c.c >= c.o ? '#6fd8a4' : '#f0907f';
      ctx.fillRect(x - 0.75, yy(c.hi), 1.5, yy(c.lo) - yy(c.hi));
      ctx.fillRect(x - 5, yy(Math.max(c.o, c.c)), 10, Math.max(2, Math.abs(yy(c.o) - yy(c.c))));
    }
    ctx.globalAlpha = 1;
    /* range rings round the ship */
    ctx.strokeStyle = 'rgba(229,183,111,0.07)'; ctx.lineWidth = 1;
    for (k = 1; k <= 4; k++) { ctx.beginPath(); ctx.arc(cx, cy, k * 130, 0, TAU); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(229,183,111,0.05)';
    ctx.beginPath(); ctx.moveTo(cx - 600, cy); ctx.lineTo(cx + 600, cy); ctx.moveTo(cx, cy - 600); ctx.lineTo(cx, cy + 600); ctx.stroke();
  }

  function drawBullets(g) {
    ctx.lineCap = 'round';
    g.bullets.forEach(function (b) {
      var tx = b.x - b.vx * 0.032, ty = b.y - b.vy * 0.032;
      ctx.strokeStyle = 'rgba(255,225,154,0.28)'; ctx.lineWidth = 7.5; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = '#fff1c9'; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
    });
    ctx.lineCap = 'butt';
  }

  function shadowText(text, x, y, color) {
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(5,7,13,0.75)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }
  function drawHud(g) {
    var live = mode === 'playing' || mode === 'paused' || mode === 'dead';
    if (!live) return;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '600 42px ' + DISPLAY;
    shadowText(String(g.score), 14, 34, '#ffffff');
    for (var k = 0; k < g.lives; k++) drawShip(26 + k * 30, 74, -Math.PI / 2, { scale: 0.34, icon: true });
    ctx.font = '700 14px ' + BODY;
    shadowText('WAVE ' + Math.max(1, g.wave), 15, 100, '#aeb8cf');
    if (best) { ctx.textAlign = 'center'; ctx.font = '600 13px ' + BODY; shadowText('BEST ' + Math.max(best, g.score), view.w / 2, 18, 'rgba(174,184,207,0.8)'); }

    if (anim.banner && anim.banner.t > 0) {
      var b = anim.banner, a = clamp(Math.min(b.t, b.max - b.t + 0.001) * 2.4, 0, 1);
      ctx.globalAlpha = a; ctx.textAlign = 'center';
      ctx.font = '600 38px ' + DISPLAY; shadowText(b.text, view.w / 2, view.h * 0.2, '#f3dcb4');
      if (b.sub) { ctx.font = '600 16px ' + BODY; shadowText(b.sub, view.w / 2, view.h * 0.2 + 32, b.subColor || '#cdd5e6'); }
      ctx.globalAlpha = 1;
    }
    if (anim.hint > 0 && mode === 'playing') {
      ctx.globalAlpha = clamp(anim.hint, 0, 1); ctx.textAlign = 'center';
      ctx.font = '600 16px ' + BODY;
      shadowText(touchUser ? 'Touch and hold to aim and shoot' : 'Move the mouse to aim, hold to shoot', view.w / 2, view.h - 56, '#f3dcb4');
      ctx.font = '600 13px ' + BODY;
      shadowText(touchUser ? '' : 'or use the arrow keys and Space', view.w / 2, view.h - 34, '#cdd5e6');
      ctx.globalAlpha = 1;
    }
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sky, 0, 0);
    var g = (mode === 'menu') ? demo : game;
    if (!g) return;
    var k = view.dpr * view.scale, sx = 0, sy = 0;
    if (anim.shake > 0 && !reduce) { sx = (Math.random() - 0.5) * anim.shake * 22; sy = (Math.random() - 0.5) * anim.shake * 22; }
    ctx.setTransform(k, 0, 0, k, sx * k, sy * k);
    drawScenery(g);
    var sorted = g.viruses.slice().sort(function (a, b) { return b.tier - a.tier; });
    sorted.forEach(drawVirus);
    drawBullets(g);
    var S = g.ship;
    if (mode !== 'dead' && mode !== 'results') {
      var blinkOff = mode === 'playing' && anim.hurt > 0 && !reduce && Math.sin(anim.t * 40) > 0.6;
      if (!blinkOff) drawShip(S.x, S.y, S.angle, { scale: SHIP_SCALE, boost: held.pointer || held.key ? 3 : 0 });
      if (mode === 'playing') {
        var ax = Math.cos(S.angle), ay = Math.sin(S.angle);
        ctx.setLineDash([2, 9]); ctx.strokeStyle = 'rgba(255,225,154,0.30)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(S.x + ax * 64, S.y + ay * 64); ctx.lineTo(S.x + ax * 320, S.y + ay * 320); ctx.stroke();
        ctx.setLineDash([]); ctx.lineCap = 'butt';
      }
      if (mode !== 'menu') drawShield(S);
      if (anim.flash > 0) {                                                  // muzzle flash
        var mx = S.x + Math.cos(S.angle) * (R.MUZZLE + 3), my = S.y + Math.sin(S.angle) * (R.MUZZLE + 3);
        ctx.globalAlpha = clamp(anim.flash / 0.06, 0, 1); ctx.fillStyle = '#fff1c9';
        ctx.beginPath(); ctx.arc(mx, my, 6, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
      }
    }
    drawEffects();
    drawHud(g);
  }

  /* ---------- Flow ---------- */
  var screens = { menu: $('screen-start'), paused: $('screen-pause'), results: $('screen-over') };
  function setMode(next) {
    mode = next;
    Object.keys(screens).forEach(function (k) { screens[k].hidden = k !== next; });
    var live = next === 'playing' || next === 'paused' || next === 'dead';
    stage.classList.toggle('live', live);
    $('btn-pause').hidden = next !== 'playing';
    stage.setAttribute('data-mode', next);
  }
  function focusStage() { try { stage.focus({ preventScroll: true }); } catch (e) { /* old browser */ } }
  function bringIntoView() {
    if (stage.classList.contains('full')) return;
    var r = stage.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) stage.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }

  function newDemo() {
    demo = Core.createGame({ width: view.w, height: view.h, seed: (Math.random() * 1e9) | 0 });
    demo.ship.shield = 1e9; demo.wave = 1; demo.breakTimer = 0.3;
    particles = []; rings = []; floats = [];
  }
  function demoPilot() {
    var best = null, bt = 1e9;
    demo.viruses.forEach(function (v) {
      if (v.entering) return;
      var d = Math.hypot(v.x - demo.ship.x, v.y - demo.ship.y) - v.r, tt = d / Math.max(10, v.speed);
      if (tt < bt) { bt = tt; best = v; }
    });
    if (best) {
      var want = Core.leadAngle(demo, best);
      Core.aim(demo, want);
      Core.fire(demo, Math.abs(Core.wrapAngle(want - demo.ship.angle)) < 0.15);
    } else { Core.aim(demo, demo.ship.angle + 0.4); Core.fire(demo, false); }
    if (demo.wave > 3) newDemo();
  }

  function startGame() {
    audio();
    game = Core.createGame({ width: view.w, height: view.h });
    particles = []; rings = []; floats = [];
    anim.shake = 0; anim.deadT = 0; anim.flash = 0; anim.hurt = 0; anim.banner = null;
    anim.hint = load('sv_spx_played') ? 0 : CONFIG.HINT_SECONDS;
    save('sv_spx_played', '1');
    held.pointer = false; held.key = false; held.pointerId = null; held.left = false; held.right = false;
    setMode('playing');
    focusStage();
    bringIntoView();
    track('game_start', { label: 'spx' });
    $('announce').textContent = 'Game started. Wave 1 is on its way.';
  }
  function pause() { if (mode === 'playing') { Core.fire(game, false); Core.turn(game, 0); setMode('paused'); } }
  function resume() {
    if (mode !== 'paused') return;
    held.pointer = false; held.key = false; held.pointerId = null; held.left = false; held.right = false;
    setMode('playing');
    focusStage();
  }

  function rankFor(score) {
    if (score >= 25000) return 'Legend';
    if (score >= 10000) return 'Ace';
    if (score >= 3000) return 'Gunner';
    return 'Cadet';
  }
  function popped() { return game.stats.popped; }
  function shareText() {
    var n = popped();
    return 'I scored ' + game.score + ' on SPX Outbreak: reached wave ' + Math.max(1, game.wave) + ' and popped ' + n + (n === 1 ? ' virus' : ' viruses') + '. Can you beat it? ' + CONFIG.SHARE_URL;
  }
  var SETTLE = 500, resultsAt = 0;
  function showResults() {
    var isBest = game.score > best;
    if (isBest) { best = game.score; save('sv_spx_best', String(best)); }
    $('over-score').textContent = String(game.score);
    $('over-rank').textContent = rankFor(game.score);
    $('over-new').hidden = !isBest;
    $('over-wave').textContent = String(Math.max(1, game.wave));
    $('over-popped').textContent = String(popped());
    $('over-acc').textContent = Math.round(Core.accuracy(game) * 100) + '%';
    var list = $('over-sizes');
    list.textContent = '';
    for (var t = 1; t <= Core.MAX_TIER; t++) {
      if (!game.stats.byTier[t]) continue;
      var li = document.createElement('li');
      li.textContent = game.stats.byTier[t] + ' ' + TIERS[t].name;
      list.appendChild(li);
    }
    list.hidden = !list.children.length;
    $('over-best').textContent = String(best);
    $('btn-share').textContent = 'Share score';
    $('share-text').hidden = true;
    setMode('results');
    resultsAt = Date.now();
    paintBest();
    $('announce').textContent = 'Game over. Score ' + game.score + '. Wave ' + Math.max(1, game.wave) + '. Best ' + best + '.';
    window.setTimeout(function () {
      if (mode === 'results') try { $('btn-again').focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }, SETTLE);
  }
  /* A key or tap still being hammered when the game ends must not skip past the score. */
  function again() { if (mode !== 'results' || Date.now() - resultsAt >= SETTLE) startGame(); }
  function paintBest() { $('start-best').textContent = best ? 'Your best: ' + best : ''; }

  function handle(ev, real) {
    if (ev.type === 'shot') {
      anim.flash = 0.06;
      if (real) sfx.shot();
    } else if (ev.type === 'pop') {
      burst(ev.x, ev.y, ev.tier, ev.radius);
      floats.push({ x: ev.x, y: ev.y - ev.radius * 0.5, text: '+' + ev.points, color: '#9fe0f2', life: 0.8 });
      if (real) sfx.pop(ev.tier);
    } else if (ev.type === 'burst') {
      burst(ev.x, ev.y, ev.tier, ev.radius);
    } else if (ev.type === 'bash') {
      if (real) sfx.bash();
    } else if (ev.type === 'shipHit' && real) {
      anim.shake = 0.4; anim.hurt = R.SHIELD_TIME * 0.5;
      rings.push({ x: ev.x, y: ev.y, r: 30, to: R.SHOCK_R, life: 0.55, max: 0.55, color: '255,225,154', width: 4 });
      sfx.hit();
      try { if (navigator.vibrate && !reduce) navigator.vibrate(70); } catch (e) { /* ignore */ }
      $('announce').textContent = ev.lives > 0 ? ev.lives + (ev.lives === 1 ? ' life left.' : ' lives left.') : '';
    } else if (ev.type === 'wave') {
      var sub = '';
      if (ev.wave === 1) sub = 'Stop them before they reach the ship';
      else if (ev.fresh) sub = 'New size: ' + TIERS[ev.top].name + ' viruses';
      anim.banner = { text: 'Wave ' + ev.wave, sub: sub, subColor: ev.fresh ? '#9fe0f2' : '#cdd5e6', t: 2.2, max: 2.2 };
      if (real) sfx.wave();
      $('announce').textContent = 'Wave ' + ev.wave + '.' + (ev.fresh ? ' New size: ' + TIERS[ev.top].name + ' viruses.' : '');
    } else if (ev.type === 'waveClear') {
      if (real && !reduce) anim.banner = { text: 'Wave ' + ev.wave + ' cleared', sub: '', t: 1.6, max: 1.6 };
    } else if (ev.type === 'extraLife') {
      if (real) { floats.push({ x: view.w / 2, y: view.h / 2 - 80, text: '+1 life', color: '#f3dcb4', life: 1.4 }); sfx.life(); }
    } else if (ev.type === 'gameover') {
      shipExplosion(game.ship.x, game.ship.y);
      anim.shake = 0.6; anim.deadT = 0;
      sfx.over();
      try { if (navigator.vibrate && !reduce) navigator.vibrate([80, 40, 120]); } catch (e) { /* ignore */ }
      setMode('dead');
      track('game_over', { label: 'spx', score: game.score, value: game.score });
    }
  }

  /* ---------- Loop ---------- */
  var lastTime = 0, owed = 0, frozen = false;
  function update(dt) {
    if (mode === 'paused' || mode === 'results') { return; }
    anim.t += dt;
    anim.shake = Math.max(0, anim.shake - dt);
    anim.flash = Math.max(0, anim.flash - dt);
    anim.hurt = Math.max(0, anim.hurt - dt);
    anim.hint = Math.max(0, anim.hint - dt);
    if (anim.banner) anim.banner.t -= dt;
    anim.scroll += (mode === 'playing' ? 8 : mode === 'menu' ? 12 : 0) * dt;

    if (mode === 'menu') demoPilot();
    var g = mode === 'menu' ? demo : game, real = mode !== 'menu';
    if (mode === 'playing') {
      /* the arrow keys turn the ship unless a pointer is steering */
      var dir = (held.right ? 1 : 0) - (held.left ? 1 : 0);
      Core.turn(game, dir);
      Core.fire(game, held.pointer || held.key);
      if (anim.hint > 0 && game.stats.shots > 0) anim.hint = Math.min(anim.hint, 1.2);
    }
    if (mode === 'menu' || mode === 'playing') {
      owed += dt;
      while (owed >= DT) {
        var events = Core.step(g, DT);
        for (var k = 0; k < events.length; k++) handle(events[k], real);
        owed -= DT;
        if (mode !== 'playing' && mode !== 'menu') break;
      }
    } else owed = 0;
    if (mode === 'dead') { anim.deadT += dt; if (anim.deadT > 1.4) showResults(); }
    updateEffects(dt);
  }
  function frame(now) {
    var dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0;
    lastTime = now;
    if (!document.hidden && !frozen) { update(dt); render(); }
    window.requestAnimationFrame(frame);
  }

  /* ---------- Controls ---------- */
  function pointerAngle(e) {
    var box = canvas.getBoundingClientRect();
    var wx = (e.clientX - box.left) / view.scale, wy = (e.clientY - box.top) / view.scale;
    return Math.atan2(wy - game.ship.y, wx - game.ship.x);
  }
  stage.addEventListener('pointerdown', function (e) {
    if (e.target.closest('button, a, textarea')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType !== 'mouse') touchUser = true;
    if (mode !== 'playing') return;
    e.preventDefault(); focusStage();
    Core.aim(game, pointerAngle(e));
    held.pointer = true; held.pointerId = e.pointerId;
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  stage.addEventListener('pointermove', function (e) {
    if (mode !== 'playing') return;
    if (e.pointerType === 'mouse') { touchUser = false; Core.aim(game, pointerAngle(e)); }
    else if (held.pointer && e.pointerId === held.pointerId) { e.preventDefault(); Core.aim(game, pointerAngle(e)); }
  });
  function release(e) {
    if (e.pointerId === held.pointerId) { held.pointer = false; held.pointerId = null; }
    try { stage.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('lostpointercapture', release);
  /* The opening screen uses "click", so swiping past the game on a phone does not start it. */
  stage.addEventListener('click', function (e) {
    if (e.target.closest('button, a, textarea')) return;
    if (mode === 'menu') startGame();
    else if (mode === 'paused') resume();
  });
  stage.addEventListener('contextmenu', function (e) { if (stage.classList.contains('live')) e.preventDefault(); });

  var stageShare = 1;
  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var key = e.key;
    var onControl = e.target && e.target.closest && e.target.closest('button, a, input, select, textarea, [role="menu"], .menu');
    var inPlay = mode === 'playing' || mode === 'dead';
    if (key === 'Escape') {
      if (mode === 'playing') pause();
      else if (stage.classList.contains('full')) setFull(false);
      return;
    }
    if (onControl) return;
    if (key === 'p' || key === 'P') { if (mode === 'paused') resume(); else pause(); return; }
    if (mode === 'playing' && (key === 'ArrowLeft' || key === 'a' || key === 'A')) { e.preventDefault(); held.left = true; return; }
    if (mode === 'playing' && (key === 'ArrowRight' || key === 'd' || key === 'D')) { e.preventDefault(); held.right = true; return; }
    if (key === ' ' || key === 'Enter' || key === 'ArrowUp' || key === 'w' || key === 'W') {
      if (!inPlay && stageShare < 0.5) return;                    // scrolled away: leave the keys to the page
      if (!inPlay && key !== ' ' && key !== 'Enter') return;
      e.preventDefault();
      if (mode === 'playing') { held.key = true; return; }
      if (e.repeat) return;
      if (mode === 'menu') startGame();
      else if (mode === 'paused') resume();
      else if (mode === 'results') again();
    }
  });
  window.addEventListener('keyup', function (e) {
    var key = e.key;
    if (key === ' ' || key === 'Enter' || key === 'ArrowUp' || key === 'w' || key === 'W') held.key = false;
    if (key === 'ArrowLeft' || key === 'a' || key === 'A') held.left = false;
    if (key === 'ArrowRight' || key === 'd' || key === 'D') held.right = false;
  });

  $('btn-start').addEventListener('click', startGame);
  $('btn-again').addEventListener('click', again);
  $('btn-resume').addEventListener('click', resume);
  $('btn-pause').addEventListener('click', pause);

  function paintSound() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    b.setAttribute('aria-label', soundOn ? 'Sound on. Turn sound off' : 'Sound off. Turn sound on');
    b.classList.toggle('off', !soundOn);
  }
  $('btn-sound').addEventListener('click', function () {
    soundOn = !soundOn;
    save('sv_spx_sound', soundOn ? 'on' : 'off');
    paintSound();
    if (soundOn) sfx.life();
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
    track('game_share', { label: 'spx' });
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

  /* The picture at the top of the opening screen: the ship, with a virus coming in. */
  function paintHeroArt() {
    var el = $('hero-art');
    if (!el || !el.getContext) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2), W = 340, H = 170;
    el.width = W * dpr; el.height = H * dpr;
    var saved = ctx;
    ctx = el.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var k = dpr * 1.0, spare = sprites;
    var big = [null, null, null, null, null];
    for (var t = 1; t <= 4; t++) big[t] = [paintVirus(TIERS[t].radius, t, 0, k)];
    sprites = big;
    var ship = { x: 84, y: 86, angle: -0.12 };
    drawShip(ship.x, ship.y, ship.angle, { scale: 1.3, boost: 4 });
    ctx.lineCap = 'round'; ctx.strokeStyle = '#fff1c9'; ctx.lineWidth = 3.2;
    [[146, 78], [186, 73]].forEach(function (p) { ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[0] + 16, p[1] - 1.8); ctx.stroke(); });
    drawVirus({ x: 262, y: 72, tier: 4, variant: 0, angle: 0.4, age: 1 });
    drawVirus({ x: 206, y: 140, tier: 2, variant: 0, angle: 1.9, age: 1 });
    drawVirus({ x: 304, y: 148, tier: 1, variant: 0, angle: 3.1, age: 1 });
    sprites = spare; ctx = saved;
  }

  /* ---------- Start ---------- */
  size();
  newDemo();
  setMode('menu');
  paintBest();
  paintSound();
  paintHeroArt();
  render();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { paintHeroArt(); });
  /* The ship's lettering uses the extra-bold weight, which no text on the page asks for, so ask for it here. */
  if (document.fonts && document.fonts.load) document.fonts.load("800 14px 'Source Sans 3'").then(function () { paintHeroArt(); }, function () { /* keep the fallback font */ });
  window.requestAnimationFrame(frame);

  if (/[?&]test=1(&|$)/.test(window.location.search)) {
    window.SVSpx = {
      game: function () { return game; }, demo: function () { return demo; }, mode: function () { return mode; }, view: function () { return view; },
      start: startGame, share: shareText, core: Core, held: held,
      freeze: function (on) { frozen = on !== false; },
      draw: function () { render(); },
      sprites: function () { return sprites; },
      /* the picture used on the games page: the ship firing at a huge virus and its smaller kin */
      card: function (el) {
        var S = 2.0, W = 520, saved = ctx, spare = sprites, t, kk = S;
        el.width = W; el.height = W;
        ctx = el.getContext('2d');
        var bg = ctx.createRadialGradient(W / 2, W / 2, 20, W / 2, W / 2, W * 0.75);
        bg.addColorStop(0, '#0e2547'); bg.addColorStop(0.55, '#07101f'); bg.addColorStop(1, '#03050a');
        ctx.fillStyle = bg; ctx.fillRect(0, 0, W, W);
        var rnd = Core.makeRandom(77);
        for (var n = 0; n < 90; n++) { ctx.globalAlpha = 0.25 + rnd() * 0.6; ctx.fillStyle = '#eef1ff'; ctx.beginPath(); ctx.arc(rnd() * W, rnd() * W, 0.5 + rnd() * 1.3, 0, TAU); ctx.fill(); }
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(229,183,111,0.10)'; ctx.lineWidth = 1.5;
        [90, 170, 250].forEach(function (r) { ctx.beginPath(); ctx.arc(W * 0.3, W * 0.66, r, 0, TAU); ctx.stroke(); });
        sprites = [null];
        for (t = 1; t <= 4; t++) sprites[t] = [paintVirus(TIERS[t].radius, t, t % 3, kk)];
        ctx.setTransform(S, 0, 0, S, 0, 0);
        var shipX = 64, shipY = 172, aim = Math.atan2(78 - shipY, 174 - shipX);
        ctx.lineCap = 'round';
        [[74, 0.6], [90, 1]].forEach(function (b) {
          var x = shipX + Math.cos(aim) * b[0], y = shipY + Math.sin(aim) * b[0];
          ctx.globalAlpha = b[1]; ctx.strokeStyle = 'rgba(255,225,154,0.3)'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(aim) * 11, y + Math.sin(aim) * 11); ctx.stroke();
          ctx.strokeStyle = '#fff1c9'; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(aim) * 11, y + Math.sin(aim) * 11); ctx.stroke();
        });
        ctx.globalAlpha = 1;
        drawVirus({ x: 176, y: 76, tier: 4, variant: 0, angle: 0.5, age: 1 });
        drawVirus({ x: 186, y: 178, tier: 2, variant: 0, angle: 2.2, age: 1 });
        drawVirus({ x: 80, y: 62, tier: 1, variant: 0, angle: 1, age: 1 });
        drawVirus({ x: 128, y: 226, tier: 1, variant: 0, angle: 3, age: 1 });
        drawShip(shipX, shipY, aim, { scale: 1.3, boost: 5 });
        sprites = spare; ctx = saved;
      }
    };
  }
})();
