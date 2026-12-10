import {
  Archetype,
  GENOME_LEN,
  NUM_REGS,
  OP_COUNT,
  Op,
  classifyGenome,
  computeSpeciesHash,
  decodeImm,
  decodeOp,
  decodeRa,
  decodeRb,
  encodeInstr,
  speciesHue,
} from '../vm/isa';
import { compilePreset } from '../vm/presets';

export const WORLD_W = 1024;
export const WORLD_H = 1024;
export const FIELD_W = 128;
export const FIELD_H = 128;
export const FIELD_CELL = WORLD_W / FIELD_W; // 8
export const HASH_W = 64;
export const HASH_H = 64;
export const HASH_CELL = WORLD_W / HASH_W; // 16
export const MAX_ORGANISMS = 3072;
export const MAX_CYCLES_PER_TICK = 14;

export interface SpeciesStat {
  hash: number;
  count: number;
  avgEnergy: number;
  maxGen: number;
  archetype: Archetype;
  hue: number;
  sampleId: number;
}

export interface TelemetryPoint {
  tick: number;
  pop: number;
  speciesCount: number;
  diversity: number;
  avgEnergy: number;
  kills: number;
  splices: number;
  births: number;
}

export interface OrganismSnapshot {
  id: number;
  alive: boolean;
  x: number;
  y: number;
  heading: number;
  energy: number;
  age: number;
  generation: number;
  ip: number;
  speciesHash: number;
  archetype: Archetype;
  hue: number;
  kills: number;
  offspring: number;
  splices: number;
  regs: Int32Array;
  genome: Uint32Array;
}

export interface TickEvents {
  births: number;
  deaths: number;
  kills: number;
  splices: number;
  shares: number;
}

export interface PhyloNode {
  hash: number;
  parentHash: number | null;
  archetype: Archetype;
  hue: number;
  firstTick: number;
  peakPop: number;
  currentPop: number;
  sampleId: number;
}

export interface WorldSnapshot {
  tick: number;
  rngState: number;
  aliveCount: number;
  totalBirths: number;
  totalDeaths: number;
  totalKills: number;
  totalSplices: number;
  maxGeneration: number;
  mutationRate: number;
  solarIntensity: number;
  nutrientRegrow: number;
  activeEventName: string;
  activeEventTicks: number;
  freeTop: number;
  alive: Uint8Array;
  x: Float32Array;
  y: Float32Array;
  heading: Float32Array;
  energy: Float32Array;
  age: Uint32Array;
  generation: Uint32Array;
  ip: Uint16Array;
  speciesHash: Uint32Array;
  hue: Float32Array;
  archetypeCode: Uint8Array;
  kills: Uint16Array;
  offspring: Uint16Array;
  splices: Uint16Array;
  regs: Int32Array;
  genomes: Uint32Array;
  freeStack: Int32Array;
  nutrients: Float32Array;
  pheromones: Float32Array;
  toxins: Float32Array;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const MAX_SNAPSHOTS = 30;
const MAX_PHYLO_NODES = 120;

export class World {
  // Deterministic PRNG state (Mulberry32)
  private rngState: number;

  // Global simulation counters & parameters
  public tick = 0;
  public aliveCount = 0;
  public totalBirths = 0;
  public totalDeaths = 0;
  public totalKills = 0;
  public totalSplices = 0;
  public maxGeneration = 1;

  public mutationRate = 0.045;
  public solarIntensity = 1.0;
  public nutrientRegrow = 0.16;
  public activeEventName = '';
  public activeEventTicks = 0;

  // Organism Structure-of-Arrays (SoA)
  public readonly alive = new Uint8Array(MAX_ORGANISMS);
  public readonly x = new Float32Array(MAX_ORGANISMS);
  public readonly y = new Float32Array(MAX_ORGANISMS);
  public readonly heading = new Float32Array(MAX_ORGANISMS); // degrees 0..360
  public readonly energy = new Float32Array(MAX_ORGANISMS);
  public readonly age = new Uint32Array(MAX_ORGANISMS);
  public readonly generation = new Uint32Array(MAX_ORGANISMS);
  public readonly ip = new Uint16Array(MAX_ORGANISMS);
  public readonly speciesHash = new Uint32Array(MAX_ORGANISMS);
  public readonly hue = new Float32Array(MAX_ORGANISMS);
  public readonly archetypeCode = new Uint8Array(MAX_ORGANISMS);
  public readonly kills = new Uint16Array(MAX_ORGANISMS);
  public readonly offspring = new Uint16Array(MAX_ORGANISMS);
  public readonly splices = new Uint16Array(MAX_ORGANISMS);
  public readonly pulse = new Float32Array(MAX_ORGANISMS); // visual activity pulse 0..1

  public readonly regs = new Int32Array(MAX_ORGANISMS * NUM_REGS);
  public readonly genomes = new Uint32Array(MAX_ORGANISMS * GENOME_LEN);

  // Free slot stack for O(1) spawn
  private readonly freeStack = new Int32Array(MAX_ORGANISMS);
  private freeTop = 0;

  // Spatial hash (flat linked list, zero allocations)
  private readonly hashHead = new Int32Array(HASH_W * HASH_H);
  private readonly hashNext = new Int32Array(MAX_ORGANISMS);

  // Chemical fields (128x128)
  public readonly nutrients = new Float32Array(FIELD_W * FIELD_H);
  public readonly pheromones = new Float32Array(FIELD_W * FIELD_H);
  public readonly toxins = new Float32Array(FIELD_W * FIELD_H);
  private readonly scratchField = new Float32Array(FIELD_W * FIELD_H);

