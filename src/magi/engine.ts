import { GENOME_LEN, Op, decodeImm, decodeOp, disassembleGenome } from '../vm/isa';
import { OrganismSnapshot, World } from '../sim/world';

export type InterventionType = 'SOLAR_FLARE' | 'NUTRIENT_BLOOM' | 'MUTAGEN_WAVE' | 'APEX_DROP' | 'TOXIN_PURGE';

export interface MagiVote {
  node: 'MELCHIOR-1' | 'BALTHASAR-2' | 'CASPER-3';
  role: string;
  vote: 'APPROVE' | 'REJECT';
  reason: string;
}

export interface MagiDecision {
  tick: number;
  proposal: InterventionType;
  passed: boolean;
  votes: [MagiVote, MagiVote, MagiVote];
  outcome: string;
}

export class MagiSystem {
  public autoMode = true;
  public lastEvalTick = 0;
  public readonly log: MagiDecision[] = [];
  public latestVotes: [MagiVote, MagiVote, MagiVote] = [
    { node: 'MELCHIOR-1', role: 'ECOLOGIST', vote: 'APPROVE', reason: 'Biosphere initialization nominal.' },
    { node: 'BALTHASAR-2', role: 'ADVERSARIAL', vote: 'APPROVE', reason: 'Monitoring for monoculture stagnation.' },
    { node: 'CASPER-3', role: 'CODE ANALYST', vote: 'APPROVE', reason: 'Bytecode VM telemetry synced.' },
  ];

  public maybeEvaluate(world: World): MagiDecision | null {
    if (!this.autoMode) return null;
    if (world.tick - this.lastEvalTick < 240) return null;
    this.lastEvalTick = world.tick;

    const proposal = this.selectProposal(world);
    if (!proposal) return null;
    return this.voteAndExecute(world, proposal, false);
  }

  private selectProposal(world: World): InterventionType | null {
    const pop = world.aliveCount;
    const topShare = world.topSpecies.length > 0 ? world.topSpecies[0].count / Math.max(1, pop) : 0;

    if (pop < 260) return 'NUTRIENT_BLOOM';
    if (topShare > 0.52) return 'APEX_DROP';
    if (world.shannonDiversity < 1.15) return 'MUTAGEN_WAVE';
    if (pop > 2400) return 'SOLAR_FLARE';

    // Check average toxin level
    let toxSum = 0;
    for (let i = 0; i < world.toxins.length; i += 8) toxSum += world.toxins[i];
    if (toxSum / (world.toxins.length / 8) > 30) return 'TOXIN_PURGE';

    // Periodic evolutionary pressure
    if (world.tick % 720 === 0) {
      return world.rand() < 0.5 ? 'SOLAR_FLARE' : 'MUTAGEN_WAVE';
    }
    return null;
  }

  public voteAndExecute(world: World, proposal: InterventionType, forceOverride = false): MagiDecision {
    const pop = world.aliveCount;
    const topShare = world.topSpecies.length > 0 ? world.topSpecies[0].count / Math.max(1, pop) : 0;
    const div = world.shannonDiversity;

    const melchior = this.voteMelchior(proposal, pop, div);
    const balthasar = this.voteBalthasar(proposal, pop, topShare);
    const casper = this.voteCasper(proposal, world);

    const approvals = [melchior, balthasar, casper].filter((v) => v.vote === 'APPROVE').length;
    const passed = forceOverride || approvals >= 2;

    let outcome = 'PROPOSAL VETOED BY MAGI MAJORITY';
    if (passed) {
      switch (proposal) {
        case 'SOLAR_FLARE':
          outcome = world.triggerSolarFlare();
          break;
        case 'NUTRIENT_BLOOM':
          outcome = world.triggerNutrientBloom();
          break;
        case 'MUTAGEN_WAVE':
          outcome = world.triggerMutagenWave();
          break;
        case 'APEX_DROP':
          outcome = world.triggerApexDrop();
          break;
        case 'TOXIN_PURGE':
          outcome = world.triggerToxinPurge();
          break;
      }
      if (forceOverride && approvals < 2) {
        outcome = `[COMMANDER OVERRIDE] ${outcome}`;
      }
    }

    const decision: MagiDecision = {
      tick: world.tick,
      proposal,
      passed,
      votes: [melchior, balthasar, casper],
      outcome,
    };

    this.latestVotes = decision.votes;
    this.log.unshift(decision);
    if (this.log.length > 24) this.log.pop();
    return decision;
  }

