import { describe, expect, it } from 'vitest';
import { MagiSystem } from '../magi/engine';
import { compilePreset } from '../vm/presets';
import { World } from './world';

describe('World Simulation & MAGI Consensus', () => {
  it('initializes deterministically and sustains life across 120 ticks', () => {
    const world = new World(424242);
    const initialPop = world.aliveCount;
    expect(initialPop).toBeGreaterThan(400);

    for (let i = 0; i < 120; i++) {
      world.step();
    }

    expect(world.tick).toBe(120);
    expect(world.aliveCount).toBeGreaterThan(100);
    expect(world.speciesCount).toBeGreaterThan(2);
    expect(world.history.length).toBeGreaterThan(5);
  });

  it('supports spawning custom bytecode and inspecting live snapshots', () => {
    const world = new World(777);
    const hunter = compilePreset('predator');
    const id = world.spawnOrganism(512, 512, hunter, 180, 1, false);
    expect(id).toBeGreaterThanOrEqual(0);

    world.step();
    const snap = world.getOrganismSnapshot(id);
    expect(snap).not.toBeNull();
    expect(snap!.archetype).toBe('PREDATOR');
    expect(snap!.age).toBe(1);

    const analysis = MagiSystem.analyzeGenome(snap!);
    expect(analysis).toContain('[CASPER-3]');
    expect(analysis).toContain('hunter');
  });

  it('executes MAGI 3-node votes and world interventions', () => {
    const world = new World(999);
    const magi = new MagiSystem();
    const decision = magi.voteAndExecute(world, 'MUTAGEN_WAVE', true);
    expect(decision.votes.length).toBe(3);
    expect(decision.passed).toBe(true);
    expect(world.activeEventName).toBe('MUTAGEN WAVE');
    expect(world.mutationRate).toBeGreaterThan(0.1);
  });

  it('supports deterministic time-travel snapshot restore and tracks phylogeny clades', () => {
    const world = new World(1337);
    expect(world.snapshots.length).toBe(1);
    expect(world.phylogeny.size).toBeGreaterThanOrEqual(5);

    for (let i = 0; i < 60; i++) world.step();
    expect(world.snapshots.length).toBeGreaterThanOrEqual(2);
    const snapTick = world.snapshots[1].tick;
    const snapPop = world.snapshots[1].aliveCount;

    for (let i = 0; i < 20; i++) world.step();
    expect(world.tick).toBe(80);

    const restored = world.restoreSnapshot(1);
    expect(restored).toBe(true);
    expect(world.tick).toBe(snapTick);
    expect(world.aliveCount).toBe(snapPop);
  });
});
