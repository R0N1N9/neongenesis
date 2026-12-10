export const GENOME_LEN = 48;
export const NUM_REGS = 16;

export const enum Op {
  NOP = 0,
  LOAD = 1,
  MOV = 2,
  ADD = 3,
  SUB = 4,
  MUL = 5,
  ADDI = 6,
  RAND = 7,
  CMP_GT = 8,
  CMP_GTI = 9,
  CMP_LT = 10,
  CMP_EQ = 11,
  JMP = 12,
  JZ = 13,
  JNZ = 14,
  SENSE_FOOD = 15,
  SENSE_NEAR = 16,
  SENSE_KIN = 17,
  SENSE_CHEM = 18,
  TURN = 19,
  TURNI = 20,
  MOVE = 21,
  EAT = 22,
  ATTACK = 23,
  FORK = 24,
  EMIT_PHER = 25,
  EMIT_TOX = 26,
  SPLICE = 27,
  PHOTOSYNTH = 28,
  SHARE = 29,
  YIELD = 30,
}

export const OP_COUNT = 31;

export type OperandFormat = 'none' | 'ra' | 'imm' | 'ra_rb' | 'ra_imm';

export interface OpMeta {
  name: string;
  format: OperandFormat;
  category: 'ctrl' | 'math' | 'sense' | 'act' | 'bio';
  desc: string;
}

export const OP_META: Record<Op, OpMeta> = {
  [Op.NOP]: { name: 'NOP', format: 'none', category: 'ctrl', desc: 'No operation' },
  [Op.LOAD]: { name: 'LOAD', format: 'ra_imm', category: 'math', desc: 'Ra = imm' },
  [Op.MOV]: { name: 'MOV', format: 'ra_rb', category: 'math', desc: 'Ra = Rb' },
  [Op.ADD]: { name: 'ADD', format: 'ra_rb', category: 'math', desc: 'Ra += Rb' },
  [Op.SUB]: { name: 'SUB', format: 'ra_rb', category: 'math', desc: 'Ra -= Rb' },
  [Op.MUL]: { name: 'MUL', format: 'ra_rb', category: 'math', desc: 'Ra *= Rb' },
  [Op.ADDI]: { name: 'ADDI', format: 'ra_imm', category: 'math', desc: 'Ra += imm' },
  [Op.RAND]: { name: 'RAND', format: 'ra_imm', category: 'math', desc: 'Ra = rand(0..imm)' },
  [Op.CMP_GT]: { name: 'CMP_GT', format: 'ra_rb', category: 'ctrl', desc: 'R3 = Ra > Rb' },
  [Op.CMP_GTI]: { name: 'CMP_GTI', format: 'ra_imm', category: 'ctrl', desc: 'R3 = Ra > imm' },
  [Op.CMP_LT]: { name: 'CMP_LT', format: 'ra_rb', category: 'ctrl', desc: 'R3 = Ra < Rb' },
  [Op.CMP_EQ]: { name: 'CMP_EQ', format: 'ra_rb', category: 'ctrl', desc: 'R3 = Ra == Rb' },
  [Op.JMP]: { name: 'JMP', format: 'imm', category: 'ctrl', desc: 'IP = imm' },
  [Op.JZ]: { name: 'JZ', format: 'imm', category: 'ctrl', desc: 'If R3 == 0, IP = imm' },
  [Op.JNZ]: { name: 'JNZ', format: 'imm', category: 'ctrl', desc: 'If R3 != 0, IP = imm' },
  [Op.SENSE_FOOD]: { name: 'SENSE_FOOD', format: 'ra_rb', category: 'sense', desc: 'Ra = food angle, Rb = local nutrient' },
  [Op.SENSE_NEAR]: { name: 'SENSE_NEAR', format: 'ra_rb', category: 'sense', desc: 'Ra = nearest angle, Rb = dist' },
  [Op.SENSE_KIN]: { name: 'SENSE_KIN', format: 'ra_rb', category: 'sense', desc: 'Ra = isKin(0/1), Rb = target energy' },
  [Op.SENSE_CHEM]: { name: 'SENSE_CHEM', format: 'ra_rb', category: 'sense', desc: 'Ra = pheromone, Rb = toxin' },
  [Op.TURN]: { name: 'TURN', format: 'ra', category: 'act', desc: 'Face angle Ra (deg)' },
  [Op.TURNI]: { name: 'TURNI', format: 'imm', category: 'act', desc: 'Rotate by imm deg' },
  [Op.MOVE]: { name: 'MOVE', format: 'imm', category: 'act', desc: 'Move forward (speed 1..4)' },
  [Op.EAT]: { name: 'EAT', format: 'none', category: 'bio', desc: 'Absorb local nutrients' },
  [Op.ATTACK]: { name: 'ATTACK', format: 'none', category: 'bio', desc: 'Bite nearest non-kin' },
  [Op.FORK]: { name: 'FORK', format: 'none', category: 'bio', desc: 'Mitosis (spawn mutated child)' },
  [Op.EMIT_PHER]: { name: 'EMIT_PHER', format: 'imm', category: 'bio', desc: 'Emit pheromone signal' },
  [Op.EMIT_TOX]: { name: 'EMIT_TOX', format: 'imm', category: 'bio', desc: 'Release toxin cloud' },
  [Op.SPLICE]: { name: 'SPLICE', format: 'ra', category: 'bio', desc: 'Horizontal gene transfer with neighbor' },
  [Op.PHOTOSYNTH]: { name: 'PHOTOSYNTH', format: 'none', category: 'bio', desc: 'Harvest ambient solar energy' },
  [Op.SHARE]: { name: 'SHARE', format: 'none', category: 'bio', desc: 'Share energy with nearest kin' },
  [Op.YIELD]: { name: 'YIELD', format: 'none', category: 'ctrl', desc: 'End CPU cycle early' },
};