  // Packed RGBA texture buffer for WebGL2 upload (128x128x4)
  public readonly fieldRGBA = new Uint8Array(FIELD_W * FIELD_H * 4);

  // Rolling telemetry & species cache
  public readonly history: TelemetryPoint[] = [];
  public topSpecies: SpeciesStat[] = [];
  public speciesCount = 0;
  public shannonDiversity = 0;
  public lastTickEvents: TickEvents = { births: 0, deaths: 0, kills: 0, splices: 0, shares: 0 };

  // Phylogeny graph & deterministic time-travel snapshots
  public readonly phylogeny = new Map<number, PhyloNode>();
  public readonly snapshots: WorldSnapshot[] = [];
  public enableSnapshots = true;

  private static readonly ARCHETYPES: Archetype[] = [
    'AUTOTROPH',
    'GRAZER',
    'PREDATOR',
    'PARASITE',
    'HIVE',
    'TOXIC',
    'DRIFTER',
  ];

  constructor(seed = 20150622) {
    this.rngState = seed >>> 0;
    this.reset(seed);
  }

  public rand(): number {
    let t = (this.rngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public randInt(max: number): number {
    return (this.rand() * max) | 0;
  }

  public reset(seed = (Date.now() ^ 0x5f3759df) >>> 0): void {
    this.rngState = seed >>> 0;
    this.tick = 0;
    this.aliveCount = 0;
    this.totalBirths = 0;
    this.totalDeaths = 0;
    this.totalKills = 0;
    this.totalSplices = 0;
    this.maxGeneration = 1;
    this.mutationRate = 0.045;
    this.solarIntensity = 1.0;
    this.nutrientRegrow = 0.16;
    this.activeEventName = '';
    this.activeEventTicks = 0;
    this.history.length = 0;
    this.phylogeny.clear();
    this.snapshots.length = 0;

    this.alive.fill(0);
    this.regs.fill(0);
    this.genomes.fill(0);
    this.pheromones.fill(0);
    this.toxins.fill(0);

    // Populate free stack
    this.freeTop = MAX_ORGANISMS;
    for (let i = 0; i < MAX_ORGANISMS; i++) {
      this.freeStack[i] = MAX_ORGANISMS - 1 - i;
    }

    // Seed organic nutrient landscape (multi-frequency blobs)
    this.seedNutrientLandscape();

    // Seed initial diverse ecosystem from real assembled presets
    const grazer = compilePreset('grazer');
    const predator = compilePreset('predator');
    const autotroph = compilePreset('autotroph');
    const parasite = compilePreset('parasite');
    const hive = compilePreset('hive');

    this.spawnCluster(autotroph, 180, 125);
    this.spawnCluster(grazer, 220, 130);
    this.spawnCluster(hive, 90, 130);
    this.spawnCluster(predator, 55, 165);
    this.spawnCluster(parasite, 35, 145);

    this.rebuildSpatialHash();
    this.updateFieldRGBA();
    this.computeTelemetry(this.lastTickEvents);
    if (this.enableSnapshots) {
      this.captureSnapshot();
    }
  }

  private seedNutrientLandscape(): void {
    const centers: Array<{ x: number; y: number; r: number }> = [];
    for (let i = 0; i < 14; i++) {
      centers.push({
        x: this.rand() * FIELD_W,
        y: this.rand() * FIELD_H,
        r: 10 + this.rand() * 18,
      });
    }
    for (let fy = 0; fy < FIELD_H; fy++) {
      for (let fx = 0; fx < FIELD_W; fx++) {
        let val = 28 + this.rand() * 20;
        for (let c = 0; c < centers.length; c++) {
          const dx = Math.min(Math.abs(fx - centers[c].x), FIELD_W - Math.abs(fx - centers[c].x));
          const dy = Math.min(Math.abs(fy - centers[c].y), FIELD_H - Math.abs(fy - centers[c].y));
          const d2 = dx * dx + dy * dy;
          const r2 = centers[c].r * centers[c].r;
          if (d2 < r2 * 2.5) {
            val += 155 * Math.exp(-d2 / (r2 * 0.7));
          }
        }
        this.nutrients[fy * FIELD_W + fx] = Math.min(255, val);
      }
    }
  }

  private spawnCluster(genome: Uint32Array, count: number, initialEnergy: number): void {
    const cx = this.rand() * WORLD_W;
    const cy = this.rand() * WORLD_H;
    for (let i = 0; i < count; i++) {
      const spread = i < count * 0.65 ? 180 : WORLD_W * 0.5;
      const sx = (cx + (this.rand() - 0.5) * spread * 2 + WORLD_W) % WORLD_W;
      const sy = (cy + (this.rand() - 0.5) * spread * 2 + WORLD_H) % WORLD_H;
      this.spawnOrganism(sx, sy, genome, initialEnergy, 1, false);
    }
  }

  public spawnOrganism(
    sx: number,
    sy: number,
    genome: Uint32Array,
    initialEnergy: number,
    gen = 1,
    mutate = false,
    parentHash: number | null = null,
  ): number {
    if (this.freeTop <= 0) return -1;
    const id = this.freeStack[--this.freeTop];

    this.alive[id] = 1;
    this.x[id] = ((sx % WORLD_W) + WORLD_W) % WORLD_W;
    this.y[id] = ((sy % WORLD_H) + WORLD_H) % WORLD_H;
    this.heading[id] = this.rand() * 360;
    this.energy[id] = initialEnergy;
    this.age[id] = 0;
    this.generation[id] = gen;
    if (gen > this.maxGeneration) this.maxGeneration = gen;
    this.ip[id] = 0;
    this.kills[id] = 0;
    this.offspring[id] = 0;
    this.splices[id] = 0;
    this.pulse[id] = 1.0;

    // Clear registers
    const regBase = id * NUM_REGS;
    for (let r = 0; r < NUM_REGS; r++) this.regs[regBase + r] = 0;

    // Copy genome
    const gBase = id * GENOME_LEN;
    for (let i = 0; i < GENOME_LEN; i++) {
      this.genomes[gBase + i] = genome[i] ?? 0;
    }

    if (mutate) {
      this.mutateGenomeInPlace(gBase);
    }

    this.refreshSpeciesMetadata(id, parentHash);
    this.aliveCount++;
    this.totalBirths++;
    return id;
  }

  public refreshSpeciesMetadata(id: number, parentHash: number | null = null): void {
    const prevHash = this.speciesHash[id] || null;
    const gBase = id * GENOME_LEN;
    const hash = computeSpeciesHash(this.genomes, gBase);
    const arch = classifyGenome(this.genomes, gBase);
    const h = speciesHue(hash, arch);
    this.speciesHash[id] = hash;
    this.archetypeCode[id] = World.ARCHETYPES.indexOf(arch);
    this.hue[id] = h;

    if (!this.phylogeny.has(hash) && this.phylogeny.size < MAX_PHYLO_NODES) {
      const origin = parentHash !== null && parentHash !== hash ? parentHash : prevHash !== hash ? prevHash : null;
      this.phylogeny.set(hash, {
        hash,
        parentHash: origin,
        archetype: arch,
        hue: h,
        firstTick: this.tick,
        peakPop: 1,
        currentPop: 1,
        sampleId: id,
      });
    }
  }

  public getArchetype(id: number): Archetype {
    return World.ARCHETYPES[this.archetypeCode[id]] ?? 'DRIFTER';
  }

  private mutateGenomeInPlace(gBase: number): void {
    const rate = this.mutationRate;
    for (let i = 0; i < GENOME_LEN; i++) {
      if (this.rand() < rate) {
        const instr = this.genomes[gBase + i];
        const roll = this.rand();
        if (roll < 0.35) {
          // Mutate opcode
          const newOp = this.randInt(OP_COUNT) as Op;
          this.genomes[gBase + i] = encodeInstr(newOp, decodeRa(instr), decodeRb(instr), decodeImm(instr));
        } else if (roll < 0.65) {
          // Mutate immediate
          const delta = this.randInt(31) - 15;
          const newImm = decodeImm(instr) + delta;
          this.genomes[gBase + i] = encodeInstr(decodeOp(instr), decodeRa(instr), decodeRb(instr), newImm);
        } else if (roll < 0.85) {
          // Mutate register
          const ra = this.rand() < 0.5 ? this.randInt(NUM_REGS) : decodeRa(instr);
          const rb = this.rand() < 0.5 ? this.randInt(NUM_REGS) : decodeRb(instr);
          this.genomes[gBase + i] = encodeInstr(decodeOp(instr), ra, rb, decodeImm(instr));
        } else {
          // Swap with a neighbor instruction (structural rearrangement)
          const j = (i + 1 + this.randInt(5)) % GENOME_LEN;
          const tmp = this.genomes[gBase + j];
          this.genomes[gBase + j] = instr;
          this.genomes[gBase + i] = tmp;
        }
      }
    }
  }

  private killOrganism(id: number, depositNutrients = true): void {
    if (!this.alive[id]) return;
    if (depositNutrients) {
      const fi = this.fieldIndex(this.x[id], this.y[id]);
      this.nutrients[fi] = Math.min(255, this.nutrients[fi] + 35 + Math.max(0, this.energy[id] * 0.45));
    }
    this.alive[id] = 0;
    this.aliveCount--;
    this.totalDeaths++;
    this.freeStack[this.freeTop++] = id;
  }

  private fieldIndex(wx: number, wy: number): number {
    const fx = ((wx / FIELD_CELL) | 0) & (FIELD_W - 1);
    const fy = ((wy / FIELD_CELL) | 0) & (FIELD_H - 1);
    return fy * FIELD_W + fx;
  }

  private rebuildSpatialHash(): void {
    this.hashHead.fill(-1);
    for (let id = 0; id < MAX_ORGANISMS; id++) {
      if (!this.alive[id]) continue;
      const hx = ((this.x[id] / HASH_CELL) | 0) & (HASH_W - 1);
      const hy = ((this.y[id] / HASH_CELL) | 0) & (HASH_H - 1);
      const bucket = hy * HASH_W + hx;
      this.hashNext[id] = this.hashHead[bucket];
      this.hashHead[bucket] = id;
    }
  }

  /**
   * Find nearest living organism within a 3x3 spatial hash neighborhood (~24-32 world units).
   */
  private findNearest(id: number, maxDist: number): { targetId: number; dist: number; angle: number } {
    const ox = this.x[id];
    const oy = this.y[id];
    const cx = ((ox / HASH_CELL) | 0) & (HASH_W - 1);
    const cy = ((oy / HASH_CELL) | 0) & (HASH_H - 1);

    let bestId = -1;
    let bestD2 = maxDist * maxDist;
    let bestDx = 0;
    let bestDy = 0;

    for (let dyCell = -1; dyCell <= 1; dyCell++) {
      const ny = (cy + dyCell + HASH_H) & (HASH_H - 1);
      const row = ny * HASH_W;
      for (let dxCell = -1; dxCell <= 1; dxCell++) {
        const nx = (cx + dxCell + HASH_W) & (HASH_W - 1);
        let cur = this.hashHead[row + nx];
        let checks = 0;
        while (cur !== -1 && checks < 20) {
          checks++;
          if (cur !== id && this.alive[cur]) {
            let dx = this.x[cur] - ox;
            let dy = this.y[cur] - oy;
            if (dx > WORLD_W * 0.5) dx -= WORLD_W;
            else if (dx < -WORLD_W * 0.5) dx += WORLD_W;
            if (dy > WORLD_H * 0.5) dy -= WORLD_H;
            else if (dy < -WORLD_H * 0.5) dy += WORLD_H;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestId = cur;
              bestDx = dx;
              bestDy = dy;
            }
          }
          cur = this.hashNext[cur];
        }
      }
    }

    if (bestId === -1) {
      return { targetId: -1, dist: 999, angle: this.heading[id] | 0 };
    }
    const angle = ((Math.atan2(bestDy, bestDx) * RAD2DEG) + 360) % 360;
    return { targetId: bestId, dist: Math.sqrt(bestD2), angle };
  }

  public step(): TickEvents {
    this.tick++;
    const events: TickEvents = { births: 0, deaths: 0, kills: 0, splices: 0, shares: 0 };

    // Decay temporary world event modifiers
    if (this.activeEventTicks > 0) {
      this.activeEventTicks--;
      if (this.activeEventTicks === 0) {
        this.activeEventName = '';
        this.mutationRate = 0.045;
        this.solarIntensity = 1.0;
        this.nutrientRegrow = 0.16;
      }
    }

    this.rebuildSpatialHash();

    // Update chemical fields every 2 ticks for crisp performance
    if ((this.tick & 1) === 0) {
      this.stepChemicalFields();
    }

    // Execute each alive organism's bytecode CPU
    for (let id = 0; id < MAX_ORGANISMS; id++) {
      if (!this.alive[id]) continue;

      this.age[id]++;
      this.pulse[id] *= 0.88;

      const fi = this.fieldIndex(this.x[id], this.y[id]);
      const localTox = this.toxins[fi];

      // Basal metabolism + toxin damage + senescence
      let drain = 0.36 + (this.age[id] > 1800 ? (this.age[id] - 1800) * 0.0012 : 0);
      if (localTox > 15 && this.getArchetype(id) !== 'TOXIC' && this.getArchetype(id) !== 'AUTOTROPH') {
        drain += localTox * 0.025;
      }
      this.energy[id] -= drain;

      if (this.energy[id] <= 0 || this.age[id] > 4200) {
        this.killOrganism(id, true);
        events.deaths++;
        continue;
      }

      // Sync read-only hardware registers
      const regBase = id * NUM_REGS;
      this.regs[regBase + 0] = this.energy[id] | 0;
      this.regs[regBase + 1] = this.age[id] | 0;
      this.regs[regBase + 2] = this.heading[id] | 0;

      const gBase = id * GENOME_LEN;
      let pc = this.ip[id];
      let movedThisTick = false;
      let nearestCache: { targetId: number; dist: number; angle: number } | null = null;

      for (let cycle = 0; cycle < MAX_CYCLES_PER_TICK; cycle++) {
        const instr = this.genomes[gBase + pc];
        pc = (pc + 1) % GENOME_LEN;

        const op = decodeOp(instr);
        const ra = decodeRa(instr);
        const rb = decodeRb(instr);
        const imm = decodeImm(instr);

        switch (op) {
          case Op.NOP:
            break;
          case Op.LOAD:
            if (ra >= 4) this.regs[regBase + ra] = imm;
            break;
          case Op.MOV:
            if (ra >= 4) this.regs[regBase + ra] = this.regs[regBase + rb];
            break;
          case Op.ADD:
            if (ra >= 4) this.regs[regBase + ra] = (this.regs[regBase + ra] + this.regs[regBase + rb]) | 0;
            break;
          case Op.SUB:
            if (ra >= 4) this.regs[regBase + ra] = (this.regs[regBase + ra] - this.regs[regBase + rb]) | 0;
            break;
          case Op.MUL:
            if (ra >= 4) this.regs[regBase + ra] = Math.imul(this.regs[regBase + ra], this.regs[regBase + rb]);
            break;
          case Op.ADDI:
            if (ra >= 4) this.regs[regBase + ra] = (this.regs[regBase + ra] + imm) | 0;
            break;
          case Op.RAND:
            if (ra >= 4) this.regs[regBase + ra] = this.randInt(Math.max(1, Math.abs(imm) || 360));
            break;
          case Op.CMP_GT:
            this.regs[regBase + 3] = this.regs[regBase + ra] > this.regs[regBase + rb] ? 1 : 0;
            break;
          case Op.CMP_GTI:
            this.regs[regBase + 3] = this.regs[regBase + ra] > imm ? 1 : 0;
            break;
          case Op.CMP_LT:
            this.regs[regBase + 3] = this.regs[regBase + ra] < this.regs[regBase + rb] ? 1 : 0;
            break;
          case Op.CMP_EQ:
            this.regs[regBase + 3] = this.regs[regBase + ra] === this.regs[regBase + rb] ? 1 : 0;
            break;
          case Op.JMP:
            pc = ((imm % GENOME_LEN) + GENOME_LEN) % GENOME_LEN;
            break;
          case Op.JZ:
            if (this.regs[regBase + 3] === 0) pc = ((imm % GENOME_LEN) + GENOME_LEN) % GENOME_LEN;
            break;
          case Op.JNZ:
            if (this.regs[regBase + 3] !== 0) pc = ((imm % GENOME_LEN) + GENOME_LEN) % GENOME_LEN;
            break;

          case Op.SENSE_FOOD: {
            const fx = ((this.x[id] / FIELD_CELL) | 0) & (FIELD_W - 1);
            const fy = ((this.y[id] / FIELD_CELL) | 0) & (FIELD_H - 1);
            const nC = this.nutrients[fy * FIELD_W + fx];
            const nE = this.nutrients[fy * FIELD_W + ((fx + 1) & (FIELD_W - 1))];
            const nW = this.nutrients[fy * FIELD_W + ((fx - 1 + FIELD_W) & (FIELD_W - 1))];
            const nS = this.nutrients[((fy + 1) & (FIELD_H - 1)) * FIELD_W + fx];
            const nN = this.nutrients[((fy - 1 + FIELD_H) & (FIELD_H - 1)) * FIELD_W + fx];
            const gx = nE - nW;
            const gy = nS - nN;
            let angle = this.heading[id];
            if (gx * gx + gy * gy > 1.5) {
              angle = ((Math.atan2(gy, gx) * RAD2DEG) + 360) % 360;
            } else {
              angle = (angle + (this.rand() - 0.5) * 45 + 360) % 360;
            }
            if (ra >= 4) this.regs[regBase + ra] = angle | 0;
            if (rb >= 4) this.regs[regBase + rb] = nC | 0;
            break;
          }

          case Op.SENSE_NEAR: {
            if (!nearestCache) nearestCache = this.findNearest(id, 42);
            if (ra >= 4) this.regs[regBase + ra] = nearestCache.angle | 0;
            if (rb >= 4) this.regs[regBase + rb] = nearestCache.dist | 0;
            break;
          }

          case Op.SENSE_KIN: {
            if (!nearestCache) nearestCache = this.findNearest(id, 42);
            if (nearestCache.targetId !== -1) {
              const tId = nearestCache.targetId;
              const isKin = this.speciesHash[tId] === this.speciesHash[id] ? 1 : 0;
              if (ra >= 4) this.regs[regBase + ra] = isKin;
              if (rb >= 4) this.regs[regBase + rb] = this.energy[tId] | 0;
            } else {
              if (ra >= 4) this.regs[regBase + ra] = 0;
              if (rb >= 4) this.regs[regBase + rb] = 0;
            }
            break;
          }

          case Op.SENSE_CHEM: {
            const cIdx = this.fieldIndex(this.x[id], this.y[id]);
            if (ra >= 4) this.regs[regBase + ra] = this.pheromones[cIdx] | 0;
            if (rb >= 4) this.regs[regBase + rb] = this.toxins[cIdx] | 0;
            break;
          }

          case Op.TURN: {
            const target = ((this.regs[regBase + ra] % 360) + 360) % 360;
            // Smooth steering up to 45 deg/instruction
            let diff = target - this.heading[id];
            if (diff > 180) diff -= 360;
            else if (diff < -180) diff += 360;
            const stepDeg = Math.max(-45, Math.min(45, diff));
            this.heading[id] = (this.heading[id] + stepDeg + 360) % 360;
            this.regs[regBase + 2] = this.heading[id] | 0;
            break;
          }

          case Op.TURNI: {
            this.heading[id] = (this.heading[id] + imm + 3600) % 360;
            this.regs[regBase + 2] = this.heading[id] | 0;
            break;
          }

          case Op.MOVE: {
            if (!movedThisTick) {
              const speed = Math.max(0.5, Math.min(4.0, Math.abs(imm) || 1.5));
              const rad = this.heading[id] * DEG2RAD;
              this.x[id] = (this.x[id] + Math.cos(rad) * speed + WORLD_W) % WORLD_W;
              this.y[id] = (this.y[id] + Math.sin(rad) * speed + WORLD_H) % WORLD_H;
              this.energy[id] -= 0.14 * speed * speed;
              movedThisTick = true;
            }
            break;
          }

          case Op.EAT: {
            const cIdx = this.fieldIndex(this.x[id], this.y[id]);
            const avail = this.nutrients[cIdx];
            if (avail > 1) {
              const bite = Math.min(avail, 11.5);
              this.nutrients[cIdx] -= bite;
              this.energy[id] = Math.min(340, this.energy[id] + bite * 0.92);
              this.regs[regBase + 0] = this.energy[id] | 0;
            }
            break;
          }

          case Op.PHOTOSYNTH: {
            if (!movedThisTick) {
              this.energy[id] = Math.min(260, this.energy[id] + 1.45 * this.solarIntensity);
              this.regs[regBase + 0] = this.energy[id] | 0;
            }
            break;
          }

          case Op.ATTACK: {
            if (!nearestCache) nearestCache = this.findNearest(id, 18);
            if (nearestCache.targetId !== -1 && nearestCache.dist <= 13.5) {
              const tId = nearestCache.targetId;
              if (this.alive[tId] && this.speciesHash[tId] !== this.speciesHash[id]) {
                const dmg = 34 + Math.min(20, this.energy[id] * 0.08);
                this.energy[tId] -= dmg;
                this.energy[id] = Math.min(360, this.energy[id] + dmg * 0.85);
                this.pulse[id] = 1.0;
                this.pulse[tId] = 1.0;
                if (this.energy[tId] <= 0) {
                  this.kills[id]++;
                  this.totalKills++;
                  events.kills++;
                  this.killOrganism(tId, true);
                  events.deaths++;
                }
              }
            } else {
              this.energy[id] -= 0.45; // whiff cost
            }
            break;
          }

          case Op.FORK: {
            if (this.energy[id] >= 135 && this.aliveCount < MAX_ORGANISMS - 4) {
              const childEnergy = this.energy[id] * 0.46;
              this.energy[id] *= 0.48;
              const angle = this.rand() * Math.PI * 2;
              const cx = this.x[id] + Math.cos(angle) * 6;
              const cy = this.y[id] + Math.sin(angle) * 6;
              const childGenome = this.genomes.subarray(gBase, gBase + GENOME_LEN);
              const childId = this.spawnOrganism(
                cx,
                cy,
                childGenome,
                childEnergy,
                this.generation[id] + 1,
                true,
                this.speciesHash[id],
              );
              if (childId !== -1) {
                this.offspring[id]++;
                events.births++;
                this.pulse[id] = 0.9;
              }
            }
            break;
          }

          case Op.EMIT_PHER: {
            const cIdx = this.fieldIndex(this.x[id], this.y[id]);
            const amt = Math.max(4, Math.min(40, Math.abs(imm) || 12));
            this.pheromones[cIdx] = Math.min(255, this.pheromones[cIdx] + amt);
            this.energy[id] -= 0.15;
            break;
          }

          case Op.EMIT_TOX: {
            const cIdx = this.fieldIndex(this.x[id], this.y[id]);
            const amt = Math.max(4, Math.min(36, Math.abs(imm) || 14));
            this.toxins[cIdx] = Math.min(255, this.toxins[cIdx] + amt);
            this.energy[id] -= 0.35;
            break;
          }

          case Op.SPLICE: {
            if (!nearestCache) nearestCache = this.findNearest(id, 18);
            if (nearestCache.targetId !== -1 && nearestCache.dist <= 15 && this.alive[nearestCache.targetId]) {
              const tId = nearestCache.targetId;
              const count = Math.max(1, Math.min(4, Math.abs(this.regs[regBase + ra]) || 2));
              const tBase = tId * GENOME_LEN;
              const startSrc = this.randInt(GENOME_LEN - count);
              const startDst = this.randInt(GENOME_LEN - count);
              if (this.regs[regBase + ra] >= 0) {
                // Absorb neighbor's code into self
                for (let k = 0; k < count; k++) {
                  this.genomes[gBase + startDst + k] = this.genomes[tBase + startSrc + k];
                }
                this.refreshSpeciesMetadata(id);
              } else {
                // Viral injection into neighbor
                for (let k = 0; k < count; k++) {
                  this.genomes[tBase + startDst + k] = this.genomes[gBase + startSrc + k];
                }
                this.refreshSpeciesMetadata(tId);
              }
              this.splices[id]++;
              this.totalSplices++;
              events.splices++;
              this.pulse[id] = 1.0;
              this.energy[id] -= 0.8;
            }
            break;
          }

          case Op.SHARE: {
            if (!nearestCache) nearestCache = this.findNearest(id, 20);
            if (
              nearestCache.targetId !== -1 &&
              nearestCache.dist <= 18 &&
              this.alive[nearestCache.targetId] &&
              this.speciesHash[nearestCache.targetId] === this.speciesHash[id] &&
              this.energy[id] > 80
            ) {
              const transfer = 12;
              this.energy[id] -= transfer;
              this.energy[nearestCache.targetId] = Math.min(320, this.energy[nearestCache.targetId] + transfer * 0.95);
              events.shares++;
            }
            break;
          }

          case Op.YIELD:
            cycle = MAX_CYCLES_PER_TICK; // break out cleanly
            break;
        }
      }

      this.ip[id] = pc;
    }

    // Emergency abiogenesis: if population drops critically low, spark primordial soup
    if (this.aliveCount < 24) {
      const grazer = compilePreset('grazer');
      const auto = compilePreset('autotroph');
      for (let i = 0; i < 16; i++) {
        this.spawnOrganism(this.rand() * WORLD_W, this.rand() * WORLD_H, i % 2 === 0 ? grazer : auto, 130, 1, true);
      }
    }

    this.lastTickEvents = events;
    if ((this.tick & 1) === 0) {
      this.updateFieldRGBA();
    }
    if (this.tick % 10 === 0) {
      this.computeTelemetry(events);
    }
    if (this.enableSnapshots && this.tick % 50 === 0) {
      this.captureSnapshot();
    }

    return events;
  }

  private stepChemicalFields(): void {
    const N = FIELD_W * FIELD_H;
    const nut = this.nutrients;
    const pher = this.pheromones;
    const tox = this.toxins;
    const tmp = this.scratchField;

    // Gentle nutrient regrowth + subtle drift
    const regrow = this.nutrientRegrow;
    for (let i = 0; i < N; i++) {
      const cur = nut[i];
      if (cur < 210) {
        nut[i] = Math.min(255, cur + regrow * (0.4 + (cur / 255) * 0.9));
      }
    }

    // Diffuse & decay pheromones
    for (let y = 0; y < FIELD_H; y++) {
      const row = y * FIELD_W;
      const up = ((y - 1 + FIELD_H) & (FIELD_H - 1)) * FIELD_W;
      const dn = ((y + 1) & (FIELD_H - 1)) * FIELD_W;
      for (let x = 0; x < FIELD_W; x++) {
        const l = (x - 1 + FIELD_W) & (FIELD_W - 1);
        const r = (x + 1) & (FIELD_W - 1);
        const avg = (pher[row + x] * 4 + pher[row + l] + pher[row + r] + pher[up + x] + pher[dn + x]) * 0.125;
        tmp[row + x] = avg * 0.965;
      }
    }
    pher.set(tmp);

    // Diffuse & decay toxins
    for (let y = 0; y < FIELD_H; y++) {
      const row = y * FIELD_W;
      const up = ((y - 1 + FIELD_H) & (FIELD_H - 1)) * FIELD_W;
      const dn = ((y + 1) & (FIELD_H - 1)) * FIELD_W;
      for (let x = 0; x < FIELD_W; x++) {
        const l = (x - 1 + FIELD_W) & (FIELD_W - 1);
        const r = (x + 1) & (FIELD_W - 1);
        const avg = (tox[row + x] * 4 + tox[row + l] + tox[row + r] + tox[up + x] + tox[dn + x]) * 0.125;
        tmp[row + x] = avg * 0.955;
      }
    }
    tox.set(tmp);
  }

  public updateFieldRGBA(): void {
    const N = FIELD_W * FIELD_H;
    const rgba = this.fieldRGBA;
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      rgba[o] = this.nutrients[i] | 0;
      rgba[o + 1] = this.pheromones[i] | 0;
      rgba[o + 2] = this.toxins[i] | 0;
      rgba[o + 3] = 255;
    }
  }

