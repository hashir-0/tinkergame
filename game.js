/* ========= game.js - Fixed & Combined =========
   - Start screen (Space / ArrowUp)
   - Restart (R), Quit (Q), Secret Win (W)
   - Double jump (max 2)
   - Ducking fixes (upper body lowers, feet stay put)
   - Ground & aerial obstacles (duck for aerial)
   - Min spacing in normal play; chaos/random spawn in last level
   - Chaser cinematic: follow 30s -> pass -> 5s -> return with big chaser
   - Fake progress bar + sarcastic messages
   - Sound hooks (optional): sounds/jump.mp3, sounds/duck.mp3
   ============================================= */

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
canvas.width = 900;
canvas.height = 400;

/* ---------- Game state ---------- */
let gameState = 'waiting'; // 'waiting' | 'running' | 'gameover' | 'win'
let lastTime = 0;

/* ---------- Player ---------- */
const GROUND_Y = 320;
const PLAYER_SCREEN_X = 120;
const player = {
  screenX: PLAYER_SCREEN_X,
  y: GROUND_Y - 70,       // top-left y
  width: 40,
  height: 70,
  originalHeight: 70,
  duckHeight: 40,
  vy: 0,                  // velocity y in px/sec
  gravity: 1400,          // px/sec^2
  jumpPower: -700,        // px/sec initial velocity for jump
  jumpsUsed: 0,
  maxJumps: 2,
  ducking: false
};

/* ---------- World & speed ---------- */
let baseSpeed = 280;      // px/sec
let speed = baseSpeed;
let maxSpeed = 1400;

let stripeOffset = 0;


/* ---------- Obstacles ---------- */
let obstacles = [];       // each: { x, y, w, h, type ('ground'|'air'), color }
let lastObstacleX = -9999; // screen-x of last spawned obstacle (for minGap)
const normalMinGap = 220;  // pixels min gap in normal mode

/* spawn timing */
let spawnTimer = 0;
let spawnIntervalMs = 1000; // normal spawn every 1000ms
let spawnElapsed = 0;

/* last-level chaos */
let inLastLevel = false;
let cinematicActive = false;
let lastLevelChaos = false;

/* fake progress */
let fakeProgress = 0;

/* messages */
const messages = [
  "You're doing... something.",
  "At this rate, you might finish by next century!",
  "Wow! Such progress. Much effort. Mostly effort.",
  "Keep going — it's not like anyone's watching.",
  "Almost there! Just kidding.",
  "Every step forward moves the finish line two steps back."
];
let nextMsgAt = 300;
let currentMessage = '';

/* scoring */
let score = 0;
let highScore = parseInt(localStorage.getItem('sarcasticHighScore') || '0', 10);

/* ---------- Chaser cinematic ---------- */
/* chaser screen coords used during cinematic (independent of world obstacles) */
let chaser = { x: PLAYER_SCREEN_X - 300, y: GROUND_Y - 70, w: 44, h: 70, speed: 0 };
let bigChaser = { x: 99999, y: GROUND_Y - 100, w: 80, h: 100, speed: 0 };
let chaserState = 'idle'; // 'idle'|'follow'|'pass'|'passed'|'returning'|'done'
let chaserFollowStart = 0;
let chaserPassedAt = 0;

/* ---------- Sound hooks (optional) ---------- */
let jumpSound = null, duckSound = null;
try {
  jumpSound = new Audio('sounds/jump.mp3');
  duckSound = new Audio('sounds/duck.mp3');
} catch (e) { /* ignore if not available */ }
function playSound(s) { if (!s) return; try { s.currentTime = 0; s.play(); } catch(e){} }

/* ---------- Utility ---------- */
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/* ---------- Input ---------- */
document.addEventListener('keydown', (e) => {
  if (e.repeat) return;

  const k = e.code;

  // universal
  if (k === 'KeyQ') {
    // quit -> graceful reset
    alert('Quit requested. Restarting to title.');
    resetToTitle();
    return;
  }
  if (k === 'KeyW') {
    // secret win
    gameState = 'win';
    saveHighScore();
    return;
  }
  if (k === 'KeyR') {
    // restart from any end state
    resetToTitle();
    return;
  }

  // state-specific
  if (gameState === 'waiting') {
    if (k === 'Space' || k === 'ArrowUp') {
      startGame();
    }
    return;
  }

  if (gameState === 'running') {
    // jump (double jump)
    if (k === 'Space' || k === 'ArrowUp') {
      if (player.jumpsUsed < player.maxJumps) {
        player.vy = player.jumpPower;
        player.jumpsUsed += 1;
        playSound(jumpSound);
      }
    }
    // duck while grounded
    if (k === 'ArrowDown') {
      if (!player.ducking && isPlayerGrounded()) {
        player.ducking = true;
        player.height = player.duckHeight;
        player.y = GROUND_Y - player.height; // keep feet at ground
        playSound(duckSound);
      }
    }
  }

  // gameover/win: R handled above
});

