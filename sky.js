/* Night-sky backdrop for the hero on the Tools pages. Same drawing as the home page, with its own star pattern. */
(function () {
  'use strict';
  /* ---------- Sky ---------- */
  var canvas = document.getElementById('sky');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var hero = canvas.parentElement;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var W = 0, H = 0, dpr = 1, stars = [];

  function lcg(seed) {
    var s = seed >>> 0;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function ridge(rnd, rough) {
    var pts = [0.5, 0.5], d = 0.9, i, j, next;
    for (i = 0; i < 7; i++) {
      next = [];
      for (j = 0; j < pts.length - 1; j++) {
        next.push(pts[j]);
        next.push((pts[j] + pts[j + 1]) / 2 + (rnd() - 0.5) * d);
      }
      next.push(pts[pts.length - 1]);
      pts = next;
      d *= rough;
    }
    var mn = Math.min.apply(null, pts), mx = Math.max.apply(null, pts);
    return pts.map(function (v) { return (v - mn) / ((mx - mn) || 1); });
  }

  var rnd = lcg(20261204);
  var far = ridge(rnd, 0.52);
  var near = ridge(rnd, 0.5);
  for (var i = 0; i < 300; i++) {
    stars.push({ x: rnd(), y: Math.pow(rnd(), 1.3) * 0.82, r: 0.3 + rnd() * 1.1, a: 0.35 + rnd() * 0.65, p: rnd() * 6.28, s: 0.6 + rnd() * 1.6 });
  }

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = hero.clientWidth;
    H = hero.clientHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function fillRidge(pts, amp, color) {
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (var k = 0; k < pts.length; k++) ctx.lineTo(k / (pts.length - 1) * W, H - pts[k] * amp);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#03050a'); g.addColorStop(0.6, '#080d1b'); g.addColorStop(1, '#16141c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W * 0.74, H * 0.32); ctx.rotate(-0.55); ctx.scale(1, 0.16);
    var m = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.7);
    m.addColorStop(0, 'rgba(200,210,255,0.22)'); m.addColorStop(0.5, 'rgba(150,165,230,0.08)'); m.addColorStop(1, 'rgba(150,165,230,0)');
    ctx.fillStyle = m; ctx.beginPath(); ctx.arc(0, 0, W * 0.7, 0, 6.2832); ctx.fill();
    ctx.restore();

    var gl = ctx.createRadialGradient(W * 0.5, H * 0.92, 0, W * 0.5, H * 0.92, W * 0.6);
    gl.addColorStop(0, 'rgba(229,183,111,0.22)'); gl.addColorStop(1, 'rgba(229,183,111,0)');
    ctx.fillStyle = gl; ctx.fillRect(0, 0, W, H);

    for (var n = 0; n < stars.length; n++) {
      var s = stars[n];
      var tw = reduce ? 1 : (0.78 + 0.22 * Math.sin(t / 1000 * s.s + s.p));
      ctx.globalAlpha = s.a * tw;
      ctx.fillStyle = '#eef1ff';
      ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.r, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;

    var amp = Math.min(H * 0.2, 130);
    fillRidge(far, amp, '#0b1122');
    fillRidge(near, amp * 0.6, '#05070d');
  }

  size(); draw(0);
  if (!reduce) {
    var last = 0;
    (function loop(t) {
      if (!document.hidden && t - last > 33) { draw(t); last = t; }
      requestAnimationFrame(loop);
    })(0);
  }
  function redraw() { size(); draw(performance.now()); }
  if (window.ResizeObserver) new ResizeObserver(redraw).observe(hero);
  else window.addEventListener('resize', redraw);
})();
