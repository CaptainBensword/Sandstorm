// Sandstorm game runtime — small, dependency-free canvas adventure.
const $ = (selector) => document.querySelector(selector);
const canvas = $("#game");
const ctx = canvas.getContext("2d");
const mapCanvas = $("#map-canvas");
const mapCtx = mapCanvas.getContext("2d");
ctx.imageSmoothingEnabled = false;
mapCtx.imageSmoothingEnabled = false;

const TILE = 16;
const COLS = 72;
const ROWS = 48;
const WORLD_W = COLS * TILE;
const WORLD_H = ROWS * TILE;
const SAVE_KEY = "sandstorm-save-v1";
const keys = new Set();
const images = {};
const seen = new Set();
const found = new Set();
const world = Array.from({ length: ROWS }, () => Array(COLS).fill("sand"));
const props = [];
const player = { x: 168, y: 200, speed: 92, face: 0, frame: 0, anim: 0, moving: false };
const camera = { x: 0, y: 0 };
const landmarks = [
  { id: "shelter", x: 216, y: 200, radius: 42, name: "Canvas shelter" },
  { id: "waystone", x: 552, y: 312, radius: 42, name: "Old waystone" },
  { id: "oasis", x: 392, y: 504, radius: 46, name: "Quiet oasis" },
  { id: "stairs", x: 872, y: 520, radius: 42, name: "Buried stairway", hidden: true }
];
let running = false;
let last = 0;
let clock = 0;
let storm = false;
let stormClock = 0;
let stairsRevealed = false;
let activePanel = "";
let dialogueLines = [];
let dialogueIndex = 0;
let toastTimer = 0;
let particles = [];
let saveData = null;
let notes = 0;
let tokens = 0;

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}
function seededRandom() {
  let seed = 74291;
  return function () {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const random = seededRandom();

function paintRect(x, y, width, height, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}
function setTileRect(x, y, width, height, tile) {
  for (let ty = y; ty < y + height; ty++) {
    for (let tx = x; tx < x + width; tx++) {
      if (world[ty] && world[ty][tx] !== undefined) world[ty][tx] = tile;
    }
  }
}
function paintTrail(points, halfWidth = 1) {
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      const cx = ax + (bx - ax) * t;
      const cy = ay + (by - ay) * t;
      for (let y = Math.floor(cy - halfWidth); y <= Math.ceil(cy + halfWidth); y++) {
        for (let x = Math.floor(cx - halfWidth); x <= Math.ceil(cx + halfWidth); x++) {
          if (world[y] && world[y][x] !== undefined && world[y][x] !== "water" &&
              Math.hypot(x - cx, y - cy) <= halfWidth + 0.35) {
            world[y][x] = "path";
          }
        }
      }
    }
  }
}

function buildWorld() {
  // A deterministic seed keeps the overworld stable between visits.
  for (let i = 0; i < 28; i++) {
    const cx = 3 + Math.floor(random() * (COLS - 6));
    const cy = 3 + Math.floor(random() * (ROWS - 6));
    for (let y = cy - 2; y <= cy + 2; y++) {
      for (let x = cx - 3; x <= cx + 3; x++) {
        if (world[y] && world[y][x] !== undefined && random() > 0.25) world[y][x] = "stone";
      }
    }
  }
  // Oasis, winding trail, and the old ruin approach.
  for (let y = 28; y <= 34; y++) {
    for (let x = 21; x <= 27; x++) {
      const d = Math.hypot(x - 24, y - 31);
      if (d < 2.65) world[y][x] = "water";
      else if (d < 3.5) world[y][x] = "grass";
    }
  }
  setTileRect(9, 10, 7, 6, "sand");
  setTileRect(31, 16, 7, 6, "sand");
  setTileRect(51, 29, 7, 6, "stone");
  // Trails bend between the starting camp, waystone, oasis, and buried ruins.
  paintTrail([[10, 12], [16, 13], [22, 16], [34, 19], [42, 22], [48, 27], [54, 32]], 1);
  paintTrail([[14, 17], [18, 22], [20, 27], [24, 31]], 1);

  for (let i = 0; i < 115; i++) {
    const x = 2 + Math.floor(random() * (COLS - 4));
    const y = 2 + Math.floor(random() * (ROWS - 4));
    if ([[13, 12], [34, 19], [24, 31], [54, 32]].some(([a, b]) => Math.hypot(x - a, y - b) < 5)) continue;
    if (world[y][x] === "path") continue;
    const r = random();
    props.push({
      x: x * TILE + 8,
      y: y * TILE + 8,
      kind: r < 0.48 ? "scrub" : r < 0.74 ? "rock" : r < 0.9 ? "cactus" : "palm",
      solid: r >= 0.48 && r < 0.9
    });
  }
  props.push(
    { x: 232, y: 184, kind: "shelter", solid: true },
    { x: 536, y: 296, kind: "pillar", solid: true },
    { x: 568, y: 328, kind: "pillar", solid: true },
    { x: 552, y: 312, kind: "waystone", solid: true },
    { x: 376, y: 472, kind: "palm" },
    { x: 424, y: 536, kind: "palm" }
  );
}