document.addEventListener('keyup', (e) => {
  if (gameState === 'running' && e.code === 'ArrowDown') {
    if (player.ducking) {
      player.ducking = false;
      player.height = player.originalHeight;
      player.y = GROUND_Y - player.height;
    }
  }
});

/* ---------- Start / Reset ---------- */
function startGame() {
  gameState = 'running';
  score = 0;
  fakeProgress = 0;
  speed = baseSpeed;
  obstacles = [];
  lastObstacleX = -9999;
  spawnElapsed = 0;
  inLastLevel = false;
  cinematicActive = false;
  lastLevelChaos = false;
  chaserState = 'idle';
  chaser.x = PLAYER_SCREEN_X - 300;
  bigChaser.x = 99999;
  currentMessage = '';
  nextMsgAt = 300;
  lastTime = performance.now();
}

function resetToTitle() {
  gameState = 'waiting';
  // reset player variables
  player.y = GROUND_Y - player.height;
  player.vy = 0;
  player.jumpsUsed = 0;
  player.ducking = false;
  // preserve high score
  drawStartScreen();
}

/* ---------- Helpers ---------- */
function isPlayerGrounded() {
  return Math.abs((player.y + player.height) - GROUND_Y) < 1;
}

function saveHighScore() {
  if (Math.floor(score) > highScore) {
    highScore = Math.floor(score);
    localStorage.setItem('sarcasticHighScore', highScore);
  }
}

/* ---------- Spawn Obstacles ---------- */
function spawnObstacleNormal() {
  const isAir = Math.random() < 0.45;
  const w = 28 + Math.floor(Math.random() * 28);
  const h = isAir ? 36 : 48;
  const y = isAir ? (GROUND_Y - 80) : (GROUND_Y - h);
  const color = isAir ? '#ff9f43' : '#ff4757';
  const x = canvas.width + 20;
  // enforce min gap in screen space (normal mode)
  // Find the rightmost obstacle on screen
  let rightmostX = -9999;
  for (let o of obstacles) {
    if (o.x > rightmostX) rightmostX = o.x;
  }

  // enforce min gap in screen space (normal mode)
  if (rightmostX > 0) {
    const gap = x - rightmostX;
    if (gap < normalMinGap) return; // skip spawn to maintain min gap
  }
  obstacles.push({ x, y, w, h, type: isAir ? 'air' : 'ground', color });
  lastObstacleX = x;
}

function spawnObstacleLastChaos() {
  const isAir = Math.random() < 0.55;
  const w = 26 + Math.floor(Math.random() * 36);
  const h = isAir ? 36 : 48;
  const y = isAir ? (GROUND_Y - 80) : (GROUND_Y - h);
  const color = isAir ? '#ff6b81' : '#ff4757';
  const x = canvas.width + 20;
  obstacles.push({ x, y, w, h, type: isAir ? 'air' : 'ground', color });
  lastObstacleX = x;
}

/* ---------- Collision detection ---------- */
function rectsOverlap(a, b) {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
}

function checkCollisions() {
  const p = { x: player.screenX, y: player.y, w: player.width, h: player.height };
  for (let o of obstacles) {
    const rect = { x: o.x, y: o.y, w: o.w, h: o.h };
    if (rectsOverlap({ x: p.x, y: p.y, w: p.w, h: p.h }, rect)) {
      // On collision, if it's aerial and player is ducking then safe,
      // if ground and player is above it (jumped) then safe. But rect check already did full overlap; we want:
      // If obstacle is 'air' and player.ducking -> safe
      if (o.type === 'air' && player.ducking) continue;
      // If obstacle is 'ground' and player's feet are above obstacle top (i.e., player jumped over) -> safe
      if (o.type === 'ground' && (player.y + player.height) < (o.y + 6)) continue;
      // otherwise hit
      gameState = 'gameover';
      saveHighScore();
      return true;
    }
  }
  return false;
}