const NAME_TO_OP = new Map<string, Op>();
for (let i = 0; i < OP_COUNT; i++) {
  NAME_TO_OP.set(OP_META[i as Op].name, i as Op);
}

/**
 * Instruction bit layout (32-bit unsigned):
 * [0..5]   opcode (6 bits)
 * [6..9]   regA   (4 bits)
 * [10..13] regB   (4 bits)
 * [14..31] imm    (18-bit signed integer, range -131072..131071)
 */
export function encodeInstr(op: Op, ra = 0, rb = 0, imm = 0): number {
  const opBits = (op & 0x3f) >>> 0;
  const raBits = (ra & 0x0f) << 6;
  const rbBits = (rb & 0x0f) << 10;
  const immBits = (imm & 0x3ffff) << 14;
  return (opBits | raBits | rbBits | immBits) >>> 0;
}

export function decodeOp(instr: number): Op {
  return ((instr & 0x3f) % OP_COUNT) as Op;
}

export function decodeRa(instr: number): number {
  return (instr >>> 6) & 0x0f;
}

export function decodeRb(instr: number): number {
  return (instr >>> 10) & 0x0f;
}

export function decodeImm(instr: number): number {
  // Arithmetic right shift preserves sign bit of 18-bit immediate
  return instr >> 14;
}

export function regName(r: number): string {
  switch (r) {
    case 0: return 'R0';
    case 1: return 'R1';
    case 2: return 'R2';
    case 3: return 'R3';
    default: return `R${r}`;
  }
}

export function disassembleInstr(instr: number): string {
  const op = decodeOp(instr);
  const meta = OP_META[op];
  const ra = decodeRa(instr);
  const rb = decodeRb(instr);
  const imm = decodeImm(instr);

  switch (meta.format) {
    case 'none':
      return meta.name;
    case 'ra':
      return `${meta.name} ${regName(ra)}`;
    case 'imm':
      return `${meta.name} ${imm}`;
    case 'ra_rb':
      return `${meta.name} ${regName(ra)}, ${regName(rb)}`;
    case 'ra_imm':
      return `${meta.name} ${regName(ra)}, ${imm}`;
  }
}

