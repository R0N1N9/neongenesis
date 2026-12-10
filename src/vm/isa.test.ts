import { describe, expect, it } from 'vitest';
import {
  GENOME_LEN,
  Op,
  assemble,
  classifyGenome,
  computeSpeciesHash,
  decodeImm,
  decodeOp,
  decodeRa,
  decodeRb,
  disassembleInstr,
  encodeInstr,
} from './isa';
import { SPECIES_PRESETS, compilePreset } from './presets';

describe('Bytecode ISA & Assembler', () => {
  it('encodes and decodes instructions including negative immediates', () => {
    const instr = encodeInstr(Op.TURNI, 4, 7, -45);
    expect(decodeOp(instr)).toBe(Op.TURNI);
    expect(decodeRa(instr)).toBe(4);
    expect(decodeRb(instr)).toBe(7);
    expect(decodeImm(instr)).toBe(-45);
    expect(disassembleInstr(instr)).toBe('TURNI -45');
  });

  it('assembles labels, register aliases, and comments cleanly', () => {
    const res = assemble(`
      ; simple test loop
      start:
        SENSE_FOOD R4, R5
        CMP_GTI ENERGY, 140
        JZ start
        FORK
    `);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.bytecode.length).toBe(GENOME_LEN);
    expect(decodeOp(res.bytecode[0])).toBe(Op.SENSE_FOOD);
    expect(decodeOp(res.bytecode[1])).toBe(Op.CMP_GTI);
    expect(decodeRa(res.bytecode[1])).toBe(0); // ENERGY -> R0
    expect(decodeImm(res.bytecode[1])).toBe(140);
    expect(decodeOp(res.bytecode[2])).toBe(Op.JZ);
    expect(decodeImm(res.bytecode[2])).toBe(0); // start -> 0
    expect(decodeOp(res.bytecode[3])).toBe(Op.FORK);
  });

  it('reports syntax errors cleanly', () => {
    const res = assemble('UNKNOWN_OP R4, 10');
    expect(res.ok).toBe(false);
    expect(res.errors[0]).toContain('Unknown opcode');
  });

  it('compiles all starter species presets and classifies their archetypes', () => {
    for (const preset of SPECIES_PRESETS) {
      const code = compilePreset(preset.id);
      expect(code.length).toBe(GENOME_LEN);
      expect(computeSpeciesHash(code)).toBeGreaterThan(0);
      expect(classifyGenome(code)).toBe(preset.tag);
    }
  });
});