async function loadAssets() {
  try {
    const manifest = await (await fetch("assets/manifest.json")).json();
    const entries = [["player", manifest.playerSheet], ["tiles", manifest.tilesheet]];
    for (const [key, path] of entries) {
      if (!path) continue;
      await new Promise((resolve) => {
        const image = new Image();
        image.onload = () => { images[key] = image; resolve(); };
        image.onerror = resolve;
        image.src = path;
      });
    }
  } catch {
    // The built-in pixel art is the default until custom assets are added.
  }
}

function saveGame() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      x: player.x, y: player.y, found: Array.from(found), seen: Array.from(seen),
      stormClock, storm, stairsRevealed, notes, tokens
    }));
  } catch {}
}
function readSave() {
  try {
    const value = JSON.parse(localStorage.getItem(SAVE_KEY));
    return Number.isFinite(value?.x) && Number.isFinite(value?.y) ? value : null;
  } catch {
    return null;
  }
}
function applySave(value) {
  player.x = clamp(value.x, 16, WORLD_W - 16);
  player.y = clamp(value.y, 16, WORLD_H - 16);
  (value.found || []).forEach((id) => found.add(id));
  (value.seen || []).forEach((id) => seen.add(id));
  stormClock = value.stormClock || 0;
  storm = !!value.storm;
  stairsRevealed = !!value.stairsRevealed;
  notes = value.notes || 0;
  tokens = value.tokens || 0;
  landmarks.find((item) => item.id === "stairs").hidden = !stairsRevealed;
  updateHud();
}

function updateHud() {
  $("#discovery-count").textContent = found.size + " / 4 discoveries";
  $("#notes-count").textContent = notes + " collected";
  $("#token-count").textContent = tokens + " found";
  $("#objective-text").textContent = found.has("stairs")
    ? "The buried place has been found"
    : stairsRevealed
      ? "Investigate the newly uncovered stairs"
      : found.has("waystone")
        ? "Follow the storm-carved trail"
        : "Find the old waystone";
}
function showToast(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  toastTimer = 2.8;
}
function showDialogue(speaker, lines) {
  $("#interaction-prompt").hidden = true;
  dialogueLines = Array.isArray(lines) ? lines : [lines];
  dialogueIndex = 0;
  $("#dialogue-speaker").textContent = speaker.toUpperCase();
  $("#dialogue-text").textContent = dialogueLines[0];
  $("#dialogue").hidden = false;
  activePanel = "dialogue";
}
function advanceDialogue() {
  dialogueIndex++;
  if (dialogueIndex >= dialogueLines.length) {
    $("#dialogue").hidden = true;
    activePanel = "";
  } else {
    $("#dialogue-text").textContent = dialogueLines[dialogueIndex];
  }
}
function closePanels() {
  ["map-panel", "inventory-panel", "pause-panel", "dialogue"].forEach((id) => {
    $("#" + id).hidden = true;
  });
  activePanel = "";
  $("#interaction-prompt").hidden = true;
}
function openPanel(name) {
  closePanels();
  activePanel = name;
  if (name === "map") {
    $("#map-panel").hidden = false;
    drawMap();
  } else if (name === "inventory") {
    $("#inventory-panel").hidden = false;
  } else if (name === "pause") {
    $("#pause-panel").hidden = false;
  }
}