  private voteMelchior(proposal: InterventionType, pop: number, div: number): MagiVote {
    switch (proposal) {
      case 'NUTRIENT_BLOOM':
        return {
          node: 'MELCHIOR-1',
          role: 'ECOLOGIST',
          vote: pop < 1800 ? 'APPROVE' : 'REJECT',
          reason: pop < 1800 ? `Biomass (${pop}) can sustain nutrient influx.` : 'Carrying capacity near saturation.',
        };
      case 'TOXIN_PURGE':
        return { node: 'MELCHIOR-1', role: 'ECOLOGIST', vote: 'APPROVE', reason: 'Clearing chemical toxicity preserves niche diversity.' };
      case 'MUTAGEN_WAVE':
        return {
          node: 'MELCHIOR-1',
          role: 'ECOLOGIST',
          vote: div < 1.8 ? 'APPROVE' : 'REJECT',
          reason: div < 1.8 ? `Shannon H'=${div.toFixed(2)} is low; speciation needed.` : `Biodiversity (H'=${div.toFixed(2)}) already healthy.`,
        };
      case 'SOLAR_FLARE':
        return {
          node: 'MELCHIOR-1',
          role: 'ECOLOGIST',
          vote: pop > 900 ? 'APPROVE' : 'REJECT',
          reason: pop > 900 ? 'Autotroph energy boost balances trophic pyramid.' : 'Biomass too fragile for thermal stress.',
        };
      case 'APEX_DROP':
        return {
          node: 'MELCHIOR-1',
          role: 'ECOLOGIST',
          vote: pop > 600 ? 'APPROVE' : 'REJECT',
          reason: pop > 600 ? 'Prey base sufficient for apex trophic regulation.' : 'Insufficient prey density.',
        };
    }
  }

  private voteBalthasar(proposal: InterventionType, pop: number, topShare: number): MagiVote {
    const pct = Math.round(topShare * 100);
    switch (proposal) {
      case 'APEX_DROP':
        return {
          node: 'BALTHASAR-2',
          role: 'ADVERSARIAL',
          vote: topShare > 0.35 || pop > 500 ? 'APPROVE' : 'REJECT',
          reason: `Dominant clade holds ${pct}%; predatory disruption ${topShare > 0.35 ? 'mandatory' : 'unnecessary'}.`,
        };
      case 'SOLAR_FLARE':
      case 'MUTAGEN_WAVE':
        return {
          node: 'BALTHASAR-2',
          role: 'ADVERSARIAL',
          vote: 'APPROVE',
          reason: 'Escalating selective pressure to eliminate lazy genomes.',
        };
      case 'NUTRIENT_BLOOM':
        return {
          node: 'BALTHASAR-2',
          role: 'ADVERSARIAL',
          vote: pop < 350 ? 'APPROVE' : 'REJECT',
          reason: pop < 350 ? 'Preventing total extinction collapse.' : 'Abundance breeds weak algorithms.',
        };
      case 'TOXIN_PURGE':
        return {
          node: 'BALTHASAR-2',
          role: 'ADVERSARIAL',
          vote: 'REJECT',
          reason: 'Chemical warfare is a valid evolutionary strategy.',
        };
    }
  }

  private voteCasper(proposal: InterventionType, world: World): MagiVote {
    const species = world.speciesCount;
    switch (proposal) {
      case 'MUTAGEN_WAVE':
        return {
          node: 'CASPER-3',
          role: 'CODE ANALYST',
          vote: species < 28 ? 'APPROVE' : 'REJECT',
          reason: species < 28 ? `Only ${species} distinct ISA lineages active; inject entropy.` : `${species} active genomes; preserve working subroutines.`,
        };
      case 'NUTRIENT_BLOOM':
        return {
          node: 'CASPER-3',
          role: 'CODE ANALYST',
          vote: 'APPROVE',
          reason: 'More energy cycles allow longer bytecode execution & FORK chains.',
        };
      case 'TOXIN_PURGE':
        return {
          node: 'CASPER-3',
          role: 'CODE ANALYST',
          vote: 'APPROVE',
          reason: 'Stabilizing substrate for cleaner algorithm benchmarking.',
        };
      case 'APEX_DROP':
        return {
          node: 'CASPER-3',
          role: 'CODE ANALYST',
          vote: world.totalSplices < world.tick * 0.2 ? 'APPROVE' : 'REJECT',
          reason: 'Injecting SENSE_KIN + SPLICE bytecode archetypes into gene pool.',
        };
      case 'SOLAR_FLARE':
        return {
          node: 'CASPER-3',
          role: 'CODE ANALYST',
          vote: 'APPROVE',
          reason: 'Rewards compact PHOTOSYNTH loops over bloated MOVE routines.',
        };
    }
  }

