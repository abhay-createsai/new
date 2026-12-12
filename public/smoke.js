(function () {
  "use strict";

  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var canvas = document.getElementById("smoke");
  if (!canvas) return;
  var ctx = canvas.getContext("2d");
  if (!ctx) return;

  var w = 0, h = 0, dpr = 1;
  var mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, energy: 0 };
  var ripples = [];
  var motes = [];

  var waves = [
    { baseY: 0.76, amp: 38, freq: 0.0022, speed: 0.35, phase: 0.2, rim: "rgba(186,230,253,0.22)", fillTop: "rgba(56,189,248,0.11)", fillBot: "rgba(56,189,248,0)" },
    { baseY: 0.70, amp: 46, freq: 0.0018, speed: -0.28, phase: 1.7, rim: "rgba(226,232,240,0.16)", fillTop: "rgba(148,163,184,0.08)", fillBot: "rgba(148,163,184,0)" },
    { baseY: 0.62, amp: 34, freq: 0.0026, speed: 0.24, phase: 3.1, rim: "rgba(125,211,252,0.14)", fillTop: "rgba(56,189,248,0.06)", fillBot: "rgba(56,189,248,0)" },
    { baseY: 0.84, amp: 28, freq: 0.0029, speed: -0.40, phase: 4.4, rim: "rgba(241,245,249,0.14)", fillTop: "rgba(226,232,240,0.06)", fillBot: "rgba(226,232,240,0)" },
    { baseY: 0.28, amp: 30, freq: 0.0016, speed: 0.18, phase: 2.3, rim: "rgba(165,180,252,0.10)", fillTop: "rgba(99,102,241,0.05)", fillBot: "rgba(99,102,241,0)" }
  ];

  function resetMote(m, initial) {
    m.x = Math.random() * w;
    m.y = initial ? Math.random() * h : h + 12;
    m.r = 0.8 + Math.random() * 1.4;
    m.vy = -(0.14 + Math.random() * 0.28);
    m.vx = (Math.random() - 0.5) * 0.18;
    m.alpha = 0.12 + Math.random() * 0.26;
    m.phase = Math.random() * Math.PI * 2;
    m.cyan = Math.random() > 0.55;
  }

  function resize() {
    dpr = window.innerWidth < 768 ? Math.min(window.devicePixelRatio || 1, 1.5) : Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var targetMotes = w < 640 ? 16 : 28;
    if (!motes.length) {
      for (var i = 0; i < targetMotes; i++) {
        var m = {};
        resetMote(m, true);
        motes.push(m);
      }
    }
  }

  function drawGrid() {
    var step = w < 640 ? 32 : 40;
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.028)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var x = (w % step) * 0.5; x < w; x += step) {
      var px = Math.round(x) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
    }
    for (var y = (h % step) * 0.5; y < h; y += step) {
      var py = Math.round(y) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
    }
    ctx.stroke();

    // Soft radial fade mask over the grid edges
    var mask = ctx.createRadialGradient(w * 0.5, h * 0.38, Math.min(w, h) * 0.12, w * 0.5, h * 0.45, Math.max(w, h) * 0.72);
    mask.addColorStop(0, "rgba(6,7,10,0)");
    mask.addColorStop(1, "rgba(6,7,10,0.92)");
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function drawWave(wave, tSec) {
    var segs = w < 640 ? 18 : 28;
    var dx = w / segs;
    var base = h * wave.baseY;
    var pts = [];
    var mx = mouse.x * w;
    var my = mouse.y * h;

    for (var i = 0; i <= segs; i++) {
      var x = i * dx;
      var y = base +
        Math.sin(x * wave.freq + tSec * wave.speed + wave.phase) * wave.amp +
        Math.cos(x * wave.freq * 1.7 - tSec * wave.speed * 0.65 + wave.phase) * (wave.amp * 0.42);

      if (mouse.energy > 0.01) {
        var dist = Math.hypot(x - mx, y - my);
        var infl = Math.exp(-(dist * dist) / (2 * 220 * 220)) * mouse.energy;
        y += (my > y ? -1 : 1) * infl * 22;
      }
      pts.push({ x: x, y: y });
    }

    // Fill soft translucent ribbon body downward
    var grad = ctx.createLinearGradient(0, base - wave.amp * 1.5, 0, Math.min(h, base + 260));
    grad.addColorStop(0, wave.fillTop);
    grad.addColorStop(1, wave.fillBot);

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var j = 1; j < pts.length - 1; j++) {
      var xc = (pts[j].x + pts[j + 1].x) * 0.5;
      var yc = (pts[j].y + pts[j + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[j].x, pts[j].y, xc, yc);
    }
    var last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);

    ctx.strokeStyle = wave.rim;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  }

  function render(nowMs) {
    var tSec = nowMs * 0.001;

    // Smooth pointer state
    mouse.x += (mouse.tx - mouse.x) * 0.08;
    mouse.y += (mouse.ty - mouse.y) * 0.08;
    mouse.energy *= 0.96;
    if (mouse.energy < 0.004) mouse.energy = 0;

    // 1. Clean carbon base + studio top keylight
    ctx.fillStyle = "#06070A";
    ctx.fillRect(0, 0, w, h);

    var topGlow = ctx.createRadialGradient(w * 0.5, -h * 0.12, 10, w * 0.5, h * 0.12, Math.max(w, h) * 0.72);
    topGlow.addColorStop(0, "rgba(56,189,248,0.11)");
    topGlow.addColorStop(0.45, "rgba(30,41,59,0.16)");
    topGlow.addColorStop(1, "rgba(6,7,10,0)");
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, w, h);

    // 2. Architectural coordinate grid
    drawGrid();

    // 3. Flowing silk-smoke ribbons
    for (var i = 0; i < waves.length; i++) {
      drawWave(waves[i], tSec);
    }

    // 4. Cursor ambient halo
    if (mouse.energy > 0.01) {
      var mx = mouse.x * w, my = mouse.y * h;
      var halo = ctx.createRadialGradient(mx, my, 0, mx, my, 210);
      halo.addColorStop(0, "rgba(56,189,248," + (0.09 * mouse.energy).toFixed(3) + ")");
      halo.addColorStop(1, "rgba(56,189,248,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(mx, my, 210, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Drifting micro-motes
    for (var k = 0; k < motes.length; k++) {
      var m = motes[k];
      if (!reduce) {
        m.phase += 0.014;
        m.x += m.vx + Math.sin(m.phase) * 0.12;
        m.y += m.vy;
        if (m.y < -12) resetMote(m, false);
      }
      ctx.fillStyle = m.cyan
        ? "rgba(125,211,252," + m.alpha.toFixed(3) + ")"
        : "rgba(226,232,240," + (m.alpha * 0.8).toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Task completion ripple rings
    for (var r = ripples.length - 1; r >= 0; r--) {
      var rp = ripples[r];
      rp.radius += 3.2;
      rp.alpha *= 0.94;
      if (rp.alpha < 0.01) {
        ripples.splice(r, 1);
        continue;
      }
      ctx.strokeStyle = "rgba(56,189,248," + rp.alpha.toFixed(3) + ")";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  window.__puff = function (x, y) {
    if (reduce) return;
    if (ripples.length > 8) ripples.shift();
    ripples.push({ x: x, y: y, radius: 8, alpha: 0.55 });
  };

  window.addEventListener("pointermove", function (ev) {
    if (reduce) return;
    mouse.tx = ev.clientX / window.innerWidth;
    mouse.ty = ev.clientY / window.innerHeight;
    mouse.energy = Math.min(1, mouse.energy + 0.18);
  }, { passive: true });

  resize();
  window.addEventListener("resize", function () {
    resize();
    if (reduce) render(12000);
  });

  if (reduce) {
    render(12000);
  } else {
    var raf = 0;
    function tick(ts) {
      render(ts);
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
      else if (!raf) { raf = requestAnimationFrame(tick); }
    });
  }
})();