export function disassembleGenome(genome: Uint32Array, offset = 0, length = GENOME_LEN): string[] {
  const lines: string[] = [];
  for (let i = 0; i < length; i++) {
    lines.push(disassembleInstr(genome[offset + i]));
  }
  return lines;
}

export interface AssembleResult {
  ok: boolean;
  bytecode: Uint32Array;
  errors: string[];
}

function parseReg(token: string): number | null {
  const t = token.trim().toUpperCase();
  if (t === 'ENERGY') return 0;
  if (t === 'AGE') return 1;
  if (t === 'HEADING') return 2;
  if (t === 'FLAGS') return 3;
  const match = /^R(\d+)$/.exec(t);
  if (!match) return null;
  const n = Number(match[1]);
  return n >= 0 && n < NUM_REGS ? n : null;
}

/**
 * Assemble human-readable Neon Genesis assembly into a GENOME_LEN Uint32Array.
 * Supports labels (`loop:`), comments (`;` or `#`), and register aliases (`ENERGY`, `AGE`, `HEADING`, `FLAGS`).
 */
export function assemble(source: string): AssembleResult {
  const bytecode = new Uint32Array(GENOME_LEN);
  const errors: string[] = [];
  const rawLines = source.split(/\r?\n/);

  // Pass 1: collect labels and clean instruction lines
  const labels = new Map<string, number>();
  const parsedLines: Array<{ lineNo: number; text: string }> = [];

  for (let i = 0; i < rawLines.length; i++) {
    const stripped = rawLines[i].replace(/[;#].*$/, '').trim();
    if (!stripped) continue;

    // Optional label prefix `name:`
    const labelMatch = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(stripped);
    if (labelMatch) {
      labels.set(labelMatch[1].toUpperCase(), parsedLines.length);
      const rest = labelMatch[2].trim();
      if (rest) {
        parsedLines.push({ lineNo: i + 1, text: rest });
      }
    } else {
      parsedLines.push({ lineNo: i + 1, text: stripped });
    }
  }

  if (parsedLines.length > GENOME_LEN) {
    errors.push(`Program exceeds maximum genome length (${parsedLines.length}/${GENOME_LEN} instructions).`);
  }

  const resolveImm = (tok: string): number | null => {
    const clean = tok.trim().toUpperCase();
    if (labels.has(clean)) return labels.get(clean)!;
    const n = Number(clean);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  };

  // Pass 2: encode each instruction
  const limit = Math.min(parsedLines.length, GENOME_LEN);
  for (let pc = 0; pc < limit; pc++) {
    const { lineNo, text } = parsedLines[pc];
    const parts = text.split(/[\s,]+/).filter(Boolean);
    const opName = parts[0].toUpperCase();
    const op = NAME_TO_OP.get(opName);
    if (op === undefined) {
      errors.push(`Line ${lineNo}: Unknown opcode "${parts[0]}"`);
      continue;
    }

    const meta = OP_META[op];
    let ra = 0;
    let rb = 0;
    let imm = 0;

    if (meta.format === 'none') {
      // no operands required
    } else if (meta.format === 'ra') {
      if (parts.length < 2) {
        errors.push(`Line ${lineNo}: ${opName} expects 1 register`);
        continue;
      }
      const r = parseReg(parts[1]);
      if (r === null) {
        errors.push(`Line ${lineNo}: Invalid register "${parts[1]}"`);
        continue;
      }
      ra = r;
    } else if (meta.format === 'imm') {
      if (parts.length < 2) {
        errors.push(`Line ${lineNo}: ${opName} expects an immediate or label`);
        continue;
      }
      const v = resolveImm(parts[1]);
      if (v === null) {
        errors.push(`Line ${lineNo}: Invalid immediate/label "${parts[1]}"`);
        continue;
      }
      imm = v;
    } else if (meta.format === 'ra_rb') {
      if (parts.length < 3) {
        errors.push(`Line ${lineNo}: ${opName} expects 2 registers`);
        continue;
      }
      const r1 = parseReg(parts[1]);
      const r2 = parseReg(parts[2]);
      if (r1 === null || r2 === null) {
        errors.push(`Line ${lineNo}: Invalid registers "${parts[1]}, ${parts[2]}"`);
        continue;
      }
      ra = r1;
      rb = r2;
    } else if (meta.format === 'ra_imm') {
      if (parts.length < 3) {
        errors.push(`Line ${lineNo}: ${opName} expects register and immediate`);
        continue;
      }
      const r1 = parseReg(parts[1]);
      const v = resolveImm(parts[2]);
      if (r1 === null || v === null) {
        errors.push(`Line ${lineNo}: Invalid operands "${parts[1]}, ${parts[2]}"`);
        continue;
      }
      ra = r1;
      imm = v;
    }

    bytecode[pc] = encodeInstr(op, ra, rb, imm);
  }

  return { ok: errors.length === 0, bytecode, errors };
}

/**
 * Compute a stable 32-bit FNV-1a structural hash of a genome's opcodes
 * (ignores minor immediate drift so closely related organisms cluster into species).
 */
export function computeSpeciesHash(genome: Uint32Array, offset = 0): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < GENOME_LEN; i++) {
    const op = decodeOp(genome[offset + i]);
    if (op === Op.NOP) continue;
    h ^= op;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) || 1;
}

