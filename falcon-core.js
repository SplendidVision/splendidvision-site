/* Falcon Flappy: the rules of the game, with no drawing, sound or page code, so they can be tested on their own.
   World units: the play field is 640 tall. Its width depends on the screen. Tuning lives in RULES and TIERS. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FalconCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var RULES = {
    HEIGHT: 640,
    FLOOR: 594,          // top of the ground strip
    GRAVITY: 1450,
    FLAP: -420,          // upward speed given by one flap
    MAX_FALL: 600,
    CANDLE_W: 58,
    WICK_W: 5,
    SPACING: 250,        // distance between candle gates
    FIRST_GATE: 420,     // distance from the falcon to the first gate
    SPEED_START: 150,
    SPEED_END: 228,
    GAP_START: 234,      // opening between the top and bottom wick tips
    GAP_END: 182,
    RAMP_GATES: 40,      // gates needed to reach full speed and the narrowest gap
    MAX_STEP: 160,       // largest height change from one opening to the next
    EDGE: 60,            // shortest candle above or below an opening
    GATE_POINTS: 1,
    STREAK_STEP: 3,      // tickers in a row for each extra multiplier
    MAX_MULT: 3,
    TICKER_CHANCE: 0.9,
    TICKER_HW: 28,
    TICKER_HH: 14
  };

  /* Ticker pickups. The names are game pieces only; nothing here uses real prices. Chances add up to 1. */
  var TIERS = [
    { id: 'gold', points: 25, chance: 0.07, symbols: ['GLD'] },
    { id: 'index', points: 10, chance: 0.20, symbols: ['SPX', 'QQQ'] },
    { id: 'stock', points: 5, chance: 0.73, symbols: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AMD', 'NFLX', 'AVGO', 'COST', 'JPM'] }
  ];

  /* The falcon's hit area: two circles a little smaller than the drawing, so near misses stay misses. */
  var HIT = [{ dx: -3, dy: 9, r: 17 }, { dx: 4, dy: -13, r: 14 }];     // body, head (wings, tail and beak tip are forgiven)
  var CEILING = 28;
  var BELLY = HIT[0].dy + HIT[0].r;        // how far the hit area reaches below the falcon's centre

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* Small seeded random generator, so a flight can be replayed exactly in tests. */
  function makeRandom(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function birdX(width) { return clamp(width * 0.29, 112, 260); }
  function ramp(n) { return clamp(n / RULES.RAMP_GATES, 0, 1); }
  function speedFor(cleared) { return lerp(RULES.SPEED_START, RULES.SPEED_END, ramp(cleared)); }
  function gapFor(index) { return lerp(RULES.GAP_START, RULES.GAP_END, ramp(index)); }
  function multiplier(streak) { return Math.min(RULES.MAX_MULT, 1 + Math.floor(streak / RULES.STREAK_STEP)); }

  function pickTicker(rnd) {
    var roll = rnd(), sum = 0, tier = TIERS[TIERS.length - 1];
    for (var i = 0; i < TIERS.length; i++) {
      sum += TIERS[i].chance;
      if (roll < sum) { tier = TIERS[i]; break; }
    }
    return { tier: tier.id, points: tier.points, sym: tier.symbols[Math.floor(rnd() * tier.symbols.length)] };
  }

  function addTicker(g, x, y) {
    var t = pickTicker(g.rnd);
    t.id = g.nextId++;
    t.x = x;
    t.y = clamp(y, 44, RULES.FLOOR - 40);
    t.phase = g.rnd() * 6.283;
    t.done = false;
    g.tickers.push(t);
  }

  function addGate(g) {
    var rnd = g.rnd;
    var index = g.made++;
    var gap = gapFor(index);
    var last = g.gates.length ? g.gates[g.gates.length - 1] : null;
    var x = last ? last.x + RULES.SPACING : g.bird.x + RULES.FIRST_GATE;
    var prev = g.lastCy;
    var lo = RULES.EDGE + gap / 2;
    var hi = RULES.FLOOR - RULES.EDGE - gap / 2;
    var cy = 300;
    if (index > 0) {
      /* The openings wander like a price chart: runs in one direction, then a turn. */
      g.trend = g.trend * 0.55 + (rnd() * 2 - 1) * 95;
      var step = clamp(g.trend + (rnd() * 2 - 1) * 70, -RULES.MAX_STEP, RULES.MAX_STEP);
      cy = prev + step;
      if (cy < lo) { cy = lo + (lo - cy) * 0.5; g.trend = Math.abs(g.trend); }
      if (cy > hi) { cy = hi - (cy - hi) * 0.5; g.trend = -Math.abs(g.trend); }
      cy = clamp(cy, lo, hi);
    }
    g.lastCy = cy;
    g.gates.push({
      id: g.nextId++, index: index, x: x, cy: cy, gap: gap,
      up: cy <= prev,                          // opening moved up the screen: a green candle
      wickTop: 10 + rnd() * 22, wickBot: 10 + rnd() * 22,
      capTop: 6 + rnd() * 12, capBot: 4 + rnd() * 8,
      passed: false
    });

    if (index === 0) { addTicker(g, x - 170, 300); return; }
    if (rnd() >= RULES.TICKER_CHANCE) return;
    if (rnd() < 0.35) addTicker(g, x, cy + (rnd() * 2 - 1) * (gap / 2 - 46));
    else addTicker(g, x - RULES.SPACING / 2, (prev + cy) / 2 + (rnd() * 2 - 1) * 70);
  }

  function ensureGates(g) {
    while (!g.gates.length || g.gates[g.gates.length - 1].x < g.width + RULES.SPACING) addGate(g);
  }

  function createGame(opts) {
    opts = opts || {};
    var width = opts.width || 390;
    var g = {
      rnd: makeRandom(opts.seed === undefined ? (Date.now() ^ (Math.random() * 1e9)) : opts.seed),
      width: width,
      phase: 'ready',                          // 'ready' | 'playing' | 'dead'
      time: 0,
      distance: 0,
      bird: { x: birdX(width), y: 300, vy: 0, landed: false },
      gates: [], tickers: [], made: 0, nextId: 1, lastCy: 300, trend: 0,
      score: 0, cleared: 0, streak: 0, bestStreak: 0, caught: []
    };
    ensureGates(g);
    return g;
  }

  /* The screen changed size: keep everything the same distance from the falcon. */
  function resize(g, width) {
    var x = birdX(width);
    var shift = x - g.bird.x;
    g.width = width;
    g.bird.x = x;
    g.gates.forEach(function (q) { q.x += shift; });
    g.tickers.forEach(function (t) { t.x += shift; });
    ensureGates(g);
  }

  function flap(g) {
    if (g.phase === 'dead') return false;
    g.phase = 'playing';
    g.bird.vy = RULES.FLAP;
    return true;
  }

  function circleRect(cx, cy, r, x0, y0, x1, y1) {
    var dx = cx - clamp(cx, x0, x1);
    var dy = cy - clamp(cy, y0, y1);
    return dx * dx + dy * dy < r * r;
  }

  /* The solid parts of one gate as rectangles [x0, y0, x1, y1]: a body and a wick above and below the opening. */
  function gateRects(q) {
    var w = RULES.CANDLE_W / 2, k = RULES.WICK_W / 2;
    var top = q.cy - q.gap / 2, bot = q.cy + q.gap / 2;
    return [
      [q.x - k, -2000, q.x + k, top],
      [q.x - w, q.capTop, q.x + w, top - q.wickTop],
      [q.x - k, bot, q.x + k, RULES.FLOOR],
      [q.x - w, bot + q.wickBot, q.x + w, RULES.FLOOR - q.capBot]
    ];
  }

  function hitsGate(bird, q) {
    if (Math.abs(q.x - bird.x) > 70) return false;
    var rects = gateRects(q);
    for (var c = 0; c < HIT.length; c++) {
      var h = HIT[c];
      for (var i = 0; i < rects.length; i++) {
        var r = rects[i];
        if (circleRect(bird.x + h.dx, bird.y + h.dy, h.r, r[0], r[1], r[2], r[3])) return true;
      }
    }
    return false;
  }

  function touchesTicker(bird, t) {
    for (var c = 0; c < HIT.length; c++) {
      var h = HIT[c];
      if (circleRect(bird.x + h.dx, bird.y + h.dy, h.r + 4, t.x - RULES.TICKER_HW, t.y - RULES.TICKER_HH, t.x + RULES.TICKER_HW, t.y + RULES.TICKER_HH)) return true;
    }
    return false;
  }

  /* Advance the game by dt seconds. Returns what happened: 'gate', 'ticker', 'miss', 'crash', 'land'. */
  function step(g, dt) {
    var events = [];
    var b = g.bird;

    if (g.phase === 'dead') {
      if (!b.landed) {
        b.vy = Math.min(b.vy + RULES.GRAVITY * dt, 760);
        b.y += b.vy * dt;
        if (b.y >= RULES.FLOOR - BELLY) { b.y = RULES.FLOOR - BELLY; b.vy = 0; b.landed = true; events.push({ type: 'land' }); }
      }
      return events;
    }
    if (g.phase !== 'playing') return events;

    var speed = speedFor(g.cleared);
    g.time += dt;
    g.distance += speed * dt;
    b.vy = Math.min(b.vy + RULES.GRAVITY * dt, RULES.MAX_FALL);
    b.y += b.vy * dt;
    if (b.y < CEILING) { b.y = CEILING; if (b.vy < 0) b.vy = 0; }

    var i, q, t;
    for (i = 0; i < g.gates.length; i++) g.gates[i].x -= speed * dt;
    for (i = 0; i < g.tickers.length; i++) g.tickers[i].x -= speed * dt;

    for (i = 0; i < g.tickers.length; i++) {
      t = g.tickers[i];
      if (t.done) continue;
      if (touchesTicker(b, t)) {
        t.done = true;
        g.streak++;
        g.bestStreak = Math.max(g.bestStreak, g.streak);
        var mult = multiplier(g.streak);
        var pts = t.points * mult;
        g.score += pts;
        g.caught.push(t.sym);
        events.push({ type: 'ticker', sym: t.sym, tier: t.tier, points: pts, mult: mult, x: t.x, y: t.y, id: t.id });
      } else if (t.x + RULES.TICKER_HW < b.x - 20) {
        t.done = true;
        t.missed = true;
        if (g.streak > 0) events.push({ type: 'miss', streak: g.streak });
        g.streak = 0;
      }
    }

    for (i = 0; i < g.gates.length; i++) {
      q = g.gates[i];
      if (hitsGate(b, q)) {
        g.phase = 'dead';
        b.vy = Math.min(b.vy, -160);
        events.push({ type: 'crash', into: 'candle', x: b.x, y: b.y });
        return events;
      }
      if (!q.passed && q.x + RULES.CANDLE_W / 2 < b.x - 13) {
        q.passed = true;
        g.cleared++;
        g.score += RULES.GATE_POINTS;
        events.push({ type: 'gate', cleared: g.cleared });
      }
    }

    if (b.y + BELLY >= RULES.FLOOR) {
      g.phase = 'dead';
      b.y = RULES.FLOOR - BELLY - 1;
      b.vy = -220;
      events.push({ type: 'crash', into: 'ground', x: b.x, y: b.y });
      return events;
    }

    g.gates = g.gates.filter(function (v) { return v.x > -90; });
    g.tickers = g.tickers.filter(function (v) { return v.x > -90; });
    ensureGates(g);
    return events;
  }

  return {
    RULES: RULES, TIERS: TIERS, HIT: HIT, CEILING: CEILING,
    createGame: createGame, resize: resize, flap: flap, step: step,
    speedFor: speedFor, gapFor: gapFor, multiplier: multiplier, birdX: birdX,
    gateRects: gateRects, hitsGate: hitsGate, touchesTicker: touchesTicker, makeRandom: makeRandom
  };
});