  public computeTelemetry(events: TickEvents): void {
    const map = new Map<
      number,
      { count: number; energySum: number; maxGen: number; arch: Archetype; hue: number; sampleId: number }
    >();
    let totalEnergy = 0;

    for (let id = 0; id < MAX_ORGANISMS; id++) {
      if (!this.alive[id]) continue;
      totalEnergy += this.energy[id];
      const h = this.speciesHash[id];
      const existing = map.get(h);
      if (existing) {
        existing.count++;
        existing.energySum += this.energy[id];
        if (this.generation[id] > existing.maxGen) existing.maxGen = this.generation[id];
      } else {
        map.set(h, {
          count: 1,
          energySum: this.energy[id],
          maxGen: this.generation[id],
          arch: this.getArchetype(id),
          hue: this.hue[id],
          sampleId: id,
        });
      }
    }

    this.speciesCount = map.size;
    let shannon = 0;
    const pop = Math.max(1, this.aliveCount);
    const list: SpeciesStat[] = [];
    for (const node of this.phylogeny.values()) {
      node.currentPop = 0;
    }
    for (const [hash, s] of map.entries()) {
      const p = s.count / pop;
      shannon -= p * Math.log(p);
      list.push({
        hash,
        count: s.count,
        avgEnergy: s.energySum / s.count,
        maxGen: s.maxGen,
        archetype: s.arch,
        hue: s.hue,
        sampleId: s.sampleId,
      });
      const node = this.phylogeny.get(hash);
      if (node) {
        node.currentPop = s.count;
        node.sampleId = s.sampleId;
        if (s.count > node.peakPop) node.peakPop = s.count;
      }
    }
    list.sort((a, b) => b.count - a.count);
    this.topSpecies = list.slice(0, 10);
    this.shannonDiversity = shannon;

    this.history.push({
      tick: this.tick,
      pop: this.aliveCount,
      speciesCount: this.speciesCount,
      diversity: shannon,
      avgEnergy: totalEnergy / pop,
      kills: events.kills,
      splices: events.splices,
      births: events.births,
    });
    if (this.history.length > 160) {
      this.history.shift();
    }
  }