  /**
   * CASPER-3 offline deterministic bytecode reverse-engineer.
   * Translates raw organism bytecode into a concise behavioral diagnosis for $0.
   */
  public static analyzeGenome(snap: OrganismSnapshot): string {
    let activeOps = 0;
    let hasFood = false;
    let hasNear = false;
    let hasKin = false;
    let hasAttack = false;
    let hasSplice = false;
    let hasPhoto = false;
    let hasShare = false;
    let hasTox = false;
    let hasPher = false;
    let forkThreshold: number | null = null;
    let maxMove = 0;

    for (let i = 0; i < GENOME_LEN; i++) {
      const instr = snap.genome[i];
      const op = decodeOp(instr);
      if (op !== Op.NOP) activeOps++;
      if (op === Op.SENSE_FOOD) hasFood = true;
      if (op === Op.SENSE_NEAR) hasNear = true;
      if (op === Op.SENSE_KIN) hasKin = true;
      if (op === Op.ATTACK) hasAttack = true;
      if (op === Op.SPLICE) hasSplice = true;
      if (op === Op.PHOTOSYNTH) hasPhoto = true;
      if (op === Op.SHARE) hasShare = true;
      if (op === Op.EMIT_TOX) hasTox = true;
      if (op === Op.EMIT_PHER) hasPher = true;
      if (op === Op.MOVE) maxMove = Math.max(maxMove, Math.abs(decodeImm(instr)) || 1);
      if (op === Op.CMP_GTI && decodeImm(instr) >= 100 && decodeImm(instr) <= 260) {
        forkThreshold = decodeImm(instr);
      }
    }

    const traits: string[] = [];
    if (hasAttack && hasKin) traits.push('kin-aware hunter');
    else if (hasAttack) traits.push('indiscriminate predator');
    if (hasSplice) traits.push('horizontal gene-splicer');
    if (hasPhoto) traits.push('solar autotroph');
    if (hasFood && !hasAttack) traits.push('chemotactic forager');
    if (hasShare) traits.push('altruistic kin-sharer');
    if (hasTox) traits.push('chemical toxin defense');
    if (hasPher) traits.push('pheromone signaling');
    if (hasNear && !hasAttack && !hasSplice) traits.push('proximity-reactive');

    const traitStr = traits.length > 0 ? traits.join(' · ') : 'minimal drift loop';
    const forkStr = forkThreshold !== null ? `Mitosis gate ~${forkThreshold}E.` : 'Opportunistic mitosis.';
    const speedStr = maxMove >= 3 ? 'High-velocity pursuit.' : maxMove >= 1 ? `Cruise speed ${maxMove}.` : 'Sessile.';

    return `[CASPER-3] ${activeOps}/${GENOME_LEN} active ops — ${traitStr}. ${speedStr} ${forkStr}`;
  }

  /**
   * Optional BYOK Gemini API dissection — calls Gemini Flash directly from the browser
   * using the user's own API key (zero backend required).
   */
  public static async requestGeminiDissection(
    apiKey: string,
    snap: OrganismSnapshot,
    world: World,
  ): Promise<string> {
    const asm = disassembleGenome(snap.genome)
      .map((line, i) => `${String(i).padStart(2, '0')}: ${line}`)
      .filter((l) => !l.endsWith(': NOP'))
      .join('\n');

    const prompt = [
      'You are CASPER-3 of the NERV MAGI Supercomputer analyzing a living bytecode organism in the NEON GENESIS artificial life simulator.',
      `Species Hash: 0x${snap.speciesHash.toString(16).toUpperCase()} | Archetype: ${snap.archetype} | Gen: ${snap.generation} | Energy: ${snap.energy.toFixed(0)} | Kills: ${snap.kills} | Offspring: ${snap.offspring} | Gene Splices: ${snap.splices}`,
      `Ecosystem Context: Tick ${world.tick}, Pop ${world.aliveCount}, Species ${world.speciesCount}, Shannon Diversity ${world.shannonDiversity.toFixed(2)}`,
      'Non-NOP Disassembled Bytecode:',
      asm || '(all NOP)',
      'Give a sharp, 3-sentence tactical Xenobiology Report: (1) assign a dramatic scientific species name, (2) explain the exact emergent algorithm in its bytecode, (3) predict its evolutionary weakness.',
    ].join('\n');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7, maxOutputTokens: 220 },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 140)}`);
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Empty response from Gemini API.');
    return text.trim();
  }
}
