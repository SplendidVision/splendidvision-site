/* NVDA World Run: drawing, input and sound. Rules live in nvda-run-core.js. */
(function () {
  'use strict';

  var N = window.NvdaRun, C = N.C;
  var cv = document.getElementById('game');
  var ctx = cv.getContext('2d');
  var stage = document.getElementById('stage');
  var $ = function (id) { return document.getElementById(id); };
  var FONT = '"Press Start 2P", "Courier New", monospace';
  var UP = '#2fd08a', DOWN = '#f4566e', GOLD = '#ffd35a';

  var H = 700, scale = 1, dpr = 1;
  var BAR = 78, CH = H - BAR;          // parachute tap area under the chart
  var chuteBtn = $('chute'), chuteLabel = '';
  var stageShare = 1;                  // how much of the game is on screen
  var game = N.create(seed());
  var mode = 'title';
  var cam = game.runner.y;
  var floats = [], sparks = [], shake = 0, flash = 0, overAt = 0, clock = 0;

  function seed() { return (Math.random() * 4294967295) >>> 0; }
  function load(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { /* private mode */ } }
  function track(name, params) {
    try { if (window.svAnalytics && window.svAnalytics.track) window.svAnalytics.track(name, params); } catch (e) { /* never break the game */ }
  }
  var best = +load('sv_nvdarun_best', 0) || 0;
  var soundOn = load('sv_nvdarun_sound', '1') !== '0';

  /* ---------- the runner, drawn as 8-bit art ---------- */
  var PAL = {
    H: '#d3d6db', h: '#989ea8', S: '#e6b48c', s: '#c58e68', G: '#2b2f37', W: '#e9f4ff',
    E: '#17181b', M: '#8d4a3c', T: '#ffffff', J: '#17181e', j: '#474c59', Z: '#c3c9d3',
    P: '#2b303c', p: '#1d212a', B: '#0d0e12', b: '#5a606c', F: '#7d8491'
  };
  var HEAD = [
    '.....hHHHH......',
    '...hHHHHHHHHh...',
    '..hHHHHHHHHHHH..',
    '..hHHHhhSSHHHH..',
    '..hHHhSSSSSSHH..',
    '..hhGGGGGGGGGGG.',
    '..hhSsGWEGSGWEG.',
    '...hSSSFFSSSFFS.',
    '....SSSSSSSSsS..',
    '....sSSSMTTTSS..',
    '.....sSSSSSSS...'
  ];
  var TORSO = [
    '...JJJjsSSsJJ...',
    '..JJjJJjSZJJJJ..',
    '.JJJjJJJJZJJjJJ.',
    '.JJJjJJJJZJJjJJ.',
    '.JJ.jJJJJZJJ.JJ.',
    '.SS.jjjJJZJj.SS.',
    '....JJJJJZJJ....',
    '....jjjJJJJj....'
  ];
  var TORSO_JUMP = [
    '...JJJjsSSsJJ.SS',
    '..JJjJJjSZJJJJJJ',
    '.JJJjJJJJZJJjJJ.',
    '.JJJjJJJJZJJ....',
    '.JJ.jJJJJZJJ....',
    '.SS.jjjJJZJj....',
    '....JJJJJZJJ....',
    '....jjjJJJJj....'
  ];
  var LEGS = {
    a: ['....PPPPPPPP....', '...ppp....PPP...', '..ppp......PPP..', '.bpp........PP..', '.BB.........BBb.'],
    b: ['....PPPPPPPP....', '.....ppPPPP.....', '....bpp.PPP.....', '....BB...PP.....', '.........BBb....'],
    c: ['....PPPPPPPP....', '...PPP....ppp...', '..PPP......ppp..', '.bPP........pp..', '.BB.........BBb.'],
    d: ['....PPPPPPPP....', '.....PPpppp.....', '.....PPP.ppb....', '.....PP...BB....', '....BBb.........'],
    stand: ['....PPPPPPPP....', '....PPP..PPP....', '....PPP..PPP....', '....PPP..PPP....', '....BBBb.BBBb...'],
    jump: ['....PPPPPPPP....', '...PPPP..PPPPP..', '..bPP......PPBb.', '..BB........BB..', '................']
  };

  function sprite(rows) {
    var w = 18, h = rows.length + 2;
    var s = document.createElement('canvas');
    s.width = w * 2; s.height = h * 2;
    var g = s.getContext('2d');
    var at = function (x, y) { var r = rows[y]; return r && r[x] && r[x] !== '.' ? r[x] : null; };
    for (var y = -1; y <= rows.length; y++) {
      for (var x = -1; x <= 16; x++) {
        var ch = at(x, y);
        if (ch) g.fillStyle = PAL[ch];
        // leave narrow gaps (between legs, under arms) open
        else if (y > HEAD.length && (at(x - 1, y) || at(x - 2, y)) && (at(x + 1, y) || at(x + 2, y))) continue;
        else if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) g.fillStyle = 'rgba(214,236,224,.72)';
        else continue;
        g.fillRect((x + 1) * 2, (y + 1) * 2, 2, 2);
      }
    }
    return s;
  }
  var FRAMES = {
    stand: sprite(HEAD.concat(TORSO, LEGS.stand)),
    jump: sprite(HEAD.concat(TORSO_JUMP, LEGS.jump)),
    run: ['a', 'b', 'c', 'd'].map(function (k) { return sprite(HEAD.concat(TORSO, LEGS[k])); })
  };

  /* ---------- sound (synthesized) ---------- */
  var ac = null;
  function audio() {
    if (!soundOn) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
    } catch (e) { ac = null; }
  }
  function tone(f0, f1, dur, type, vol, delay) {
    if (!soundOn || !ac) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }

  /* ---------- screen ---------- */
  function resize() {
    var vw = stage.clientWidth, vh = stage.clientHeight;
    if (!vw || !vh) return;
    stage.classList.toggle('short', vh < 700);
    stage.classList.toggle('tiny', vh < 470);
    scale = Math.min(vw / C.W, vh / 600);
    H = Math.max(600, Math.min(820, vh / scale));
    CH = H - BAR;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    var cssW = C.W * scale, cssH = H * scale;
    cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    $('frame').style.width = cssW + 'px'; $('frame').style.height = cssH + 'px';
    var s = chuteBtn.style;
    s.left = s.right = s.bottom = 8 * scale + 'px';
    s.height = (BAR - 16) * scale + 'px';
    s.fontSize = 11 * scale + 'px';
  }

  function sy(h) { return CH * 0.58 - (h - cam); }
  function price(h) { return h / C.PX_PER_DOLLAR; }

  function follow(dt) {
    var r = game.runner, live = game.candles[game.last];
    var target = r.y * 0.7 + N.top(live) * 0.3;
    cam += (target - cam) * Math.min(1, dt * 3.2);
    // never let the runner leave the picture
    cam = Math.min(cam, r.y + CH * 0.22);
    cam = Math.max(cam, r.y - CH * 0.30);
  }

  function drawChart() {
    var chartW = C.W - C.AXIS;
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0b1018'); bg.addColorStop(1, '#07090e');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, C.W, H);

    var gridStep = C.PX_PER_DOLLAR * 2;
    var lo = cam - H * 0.4 - gridStep, hi = cam + H * 0.6 + gridStep;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(140,165,200,.10)';
    for (var g = Math.floor(lo / gridStep) * gridStep; g < hi; g += gridStep) {
      var y = Math.round(sy(g)) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(chartW, y); ctx.stroke();
    }
    for (var v = -(game.scroll % (C.SLOT * 4)); v < chartW; v += C.SLOT * 4) {
      ctx.beginPath(); ctx.moveTo(Math.round(v) + 0.5, 0); ctx.lineTo(Math.round(v) + 0.5, H); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(130,220,140,.11)';
    ctx.font = '34px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText('NVDA', chartW / 2, CH * 0.27);
    ctx.font = '10px ' + FONT;
    ctx.fillText('SIMULATED', chartW / 2, CH * 0.27 + 22);
  }

  function drawCandles() {
    var chartW = C.W - C.AXIS;
    var from = Math.floor(game.scroll / C.SLOT) - 1;
    for (var i = from; i <= game.last; i++) {
      var c = game.candles[i];
      if (!c) continue;
      var x = i * C.SLOT - game.scroll;
      if (x > chartW) continue;
      var up = c.close >= c.open, col = up ? UP : DOWN;
      var yTop = sy(N.top(c)), yBot = sy(Math.min(c.open, c.close));
      var live = i === game.last;

      // solid ground below the surface
      var shade = ctx.createLinearGradient(0, yTop, 0, yTop + 260);
      shade.addColorStop(0, up ? 'rgba(47,208,138,.20)' : 'rgba(244,86,110,.20)');
      shade.addColorStop(1, 'rgba(90,110,140,.04)');
      ctx.fillStyle = shade; ctx.fillRect(x, yTop, C.SLOT, H - yTop);

      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.globalAlpha = 0.65;
      ctx.beginPath(); ctx.moveTo(x + C.SLOT / 2, sy(c.hi)); ctx.lineTo(x + C.SLOT / 2, sy(c.lo)); ctx.stroke();
      ctx.globalAlpha = 1;

      var bh = Math.max(4, yBot - yTop);
      ctx.fillStyle = col; ctx.fillRect(x + 4, yTop, C.SLOT - 8, bh);
      ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(x + C.SLOT - 14, yTop, 10, bh);
      ctx.fillStyle = up ? '#a8f5d0' : '#ffb3be'; ctx.fillRect(x + 0.5, yTop, C.SLOT - 1, 3);

      if (live) {
        var p = game.liveProgress();
        ctx.save();
        ctx.shadowColor = col; ctx.shadowBlur = 14;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.55 + 0.45 * Math.sin(clock * 11);
        ctx.strokeRect(x + 3, yTop - 1, C.SLOT - 6, bh + 2);
        ctx.restore();
        // time left before this candle locks
        var by = Math.max(yBot, sy(c.lo)) + 10;
        ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(x + 6, by, C.SLOT - 12, 5);
        ctx.fillStyle = '#fff'; ctx.fillRect(x + 6, by, (C.SLOT - 12) * (1 - p), 5);
        ctx.font = '7px ' + FONT; ctx.textAlign = 'center';
        ctx.fillText('LIVE', x + C.SLOT / 2, by + 17);
      }
    }
  }

  function drawDollar(x, y, gold, t) {
    var wob = Math.abs(Math.cos(t * 3));
    ctx.save();
    ctx.translate(x, y + Math.sin(t * 4) * 2);
    ctx.shadowColor = gold ? GOLD : '#7dffb0'; ctx.shadowBlur = 12;
    ctx.scale(0.55 + 0.45 * wob, 1);
    ctx.fillStyle = gold ? GOLD : '#4fe08f';
    ctx.beginPath(); ctx.arc(0, 0, gold ? 13 : 11, 0, 6.2832); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = gold ? '#8a5d00' : '#0b6b3c'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = gold ? '#6a4500' : '#063f23';
    ctx.font = 'bold ' + (gold ? 18 : 15) + 'px Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, 1);
    ctx.restore();
  }

  function drawDollars() {
    game.dollars.forEach(function (d) {
      var c = game.candles[d.i];
      if (d.taken || !c) return;
      var x = d.i * C.SLOT + C.SLOT / 2 - game.scroll;
      if (x > C.W - C.AXIS - 4) return;
      drawDollar(x, sy(N.top(c) + d.offset), d.gold, clock + d.i);
    });
  }

  function drawCanopy(x, y) {
    ctx.save();
    ctx.translate(x, y - 40);
    ctx.rotate(Math.sin(clock * 5) * 0.07);
    ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 1.2;
    [-34, -12, 12, 34].forEach(function (dx) { ctx.beginPath(); ctx.moveTo(dx * 0.22, 6); ctx.lineTo(dx, -42); ctx.stroke(); });
    ctx.shadowColor = GOLD; ctx.shadowBlur = 16;
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.moveTo(-36, -42); ctx.bezierCurveTo(-34, -84, 34, -84, 36, -42);
    ctx.quadraticCurveTo(24, -50, 12, -42); ctx.quadraticCurveTo(0, -50, -12, -42); ctx.quadraticCurveTo(-24, -50, -36, -42);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#d89a14';
    ctx.beginPath(); ctx.moveTo(-12, -42); ctx.quadraticCurveTo(-11, -66, 0, -73.5); ctx.quadraticCurveTo(11, -66, 12, -42);
    ctx.quadraticCurveTo(0, -50, -12, -42); ctx.fill();
    ctx.fillStyle = '#6a4500'; ctx.font = 'bold 13px Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('$', 0, -53);
    ctx.restore();
  }

  function drawRunner() {
    var r = game.runner;
    if (r.open) drawCanopy(r.x, sy(r.y));
    if (r.invuln > 0 && Math.floor(clock * 14) % 2 === 0) ctx.globalAlpha = 0.35;
    var img = !r.grounded ? FRAMES.jump
      : mode === 'title' ? FRAMES.stand
      : FRAMES.run[Math.floor((r.blocked ? clock * 16 : game.scroll / 8)) % 4];
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(r.x, sy(r.y));
    if (r.blocked) ctx.rotate(-0.12);
    ctx.drawImage(img, -img.width * 0.575, -img.height * 1.15 + 2, img.width * 1.15, img.height * 1.15);
    ctx.restore();
    ctx.globalAlpha = 1;
    if (r.armed) {             // packed and ready
      ctx.fillStyle = GOLD; ctx.fillRect(r.x - 22, sy(r.y) - 32, 9, 17);
      ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 1.5; ctx.strokeRect(r.x - 22, sy(r.y) - 32, 9, 17);
    }

    var fall = r.open ? 0 : game.pendingFall();
    if (fall > C.FALL_SAFE) {
      var y = sy(r.y) - 68;
      ctx.textAlign = 'center';
      ctx.fillStyle = fall > C.FALL_BIG ? DOWN : GOLD;
      ctx.font = '16px ' + FONT; ctx.fillText('!', r.x, y);
      var tip = game.chutes > 0 && !r.armed ? 'TAP PARACHUTE' : r.air > 0 ? 'BRAKE NEAR GROUND' : '';
      if (tip) { ctx.font = '7px ' + FONT; ctx.fillStyle = '#fff'; ctx.fillText(tip, Math.max(64, r.x), y - 20); }
    }
  }

  function drawAxis() {
    var x = C.W - C.AXIS;
    ctx.fillStyle = '#0d131d'; ctx.fillRect(x, 0, C.AXIS, H);
    ctx.fillStyle = 'rgba(140,165,200,.28)'; ctx.fillRect(x, 0, 1, H);
    var step = C.PX_PER_DOLLAR * 2;
    var lo = cam - H * 0.4 - step, hi = cam + H * 0.6 + step;
    ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8393ab';
    for (var g = Math.floor(lo / step) * step; g < hi; g += step) {
      var y = sy(g);
      if (y < 70 || y > CH - 8) continue;
      ctx.fillText(price(g).toFixed(2), x + 8, y);
    }
    // the last price follows the live candle
    var c = game.candles[game.last], col = c.close >= c.open ? UP : DOWN;
    var ly = Math.max(78, Math.min(CH - 14, sy(c.close)));
    ctx.save();
    ctx.setLineDash([3, 4]); ctx.strokeStyle = col; ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.moveTo(0, sy(c.close)); ctx.lineTo(x, sy(c.close)); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(x - 7, ly); ctx.lineTo(x + 1, ly - 11); ctx.lineTo(C.W, ly - 11);
    ctx.lineTo(C.W, ly + 11); ctx.lineTo(x + 1, ly + 11); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#061019';
    ctx.font = 'bold 12px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(price(c.close).toFixed(2), x + 6, ly + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  function drawDanger() {
    var r = game.runner;
    var near = Math.max(0, Math.min(1, (C.HOME - r.x) / C.HOME));
    var a = 0.22 + near * (0.5 + 0.28 * Math.sin(clock * 14));
    var g = ctx.createLinearGradient(0, 0, 26, 0);
    g.addColorStop(0, 'rgba(244,86,110,' + Math.min(0.95, a) + ')');
    g.addColorStop(1, 'rgba(244,86,110,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 26, H);
  }

  function drawBar() {
    ctx.fillStyle = '#090d14'; ctx.fillRect(0, CH, C.W, BAR);
    ctx.fillStyle = 'rgba(255,211,90,.55)'; ctx.fillRect(0, CH, C.W, 1);
  }

  function chuteState() {
    var r = game.runner, n = 'x' + game.chutes;
    if (r.open) return ['open', 'PARACHUTE OPEN', n + ' left'];
    if (r.armed) return ['armed', 'PARACHUTE READY', 'opens on a big fall  ' + n];
    if (game.chutes <= 0) return ['empty', 'NO PARACHUTES', 'next one at $' + game.nextChute];
    if (mode === 'playing' && game.dropAhead()) return ['warn', 'BIG DROP! TAP', n + ' left'];
    return ['', 'GOLDEN PARACHUTE', n + '  no fall damage'];
  }
  function paintChute() {
    var s = chuteState(), key = s.join('|');
    if (key === chuteLabel) return;
    chuteLabel = key;
    chuteBtn.className = s[0];
    $('chute-name').textContent = s[1];
    $('chute-sub').textContent = s[2];
  }

  function heart(x, y, fill) {
    function path() {
      ctx.beginPath();
      ctx.moveTo(x, y + 6);
      ctx.bezierCurveTo(x - 14, y - 4, x - 7, y - 14, x, y - 6);
      ctx.bezierCurveTo(x + 7, y - 14, x + 14, y - 4, x, y + 6);
      ctx.closePath();
    }
    path(); ctx.fillStyle = '#29303d'; ctx.fill();
    if (fill > 0) {
      ctx.save();
      ctx.beginPath(); ctx.rect(x - 12, y - 16, 24 * (fill / 2), 28); ctx.clip();
      path(); ctx.fillStyle = '#ff4d6a'; ctx.fill();
      ctx.restore();
    }
    path(); ctx.strokeStyle = '#ffd5db'; ctx.lineWidth = 1.2; ctx.stroke();
  }

  function drawHud() {
    var g = ctx.createLinearGradient(0, 0, 0, 82);
    g.addColorStop(0, 'rgba(5,7,12,.95)'); g.addColorStop(0.75, 'rgba(5,7,12,.75)'); g.addColorStop(1, 'rgba(5,7,12,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, C.W, 82);
    for (var i = 0; i < 5; i++) heart(22 + i * 28, 24, Math.max(0, Math.min(2, game.halves - i * 2)));
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dffb0'; ctx.font = '15px ' + FONT;
    ctx.fillText('$' + game.score, 12, 59);
    ctx.fillStyle = '#8393ab'; ctx.font = '8px ' + FONT;
    ctx.fillText('BEST $' + Math.max(best, game.score), 166, 21);
    ctx.fillText('CANDLE ' + game.locked, 166, 37);
  }

  function drawEffects(dt) {
    sparks = sparks.filter(function (p) {
      p.t -= dt; p.x += p.vx * dt; p.h += p.vh * dt; p.vh -= 500 * dt;
      if (p.t <= 0) return false;
      ctx.globalAlpha = Math.min(1, p.t * 2.5); ctx.fillStyle = p.col;
      ctx.fillRect(p.x - 2, sy(p.h) - 2, 4, 4);
      ctx.globalAlpha = 1;
      return true;
    });
    floats = floats.filter(function (f) {
      f.t -= dt; f.h += 38 * dt;
      if (f.t <= 0) return false;
      ctx.globalAlpha = Math.min(1, f.t * 2);
      ctx.font = f.size + 'px ' + FONT; ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = '#05070c';
      var x = Math.max(80, Math.min(C.W - C.AXIS - 80, f.x));
      ctx.strokeText(f.text, x, sy(f.h)); ctx.fillStyle = f.col; ctx.fillText(f.text, x, sy(f.h));
      ctx.globalAlpha = 1;
      return true;
    });
  }

  function say(text, x, h, col, size, t) { floats.push({ text: text, x: x, h: h, col: col, size: size || 11, t: t || 1.1 }); }
  function burst(x, h, col, n) {
    for (var i = 0; i < n; i++) sparks.push({ x: x, h: h, vx: (Math.random() - 0.5) * 220, vh: Math.random() * 200 - 20, t: 0.35 + Math.random() * 0.35, col: col });
  }

  function handle(e) {
    var r = game.runner;
    if (e.type === 'jump') { tone(220, 520, 0.12, 'square', 0.05); }
    else if (e.type === 'airjump') { tone(360, 760, 0.1, 'square', 0.045); burst(r.x, r.y, '#cfe8ff', 7); }
    else if (e.type === 'dollar') {
      tone(740, 750, 0.07, 'triangle', 0.12); tone(1110, 1130, 0.16, 'triangle', 0.12, 0.06);
      say('+$' + e.value, e.x, e.y, e.gold ? GOLD : '#7dffb0', e.gold ? 14 : 11);
      burst(e.x, e.y, e.gold ? GOLD : '#7dffb0', e.gold ? 18 : 10);
    } else if (e.type === 'hurt') {
      tone(240, 60, 0.32, 'sawtooth', 0.1);
      var label = e.halves === 1 ? '-1/2 HEART' : '-1 HEART';
      say(label, r.x, r.y + 90, DOWN, 12, 1.5);
      say(e.why === 'pushed' ? 'PUSHED OFF!' : 'BIG FALL!', r.x, r.y + 70, '#fff', 9, 1.5);
      burst(r.x, r.y + 24, DOWN, 16); shake = 0.3; flash = 0.35;
      try { if (navigator.vibrate) navigator.vibrate(60); } catch (err) { /* not supported */ }
    } else if (e.type === 'arm') {
      tone(520, 780, 0.09, 'triangle', 0.1);
    } else if (e.type === 'chute') {
      tone(180, 620, 0.4, 'sine', 0.12);
      say('GOLDEN PARACHUTE!', r.x, r.y + 130, GOLD, 10, 1.3);
      burst(r.x, r.y + 70, GOLD, 18);
    } else if (e.type === 'saved') {
      tone(620, 930, 0.18, 'triangle', 0.1);
      say('SAFE LANDING', r.x, r.y + 84, GOLD, 10, 1.2);
    } else if (e.type === 'bonus') {
      tone(930, 1400, 0.22, 'triangle', 0.1, 0.12);
      say('+1 PARACHUTE', r.x + 30, r.y + 150, GOLD, 10, 1.4);
    } else if (e.type === 'nochute') {
      tone(160, 110, 0.15, 'square', 0.06);
      say('NO PARACHUTES', r.x, r.y + 100, '#fff', 10, 1);
    } else if (e.type === 'over') { finish(); }
  }

  /* ---------- flow ---------- */
  function show(id) {
    ['title', 'paused', 'over'].forEach(function (k) { $(k).hidden = k !== id; });
    $('pause').hidden = id !== null;
    stage.classList.toggle('live', id === null || id === 'paused');
  }
  function focusGame() { try { cv.focus({ preventScroll: true }); } catch (e) { /* old browser */ } }
  function bringIntoView() {
    if (stage.classList.contains('full')) return;
    var r = stage.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) stage.scrollIntoView({ block: 'center' });
  }
  function start() {
    audio();
    game = N.create(seed()); cam = game.runner.y;
    floats = []; sparks = []; shake = 0; flash = 0;
    mode = 'playing'; show(null);
    say('TAP TO JUMP', C.HOME + 40, game.runner.y + 150, '#fff', 12, 2.2);
    focusGame(); bringIntoView();
    track('game_start', { label: 'nvda_run' });
  }
  function pause() { if (mode !== 'playing') return; mode = 'paused'; show('paused'); }
  function resume() { if (mode !== 'paused') return; audio(); mode = 'playing'; show(null); focusGame(); bringIntoView(); }
  function finish() {
    mode = 'over'; overAt = Date.now();
    var record = game.score > best;
    if (record) { best = game.score; save('sv_nvdarun_best', best); }
    $('o-score').textContent = '$' + game.score;
    $('o-detail').textContent = game.grabbed + (game.grabbed === 1 ? ' dollar sign' : ' dollar signs') + ' grabbed over ' + game.locked + (game.locked === 1 ? ' candle' : ' candles') + '. Falls saved by parachute: ' + game.saved + '. Last price ' + price(game.candles[game.last].close).toFixed(2) + ' (made up).';
    $('o-best').textContent = record ? 'New best!' : 'Best: $' + best;
    $('announce').textContent = 'Out of hearts. Score ' + game.score + ' dollars. Best ' + best + '.';
    tone(330, 80, 0.7, 'square', 0.08, 0.25);
    track('game_over', { label: 'nvda_run', score: game.score, value: game.score });
    setTimeout(function () { if (mode === 'over') show('over'); }, 600);
  }

  function action() {
    if (mode === 'playing') { audio(); game.press(); }
  }

  function chute() { if (mode === 'playing') { audio(); game.pullChute(); } }
  stage.addEventListener('pointerdown', function (e) {
    if (e.target.closest('button, a, .ov')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (mode === 'playing') { e.preventDefault(); focusGame(); action(); }
  });
  chuteBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); chute(); });
  stage.addEventListener('contextmenu', function (e) { if (stage.classList.contains('live')) e.preventDefault(); });

  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape') {
      if (mode === 'playing') pause();
      else if (stage.classList.contains('full')) setFull(false);
      return;
    }
    if (e.code === 'KeyP') {
      if (!e.repeat) { if (mode === 'playing') pause(); else resume(); }
      return;
    }
    // a focused button, link or menu keeps its own keys
    if (e.target && e.target.closest && e.target.closest('button, a, input, select, textarea, [role="menu"], .menu')) return;
    var jumpKey = e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW';
    if (mode === 'playing') {
      if (jumpKey) { e.preventDefault(); if (!e.repeat) action(); }
      else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'KeyC') { e.preventDefault(); if (!e.repeat) chute(); }
    } else if (e.code === 'Space') {
      if (stageShare < 0.5) return;                    // scrolled away: leave the key to the page
      e.preventDefault();
      if (e.repeat) return;
      if (mode === 'title') start();
      else if (mode === 'paused') resume();
      else if (Date.now() - overAt > 900) start();
    }
  });
  $('start').addEventListener('click', start);
  $('again').addEventListener('click', function () { if (Date.now() - overAt > 700) start(); });
  $('resume').addEventListener('click', resume);
  $('pause').addEventListener('click', pause);
  function soundLabel() { $('sound').textContent = soundOn ? 'SOUND ON' : 'SOUND OFF'; $('sound').setAttribute('aria-pressed', String(soundOn)); }
  $('sound').addEventListener('click', function () { soundOn = !soundOn; save('sv_nvdarun_sound', soundOn ? '1' : '0'); soundLabel(); audio(); });

  function setFull(on) {
    stage.classList.toggle('full', on);
    document.documentElement.classList.toggle('game-full', on);
    var b = $('full');
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
    resize();
    if (!on) bringIntoView();
  }
  $('full').addEventListener('click', function () {
    setFull(!stage.classList.contains('full'));
    if (mode === 'playing') focusGame(); else $('full').blur();
  });

  document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); });
  window.addEventListener('blur', pause);
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) {
      stageShare = entries[entries.length - 1].intersectionRatio;
      if (stageShare < 0.4) pause();
    }, { threshold: [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1] }).observe(stage);
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  window.addEventListener('resize', resize);

  var prev = null, acc = 0, STEP = 1 / 120;
  function frame(ts) {
    var dt = prev === null ? 0 : Math.min(0.05, (ts - prev) / 1000);
    prev = ts;
    if (mode !== 'paused') clock += dt;
    if (mode === 'playing') {
      acc += dt;
      while (acc >= STEP && mode === 'playing') {
        game.step(STEP); acc -= STEP;
        var ev = game.events.splice(0);
        ev.forEach(handle);
      }
    }
    var live = mode === 'paused' ? 0 : dt;
    follow(live);
    shake = Math.max(0, shake - live); flash = Math.max(0, flash - live);

    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 22, (Math.random() - 0.5) * shake * 22);
    drawChart(); drawCandles(); drawDollars(); drawDanger(); drawRunner(); drawEffects(live); drawAxis();
    ctx.restore();
    drawBar();
    if (flash > 0) { ctx.fillStyle = 'rgba(244,86,110,' + flash * 0.7 + ')'; ctx.fillRect(0, 0, C.W, CH); }
    drawHud();
    paintChute();
    requestAnimationFrame(frame);
  }

  // big portrait on the title card
  (function () {
    var p = $('hero'), g = p.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(FRAMES.stand, 0, 0, FRAMES.stand.width, FRAMES.stand.height, 0, 0, p.width, p.height);
  })();

  if (/[?&]test=1(&|$)/.test(window.location.search)) {
    window.__nvda = { get game() { return game; }, get mode() { return mode; }, start: start };
  }
  soundLabel(); resize(); show('title');
  requestAnimationFrame(frame);
})();