  public pickOrganism(wx: number, wy: number, radius = 20): number {
    let bestId = -1;
    let bestD2 = radius * radius;
    for (let id = 0; id < MAX_ORGANISMS; id++) {
      if (!this.alive[id]) continue;
      const dx = this.x[id] - wx;
      const dy = this.y[id] - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = id;
      }
    }
    return bestId;
  }

  public getOrganismSnapshot(id: number): OrganismSnapshot | null {
    if (id < 0 || id >= MAX_ORGANISMS || !this.alive[id]) return null;
    const regBase = id * NUM_REGS;
    const gBase = id * GENOME_LEN;
    return {
      id,
      alive: true,
      x: this.x[id],
      y: this.y[id],
      heading: this.heading[id],
      energy: this.energy[id],
      age: this.age[id],
      generation: this.generation[id],
      ip: this.ip[id],
      speciesHash: this.speciesHash[id],
      archetype: this.getArchetype(id),
      hue: this.hue[id],
      kills: this.kills[id],
      offspring: this.offspring[id],
      splices: this.splices[id],
      regs: this.regs.slice(regBase, regBase + NUM_REGS),
      genome: this.genomes.slice(gBase, gBase + GENOME_LEN),
    };
  }

  // --- World Interventions (MAGI & User Commands) ---

