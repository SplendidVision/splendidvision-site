/* NVDA World Run: rules only (no drawing). Runs in the browser and in Node.
   Heights are "pixels up"; a candle's walking surface is the top of its body. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NvdaRun = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var C = {
    W: 400,              // logical width of the game
    AXIS: 62,            // price axis on the right
    SLOT: 52,            // width of one candle
    HOME: 150,           // runner's resting screen x (centre)
    HALF_W: 12,
    HEIGHT: 48,
    CLOSE_AT: 0.75,      // live candle locks when its left edge is this many candles ahead
    SECS_START: 0.92,    // seconds each candle stays live at the start
    SECS_END: 0.64,      // ... and at full speed
    RAMP: 90,            // candles needed to reach full speed
    GRAVITY: 1500,
    JUMP_V: 520,         // ground jump, about 90 px high
    AIR_V: 340,          // second jump, about 39 px more
    MAX_FALL_V: 720,
    BOOST: 45,           // forward drift while airborne
    BOOST_MAX: 36,
    CATCH_UP: 34,        // regain ground after being shoved back
    SETTLE: 22,
    STEP: 7,             // ledges this small are walked up
    FALL_SAFE: 136,      // longer than this costs half a heart
    FALL_BIG: 200,       // longer than this costs a whole heart
    UP_MAX: 104,         // tallest rising candle (always climbable with two jumps)
    DOWN_MAX: 232,       // deepest falling candle
    HALVES: 10,          // five hearts
    INVULN: 1.6,
    COYOTE: 0.1,
    BUFFER: 0.13,
    PX_PER_DOLLAR: 26,
    START_PRICE: 180,
    TICK: 0.06,          // seconds between price ticks
    COIN: 10,
    GOLD: 30,
    CHUTES: 3,           // golden parachutes at the start
    CHUTE_MAX: 5,
    CHUTE_EVERY: 100,    // one more for every $100
    CHUTE_FALL: 170      // glide speed
  };

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function top(c) { return Math.max(c.open, c.close); }

  function fallHalves(distance) {
    if (distance > C.FALL_BIG) return 2;
    if (distance > C.FALL_SAFE) return 1;
    return 0;
  }

  function Game(seed) {
    this.rand = mulberry32((seed >>> 0) || 1);
    this.candles = {};
    this.first = 0;
    this.last = -1;
    this.dollars = [];
    this.events = [];
    this.scroll = 0;
    this.time = 0;
    this.locked = 0;
    this.halves = C.HALVES;
    this.score = 0;
    this.grabbed = 0;
    this.over = false;
    this.lastCrash = -9;
    this.chutes = C.CHUTES;
    this.saved = 0;
    this.nextChute = C.CHUTE_EVERY;

    var price = C.START_PRICE * C.PX_PER_DOLLAR;
    var runway = [16, -12, 14, -8];
    for (var i = 0; i < runway.length; i++) {
      var close = price + runway[i];
      this.candles[i] = {
        i: i, open: price, close: close, target: close,
        hi: Math.max(price, close) + 9, lo: Math.min(price, close) - 9,
        acc: 0, locked: true, drift: 0, sigma: 0, kind: 'normal'
      };
      this.last = i;
      price = close;
    }
    this.startLive();

    var y = this.support(C.HOME);
    this.runner = {
      x: C.HOME, y: y, vy: 0, grounded: true, air: 1, apex: y,
      invuln: 0, coyote: 0, buffer: 0, blocked: false, armed: false, open: false
    };
  }

  Game.prototype.gauss = function () {
    var u = 1 - this.rand(), v = this.rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  Game.prototype.secondsPerCandle = function () {
    var k = Math.min(1, this.locked / C.RAMP);
    return C.SECS_START + (C.SECS_END - C.SECS_START) * k;
  };

  Game.prototype.speed = function () { return C.SLOT / this.secondsPerCandle(); };

  /* 0 = just opened, 1 = locked in */
  Game.prototype.liveProgress = function () {
    var ahead = (this.last * C.SLOT - this.scroll - C.HOME) / C.SLOT;
    return Math.max(0, Math.min(1, 1 - (ahead - C.CLOSE_AT)));
  };

  Game.prototype.startLive = function () {
    var i = ++this.last;
    var open = this.candles[i - 1].close;
    var n = this.locked;
    var c = {
      i: i, open: open, close: open, target: open, hi: open, lo: open,
      acc: 0, locked: false, drift: 0, kind: 'normal',
      sigma: n < 6 ? 32 : 42 + 20 * Math.min(1, (n - 6) / 40)
    };
    var r = this.rand();
    if (n >= 8 && i - this.lastCrash > 3 && r < 0.10) {
      c.kind = 'crash'; c.drift = -(150 + this.rand() * 65); c.sigma = 30; this.lastCrash = i;
    } else if (n >= 4 && r > 0.86) {
      c.kind = 'pump'; c.drift = 55 + this.rand() * 45; c.sigma = 28;
    } else if (open < 90 * C.PX_PER_DOLLAR) {
      c.drift = 30;
    }
    this.candles[i] = c;

    var early = n < 5;
    if (this.rand() < (early ? 0.85 : 0.55)) {
      var gold = n >= 7 && this.rand() < 0.16;
      this.dollars.push({
        i: i, gold: gold, taken: false,
        offset: gold ? 153 + this.rand() * 13 : 74 + this.rand() * 40,
        value: gold ? C.GOLD : C.COIN
      });
    }
  };

  Game.prototype.tick = function (c, share) {
    var t = c.target + c.drift * share + c.sigma * Math.sqrt(share) * this.gauss();
    if (t > c.open + C.UP_MAX) t = 2 * (c.open + C.UP_MAX) - t;
    if (t < c.open - C.DOWN_MAX) t = 2 * (c.open - C.DOWN_MAX) - t;
    t = Math.max(c.open - C.DOWN_MAX, Math.min(c.open + C.UP_MAX, t));
    c.target = t;
  };

  Game.prototype.updateLive = function (dt) {
    var c = this.candles[this.last];
    if (this.liveProgress() <= 0) return;
    var secs = this.secondsPerCandle();
    c.acc += dt;
    while (c.acc >= C.TICK) { c.acc -= C.TICK; this.tick(c, C.TICK / secs); }
    c.close += (c.target - c.close) * Math.min(1, dt * 18);
    c.hi = Math.max(c.hi, c.close);
    c.lo = Math.min(c.lo, c.close);
  };

  Game.prototype.lockLive = function () {
    var c = this.candles[this.last];
    c.close = c.target;
    c.hi = Math.max(c.hi, c.close) + this.rand() * 9;
    c.lo = Math.min(c.lo, c.close) - this.rand() * 9;
    c.locked = true;
    this.locked++;
    this.events.push({ type: 'lock', up: c.close >= c.open });
  };

  /* highest candle top under a runner centred at screen x */
  Game.prototype.support = function (x) {
    var left = this.scroll + x - C.HALF_W + 2;
    var right = this.scroll + x + C.HALF_W - 2;
    var best = -Infinity;
    for (var j = Math.floor(left / C.SLOT); j <= Math.floor(right / C.SLOT); j++) {
      var c = this.candles[j];
      if (c) best = Math.max(best, top(c));
    }
    return best;
  };

  Game.prototype.groundJump = function () {
    var r = this.runner;
    r.vy = C.JUMP_V; r.grounded = false; r.apex = r.y; r.air = 1; r.coyote = 0; r.buffer = 0;
    this.events.push({ type: 'jump' });
  };

  Game.prototype.airJump = function () {
    var r = this.runner;
    if (r.vy > 0) {
      r.vy = Math.sqrt(r.vy * r.vy + C.AIR_V * C.AIR_V);
    } else {
      r.vy = C.AIR_V;
      r.apex = r.y;          // braking: the fall is measured again from here
    }
    r.air = 0; r.buffer = 0;
    this.events.push({ type: 'airjump' });
  };

  Game.prototype.press = function () {
    if (this.over) return;
    var r = this.runner;
    if (r.grounded || r.coyote > 0) this.groundJump();
    else if (r.air > 0) this.airJump();
    else r.buffer = C.BUFFER;
  };

  /* Golden parachute: a tap makes it ready. It opens, and is used up, only on a fall that would hurt. */
  Game.prototype.pullChute = function () {
    var r = this.runner;
    if (this.over || r.open || r.armed) return;
    if (this.chutes <= 0) { this.events.push({ type: 'nochute' }); return; }
    r.armed = true;
    this.events.push({ type: 'arm' });
    this.openIfFalling(this.support(r.x));
  };

  Game.prototype.openIfFalling = function (ground) {
    var r = this.runner;
    if (!r.armed || r.grounded || r.vy > 0 || r.invuln > 0 || r.apex - ground <= C.FALL_SAFE) return;
    r.armed = false; r.open = true; this.chutes--;
    r.vy = Math.max(r.vy, -C.CHUTE_FALL);
    this.events.push({ type: 'chute' });
  };

  /* is there a drop in view, or forming, that would hurt? */
  Game.prototype.dropAhead = function () {
    for (var j = Math.floor((this.scroll + this.runner.x) / C.SLOT); j <= this.last; j++) {
      var c = this.candles[j];
      if (!c) continue;
      var next = this.candles[j + 1];
      if (top(c) - (next ? top(next) : c.close) > C.FALL_SAFE) return true;
    }
    return false;
  };

  Game.prototype.hurt = function (halves, why) {
    var lost = Math.min(halves, this.halves);
    this.halves -= lost;
    this.runner.invuln = C.INVULN;
    this.events.push({ type: 'hurt', halves: lost, why: why });
    if (this.halves <= 0) { this.over = true; this.events.push({ type: 'over' }); }
  };

  Game.prototype.land = function (surface) {
    var r = this.runner;
    var distance = r.apex - surface;
    var chuted = r.open;
    r.grounded = true; r.vy = 0; r.air = 1; r.coyote = 0; r.open = false;
    this.events.push({ type: 'land', distance: distance });
    var cost = fallHalves(distance);
    if (cost && chuted) { this.saved++; this.events.push({ type: 'saved' }); }
    else if (cost && r.invuln <= 0) this.hurt(cost, 'fall');
    if (r.buffer > 0 && !this.over) this.groundJump();
  };

  /* how far the current fall would be if it ended on what is below now */
  Game.prototype.pendingFall = function () {
    var r = this.runner;
    if (r.grounded || r.vy > 0) return 0;
    return r.apex - this.support(r.x);
  };

  Game.prototype.respawn = function () {
    var r = this.runner;
    r.x = C.HOME;
    r.y = this.support(C.HOME) + 64;
    r.vy = 0; r.grounded = false; r.air = 1; r.apex = r.y;
    r.coyote = 0; r.buffer = 0; r.blocked = false; r.open = false;
    r.invuln = C.INVULN;
  };

  Game.prototype.step = function (dt) {
    if (this.over) return;
    var r = this.runner;
    var prevRight = this.scroll + r.x + C.HALF_W;
    this.time += dt;
    r.invuln = Math.max(0, r.invuln - dt);
    r.buffer = Math.max(0, r.buffer - dt);

    this.scroll += this.speed() * dt;
    this.updateLive(dt);
    while (this.scroll + C.HOME >= (this.last - C.CLOSE_AT) * C.SLOT) {
      this.lockLive();
      this.startLive();
    }

    // run
    if (!r.grounded) {
      if (r.x < C.HOME + C.BOOST_MAX) r.x = Math.min(C.HOME + C.BOOST_MAX, r.x + C.BOOST * dt);
    } else if (r.x < C.HOME) {
      r.x = Math.min(C.HOME, r.x + C.CATCH_UP * dt);
    } else if (r.x > C.HOME) {
      r.x = Math.max(C.HOME, r.x - C.SETTLE * dt);
    }

    // the side of a taller candle is a wall
    r.blocked = false;
    var right = this.scroll + r.x + C.HALF_W;
    for (var j = Math.ceil((prevRight - 0.01) / C.SLOT); j * C.SLOT < right; j++) {
      var wall = this.candles[j];
      if (wall && top(wall) > r.y + C.STEP) {
        r.x = j * C.SLOT - this.scroll - C.HALF_W;
        r.blocked = true;
        break;
      }
    }

    // stand, drop or fly
    var ground = this.support(r.x);
    if (r.grounded) {
      if (ground >= r.y - C.STEP) {
        r.y = ground;
      } else {
        r.grounded = false; r.vy = 0; r.apex = r.y; r.coyote = C.COYOTE; r.air = 1;
      }
    }
    if (!r.grounded) {
      r.coyote = Math.max(0, r.coyote - dt);
      this.openIfFalling(ground);
      r.vy = Math.max(r.open ? -C.CHUTE_FALL : -C.MAX_FALL_V, r.vy - C.GRAVITY * dt);
      var ny = r.y + r.vy * dt;
      if (ny <= ground) {
        r.y = ground;
        r.apex = Math.max(r.apex, r.y);
        if (r.vy <= 0) this.land(ground);
      } else {
        r.y = ny;
        r.apex = Math.max(r.apex, r.y);
      }
    }
    if (this.over) return;

    // dollar signs hover above their candle and move with it
    var rx = this.scroll + r.x;
    for (var k = 0; k < this.dollars.length; k++) {
      var d = this.dollars[k];
      if (d.taken) continue;
      var dc = this.candles[d.i];
      if (!dc) continue;
      var cx = d.i * C.SLOT + C.SLOT / 2;
      var cy = top(dc) + d.offset;
      if (Math.abs(cx - rx) < C.HALF_W + 11 && cy > r.y - 9 && cy < r.y + C.HEIGHT + 9) {
        d.taken = true;
        this.score += d.value;
        this.grabbed++;
        this.events.push({ type: 'dollar', value: d.value, gold: d.gold, x: cx - this.scroll, y: cy });
        while (this.score >= this.nextChute) {
          this.nextChute += C.CHUTE_EVERY;
          if (this.chutes < C.CHUTE_MAX) { this.chutes++; this.events.push({ type: 'bonus' }); }
        }
      }
    }

    // shoved off the left side
    if (r.x < C.HALF_W * 0.4) {
      this.hurt(2, 'pushed');
      if (!this.over) this.respawn();
    }

    // forget what has scrolled away
    while ((this.first + 2) * C.SLOT < this.scroll) { delete this.candles[this.first]; this.first++; }
    if (this.dollars.length && this.dollars[0].i < this.first) this.dollars.shift();
  };

  return {
    C: C,
    top: top,
    fallHalves: fallHalves,
    create: function (seed) { return new Game(seed); }
  };
});