function isSolid(x, y) {
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return true;
  if (world[ty][tx] === "water") return true;
  return props.some((prop) => prop.solid && Math.hypot(prop.x - x, prop.y - y) < (prop.kind === "cactus" ? 9 : 7));
}
function move(dt) {
  const dx = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
  const dy = Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup"));
  player.moving = !!(dx || dy);
  if (!player.moving) {
    player.frame = 0;
    return;
  }
  const length = Math.hypot(dx, dy) || 1;
  const factor = storm && !nearShelter() ? 0.78 : 1;
  const mx = (dx / length) * player.speed * factor * dt;
  const my = (dy / length) * player.speed * factor * dt;
  if (Math.abs(dx) > Math.abs(dy)) player.face = dx > 0 ? 2 : 1;
  else player.face = dy > 0 ? 0 : 3;

  if (!isSolid(player.x + mx + Math.sign(mx) * 4, player.y)) player.x += mx;
  if (!isSolid(player.x, player.y + my + Math.sign(my) * 4)) player.y += my;
  player.anim += dt;
  if (player.anim > 0.14) {
    player.anim = 0;
    player.frame = (player.frame + 1) % 4;
  }
}
function nearShelter() {
  const shelter = landmarks[0];
  return Math.hypot(player.x - shelter.x, player.y - shelter.y) < 58;
}

function nearbyLandmark() {
  const available = landmarks.filter((item) => !item.hidden || (item.id === "stairs" && stairsRevealed));
  const nearest = available.sort((a, b) =>
    Math.hypot(player.x - a.x, player.y - a.y) - Math.hypot(player.x - b.x, player.y - b.y)
  )[0];
  return nearest && Math.hypot(player.x - nearest.x, player.y - nearest.y) <= nearest.radius ? nearest : null;
}
function updateInteractionPrompt() {
  const prompt = $("#interaction-prompt");
  const nearby = running && !activePanel ? nearbyLandmark() : null;
  prompt.hidden = !nearby;
  if (nearby) $("#interaction-label").textContent = nearby.name;
}
function interact() {
  const nearest = nearbyLandmark();
  if (!nearest) {
    showToast("Nothing close enough to inspect");
    return;
  }

  found.add(nearest.id);

  if (nearest.id === "shelter") {
    notes = Math.max(notes, 1);
    showDialogue("Field journal", [
      "A canvas shelter, anchored against the wind. Someone left a few careful notes here.",
      "When the sky turns copper, look to the old stones."
    ]);
  } else if (nearest.id === "waystone") {
    showDialogue("Old waystone", [
      "A weather-worn marker stands beside the old trail. Its carved lines point east, toward the open dunes.",
      "A shallow groove circles the base. Sand has gathered there for years."
    ]);
  } else if (nearest.id === "oasis") {
    tokens = Math.max(tokens, 1);
    showDialogue("Quiet oasis", [
      "The water is still. Palm shadows stretch across the sand.",
      "A small token rests between the roots. You tuck it safely into your pack."
    ]);
  } else if (nearest.id === "stairs") {
    showDialogue("Buried stairway", [
      "Stone steps descend beneath the dunes. Cool air drifts up from somewhere far below.",
      "The entrance is real. Whatever lies beneath can wait until you are ready."
    ]);
    updateObjective("The buried place has been found");
  }
  updateHud();
  saveGame();
}