  public triggerSolarFlare(): string {
    this.solarIntensity = 2.4;
    this.mutationRate = 0.085;
    this.activeEventName = 'SOLAR FLARE';
    this.activeEventTicks = 260;
    for (let id = 0; id < MAX_ORGANISMS; id++) {
      if (!this.alive[id]) continue;
      if (this.getArchetype(id) !== 'AUTOTROPH') {
        this.energy[id] *= 0.84;
      }
    }
    return 'Solar intensity 240% | Autotroph surge | Non-autotrophs heat-stressed (-16% E)';
  }

  public triggerNutrientBloom(): string {
    this.nutrientRegrow = 0.42;
    this.activeEventName = 'LCL NUTRIENT BLOOM';
    this.activeEventTicks = 240;
    for (let k = 0; k < 6; k++) {
      const cx = this.randInt(FIELD_W);
      const cy = this.randInt(FIELD_H);
      for (let dy = -12; dy <= 12; dy++) {
        for (let dx = -12; dx <= 12; dx++) {
          if (dx * dx + dy * dy <= 144) {
            const fx = (cx + dx + FIELD_W) & (FIELD_W - 1);
            const fy = (cy + dy + FIELD_H) & (FIELD_H - 1);
            this.nutrients[fy * FIELD_W + fx] = Math.min(255, this.nutrients[fy * FIELD_W + fx] + 150);
          }
        }
      }
    }
    this.updateFieldRGBA();
    return '6 high-density LCL nutrient blooms deployed across biosphere.';
  }

