/* Turkey Run — an original Thanksgiving escape runner.
 * Hand-written for make.fun turkey-run-game-01. Canvas 2D + WebAudio only.
 * No external files, fonts, images or network requests.
 * The turkey flees the farmer, dodges ovens and flying cleavers, grabs corn,
 * and must cover 1000 m to escape. 3 lives. Farmer closes in on every hit.
 */
(function () {
  'use strict';

  // ---------- tiny utils (pure, unit-testable) ----------
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function speedFor(distanceM) {
    // px/frame at 60fps; rises with distance, capped.
    return Math.min(13, 6 + distanceM / 250);
  }
  function gapDeltaOnHit() { return -34; }
  function scoreForCorn() { return 10; }

  // ---------- DOM ----------
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = 960, H = 540, GROUND = 460;
  var hudScore = document.getElementById('hudScore');
  var hudDist = document.getElementById('hudDist');
  var hudLives = document.getElementById('hudLives');
  var gapFill = document.getElementById('gapfill');
  var gapLabel = document.getElementById('gaplabel');
  var titleEl = document.getElementById('title');
  var caughtEl = document.getElementById('caught');
  var escapedEl = document.getElementById('escaped');
  var finalScoreCaught = document.getElementById('finalScoreCaught');
  var finalDistCaught = document.getElementById('finalDistCaught');
  var finalScoreEscaped = document.getElementById('finalScoreEscaped');
  var debugEl = document.getElementById('debug');

  // ---------- audio (synthesised, no files) ----------
  var audioCtx = null, muted = false;
  function beep(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(freq, audioCtx.currentTime);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, audioCtx.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.12, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + dur);
    } catch (e) { /* audio unavailable: play silently */ }
  }
  function sfx(name) {
    if (name === 'jump') beep(300, 0.18, 'square', 0.10, 620);
    else if (name === 'corn') { beep(880, 0.07, 'sine', 0.12); setTimeout(function () { beep(1320, 0.09, 'sine', 0.10); }, 60); }
    else if (name === 'hit') beep(160, 0.3, 'sawtooth', 0.16, 60);
    else if (name === 'win') { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { beep(f, 0.22, 'triangle', 0.14); }, i * 130); }); }
    else if (name === 'lose') { [400, 300, 220, 140].forEach(function (f, i) { setTimeout(function () { beep(f, 0.25, 'sawtooth', 0.10); }, i * 150); }); }
  }

  // ---------- game state ----------
  var GOAL_M = 1000;
  var state = 'title'; // title | playing | paused | caught | escaped
  var score = 0, distanceM = 0, lives = 3, farmerGap = 120; // gap 0..150
  var turkey = { x: 190, y: GROUND - 64, w: 62, h: 64, vy: 0, jumping: false, sliding: false, slideT: 0, invT: 0, legPhase: 0 };
  var obstacles = [], corns = [], particles = [], clouds = [], trees = [];
  var spawnT = 0, cornT = 0, time = 0, scrollX = 0, lastHitAt = -999;
  var rng = mulberry32(20261128);
  var autodemo = false;

  function resetGame(presetDist) {
    score = 0; distanceM = presetDist || 0; lives = 3; farmerGap = 120;
    turkey.y = GROUND - 64; turkey.vy = 0; turkey.jumping = false; turkey.sliding = false; turkey.invT = 0;
    obstacles = []; corns = []; particles = [];
    spawnT = 50; cornT = 30; time = 0;
    rng = mulberry32(20261128);
  }

  function spawnObstacle() {
    var roll = rng();
    var kind = roll < 0.42 ? 'oven' : (roll < 0.78 ? 'cleaver' : 'fence');
    var base = { kind: kind, x: W + 40, passed: false };
    if (kind === 'oven') { base.w = 74; base.h = 96; base.y = GROUND - 96; }
    else if (kind === 'cleaver') { base.w = 66; base.h = 26; base.y = GROUND - 118; base.spin = 0; }
    else { base.w = 56; base.h = 52; base.y = GROUND - 52; }
    obstacles.push(base);
  }
  function spawnCornRow() {
    var n = 3 + Math.floor(rng() * 3), y = GROUND - 90 - Math.floor(rng() * 70);
    for (var i = 0; i < n; i++) corns.push({ x: W + 40 + i * 42, y: y, w: 26, h: 26, taken: false, bob: rng() * 6 });
  }

  function jump() {
    if (state !== 'playing') return;
    if (!turkey.jumping) { turkey.jumping = true; turkey.vy = -17; turkey.sliding = false; sfx('jump'); }
  }
  function slide() {
    if (state !== 'playing') return;
    if (!turkey.jumping) { turkey.sliding = true; turkey.slideT = 26; }
  }
  function startGame() {
    resetGame(0);
    state = 'playing';
    titleEl.classList.add('hidden'); caughtEl.classList.add('hidden'); escapedEl.classList.add('hidden');
    sfx('jump');
  }
  function endCaught() {
    state = 'caught';
    finalScoreCaught.textContent = String(score);
    finalDistCaught.textContent = Math.floor(distanceM) + ' m';
    caughtEl.classList.remove('hidden');
    sfx('lose');
  }
  function endEscaped() {
    state = 'escaped';
    finalScoreEscaped.textContent = String(score);
    escapedEl.classList.remove('hidden');
    sfx('win');
  }

  function hitObstacle(ob) {
    if (turkey.invT > 0) return;
    lives -= 1;
    farmerGap += gapDeltaOnHit();
    lastHitAt = time;
    turkey.invT = 90;
    burst(turkey.x + 30, turkey.y + 30, '#ff5a3c', 14);
    sfx('hit');
    ob.passed = true; // don't double-count this one
    if (lives <= 0 || farmerGap <= 0) { farmerGap = Math.max(0, farmerGap); endCaught(); }
  }
  function burst(x, y, color, n) {
    for (var i = 0; i < n; i++) particles.push({ x: x, y: y, vx: (rng() - 0.5) * 8, vy: -rng() * 6, life: 30 + rng() * 20, color: color });
  }

  // ---------- update ----------
  function turkeyBox() {
    if (turkey.sliding) return { x: turkey.x + 2, y: GROUND - 34, w: 74, h: 34 };
    return { x: turkey.x + 6, y: turkey.y, w: 50, h: 64 };
  }
  function update() {
    time++;
    // clouds / trees drift even on title screen
    scrollX += (state === 'playing' ? speedFor(distanceM) : 1.2);
    if (state !== 'playing') return;
    var speed = speedFor(distanceM);
    distanceM += speed * 0.045; // ~2.7 m/s at start, faster later
    turkey.legPhase += speed * 0.09;

    // gravity
    if (turkey.jumping) {
      turkey.vy += 0.8; turkey.y += turkey.vy;
      if (turkey.y >= GROUND - 64) { turkey.y = GROUND - 64; turkey.jumping = false; turkey.vy = 0; }
    }
    if (turkey.sliding) { turkey.slideT--; if (turkey.slideT <= 0) turkey.sliding = false; }
    if (turkey.invT > 0) turkey.invT--;

    // farmer slowly gains when the turkey dawdles after a hit, recovers when clean
    if (time - lastHitAt > 240) farmerGap = Math.min(150, farmerGap + 0.06);

    // spawns
    spawnT -= speed;
    if (spawnT <= 0) { spawnObstacle(); spawnT = speed * 50 + 120 + rng() * 200; }
    cornT -= speed;
    if (cornT <= 0) { spawnCornRow(); cornT = 420 + rng() * 380; }

    // obstacles
    for (var i = obstacles.length - 1; i >= 0; i--) {
      var ob = obstacles[i];
      ob.x -= speed;
      if (ob.kind === 'cleaver') ob.spin += 0.12;
      if (!ob.passed && ob.x + ob.w < turkey.x) { ob.passed = true; score += 5; } // dodged: +5
      if (rectsOverlap(turkeyBox(), ob)) hitObstacle(ob);
      if (ob.x < -120) obstacles.splice(i, 1);
    }
    // corn
    for (var j = corns.length - 1; j >= 0; j--) {
      var c = corns[j];
      c.x -= speed;
      if (!c.taken && rectsOverlap(turkeyBox(), c)) {
        c.taken = true; score += scoreForCorn(); farmerGap = Math.min(150, farmerGap + 3);
        burst(c.x, c.y, '#ffd94a', 8); sfx('corn');
      }
      if (c.x < -40 || c.taken) corns.splice(j, 1);
    }
    // particles
    for (var k = particles.length - 1; k >= 0; k--) {
      var p = particles[k];
      p.x += p.vx; p.y += p.vy; p.vy += 0.3; p.life--;
      if (p.life <= 0) particles.splice(k, 1);
    }
    if (distanceM >= GOAL_M) endEscaped();
  }

  // ---------- autodemo AI: jump ovens/fences, slide under cleavers, grab corn ----------
  function autodemoStep() {
    if (state !== 'playing') return;
    var next = null;
    for (var i = 0; i < obstacles.length; i++) {
      if (obstacles[i].x + obstacles[i].w > turkey.x) { next = obstacles[i]; break; }
    }
    if (!next) return;
    var dist = next.x - (turkey.x + 60);
    // Jump timing must scale with speed. The jump lasts ~42 frames and the
    // turkey is high enough to clear an oven only mid-jump, so take off when
    // the obstacle is close enough that it passes underneath during the high
    // part of the arc — jumping too early lands the bird right in front of it.
    var jumpLead = Math.max(40, 21.25 * speedFor(distanceM) - 66);
    if (next.kind === 'cleaver') { if (dist < 150 && dist > 0) slide(); }
    else { if (dist < jumpLead && dist > 0 && !turkey.jumping) jump(); }
  }

  // ---------- drawing ----------
  function drawBackground() {
    var sky = ctx.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, '#7ec8f2'); sky.addColorStop(1, '#ffe9b0');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, GROUND);
    // sun
    ctx.fillStyle = '#ffd94a'; ctx.beginPath(); ctx.arc(830, 80, 42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.arc(830, 80, 30, 0, Math.PI * 2); ctx.fill();
    // clouds
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    for (var i = 0; i < 4; i++) {
      var cx = ((i * 260 - scrollX * 0.25) % (W + 200) + W + 200) % (W + 200) - 100;
      var cy = 50 + i * 32;
      ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.arc(cx + 26, cy + 4, 20, 0, Math.PI * 2); ctx.arc(cx - 26, cy + 5, 18, 0, Math.PI * 2); ctx.fill();
    }
    // distant hills + barn
    ctx.fillStyle = '#8fc97e'; ctx.beginPath(); ctx.moveTo(0, GROUND); ctx.quadraticCurveTo(240, 360, 480, GROUND); ctx.quadraticCurveTo(720, 380, 960, GROUND); ctx.fill();
    var barnX = 700 - ((scrollX * 0.5) % 1200);
    ctx.fillStyle = '#b03a2e'; ctx.fillRect(barnX, GROUND - 118, 120, 118);
    ctx.fillStyle = '#7e241a'; ctx.beginPath(); ctx.moveTo(barnX - 8, GROUND - 118); ctx.lineTo(barnX + 60, GROUND - 168); ctx.lineTo(barnX + 128, GROUND - 118); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(barnX + 44, GROUND - 70, 32, 70);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(barnX + 44, GROUND - 70); ctx.lineTo(barnX + 76, GROUND); ctx.moveTo(barnX + 76, GROUND - 70); ctx.lineTo(barnX + 44, GROUND); ctx.stroke();
    // ground
    ctx.fillStyle = '#7a9a4d'; ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = '#6b8a42'; ctx.fillRect(0, GROUND, W, 10);
    // fence posts scrolling by
    ctx.fillStyle = '#8a5a30';
    for (var fx = -((scrollX) % 90); fx < W; fx += 90) {
      ctx.fillRect(fx, GROUND - 34, 8, 34);
    }
    ctx.fillRect(0, GROUND - 30, W, 5); ctx.fillRect(0, GROUND - 16, W, 5);
    // goal flag at the far end (drawn when close)
    if (distanceM > GOAL_M - 120 && state === 'playing') {
      var flagX = W - 60 - (GOAL_M - distanceM) * 2;
      ctx.fillStyle = '#5a3a1e'; ctx.fillRect(flagX, GROUND - 130, 6, 130);
      ctx.fillStyle = '#2ecc71'; ctx.beginPath(); ctx.moveTo(flagX + 6, GROUND - 130); ctx.lineTo(flagX + 66, GROUND - 112); ctx.lineTo(flagX + 6, GROUND - 94); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 15px Trebuchet MS, sans-serif'; ctx.fillText('FREEDOM!', flagX - 10, GROUND - 140);
    }
  }

  function drawTurkey() {
    var x = turkey.x, y = turkey.y, bob = turkey.jumping ? 0 : Math.sin(turkey.legPhase) * 2;
    if (turkey.invT > 0 && Math.floor(time / 5) % 2 === 0) return; // blink while invincible
    ctx.save();
    ctx.translate(x, y + bob);
    if (turkey.sliding) {
      // low slide pose: body stretched flat, head forward
      ctx.fillStyle = '#8a5a2b'; ctx.beginPath(); ctx.ellipse(38, 44, 42, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#a06a35'; ctx.beginPath(); ctx.arc(78, 34, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f2a541'; ctx.beginPath(); ctx.moveTo(92, 32); ctx.lineTo(106, 37); ctx.lineTo(92, 42); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(82, 29, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(83, 29, 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c65a3c';
      ctx.beginPath(); ctx.moveTo(8, 44); ctx.lineTo(-16, 34); ctx.lineTo(-14, 52); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(12, 48); ctx.lineTo(-10, 52); ctx.lineTo(-6, 60); ctx.closePath(); ctx.fill();
    } else {
      // tail feathers
      var featherCols = ['#c65a3c', '#e07b39', '#d9a441', '#a8642a', '#8a4b2a'];
      for (var f = 0; f < 5; f++) {
        ctx.save(); ctx.translate(16, 26); ctx.rotate(-0.7 + f * 0.35);
        ctx.fillStyle = featherCols[f]; ctx.beginPath(); ctx.ellipse(0, -26, 9, 26, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // legs
      var step = turkey.jumping ? 0 : Math.sin(turkey.legPhase) * 8;
      ctx.strokeStyle = '#e8a13c'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(34, 56); ctx.lineTo(30 + step, 66); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(44, 56); ctx.lineTo(48 - step, 66); ctx.stroke();
      // body
      ctx.fillStyle = '#8a5a2b'; ctx.beginPath(); ctx.ellipse(36, 34, 28, 24, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#a06a35'; ctx.beginPath(); ctx.ellipse(36, 28, 20, 14, 0, 0, Math.PI * 2); ctx.fill();
      // wing
      ctx.fillStyle = '#6e4520'; ctx.beginPath(); ctx.ellipse(30, 36, 14, 9, -0.4, 0, Math.PI * 2); ctx.fill();
      // neck + head
      ctx.fillStyle = '#c98a4b'; ctx.fillRect(56, 2, 10, 22);
      ctx.fillStyle = '#d9a05b'; ctx.beginPath(); ctx.arc(62, 6, 13, 0, Math.PI * 2); ctx.fill();
      // beak + wattle + eye
      ctx.fillStyle = '#f2a541'; ctx.beginPath(); ctx.moveTo(74, 4); ctx.lineTo(88, 9); ctx.lineTo(74, 13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d9382b'; ctx.beginPath(); ctx.arc(66, 16, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(66, 2, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(67, 2, 2, 0, Math.PI * 2); ctx.fill();
      // little red snood
      ctx.strokeStyle = '#d9382b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(70, 8); ctx.quadraticCurveTo(76, 14, 72, 20); ctx.stroke();
    }
    ctx.restore();
  }

  function drawFarmer() {
    var gapPx = farmerGap * 1.1; // visual: gap 0..150 -> 0..165px behind turkey
    var x = turkey.x - 70 - (150 - farmerGap) * 0.4 - gapPx * 0.2;
    if (x < -90) x = -90;
    var y = GROUND - 96, bob = Math.sin(time * 0.3) * 2;
    ctx.save(); ctx.translate(x, y + bob);
    var reach = Math.sin(time * 0.25) * 6;
    // legs
    ctx.strokeStyle = '#3a3a5a'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(18, 62); ctx.lineTo(12 + reach, 96); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(34, 62); ctx.lineTo(40 - reach, 96); ctx.stroke();
    // body: red plaid shirt
    ctx.fillStyle = '#c0392b'; ctx.fillRect(8, 26, 44, 40);
    ctx.strokeStyle = '#7e1f16'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(8, 38); ctx.lineTo(52, 38); ctx.moveTo(8, 52); ctx.lineTo(52, 52); ctx.moveTo(22, 26); ctx.lineTo(22, 66); ctx.moveTo(38, 26); ctx.lineTo(38, 66); ctx.stroke();
    // arms reaching forward
    ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(48, 34); ctx.lineTo(72 + reach, 30); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(48, 48); ctx.lineTo(70 - reach, 52); ctx.stroke();
    ctx.fillStyle = '#f2c89b'; ctx.beginPath(); ctx.arc(74 + reach, 30, 5, 0, Math.PI * 2); ctx.fill();
    // head + hat + beard
    ctx.fillStyle = '#f2c89b'; ctx.beginPath(); ctx.arc(30, 14, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8e8e8'; ctx.beginPath(); ctx.arc(30, 24, 10, 0, Math.PI); ctx.fill();
    ctx.fillStyle = '#5a3a1e'; ctx.fillRect(14, 2, 32, 6); ctx.fillRect(19, -12, 22, 16);
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(35, 12, 2, 0, Math.PI * 2); ctx.fill();
    // angry brows
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(31, 7); ctx.lineTo(39, 9); ctx.stroke();
    ctx.restore();
    // "!" when very close
    if (farmerGap < 45) {
      ctx.fillStyle = '#ff3b30'; ctx.font = 'bold 30px Trebuchet MS, sans-serif';
      ctx.fillText('!', x + 30, y - 18);
    }
  }

  function drawOven(ob) {
    ctx.save(); ctx.translate(ob.x, ob.y);
    ctx.fillStyle = '#5d6d7e'; ctx.fillRect(0, 0, 74, 96);
    ctx.fillStyle = '#2c3e50'; ctx.fillRect(6, 10, 62, 50);
    ctx.fillStyle = '#ff7b2e'; ctx.fillRect(12, 16, 50, 38); // glowing interior
    ctx.fillStyle = '#ffd94a'; ctx.fillRect(18, 22, 38, 26);
    ctx.fillStyle = '#2c3e50'; ctx.fillRect(6, 66, 62, 8);
    ctx.fillStyle = '#ecf0f1'; ctx.beginPath(); ctx.arc(14, 82, 5, 0, Math.PI * 2); ctx.arc(30, 82, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e74c3c'; ctx.font = 'bold 13px Trebuchet MS, sans-serif'; ctx.fillText('HOT!', 40, 86);
    // flames licking out of the top
    var fl = Math.sin(time * 0.5 + ob.x) * 4;
    ctx.fillStyle = '#ff9d2e';
    ctx.beginPath(); ctx.moveTo(10, 2); ctx.quadraticCurveTo(20, -16 - fl, 30, 0); ctx.quadraticCurveTo(40, -20 - fl, 50, 0); ctx.quadraticCurveTo(60, -12, 66, 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath(); ctx.moveTo(24, 0); ctx.quadraticCurveTo(32, -12 - fl, 44, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function drawCleaver(ob) {
    ctx.save(); ctx.translate(ob.x + 33, ob.y + 13); ctx.rotate(Math.sin(ob.spin || 0) * 0.25);
    ctx.fillStyle = '#c0c8d0'; ctx.beginPath(); ctx.moveTo(-33, -11); ctx.lineTo(8, -11); ctx.lineTo(16, 0); ctx.lineTo(8, 11); ctx.lineTo(-33, 11); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8a94a0'; ctx.beginPath(); ctx.moveTo(-33, 8); ctx.lineTo(10, 8); ctx.lineTo(16, 0); ctx.lineTo(10, 11); ctx.lineTo(-33, 11); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5a3a1e'; ctx.fillRect(14, -7, 20, 14);
    ctx.fillStyle = '#ffd94a'; ctx.beginPath(); ctx.arc(-26, -4, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ff3b30'; ctx.font = 'bold 12px Trebuchet MS, sans-serif';
    ctx.fillText('SLIDE!', ob.x + 6, ob.y - 8);
  }
  function drawFence(ob) {
    ctx.fillStyle = '#8a5a30'; ctx.fillRect(ob.x, ob.y, 56, 52);
    ctx.fillStyle = '#a06a35'; ctx.fillRect(ob.x, ob.y, 56, 8); ctx.fillRect(ob.x, ob.y + 22, 56, 8); ctx.fillRect(ob.x, ob.y + 44, 56, 8);
    ctx.fillStyle = '#6b4423'; ctx.fillRect(ob.x + 4, ob.y, 6, 52); ctx.fillRect(ob.x + 46, ob.y, 6, 52);
  }
  function drawCorn(c) {
    var bobY = Math.sin(time * 0.12 + c.bob) * 4;
    ctx.save(); ctx.translate(c.x, c.y + bobY);
    ctx.fillStyle = '#2e9e4f';
    ctx.beginPath(); ctx.moveTo(-8, 8); ctx.lineTo(-16, -8); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(8, 8); ctx.lineTo(16, -8); ctx.lineTo(4, 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd94a'; ctx.beginPath(); ctx.ellipse(0, 0, 11, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2b705'; ctx.beginPath(); ctx.arc(-4, -5, 2, 0, Math.PI * 2); ctx.arc(4, 0, 2, 0, Math.PI * 2); ctx.arc(-3, 6, 2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawParticles() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      ctx.globalAlpha = Math.max(0, p.life / 40);
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();
    for (var i = 0; i < corns.length; i++) drawCorn(corns[i]);
    for (var j = 0; j < obstacles.length; j++) {
      var ob = obstacles[j];
      if (ob.kind === 'oven') drawOven(ob);
      else if (ob.kind === 'cleaver') drawCleaver(ob);
      else drawFence(ob);
    }
    if (state !== 'title') drawFarmer();
    drawTurkey();
    drawParticles();
    // distance progress bar to freedom
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(20, H - 26, W - 40, 12);
    ctx.fillStyle = '#7ddf6a'; ctx.fillRect(20, H - 26, (W - 40) * Math.min(1, distanceM / GOAL_M), 12);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Trebuchet MS, sans-serif';
    ctx.fillText('ESCAPE: ' + Math.floor(distanceM) + ' / ' + GOAL_M + ' m', 24, H - 30);
    if (state === 'paused') {
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 40px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('PAUSED', W / 2, H / 2); ctx.textAlign = 'left';
    }
  }

  // ---------- HUD ----------
  function updateHud() {
    hudScore.textContent = String(score);
    hudDist.textContent = Math.floor(distanceM) + ' m';
    hudLives.textContent = '❤'.repeat(Math.max(0, lives)) + '·'.repeat(Math.max(0, 3 - lives));
    var pct = Math.max(0, Math.min(100, farmerGap / 150 * 100));
    gapFill.style.width = pct + '%';
    gapFill.style.background = farmerGap < 45 ? '#ff5a3c' : '#7ddf6a';
    gapLabel.textContent = 'Farmer: ' + Math.round(farmerGap) + 'm behind';
    debugEl.textContent = JSON.stringify({ state: state, score: score, dist: Math.floor(distanceM), lives: lives, gap: Math.round(farmerGap), obstacles: obstacles.length, corns: corns.length });
  }

  // ---------- scene presets for screenshots (deterministic) ----------
  function presetScene(name) {
    resetGame(name === 'play' ? 320 : 0);
    if (name === 'play') {
      state = 'playing';
      obstacles.push({ kind: 'oven', x: 620, y: GROUND - 96, w: 74, h: 96, passed: false });
      obstacles.push({ kind: 'cleaver', x: 830, y: GROUND - 118, w: 66, h: 26, passed: false, spin: 0 });
      corns.push({ x: 430, y: GROUND - 110, w: 26, h: 26, taken: false, bob: 1 });
      corns.push({ x: 472, y: GROUND - 110, w: 26, h: 26, taken: false, bob: 2 });
      corns.push({ x: 514, y: GROUND - 110, w: 26, h: 26, taken: false, bob: 3 });
      score = 40; lives = 3; farmerGap = 96;
      titleEl.classList.add('hidden');
    } else if (name === 'caught') {
      state = 'caught'; score = 120; distanceM = 410; lives = 0; farmerGap = 0;
      finalScoreCaught.textContent = '120'; finalDistCaught.textContent = '410 m';
      titleEl.classList.add('hidden'); caughtEl.classList.remove('hidden');
    } else if (name === 'escaped') {
      state = 'escaped'; score = 480; distanceM = 1000; lives = 2; farmerGap = 130;
      finalScoreEscaped.textContent = '480';
      titleEl.classList.add('hidden'); escapedEl.classList.remove('hidden');
    } else {
      state = 'title';
    }
  }

  // ---------- input ----------
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); if (state === 'title') startGame(); else if (state === 'caught' || state === 'escaped') startGame(); else jump(); }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); slide(); }
    else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state === 'playing') { state = 'paused'; }
      else if (state === 'paused') { state = 'playing'; }
    } else if (e.code === 'Enter') {
      if (state === 'title' || state === 'caught' || state === 'escaped') startGame();
    }
  });
  document.getElementById('startBtn').addEventListener('click', startGame);
  document.getElementById('retryBtn').addEventListener('click', startGame);
  document.getElementById('againBtn').addEventListener('click', startGame);
  document.getElementById('jumpBtn').addEventListener('mousedown', function (e) { e.preventDefault(); jump(); });
  document.getElementById('slideBtn').addEventListener('mousedown', function (e) { e.preventDefault(); slide(); });
  document.getElementById('pauseBtn').addEventListener('click', function () {
    if (state === 'playing') state = 'paused'; else if (state === 'paused') state = 'playing';
  });
  document.getElementById('muteBtn').addEventListener('click', function () {
    muted = !muted; this.textContent = muted ? '🔇 Muted' : '🔊 Sound';
  });
  canvas.addEventListener('mousedown', function () { if (state === 'playing') jump(); });

  // ---------- main loop ----------
  function frame() {
    if (autodemo) autodemoStep();
    update();
    draw();
    updateHud();
    requestAnimationFrame(frame);
  }

  // ---------- boot ----------
  var params = new URLSearchParams(window.location.search);
  autodemo = params.get('autodemo') === '1';
  var scene = params.get('scene');
  if (scene) presetScene(scene);
  if (autodemo && !scene) startGame();
  updateHud();
  requestAnimationFrame(frame);

  // expose pure helpers for the node smoke test / debugging
  window.TurkeyGame = {
    rectsOverlap: rectsOverlap, speedFor: speedFor,
    scoreForCorn: scoreForCorn, gapDeltaOnHit: gapDeltaOnHit,
    mulberry32: mulberry32,
    getState: function () { return { state: state, score: score, dist: distanceM, lives: lives, gap: farmerGap }; }
  };
})();
