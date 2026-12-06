/* SPX Outbreak: the rules of the game, with no drawing, sound or page code, so they can be tested on their own.
   World units: the play field is as wide and tall as the screen allows, with the ship fixed in the middle.
   All tuning lives in RULES, TIERS and the wave functions. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpxCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var RULES = {
    SHORT_SIDE: 520,        // the shorter side of the screen is this many world units
    MAX_RATIO: 2.2,         // the field is never stretched longer than this many times its short side

    SHIP_R: 17,             // the ship's hit circle (the drawing is a little bigger, so near misses stay misses)
    TURN_RATE_AIM: 7.0,     // radians per second when following a mouse or finger
    TURN_RATE_KEYS: 5.0,    // radians per second on the arrow keys
    FIRE_COOLDOWN: 0.2,     // seconds between shots
    MAX_BULLETS: 10,
    BULLET_SPEED: 600,
    BULLET_LIFE: 1.15,
    BULLET_R: 3,
    MUZZLE: 50,             // distance from the ship's centre to the gun

    LIVES: 3,
    MAX_LIVES: 5,
    EXTRA_LIFE_EVERY: 5000, // points
    SHIELD_TIME: 2.4,       // seconds of protection after a hit and at the start of the game
    SHOCK_R: 150,           // a hit clears every virus this close to the ship

    SPEED_START: 34,        // wave 1 base speed (world units per second)
    SPEED_END: 100,          // base speed from RAMP_WAVES on: it never gets faster than this
    RAMP_WAVES: 18,
    STEER: 0.85,            // how quickly a virus turns towards the ship (per second)
    AIM_SPREAD: 0.3,        // radians: how far off the ship a new virus may first head
    SPLIT_SPREAD: 0.55,     // radians: the two halves of a virus fly apart by this much

    BUDGET_START: 6,        // "pops" in wave 1: shots it takes to clear it if every shot hits
    BUDGET_PER_WAVE: 3.5,
    BUDGET_CAP: 60,         // the wave stops getting longer here
    INTERVAL_START: 1.7,    // seconds between new viruses
    INTERVAL_END: 0.6,
    FIRST_SPAWN: 0.9,       // seconds after a wave starts
    WAVE_BREAK: 2.0,        // seconds between waves
    MAX_VIRUSES: 48,        // most on screen at once
    HUGE_EXTRA_EVERY: 5     // one more huge virus is allowed every this many waves after they appear
  };

  /* Virus sizes. radius is the drawn radius; hit is the radius of the hit circle (the spikes are forgiven).
     Nothing is ever larger than the last tier: that is the size cap. */
  var TIERS = [
    null,
    { tier: 1, radius: 15, hit: 13, points: 100, speed: 1.3,  unlock: 1, weight: 4,   pops: 1,  name: 'small' },
    { tier: 2, radius: 24, hit: 20, points: 60,  speed: 1.0,  unlock: 2, weight: 3,   pops: 3,  name: 'medium' },
    { tier: 3, radius: 36, hit: 30, points: 40,  speed: 0.78, unlock: 4, weight: 2.5, pops: 7,  name: 'large' },
    { tier: 4, radius: 50, hit: 42, points: 25,  speed: 0.62, unlock: 7, weight: 2,   pops: 15, name: 'huge' }
  ];
  var MAX_TIER = TIERS.length - 1;
  var RADIUS_CAP = TIERS[MAX_TIER].radius;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function wrapAngle(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }

  /* Small seeded random generator, so a game can be replayed exactly in tests. */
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

  /* ---------- Waves ---------- */
  function ramp(wave) { return clamp((wave - 1) / (RULES.RAMP_WAVES - 1), 0, 1); }
  function baseSpeed(wave) { return lerp(RULES.SPEED_START, RULES.SPEED_END, ramp(wave)); }
  function speedFor(wave, tier) { return baseSpeed(wave) * TIERS[tier].speed; }
  function intervalFor(wave) { return lerp(RULES.INTERVAL_START, RULES.INTERVAL_END, ramp(wave)); }
  function budgetFor(wave) { return Math.floor(Math.min(RULES.BUDGET_CAP, RULES.BUDGET_START + RULES.BUDGET_PER_WAVE * (wave - 1))); }
  function maxTierFor(wave) {
    var top = 1;
    for (var t = 1; t <= MAX_TIER; t++) if (wave >= TIERS[t].unlock) top = t;
    return top;
  }
  function hugeAllowed(wave) {
    var u = TIERS[MAX_TIER].unlock;
    return wave < u ? 0 : 1 + Math.floor((wave - u) / RULES.HUGE_EXTRA_EVERY);
  }

  /* The sizes of the viruses that will come in a wave, in the order they arrive. The first time a new size is allowed,
     one of them is sure to be in the wave, so the player sees it grow. Smaller ones are more common. */
  function planWave(wave, rnd) {
    var budget = budgetFor(wave), top = maxTierFor(wave), plan = [], hugeLeft = hugeAllowed(wave), t;
    if (top > 1 && wave === TIERS[top].unlock) {
      plan.push(top);
      budget -= TIERS[top].pops;
      if (top === MAX_TIER) hugeLeft--;
    }
    var guard = 0;
    while (budget > 0 && guard++ < 200) {
      var pool = [], total = 0;
      for (t = 1; t <= top; t++) {
        if (TIERS[t].pops > budget && t > 1) continue;
        if (t === MAX_TIER && hugeLeft <= 0) continue;
        pool.push(t); total += TIERS[t].weight;
      }
      var roll = rnd() * total, pick = pool[0];
      for (var i = 0; i < pool.length; i++) { roll -= TIERS[pool[i]].weight; if (roll < 0) { pick = pool[i]; break; } }
      if (pick === MAX_TIER) hugeLeft--;
      plan.push(pick);
      budget -= TIERS[pick].pops;
    }
    for (var k = plan.length - 1; k > 0; k--) {          // shuffle, but keep the new size from always arriving first
      var j = Math.floor(rnd() * (k + 1)), tmp = plan[k]; plan[k] = plan[j]; plan[j] = tmp;
    }
    return plan;
  }

  /* ---------- The game ---------- */
  function createGame(opts) {
    opts = opts || {};
    var w = opts.width || 390, h = opts.height || 640;
    var g = {
      rnd: makeRandom(opts.seed === undefined ? (Date.now() ^ (Math.random() * 1e9)) : opts.seed),
      width: w, height: h,
      phase: 'playing',                    // 'playing' | 'dead'
      time: 0,
      ship: { x: w / 2, y: h / 2, angle: -Math.PI / 2, shield: RULES.SHIELD_TIME, cooldown: 0 },
      input: { aim: null, turn: 0, fire: false },
      bullets: [], viruses: [], nextId: 1,
      wave: 0, queue: [], spawnTimer: 0, breakTimer: 0.6, waveActive: false, waveName: 0,
      score: 0, lives: opts.lives || RULES.LIVES, nextLifeAt: RULES.EXTRA_LIFE_EVERY,
      stats: { shots: 0, hits: 0, popped: 0, byTier: [0, 0, 0, 0, 0], shipHits: 0, bestWave: 0 }
    };
    return g;
  }

  /* The screen changed size: the ship stays in the middle and everything keeps its distance from it. */
  function resize(g, w, h) {
    var dx = w / 2 - g.ship.x, dy = h / 2 - g.ship.y;
    g.width = w; g.height = h; g.ship.x = w / 2; g.ship.y = h / 2;
    g.bullets.forEach(function (b) { b.x += dx; b.y += dy; });
    g.viruses.forEach(function (v) { v.x += dx; v.y += dy; });
  }

  function aim(g, angle) { g.input.aim = angle; }
  function turn(g, dir) { g.input.turn = dir; if (dir) g.input.aim = null; }
  function fire(g, on) { g.input.fire = !!on; }

  function newVirus(g, tier, x, y, heading, speed, entry) {
    var T = TIERS[tier];
    var v = {
      id: g.nextId++, tier: tier, x: x, y: y, r: T.hit, radius: T.radius,
      speed: speed, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed,
      angle: g.rnd() * 6.2832, spin: (g.rnd() - 0.5) * 1.1, variant: Math.floor(g.rnd() * 3),
      age: 0, entering: !!entry
    };
    g.viruses.push(v);
    return v;
  }

  /* A new virus arrives from just outside the screen, somewhere round the edge, heading roughly for the ship. */
  function spawnParent(g, tier) {
    var T = TIERS[tier], pad = T.radius + 24, w = g.width, h = g.height;
    var perim = 2 * (w + h), p = g.rnd() * perim, x, y;
    if (p < w) { x = p; y = -pad; }
    else if (p < w + h) { x = w + pad; y = p - w; }
    else if (p < 2 * w + h) { x = p - w - h; y = h + pad; }
    else { x = -pad; y = p - 2 * w - h; }
    var toShip = Math.atan2(g.ship.y - y, g.ship.x - x);
    var heading = toShip + (g.rnd() * 2 - 1) * RULES.AIM_SPREAD;
    return newVirus(g, tier, x, y, heading, speedFor(g.wave, tier), true);
  }

  function award(g, points, events) {
    g.score += points;
    while (g.score >= g.nextLifeAt) {
      g.nextLifeAt += RULES.EXTRA_LIFE_EVERY;
      if (g.lives < RULES.MAX_LIVES) { g.lives++; events.push({ type: 'extraLife', lives: g.lives }); }
    }
  }

  /* A shot virus bursts. Anything bigger than the smallest size breaks into two pieces of the next size down. */
  function pop(g, v, events, hitAngle) {
    var T = TIERS[v.tier];
    g.stats.hits++; g.stats.popped++; g.stats.byTier[v.tier]++;
    award(g, T.points, events);
    var split = v.tier > 1;
    events.push({ type: 'pop', x: v.x, y: v.y, tier: v.tier, radius: v.radius, points: T.points, split: split, id: v.id });
    if (!split) return;
    var heading = Math.atan2(v.vy, v.vx), side = hitAngle === undefined ? heading + Math.PI / 2 : hitAngle + Math.PI / 2;
    var nx = Math.cos(side), ny = Math.sin(side), off = TIERS[v.tier - 1].radius * 0.7;
    for (var s = -1; s <= 1; s += 2) {
      var c = newVirus(g, v.tier - 1, v.x + nx * off * s, v.y + ny * off * s, heading + s * RULES.SPLIT_SPREAD * (0.8 + g.rnd() * 0.4), speedFor(g.wave, v.tier - 1), false);
      c.age = 0;
      c.fresh = 0.18;                       // a moment of grace so a piece cannot be hit by the shot that made it
    }
  }

  /* Removed without points or pieces: used when a hit clears the area round the ship. */
  function clearVirus(g, v, events, why) {
    events.push({ type: 'burst', x: v.x, y: v.y, tier: v.tier, radius: v.radius, why: why });
  }

  function startWave(g, events) {
    g.wave++;
    g.stats.bestWave = Math.max(g.stats.bestWave, g.wave);
    g.queue = planWave(g.wave, g.rnd);
    g.spawnTimer = RULES.FIRST_SPAWN;
    g.waveActive = true;
    events.push({ type: 'wave', wave: g.wave, count: g.queue.length, top: maxTierFor(g.wave), fresh: g.wave === TIERS[maxTierFor(g.wave)].unlock && g.wave > 1 });
  }

  /* Advance the game by dt seconds. Returns what happened: 'shot', 'pop', 'burst', 'shipHit', 'bash', 'wave', 'waveClear', 'extraLife', 'gameover'. */
  function step(g, dt) {
    var events = [];
    if (g.phase !== 'playing') return events;
    var S = g.ship, inp = g.input, i, j, v, b;
    g.time += dt;

    /* the ship turns */
    if (inp.aim !== null && inp.aim !== undefined) {
      var diff = wrapAngle(inp.aim - S.angle), maxTurn = RULES.TURN_RATE_AIM * dt;
      S.angle = wrapAngle(S.angle + clamp(diff, -maxTurn, maxTurn));
    } else if (inp.turn) {
      S.angle = wrapAngle(S.angle + inp.turn * RULES.TURN_RATE_KEYS * dt);
    }
    S.cooldown -= dt;
    if (S.shield > 0) S.shield -= dt;

    /* and fires */
    if (inp.fire && S.cooldown <= 0 && g.bullets.length < RULES.MAX_BULLETS) {
      S.cooldown = RULES.FIRE_COOLDOWN;
      g.stats.shots++;
      var ca = Math.cos(S.angle), sa = Math.sin(S.angle);
      g.bullets.push({ x: S.x + ca * RULES.MUZZLE, y: S.y + sa * RULES.MUZZLE, vx: ca * RULES.BULLET_SPEED, vy: sa * RULES.BULLET_SPEED, life: RULES.BULLET_LIFE, angle: S.angle });
      events.push({ type: 'shot', x: S.x + ca * RULES.MUZZLE, y: S.y + sa * RULES.MUZZLE, angle: S.angle });
    }

    /* waves: a short pause, then viruses arrive one by one; the wave is over when all have been shot */
    if (!g.waveActive) {
      g.breakTimer -= dt;
      if (g.breakTimer <= 0) startWave(g, events);
    } else {
      if (g.queue.length) {
        g.spawnTimer -= dt;
        if (g.spawnTimer <= 0 && g.viruses.length < RULES.MAX_VIRUSES) {
          spawnParent(g, g.queue.shift());
          g.spawnTimer = intervalFor(g.wave) * (0.75 + g.rnd() * 0.5);
        }
      } else if (!g.viruses.length) {
        g.waveActive = false;
        g.breakTimer = RULES.WAVE_BREAK;
        events.push({ type: 'waveClear', wave: g.wave });
      }
    }

    /* bullets fly */
    for (i = 0; i < g.bullets.length; i++) {
      b = g.bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    }
    g.bullets = g.bullets.filter(function (q) { return q.life > 0 && q.x > -30 && q.x < g.width + 30 && q.y > -30 && q.y < g.height + 30; });

    /* viruses drift in, curving towards the ship */
    var k = Math.min(1, RULES.STEER * dt);
    for (i = 0; i < g.viruses.length; i++) {
      v = g.viruses[i];
      var dx = S.x - v.x, dy = S.y - v.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      v.vx += (dx / d * v.speed - v.vx) * k;
      v.vy += (dy / d * v.speed - v.vy) * k;
      v.x += v.vx * dt; v.y += v.vy * dt;
      v.angle += v.spin * dt; v.age += dt;
      if (v.fresh > 0) v.fresh -= dt;
      if (v.entering && v.x > 0 && v.x < g.width && v.y > 0 && v.y < g.height) v.entering = false;   // fully on the field now
    }

    /* shots hit viruses (a piece cannot be hit in its first moments, so one shot never pops a virus and its children) */
    var born = [];
    for (i = 0; i < g.bullets.length; i++) {
      b = g.bullets[i];
      for (j = 0; j < g.viruses.length; j++) {
        v = g.viruses[j];
        if (v.dead || v.fresh > 0 || v.entering) continue;      // not hittable while its centre is still off the screen
        var bx = b.x - v.x, by = b.y - v.y, rr = v.r + RULES.BULLET_R;
        if (bx * bx + by * by < rr * rr) { b.life = 0; v.dead = true; born.push([v, Math.atan2(b.vy, b.vx)]); break; }
      }
    }
    for (i = 0; i < born.length; i++) pop(g, born[i][0], events, born[i][1]);
    g.bullets = g.bullets.filter(function (q) { return q.life > 0; });
    g.viruses = g.viruses.filter(function (q) { return !q.dead; });

    /* a virus reaching the ship */
    for (i = 0; i < g.viruses.length; i++) {
      v = g.viruses[i];
      var sx = v.x - S.x, sy = v.y - S.y, rs = v.r + RULES.SHIP_R;
      if (sx * sx + sy * sy >= rs * rs) continue;
      if (S.shield > 0) {                                  // inside the shield a virus just bursts
        v.dead = true; clearVirus(g, v, events, 'bash');
        events.push({ type: 'bash', x: v.x, y: v.y });
        continue;
      }
      g.lives--; g.stats.shipHits++;
      S.shield = RULES.SHIELD_TIME;
      events.push({ type: 'shipHit', lives: g.lives, x: S.x, y: S.y, from: Math.atan2(sy, sx) });
      for (j = 0; j < g.viruses.length; j++) {
        var o = g.viruses[j], ox = o.x - S.x, oy = o.y - S.y;
        if (!o.dead && ox * ox + oy * oy < (RULES.SHOCK_R + o.r) * (RULES.SHOCK_R + o.r)) { o.dead = true; clearVirus(g, o, events, 'shock'); }
      }
      if (g.lives <= 0) { g.phase = 'dead'; events.push({ type: 'gameover', score: g.score, wave: g.wave }); }
      break;
    }
    g.viruses = g.viruses.filter(function (q) { return !q.dead; });
    return events;
  }

  function accuracy(g) { return g.stats.shots ? g.stats.hits / g.stats.shots : 0; }

  /* The angle that puts a shot on a moving virus (used by the opening screen's self-playing demo). */
  function leadAngle(g, v) {
    var px = v.x - g.ship.x, py = v.y - g.ship.y, s = RULES.BULLET_SPEED;
    var A = v.vx * v.vx + v.vy * v.vy - s * s, B = 2 * (px * v.vx + py * v.vy), C = px * px + py * py, t = 0, disc = B * B - 4 * A * C;
    if (Math.abs(A) < 1e-9) t = B ? -C / B : 0;
    else if (disc >= 0) {
      var t1 = (-B - Math.sqrt(disc)) / (2 * A), t2 = (-B + Math.sqrt(disc)) / (2 * A);
      t = Math.min(t1 > 0 ? t1 : 1e9, t2 > 0 ? t2 : 1e9);
    }
    if (!(t > 0 && t < 3)) t = 0;
    return Math.atan2(py + v.vy * t, px + v.vx * t);
  }

  return {
    RULES: RULES, TIERS: TIERS, MAX_TIER: MAX_TIER, RADIUS_CAP: RADIUS_CAP,
    createGame: createGame, resize: resize, step: step, aim: aim, turn: turn, fire: fire,
    speedFor: speedFor, baseSpeed: baseSpeed, intervalFor: intervalFor, budgetFor: budgetFor, maxTierFor: maxTierFor,
    hugeAllowed: hugeAllowed, planWave: planWave, accuracy: accuracy, leadAngle: leadAngle, makeRandom: makeRandom, wrapAngle: wrapAngle
  };
});