/**
 * Classify a genome's primary ecological archetype from its opcodes.
 */
export type Archetype = 'AUTOTROPH' | 'GRAZER' | 'PREDATOR' | 'PARASITE' | 'HIVE' | 'TOXIC' | 'DRIFTER';

export function classifyGenome(genome: Uint32Array, offset = 0): Archetype {
  let attacks = 0;
  let eats = 0;
  let photo = 0;
  let splice = 0;
  let share = 0;
  let tox = 0;
  let pher = 0;

  for (let i = 0; i < GENOME_LEN; i++) {
    const op = decodeOp(genome[offset + i]);
    if (op === Op.ATTACK) attacks++;
    else if (op === Op.EAT) eats++;
    else if (op === Op.PHOTOSYNTH) photo++;
    else if (op === Op.SPLICE) splice++;
    else if (op === Op.SHARE) share++;
    else if (op === Op.EMIT_TOX) tox++;
    else if (op === Op.EMIT_PHER) pher++;
  }

  if (attacks >= 1 && splice >= 1) return 'PARASITE';
  if (attacks >= 1) return 'PREDATOR';
  if (splice >= 1) return 'PARASITE';
  if (share >= 1 || pher >= 2) return 'HIVE';
  if (photo >= 1 && photo >= eats) return 'AUTOTROPH';
  if (tox >= 1) return 'TOXIC';
  if (eats >= 1) return 'GRAZER';
  return 'DRIFTER';
}

export function speciesHue(speciesHash: number, archetype: Archetype): number {
  // Anchor hue bands by archetype with per-species variation for instant visual readability
  const jitter = ((speciesHash % 40) - 20);
  switch (archetype) {
    case 'AUTOTROPH': return (140 + jitter + 360) % 360; // Bio-emerald
    case 'GRAZER':    return (185 + jitter + 360) % 360; // Neon cyan
    case 'PREDATOR':  return (355 + jitter + 360) % 360; // Crimson / Eva-02 red
    case 'PARASITE':  return (285 + jitter + 360) % 360; // Unit-01 violet
    case 'HIVE':      return (42 + jitter + 360) % 360;  // NERV amber-gold
    case 'TOXIC':     return (95 + jitter + 360) % 360;  // Acid chartreuse
    case 'DRIFTER':   return (215 + jitter + 360) % 360; // Ice blue
  }
}