// /* ---------- Cinematic (chaser) ---------- */
 function enterLastLevelCinematic() {
   if (inLastLevel) return;
   inLastLevel = true;
   cinematicActive = true;
   chaserState = 'follow';
   chaser.x = PLAYER_SCREEN_X - 300;
   chaser.y = GROUND_Y - chaser.h;
   chaser.speed = speed * 0.95;
   chaserFollowStart = performance.now();
    // pause obstacle spawning during cinematic
   
 }

function enterLastLevelCinematic() {
  if (inLastLevel) return;
  inLastLevel = true;
  cinematicActive = true;
  chaserState = 'follow';
  chaser.x = PLAYER_SCREEN_X - 300;
  chaser.y = GROUND_Y - chaser.h;
  chaser.speed = speed * 0.95;
  chaserFollowStart = performance.now();
  // pause obstacle spawning during cinematic
  spawnElapsed = 0;
}

function updateCinematic(dt, now) {
  if (!cinematicActive) return;

  if (chaserState === 'follow') {
    // chaser approaches right gradually
    chaser.x += (chaser.speed * dt) / 1000;
    // increase world's speed faster to induce tension
    speed = clamp(speed + (60 * dt / 1000), baseSpeed, maxSpeed);
    if (now - chaserFollowStart >= 30000) { // 30s
      chaserState = 'pass';
      chaser.passSpeed = speed * 3;
    }
  }
  else if (chaserState === 'pass') {
    chaser.x += (chaser.passSpeed * dt) / 1000;
    if (chaser.x > canvas.width + 60) {
      chaserState = 'passed';
      chaserPassedAt = performance.now();
    }
  }
  else if (chaserState === 'passed') {
    // wait 5s
    if (performance.now() - chaserPassedAt >= 5000) {
      chaserState = 'returning';
      chaser.x = canvas.width + 60;
      chaser.returnSpeed = - (speed * 1.2);
      bigChaser.x = canvas.width + 240;
      bigChaser.speed = - (speed * 1.7);
    }
  }
  else if (chaserState === 'returning') {
    chaser.x += (chaser.returnSpeed * dt) / 1000;
    bigChaser.x += (bigChaser.speed * dt) / 1000;
    if (bigChaser.x + bigChaser.w < -120) {
      // cinematic ends
      chaserState = 'done';
      cinematicActive = false;
      lastLevelChaos = true;
      speed = clamp(speed * 1.2, baseSpeed, maxSpeed);
    }
  }
}



/* ---------- Draw helpers ---------- */
function drawStartScreen() {
  ctx.fillStyle = '#111';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = '#fff';
  ctx.font = '28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Press SPACE to start running', canvas.width/2, canvas.height/2 - 10);
  ctx.font = '14px monospace';
  ctx.fillText('Jump: Space/↑   Duck: ↓   Restart: R   Quit: Q', canvas.width/2, canvas.height/2 + 20);
  ctx.textAlign = 'left';
}

function drawGameHUD() {
  ctx.fillStyle = '#fff';
  ctx.font = '16px monospace';
  ctx.fillText('Score: ' + Math.floor(score), 12, 22);
  ctx.fillText('High: ' + Math.floor(highScore), 12, 42);

  // fake progress bar
  ctx.strokeStyle = '#666';
  ctx.strokeRect(canvas.width - 240, 12, 220, 16);
  ctx.fillStyle = '#6f6';
  const prog = Math.min(216, (fakeProgress % 10000)/10000 * 216);
  ctx.fillRect(canvas.width - 238, 14, prog, 12);
  ctx.fillStyle = '#fff';
  ctx.font = '12px sans-serif';
  ctx.fillText('Finish Line →', canvas.width - 120, 24);

  // message
  if (currentMessage) {
    ctx.fillStyle = '#ddd';
    ctx.fillText(currentMessage, 12, canvas.height - 14);
  }
}