function updateObjective(message) {
  $("#objective-text").textContent = message;
}
function markSeen() {
  const tx = Math.floor(player.x / TILE);
  const ty = Math.floor(player.y / TILE);
  for (let y = ty - 7; y <= ty + 7; y++) {
    for (let x = tx - 9; x <= tx + 9; x++) {
      if (x >= 0 && y >= 0 && x < COLS && y < ROWS) seen.add(x + "," + y);
    }
  }
}
function drawTile(x, y, type) {
  const px = x * TILE - camera.x;
  const py = y * TILE - camera.y;
  if (images.tiles && images.tiles.width >= 128 && images.tiles.height >= 16) {
    const index = ({ sand: 0, stone: 2, grass: 3, water: 4, path: 5 })[type] ?? 0;
    ctx.drawImage(images.tiles, index * 16, 0, 16, 16, px, py, 16, 16);
    return;
  }
  const colors = { sand: "#c9ad78", stone: "#8e8067", grass: "#748354", water: "#527b76", path: "#b89767" };
  paintRect(px, py, 16, 16, colors[type] || colors.sand);
  const noise = (x * 73856093 ^ y * 19349663) >>> 0;
  if (type === "water") {
    paintRect(px + (noise % 7), py + 5 + ((noise >>> 4) % 6), 5, 1, "#79a197");
    if ((noise & 3) === 0) paintRect(px + 3, py + 12, 3, 1, "#47736e");
  } else if (type === "grass") {
    paintRect(px + (noise % 12), py + 4 + ((noise >>> 3) % 8), 1, 3, "#9da36d");
    paintRect(px + 5 + ((noise >>> 5) % 7), py + 11, 1, 2, "#526b46");
  } else if (type === "stone") {
    paintRect(px + 2, py + 3, 5, 1, "#b3a181");
    paintRect(px + 9, py + 9, 5, 1, "#716953");
    paintRect(px + 7, py + 4, 1, 4, "#776e5a");
  } else if (type === "path") {
    paintRect(px + (noise % 10), py + 5, 2, 1, "#ddc18a");
    paintRect(px + 9, py + 11, 3, 1, "#a9865b");
  } else {
    paintRect(px + (noise % 11), py + ((noise >>> 4) % 11), 2, 1, "#d9bd88");
    if ((noise & 7) === 0) paintRect(px + 11, py + 4, 1, 2, "#b39162");
  }
}
function drawProp(prop) {
  const x = Math.round(prop.x - camera.x);
  const y = Math.round(prop.y - camera.y);
  if (x < -25 || y < -30 || x > 825 || y > 542) return;
  paintRect(x - 6, y + 3, 12, 3, "rgba(54,42,29,.25)");
  if (prop.kind === "rock" || prop.kind === "pillar") {
    paintRect(x - 6, y - 7, 12, 11, prop.kind === "rock" ? "#88775e" : "#9c8c70");
    paintRect(x - 4, y - 8, 8, 3, "#b9a583");
    paintRect(x + 2, y - 3, 4, 7, "#635b4c");
  } else if (prop.kind === "cactus") {
    paintRect(x - 3, y - 11, 6, 16, "#62764e");
    paintRect(x - 7, y - 5, 4, 3, "#62764e");
    paintRect(x + 3, y - 2, 4, 3, "#62764e");
  } else if (prop.kind === "palm") {
    paintRect(x - 2, y - 12, 4, 16, "#765c3e");
    paintRect(x - 12, y - 19, 11, 5, "#5b744b");
    paintRect(x + 1, y - 20, 12, 5, "#5b744b");
    paintRect(x - 8, y - 23, 8, 5, "#5b744b");
    paintRect(x + 2, y - 24, 8, 5, "#5b744b");
  } else if (prop.kind === "shelter") {
    paintRect(x - 10, y - 6, 20, 12, "#71573b");
    paintRect(x - 12, y - 12, 24, 7, "#c4a16b");
    paintRect(x - 3, y - 2, 6, 8, "#463e31");
    paintRect(x - 10, y - 7, 20, 2, "#e2c58d");
  } else if (prop.kind === "waystone") {
    paintRect(x - 6, y - 12, 12, 16, "#766d5b");
    paintRect(x - 5, y - 14, 10, 3, "#c7b28a");
    paintRect(x - 2, y - 8, 4, 8, "#3d433b");
    paintRect(x - 1, y - 7, 2, 6, "#d4bd82");
    paintRect(x - 8, y + 3, 16, 2, "#9b8969");
  } else if (prop.kind === "scrub") {
    paintRect(x - 5, y - 2, 10, 4, "#858052");
    paintRect(x - 3, y - 5, 7, 4, "#a1a06a");
  }
}
function drawPlayer() {
  const x = Math.round(player.x - camera.x);
  const y = Math.round(player.y - camera.y);
  if (images.player && images.player.width >= 64 && images.player.height >= 96) {
    ctx.drawImage(images.player, player.frame * 16, player.face * 24, 16, 24, x - 8, y - 17, 16, 24);
    return;
  }
  paintRect(x - 6, y + 3, 12, 4, "rgba(54,39,25,.28)");
  paintRect(x - 5, y - 8, 10, 12, "#33443d");
  paintRect(x - 4, y - 15, 8, 8, "#d4b17b");
  paintRect(x - 5, y - 16, 10, 3, "#72573b");
  paintRect(x - 3, y - 6, 6, 5, "#ead7ad");
  ctx.fillStyle = "#25241e";
  if (player.face === 0) { paintRect(x - 3, y - 11, 2, 2, "#25241e"); paintRect(x + 1, y - 11, 2, 2, "#25241e"); }
  else if (player.face === 1) paintRect(x - 4, y - 12, 2, 2, "#25241e");
  else if (player.face === 2) paintRect(x + 2, y - 12, 2, 2, "#25241e");
  const foot = player.moving ? player.frame % 2 : 0;
  paintRect(x - 4 + foot, y + 2, 3, 2, "#5a4631");
  paintRect(x + 1 - foot, y + 2, 3, 2, "#5a4631");
}
function drawStairs() {
  const x = 872 - camera.x, y = 520 - camera.y;
  paintRect(x - 18, y - 9, 36, 19, "#786d58");
  paintRect(x - 12, y - 7, 24, 15, "#c8ad7b");
  paintRect(x - 8, y - 4, 16, 12, "#403d34");
  paintRect(x - 5, y - 2, 10, 2, "#8e8067");
  paintRect(x - 4, y + 2, 8, 2, "#8e8067");
}
function drawWorld() {
  const startX = Math.max(0, Math.floor(camera.x / TILE));
  const startY = Math.max(0, Math.floor(camera.y / TILE));
  for (let y = startY; y < Math.min(ROWS, startY + 34); y++) {
    for (let x = startX; x < Math.min(COLS, startX + 52); x++) drawTile(x, y, world[y][x]);
  }
  const entities = props.map((prop) => ({ y: prop.y, draw: () => drawProp(prop) }));
  entities.push({ y: player.y, draw: drawPlayer });
  if (stairsRevealed) entities.push({ y: 520, draw: drawStairs });
  entities.sort((a, b) => a.y - b.y);
  entities.forEach((entity) => entity.draw());
}
function drawMap() {
  const sx = mapCanvas.width / COLS;
  const sy = mapCanvas.height / ROWS;
  mapCtx.fillStyle = "#242a22";
  mapCtx.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
  for (const key of seen) {
    const [x, y] = key.split(",").map(Number);
    const type = world[y]?.[x] || "sand";
    mapCtx.fillStyle = type === "water" ? "#628b83" : type === "grass" ? "#728457" : type === "stone" ? "#897f6c" : type === "path" ? "#b89967" : "#c5a974";
    mapCtx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy));
  }
  for (const landmark of landmarks) {
    if (found.has(landmark.id) || (landmark.id === "stairs" && stairsRevealed)) {
      mapCtx.fillStyle = "#f2d18a";
      mapCtx.fillRect(landmark.x / TILE * sx - 2, landmark.y / TILE * sy - 2, 5, 5);
    }
  }
  mapCtx.fillStyle = "#fff3cd";
  mapCtx.fillRect(player.x / TILE * sx - 2, player.y / TILE * sy - 2, 5, 5);
}

