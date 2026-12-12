(function () {
  "use strict";

  var SMOKE_PALETTES = {
    pink: { r: 244, g: 114, b: 182 },
    pinkSoft: { r: 251, g: 182, b: 206 },
    sky: { r: 56, g: 189, b: 248 },
    skySoft: { r: 125, g: 211, b: 252 },
    white: { r: 255, g: 255, b: 255 }
  };

  var HUE_WEIGHTS = [
    "pink", "pinkSoft", "pinkSoft",
    "sky", "skySoft", "skySoft",
    "white", "white", "white"
  ];

  var RIPPLE_HUES = ["skySoft", "pinkSoft", "white"];

  function createSmokeSprites() {
    var sprites = {};
    var size = 200;
    var half = size / 2;
    var keys = Object.keys(SMOKE_PALETTES);

    for (var i = 0; i < keys.length; i++) {
      var hue = keys[i];
      var color = SMOKE_PALETTES[hue];
      var off = document.createElement("canvas");
      off.width = size;
      off.height = size;
      var octx = off.getContext("2d");
      var grad = octx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, "rgba(" + color.r + "," + color.g + "," + color.b + ",0.80)");
      grad.addColorStop(0.45, "rgba(" + color.r + "," + color.g + "," + color.b + ",0.42)");
      grad.addColorStop(0.78, "rgba(" + color.r + "," + color.g + "," + color.b + ",0.12)");
      grad.addColorStop(1, "rgba(" + color.r + "," + color.g + "," + color.b + ",0)");
      octx.fillStyle = grad;
      octx.fillRect(0, 0, size, size);
      sprites[hue] = off;
    }
    return sprites;
  }

  function createRippleSprites() {
    var sprites = {};
    var size = 200;
    var half = size / 2;
    for (var i = 0; i < RIPPLE_HUES.length; i++) {
      var hue = RIPPLE_HUES[i];
      var c = SMOKE_PALETTES[hue];
      var off = document.createElement("canvas");
      off.width = size;
      off.height = size;
      var octx = off.getContext("2d");
      var grad = octx.createRadialGradient(half, half, half * 0.35, half, half, half);
      grad.addColorStop(0, "rgba(" + c.r + "," + c.g + "," + c.b + ",0)");
      grad.addColorStop(0.55, "rgba(" + c.r + "," + c.g + "," + c.b + ",0.95)");
      grad.addColorStop(1, "rgba(" + c.r + "," + c.g + "," + c.b + ",0)");
      octx.fillStyle = grad;
      octx.fillRect(0, 0, size, size);
      sprites[hue] = off;
    }
    return sprites;
  }

  function createCursorGlowSprite() {
    var size = 200;
    var half = size / 2;
    var off = document.createElement("canvas");
    off.width = size;
    off.height = size;
    var octx = off.getContext("2d");
    var grad = octx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, "rgba(255,255,255,0.28)");
    grad.addColorStop(0.35, "rgba(125,211,252,0.16)");
    grad.addColorStop(0.68, "rgba(249,168,212,0.12)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    octx.fillStyle = grad;
    octx.fillRect(0, 0, size, size);
    return off;
  }

  function initSmokeBackground() {
    var canvas = document.getElementById("smokeCanvas");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    var prefersReducedMotion = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    var smokeSprites = createSmokeSprites();
    var rippleSprites = createRippleSprites();
    var cursorSprite = createCursorGlowSprite();
    var animationFrameId = null;
    var SCALE = 0.5;
    var width = window.innerWidth;
    var height = window.innerHeight;

    function syncCanvasSize() {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(160, Math.floor(width * SCALE));
      canvas.height = Math.max(160, Math.floor(height * SCALE));
      ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    }
    syncCanvasSize();

    var pointer = {
      targetX: width / 2,
      targetY: height / 2,
      x: width / 2,
      y: height / 2,
      vx: 0,
      vy: 0,
      presence: 0,
      active: false
    };

    var MAX_PARTICLES = width < 768 ? 7 : 12;
    var MAX_RIPPLES = 3;
    var particles = [];
    var ripples = [];
    var rippleHueIndex = 0;

    function createParticle(x, y) {
      var hue = HUE_WEIGHTS[Math.floor(Math.random() * HUE_WEIGHTS.length)];
      var isWhite = hue === "white";
      return {
        x: typeof x === "number" ? x : Math.random() * width,
        y: typeof y === "number" ? y : height + 80 - Math.random() * (height * 0.95),
        vx: (Math.random() - 0.5) * 0.48,
        vy: -0.24 - Math.random() * 0.36,
        radius: (width < 768 ? 95 : 130) + Math.random() * 105,
        maxRadius: (width < 768 ? 190 : 260) + Math.random() * 180,
        growthRate: 0.24 + Math.random() * 0.24,
        aspectX: 1.3 + Math.random() * 0.4,
        aspectY: 0.82 + Math.random() * 0.2,
        alpha: 0,
        maxAlpha: isWhite ? 0.24 + Math.random() * 0.12 : 0.17 + Math.random() * 0.11,
        fadeInRate: 0.0045 + Math.random() * 0.004,
        fadeOutRate: 0.0018 + Math.random() * 0.002,
        state: "fadeIn",
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.004,
        hue: hue
      };
    }

    function spawnParticle(x, y) {
      if (particles.length < MAX_PARTICLES) particles.push(createParticle(x, y));
    }

    function spawnRipple(x, y, strong, hueOverride) {
      if (ripples.length >= MAX_RIPPLES) ripples.shift();
      var hue = hueOverride || RIPPLE_HUES[rippleHueIndex++ % RIPPLE_HUES.length];
      ripples.push({
        x: x,
        y: y,
        radius: strong ? 24 : 26,
        maxRadius: strong ? 230 : 155,
        speed: strong ? 5.0 : 3.6,
        alpha: strong ? 0.28 : 0.16,
        maxAlpha: strong ? 0.28 : 0.16,
        hue: hue
      });
    }

    window.__puff = function (x, y) {
      if (prefersReducedMotion) return;
      spawnRipple(x, y, true);
    };

    for (var i = 0; i < MAX_PARTICLES; i++) {
      var p = createParticle(Math.random() * width, Math.random() * height);
      p.alpha = (0.35 + Math.random() * 0.65) * p.maxAlpha;
      p.radius += Math.random() * (p.maxRadius - p.radius) * 0.55;
      p.state = Math.random() > 0.45 ? "fadeOut" : "fadeIn";
      particles.push(p);
    }

    var lastRippleX = -9999;
    var lastRippleY = -9999;
    var lastRippleTime = 0;

    function handlePointerMove(e) {
      if (!pointer.active) {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
      }
      pointer.targetX = e.clientX;
      pointer.targetY = e.clientY;
      pointer.active = true;

      var now = performance.now();
      if (now - lastRippleTime < 180) return;
      var dist = Math.hypot(e.clientX - lastRippleX, e.clientY - lastRippleY);
      if (dist >= 120) {
        lastRippleX = e.clientX;
        lastRippleY = e.clientY;
        lastRippleTime = now;
        spawnRipple(e.clientX, e.clientY, false);
      }
    }

    function handlePointerDown(e) {
      lastRippleX = e.clientX;
      lastRippleY = e.clientY;
      lastRippleTime = performance.now();
      spawnRipple(e.clientX, e.clientY, true, RIPPLE_HUES[rippleHueIndex++ % RIPPLE_HUES.length]);
    }

    function handlePointerLeave() {
      pointer.active = false;
    }

    window.addEventListener("resize", syncCanvasSize);
    if (!prefersReducedMotion) {
      window.addEventListener("pointermove", handlePointerMove, { passive: true });
      window.addEventListener("pointerdown", handlePointerDown, { passive: true });
      document.addEventListener("pointerleave", handlePointerLeave);
    }

    var time = 0;
    var lastDraw = 0;

    function drawFrame(now) {
      if (!prefersReducedMotion && !document.hidden) {
        animationFrameId = requestAnimationFrame(drawFrame);
      }
      if (now && now - lastDraw < 33) return;
      lastDraw = now || 0;

      time += 0.014;
      ctx.clearRect(0, 0, width, height);

      var prevX = pointer.x;
      var prevY = pointer.y;
      pointer.x += (pointer.targetX - pointer.x) * 0.1;
      pointer.y += (pointer.targetY - pointer.y) * 0.1;
      pointer.vx = pointer.x - prevX;
      pointer.vy = pointer.y - prevY;

      var targetPresence = pointer.active ? 1 : 0;
      pointer.presence += (targetPresence - pointer.presence) * 0.08;

      if (!prefersReducedMotion) {
        for (var r = ripples.length - 1; r >= 0; r--) {
          var wave = ripples[r];
          wave.radius += wave.speed;
          wave.speed *= 0.975;
          var progress = wave.radius / wave.maxRadius;
          wave.alpha = wave.maxAlpha * Math.pow(Math.max(0, 1 - progress), 2.0);
          if (wave.radius >= wave.maxRadius || wave.alpha <= 0.005) {
            ripples.splice(r, 1);
          }
        }
      }

      for (var i = particles.length - 1; i >= 0; i--) {
        var pt = particles[i];
        if (!prefersReducedMotion) {
          var windX = Math.sin(time + pt.y * 0.0035) * 0.35;
          var windY = Math.cos(time * 0.8 + pt.x * 0.0035) * 0.15;
          var swayX = 0;
          var swayY = 0;

          if (pointer.presence > 0.02) {
            var dx = pt.x - pointer.x;
            var dy = pt.y - pointer.y;
            var dist = Math.hypot(dx, dy);
            if (dist < 240 && dist > 1) {
              var factor = (1 - dist / 240) * pointer.presence;
              swayX = (dx / dist) * factor * 0.38 + pointer.vx * factor * 0.1;
              swayY = (dy / dist) * factor * 0.38 + pointer.vy * factor * 0.1;
            }
          }

          pt.x += pt.vx + windX + swayX;
          pt.y += pt.vy + windY + swayY;
          pt.rotation += pt.rotationSpeed;

          if (pt.radius < pt.maxRadius) pt.radius += pt.growthRate;

          if (pt.state === "fadeIn") {
            pt.alpha += pt.fadeInRate;
            if (pt.alpha >= pt.maxAlpha) {
              pt.alpha = pt.maxAlpha;
              pt.state = "fadeOut";
            }
          } else {
            pt.alpha -= pt.fadeOutRate;
          }

          if (
            pt.alpha <= 0.005 ||
            pt.y < -pt.maxRadius * 1.2 ||
            pt.x < -pt.maxRadius * 1.2 ||
            pt.x > width + pt.maxRadius * 1.2
          ) {
            particles.splice(i, 1);
            spawnParticle(Math.random() * width, height + 80);
            continue;
          }
        }

        var sprite = smokeSprites[pt.hue];
        ctx.save();
        ctx.globalAlpha = pt.alpha;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rotation);
        ctx.scale(pt.aspectX, pt.aspectY);
        ctx.drawImage(sprite, -pt.radius, -pt.radius, pt.radius * 2, pt.radius * 2);
        ctx.restore();
      }

      if (!prefersReducedMotion && ripples.length > 0) {
        for (var rr = 0; rr < ripples.length; rr++) {
          var rw2 = ripples[rr];
          var rSprite = rippleSprites[rw2.hue];
          ctx.save();
          ctx.globalAlpha = rw2.alpha;
          ctx.drawImage(rSprite, rw2.x - rw2.radius, rw2.y - rw2.radius, rw2.radius * 2, rw2.radius * 2);
          ctx.restore();
        }
      }

      if (!prefersReducedMotion && pointer.presence > 0.02) {
        var mistRadius = 260;
        ctx.save();
        ctx.globalAlpha = pointer.presence * 0.8;
        ctx.drawImage(cursorSprite, pointer.x - mistRadius, pointer.y - mistRadius, mistRadius * 2, mistRadius * 2);
        ctx.restore();
      }

      while (particles.length < MAX_PARTICLES) spawnParticle();
    }

    document.addEventListener("visibilitychange", function () {
      if (prefersReducedMotion) return;
      if (document.hidden) {
        if (animationFrameId !== null) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = null;
        }
      } else if (animationFrameId === null) {
        animationFrameId = requestAnimationFrame(drawFrame);
      }
    });

    drawFrame(performance.now());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSmokeBackground);
  } else {
    initSmokeBackground();
  }
})();