/* ---------- Main Loop ---------- */
function loop(now) {
  if (!lastTime) lastTime = now;
  const dt = now - lastTime; // ms
  lastTime = now;
  stripeOffset += (speed * dt) / 1000;
  stripeOffset %= 20;  // Assuming stripeWidth is 10, so 10*2=20 for full cycle


  // clear
  if (inLastLevel) {
  ctx.fillStyle = '#330000';  // dark red background for final level
  } else {
  ctx.fillStyle = '#111';     // normal background
  }
  ctx.fillRect(0, 0, canvas.width, canvas.height);


  if (gameState === 'waiting') {
    drawStartScreen();
    requestAnimationFrame(loop);
    return;
  }

  if (gameState === 'gameover') {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = '28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('💀 Game Over — Press R to Restart', canvas.width/2, canvas.height/2);
    ctx.textAlign = 'left';
    requestAnimationFrame(loop);
    return;
  }

  if (gameState === 'win') {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = '28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🏆 YOU WIN (cheater) — Press R to Play Again', canvas.width/2, canvas.height/2);
    ctx.textAlign = 'left';
    requestAnimationFrame(loop);
    return;
  }

  // Running state:
  // update speed slowly
  speed = clamp(speed + (10 * dt / 1000), baseSpeed, maxSpeed);

  // update obstacles positions
  for (let o of obstacles) {
    o.x -= (speed * dt) / 1000;
  }
  // cleanup offscreen
  obstacles = obstacles.filter(o => (o.x + o.w) > -200);

  // spawn logic
  spawnElapsed += dt;
  if (!inLastLevel) {
    if (spawnElapsed >= spawnIntervalMs) {
      spawnObstacleNormal();
      spawnElapsed = 0;
    }
  } else {
    // cinematicActive pauses normal spawn
    if (!cinematicActive) {
      // randomized interval 0.4s - 1.2s
      if (spawnElapsed >= (Math.random() * 800 + 400)) {
        spawnObstacleLastChaos();
        spawnElapsed = 0;
      }
    }
  }

  // player physics (vy in px/sec)
  player.vy += (player.gravity * dt) / 1000;
  player.y += (player.vy * dt) / 1000;

  // ground clamp & reset jumps when touching ground
  if (player.y + player.height >= GROUND_Y) {
    player.y = GROUND_Y - player.height;
    player.vy = 0;
    player.jumpsUsed = 0;
  }

  // draw ground
  // draw ground with vertical stripes
  const stripeWidth = 10;
const numStripes = Math.ceil(canvas.width / stripeWidth) + 1;

for (let i = 0; i < numStripes; i++) {
  let x = (i * stripeWidth) - (stripeOffset % (stripeWidth * 2));
  if (i % 2 === 0) {
    ctx.fillStyle = '#274156';
  } else {
    ctx.fillStyle = '#3b536a';
  }
  ctx.fillRect(x, GROUND_Y, stripeWidth, canvas.height - GROUND_Y);
}



  // draw obstacles
  for (let o of obstacles) {
    ctx.fillStyle = o.color;
    ctx.fillRect(o.x, o.y, o.w, o.h);
  }

  // check entering last level (use score threshold)
  if (!inLastLevel && score >= 1200) {
  inLastLevel = true;
  lastLevelChaos = true;
  cinematicActive = false;
  currentMessage = '🔥 Final Level! Watch out! 🔥';  // show message on HUD
}


  // update cinematic
  updateCinematic(dt, now);

  // draw chasers (if cinematic)
  if (cinematicActive) {
    if (chaserState === 'follow' || chaserState === 'pass' || chaserState === 'returning') {
      ctx.fillStyle = 'purple';
      ctx.fillRect(chaser.x, chaser.y, chaser.w, chaser.h);
    }
    if (chaserState === 'returning' || chaserState === 'done') {
      if (bigChaser.x < 99998) {
        ctx.fillStyle = 'orange';
        ctx.fillRect(bigChaser.x, bigChaser.y, bigChaser.w, bigChaser.h);
      }
    }
  }

  // draw player (ducking visual)
  ctx.fillStyle = '#0ef';
  if (player.ducking) {
    ctx.fillRect(player.screenX, player.y, player.width, player.height);
  } else {
    ctx.fillRect(player.screenX, player.y, player.width, player.height);
  }

  // update fake progress & score
  fakeProgress += (speed * dt) / 1000;
  score += (dt / 1000) * 10;

  // update messages occasionally
  if (Math.floor(score) > nextMsgAt) {
    currentMessage = messages[Math.floor(Math.random() * messages.length)];
    nextMsgAt += 400 + Math.random() * 300;
  }

  // draw HUD
  drawGameHUD();

  // collisions (only active when not cinematicActive or even during cinematic obstacles are absent)
  if (!cinematicActive) {
    checkCollisions();
  }

  requestAnimationFrame(loop);
}

/* ---------- Start the loop ---------- */
drawStartScreen();
requestAnimationFrame(loop);           