function updateStorm(dt) {
  stormClock += dt;
  const phase = stormClock % 44;
  const nextStorm = phase > 24 && phase < 36;
  if (nextStorm !== storm) {
    storm = nextStorm;
    if (storm) {
      showToast("A sandstorm is moving in — find shelter");
    } else {
      stairsRevealed = true;
      landmarks.find((item) => item.id === "stairs").hidden = false;
      showToast("The wind has passed. Something surfaced to the east");
      updateObjective("Investigate the newly uncovered stairs");
      saveGame();
    }
  }
  const progress = phase < 24 ? phase / 24 : phase < 36 ? (phase - 24) / 12 : (phase - 36) / 8;
  $("#weather-label").textContent = storm ? "SANDSTORM" : "CLEAR SKIES";
  $("#weather-icon").textContent = storm ? "◌" : "☀";
  $("#storm-meter-fill").style.width = (progress * 100) + "%";
  if (storm) {
    for (let i = 0; i < 3; i++) particles.push({
      x: camera.x + random() * canvas.width,
      y: camera.y + random() * canvas.height,
      life: 1,
      speed: 100 + random() * 160
    });
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.speed * dt;
    p.life -= dt;
    if (p.life <= 0 || p.x > camera.x + WORLD_W) particles.splice(i, 1);
  }
}
function drawStorm() {
  if (!storm || nearShelter()) return;
  ctx.fillStyle = "rgba(190,155,102,.22)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(244,220,176,.34)";
  for (const particle of particles) {
    const x = particle.x - camera.x;
    const y = particle.y - camera.y;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 7, y + 1);
    ctx.stroke();
  }
  const gradient = ctx.createRadialGradient(canvas.width / 2, canvas.height / 2, 80, canvas.width / 2, canvas.height / 2, 470);
  gradient.addColorStop(0, "rgba(107,83,51,0)");
  gradient.addColorStop(1, "rgba(91,73,49,.38)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}
function render() {
  camera.x = clamp(player.x - canvas.width / 2, 0, WORLD_W - canvas.width);
  camera.y = clamp(player.y - canvas.height / 2, 0, WORLD_H - canvas.height);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawWorld();
  drawStorm();
}
function update(dt) {
  clock += dt;
  if (activePanel || !running || !$("#dialogue").hidden) return;
  move(dt);
  markSeen();
  updateStorm(dt);
  updateInteractionPrompt();
  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) $("#toast").hidden = true;
  }
  if (Math.floor(clock / 6) !== Math.floor((clock - dt) / 6)) saveGame();
}
function loop(now) {
  if (!running) return;
  const dt = Math.min((now - last) / 1000 || 0, 0.033);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}