  public triggerMutagenWave(): string {
    this.mutationRate = 0.16;
    this.activeEventName = 'MUTAGEN WAVE';
    this.activeEventTicks = 220;
    let mutated = 0;
    for (let id = 0; id < MAX_ORGANISMS; id++) {
      if (!this.alive[id]) continue;
      if (this.rand() < 0.25) {
        this.mutateGenomeInPlace(id * GENOME_LEN);
        this.refreshSpeciesMetadata(id);
        this.pulse[id] = 1.0;
        mutated++;
      }
    }
    return `Ionizing mutagen pulse hit ${mutated} organisms; mutation rate spiked to 16%.`;
  }

  public triggerApexDrop(): string {
    const predator = compilePreset('predator');
    const parasite = compilePreset('parasite');
    const cx = this.rand() * WORLD_W;
    const cy = this.rand() * WORLD_H;
    let spawned = 0;
    for (let i = 0; i < 24; i++) {
      const g = i < 16 ? predator : parasite;
      const id = this.spawnOrganism(
        cx + (this.rand() - 0.5) * 140,
        cy + (this.rand() - 0.5) * 140,
        g,
        175,
        Math.max(1, this.maxGeneration - 1),
        true,
      );
      if (id !== -1) spawned++;
    }
    this.activeEventName = 'ANGEL APEX DROP';
    this.activeEventTicks = 180;
    return `Deployed ${spawned} EVA-HUNTER & ANGEL-SPLICE apex units into sector (${cx | 0}, ${cy | 0}).`;
  }

