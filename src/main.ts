import './style.css';
import { NeonSynth } from './audio/synth';
import { MagiSystem } from './magi/engine';
import { WorldRenderer } from './render/webgl';
import { World } from './sim/world';
import { HudController } from './ui/hud';

const canvas = document.getElementById('world-canvas') as HTMLCanvasElement;
const world = new World(20150622);
const renderer = new WorldRenderer(canvas);
const magi = new MagiSystem();
const synth = new NeonSynth();
const hud = new HudController(world, renderer, magi, synth);

renderer.fitWorld();
window.addEventListener('resize', () => renderer.resize());

// Mouse pan, zoom, pick, and inject
let isDragging = false;
let dragMoved = false;
let lastMouseX = 0;
let lastMouseY = 0;

canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  isDragging = true;
  dragMoved = false;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;

  const rect = canvas.getBoundingClientRect();
  const dpr = canvas.width / Math.max(1, rect.width);
  renderer.camX -= (dx * dpr) / renderer.zoom;
  renderer.camY += (dy * dpr) / renderer.zoom;
  hud.followSelected = false;
});

window.addEventListener('mouseup', (e) => {
  if (!isDragging) return;
  isDragging = false;
  if (!dragMoved && e.target === canvas) {
    const wp = renderer.screenToWorld(e.clientX, e.clientY);
    if (hud.dropMode) {
      hud.spawnEdited(wp.x, wp.y, 6);
    } else {
      const picked = world.pickOrganism(wp.x, wp.y, 22 / Math.max(0.4, renderer.zoom));
      if (picked !== -1) {
        hud.selectOrganism(picked, false);
      }
    }
  }
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    renderer.zoom = Math.max(0.28, Math.min(8.5, renderer.zoom * factor));
  },
  { passive: false },
);

// Main animation loop
let lastFrame = performance.now();
let fpsSmooth = 60;
let lastHudSync = 0;

function frame(now: number): void {
  const dt = Math.max(1, now - lastFrame);
  lastFrame = now;
  fpsSmooth = fpsSmooth * 0.9 + (1000 / dt) * 0.1;

  if (!hud.paused) {
    let aggEvents = { births: 0, deaths: 0, kills: 0, splices: 0, shares: 0 };
    for (let s = 0; s < hud.speed; s++) {
      const ev = world.step();
      aggEvents.births += ev.births;
      aggEvents.deaths += ev.deaths;
      aggEvents.kills += ev.kills;
      aggEvents.splices += ev.splices;
      aggEvents.shares += ev.shares;

      const decision = magi.maybeEvaluate(world);
      if (decision) {
        hud.renderMagiDecision(decision);
        if (decision.passed) synth.playInterventionAlarm();
      }
    }
    synth.update(world, aggEvents);
  }

  renderer.render(world);

  if (now - lastHudSync > 120) {
    lastHudSync = now;
    hud.update(fpsSmooth);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