function start(continueGame = false) {
  if (continueGame && saveData) {
    applySave(saveData);
  } else {
    player.x = 168;
    player.y = 200;
    found.clear();
    seen.clear();
    stormClock = 0;
    storm = false;
    stairsRevealed = false;
    notes = 0;
    tokens = 0;
    particles = [];
    keys.clear();
    landmarks.find((item) => item.id === "stairs").hidden = true;
    updateHud();
    saveGame();
  }
  $("#title-screen").hidden = true;
  $("#game-screen").hidden = false;
  closePanels();
  running = true;
  last = performance.now();
  requestAnimationFrame(loop);
}
function returnToTitle() {
  saveGame();
  running = false;
  closePanels();
  $("#game-screen").hidden = true;
  $("#title-screen").hidden = false;
  saveData = readSave();
  $("#continue-button").hidden = !saveData;
}
function onKeyDown(event) {
  const key = event.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
  keys.add(key);
  if (!running || event.repeat) return;
  if (activePanel === "dialogue") {
    if (key === "enter" || key === " ") advanceDialogue();
    return;
  }
  if (key === "escape") {
    if (activePanel) closePanels();
    else openPanel("pause");
  } else if (key === "e" && !activePanel) {
    interact();
  } else if (key === "m") {
    if (activePanel === "map") closePanels(); else openPanel("map");
  } else if (key === "i") {
    if (activePanel === "inventory") closePanels(); else openPanel("inventory");
  }
}
function onKeyUp(event) {
  keys.delete(event.key.toLowerCase());
}

$("#start-button").addEventListener("click", () => start(false));
$("#continue-button").addEventListener("click", () => start(true));
$("#resume-button").addEventListener("click", closePanels);
$("#title-button").addEventListener("click", returnToTitle);
document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", closePanels));
window.addEventListener("keydown", onKeyDown);
window.addEventListener("keyup", onKeyUp);
window.addEventListener("blur", () => keys.clear());
window.addEventListener("beforeunload", saveGame);

buildWorld();
saveData = readSave();
$("#continue-button").hidden = !saveData;
loadAssets();
render();