  public triggerToxinPurge(): string {
    this.toxins.fill(0);
    this.updateFieldRGBA();
    this.activeEventName = 'BIOSPHERE PURGE';
    this.activeEventTicks = 120;
    return 'All atmospheric toxin fields scrubbed to 0.0%.';
  }

  // --- Deterministic Time-Travel Snapshots ---

  public captureSnapshot(): WorldSnapshot {
    const snap: WorldSnapshot = {
      tick: this.tick,
      rngState: this.rngState,
      aliveCount: this.aliveCount,
      totalBirths: this.totalBirths,
      totalDeaths: this.totalDeaths,
      totalKills: this.totalKills,
      totalSplices: this.totalSplices,
      maxGeneration: this.maxGeneration,
      mutationRate: this.mutationRate,
      solarIntensity: this.solarIntensity,
      nutrientRegrow: this.nutrientRegrow,
      activeEventName: this.activeEventName,
      activeEventTicks: this.activeEventTicks,
      freeTop: this.freeTop,
      alive: this.alive.slice(),
      x: this.x.slice(),
      y: this.y.slice(),
      heading: this.heading.slice(),
      energy: this.energy.slice(),
      age: this.age.slice(),
      generation: this.generation.slice(),
      ip: this.ip.slice(),
      speciesHash: this.speciesHash.slice(),
      hue: this.hue.slice(),
      archetypeCode: this.archetypeCode.slice(),
      kills: this.kills.slice(),
      offspring: this.offspring.slice(),
      splices: this.splices.slice(),
      regs: this.regs.slice(),
      genomes: this.genomes.slice(),
      freeStack: this.freeStack.slice(),
      nutrients: this.nutrients.slice(),
      pheromones: this.pheromones.slice(),
      toxins: this.toxins.slice(),
    };
    this.snapshots.push(snap);
    if (this.snapshots.length > MAX_SNAPSHOTS) {
      this.snapshots.shift();
    }
    return snap;
  }

