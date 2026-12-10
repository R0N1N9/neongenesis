import { PhyloNode, World } from '../sim/world';

interface LayoutNode {
  node: PhyloNode;
  x: number;
  y: number;
  r: number;
}

/**
 * Renders an interactive phylogenetic speciation tree on a 2D canvas.
 * X-axis = evolutionary time (firstTick), Y-axis = lineage lane grouped by root ancestor.
 * Clicking any living clade node locks onto a representative organism.
 */
export class PhylogenyView {
  private canvas: HTMLCanvasElement;
  private layout: LayoutNode[] = [];

  constructor(canvas: HTMLCanvasElement, onSelectSample: (sampleId: number) => void) {
    this.canvas = canvas;
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.canvas.width;
      const sy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.canvas.height;
      for (const item of this.layout) {
        if (item.node.currentPop <= 0) continue;
        const dx = item.x - sx;
        const dy = item.y - sy;
        if (dx * dx + dy * dy <= (item.r + 6) * (item.r + 6)) {
          onSelectSample(item.node.sampleId);
          return;
        }
      }
    });
  }

  public render(world: World): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.fillStyle = '#04060a';
    ctx.fillRect(0, 0, w, h);

    // Subtle vertical time-grid lines
    ctx.strokeStyle = 'rgba(255, 136, 26, 0.08)';
    ctx.lineWidth = 1;
    for (let gx = 1; gx < 5; gx++) {
      const px = (gx / 5) * w;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }

    const nodes = Array.from(world.phylogeny.values());
    if (nodes.length === 0) return;

    // Sort by firstTick then hash for stable layout
    nodes.sort((a, b) => a.firstTick - b.firstTick || a.hash - b.hash);
    const maxTick = Math.max(10, world.tick);

    // Assign deterministic Y lanes based on root ancestor & speciation order
    const posMap = new Map<number, LayoutNode>();
    const padX = 18;
    const padY = 18;
    const usableW = w - padX * 2;
    const usableH = h - padY * 2;

    this.layout = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const x = padX + (Math.min(n.firstTick, maxTick) / maxTick) * usableW;
      const y = padY + ((i + 0.5) / Math.max(1, nodes.length)) * usableH;
      const r = n.currentPop > 0 ? Math.min(8, 3.2 + Math.sqrt(n.currentPop) * 0.45) : 2.2;
      const item: LayoutNode = { node: n, x, y, r };
      posMap.set(n.hash, item);
      this.layout.push(item);
    }

    // Draw parent -> child speciation branches
    ctx.lineWidth = 1.2;
    for (const item of this.layout) {
      if (item.node.parentHash === null) continue;
      const parent = posMap.get(item.node.parentHash);
      if (!parent) continue;
      const alive = item.node.currentPop > 0;
      ctx.strokeStyle = alive
        ? `hsla(${item.node.hue}, 85%, 58%, 0.55)`
        : 'rgba(120, 140, 168, 0.18)';
      ctx.beginPath();
      ctx.moveTo(parent.x, parent.y);
      ctx.lineTo(parent.x, item.y);
      ctx.lineTo(item.x, item.y);
      ctx.stroke();
    }

    // Draw clade nodes
    for (const item of this.layout) {
      const alive = item.node.currentPop > 0;
      ctx.beginPath();
      ctx.arc(item.x, item.y, item.r, 0, Math.PI * 2);
      if (alive) {
        ctx.fillStyle = `hsl(${item.node.hue}, 92%, 58%)`;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(110, 128, 152, 0.35)';
        ctx.fill();
      }
    }

    // Label top 5 living clades
    const living = this.layout
      .filter((l) => l.node.currentPop > 0)
      .sort((a, b) => b.node.currentPop - a.node.currentPop)
      .slice(0, 5);
    ctx.font = '9px monospace';
    ctx.fillStyle = '#e6edf6';
    for (const item of living) {
      const label = `${item.node.archetype.slice(0, 4)} (${item.node.currentPop})`;
      const tx = item.x + item.r + 4 > w - 62 ? item.x - 62 : item.x + item.r + 4;
      ctx.fillText(label, tx, item.y + 3);
    }
  }
}
