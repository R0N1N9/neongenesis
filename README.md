# NEON GENESIS

> **A living bytecode civilization, WebGL2 chemical biosphere, 3-node MAGI consensus cockpit, and procedural Web Audio synthesizer — running 100% client-side in your browser.**

## What It Is

Every organism in **NEON GENESIS** is a real, autonomous **16-register bytecode CPU** executing a 48-instruction genome inside a GPU-rendered chemical world. Organisms sense nutrient gradients, hunt non-kin prey, emit pheromone highways and defensive toxins, share energy with kin, mutate on mitosis (`FORK`), and steal or inject live code across species via **horizontal gene transfer (`SPLICE`)**.

### Core Systems
- **Custom 32-bit Bytecode ISA, Assembler & Live Disassembler** (`src/vm/isa.ts`): 31 instructions covering math, branching, sensing (`SENSE_FOOD`, `SENSE_NEAR`, `SENSE_KIN`, `SENSE_CHEM`), locomotion, predation (`ATTACK`), photosynthesis (`PHOTOSYNTH`), cooperation (`SHARE`), and live code splicing (`SPLICE`).
- **Structure-of-Arrays (SoA) Biosphere Engine** (`src/sim/world.ts`): Zero-GC typed-array organism pools + flat spatial hash grid + diffusing LCL nutrient, pheromone, and toxin fields.
- **WebGL2 Instanced Shader Renderer** (`src/render/webgl.ts`): Full-screen chemical field shader + GPU-instanced directional bio-organisms with tactical selection reticles.
- **MAGI 3-Node Consensus System** (`src/magi/engine.ts`): `MELCHIOR-1` (Ecologist), `BALTHASAR-2` (Adversarial Chaos), and `CASPER-3` (Code Analyst) evaluate live telemetry, vote 2-of-3 on world interventions, and reverse-engineer any organism's bytecode in plain English (100% offline for \$0, plus an optional BYOK Gemini API dissection mode).
- **Procedural Web Audio Sonification** (`src/audio/synth.ts`): Real-time generative ambient drone & pentatonic synth driven by biodiversity, births, gene splices, and predation.

## Quick Start

```bash
npm install
npm run dev
```

Run tests and production build:

```bash
npm test
npm run build
```

## Controls
- **Left-drag**: Pan camera · **Scroll**: Zoom · **`F`**: Fit world · **`Space`**: Pause/Resume
- **Click any organism**: Lock target to inspect its live 16 registers (`R0..R15`), program counter (`IP`), and disassembled bytecode.
- **EDIT DNA**: Hijack any evolved organism's live genome into the assembly editor, tweak its code, and inject it back into the biosphere.