  public restoreSnapshot(index: number): boolean {
    const snap = this.snapshots[index];
    if (!snap) return false;
    this.tick = snap.tick;
    this.rngState = snap.rngState;
    this.aliveCount = snap.aliveCount;
    this.totalBirths = snap.totalBirths;
    this.totalDeaths = snap.totalDeaths;
    this.totalKills = snap.totalKills;
    this.totalSplices = snap.totalSplices;
    this.maxGeneration = snap.maxGeneration;
    this.mutationRate = snap.mutationRate;
    this.solarIntensity = snap.solarIntensity;
    this.nutrientRegrow = snap.nutrientRegrow;
    this.activeEventName = snap.activeEventName;
    this.activeEventTicks = snap.activeEventTicks;
    this.freeTop = snap.freeTop;

    this.alive.set(snap.alive);
    this.x.set(snap.x);
    this.y.set(snap.y);
    this.heading.set(snap.heading);
    this.energy.set(snap.energy);
    this.age.set(snap.age);
    this.generation.set(snap.generation);
    this.ip.set(snap.ip);
    this.speciesHash.set(snap.speciesHash);
    this.hue.set(snap.hue);
    this.archetypeCode.set(snap.archetypeCode);
    this.kills.set(snap.kills);
    this.offspring.set(snap.offspring);
    this.splices.set(snap.splices);
    this.regs.set(snap.regs);
    this.genomes.set(snap.genomes);
    this.freeStack.set(snap.freeStack);
    this.nutrients.set(snap.nutrients);
    this.pheromones.set(snap.pheromones);
    this.toxins.set(snap.toxins);

    // Truncate future snapshots so branching creates a clean new timeline
    this.snapshots.length = index + 1;
    this.rebuildSpatialHash();
    this.updateFieldRGBA();
    this.computeTelemetry({ births: 0, deaths: 0, kills: 0, splices: 0, shares: 0 });
    return true;
  }
}
