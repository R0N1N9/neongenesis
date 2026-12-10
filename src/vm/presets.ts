import { assemble } from './isa';

export interface SpeciesPreset {
  id: string;
  name: string;
  tag: string;
  description: string;
  source: string;
}

export const SPECIES_PRESETS: SpeciesPreset[] = [
  {
    id: 'grazer',
    name: 'LCL-GRAZER',
    tag: 'GRAZER',
    description: 'Tracks nutrient gradients, feeds efficiently, and reproduces when energy > 155.',
    source: `; LCL-GRAZER: Nutrient-gradient forager
loop:
  SENSE_FOOD R4, R5   ; R4=food angle, R5=local nutrient
  TURN R4             ; Steer toward richest gradient
  MOVE 2              ; Cruise forward
  EAT                 ; Harvest nutrients
  CMP_GTI R0, 155     ; Energy > 155?
  JZ rest             ; If not, yield cycle
  FORK                ; Mitosis with mutation
rest:
  YIELD
  JMP loop`,
  },
  {
    id: 'predator',
    name: 'EVA-HUNTER',
    tag: 'PREDATOR',
    description: 'Hunts non-kin organisms, avoids cannibalism, sprints to strike, and drops pheromone trails.',
    source: `; EVA-HUNTER: Kin-aware apex predator
hunt:
  SENSE_NEAR R4, R5   ; R4=angle to target, R5=distance
  SENSE_KIN R6, R7    ; R6=1 if kin, R7=target energy
  CMP_GTI R6, 0       ; Is nearest organism kin?
  JNZ roam            ; Do not attack kin
  CMP_GTI R5, 36      ; Too far away?
  JNZ roam            ; Patrol instead
  TURN R4             ; Lock onto prey
  MOVE 3              ; Pursuit thrust
  ATTACK              ; Strike prey
  CMP_GTI R0, 175     ; Ready to divide?
  JZ done
  FORK
  JMP done
roam:
  SENSE_FOOD R8, R9
  TURN R8
  MOVE 2
  EAT
  EMIT_PHER 15
done:
  YIELD
  JMP hunt`,
  },
  {
    id: 'autotroph',
    name: 'SOLAR-BLOOM',
    tag: 'AUTOTROPH',
    description: 'Slow-drifting photosynthetic producer that emits defensive toxins when crowded.',
    source: `; SOLAR-BLOOM: Photosynthetic autotroph
cycle:
  PHOTOSYNTH          ; Convert ambient light to energy
  EAT                 ; Supplement with local nutrients
  SENSE_NEAR R4, R5   ; Check proximity
  CMP_GTI R5, 14      ; Safe distance?
  JNZ grow
  EMIT_TOX 18         ; Deter predators
  TURNI 75
  MOVE 1
grow:
  CMP_GTI R0, 150
  JZ wait
  FORK
wait:
  YIELD
  JMP cycle`,
  },
  {
    id: 'parasite',
    name: 'ANGEL-SPLICE',
    tag: 'PARASITE',
    description: 'Seeks neighbors, steals energy AND splices foreign bytecode into its own genome.',
    source: `; ANGEL-SPLICE: Horizontal gene-transferring parasite
seek:
  SENSE_NEAR R4, R5   ; Locate host
  SENSE_KIN R6, R7
  CMP_GTI R6, 0       ; Skip kin
  JNZ drift
  TURN R4
  MOVE 2
  ATTACK              ; Drain host energy
  LOAD R8, 2          ; Splice 2 instructions from host
  SPLICE R8           ; Horizontal gene transfer!
  CMP_GTI R0, 160
  JZ end
  FORK
  JMP end
drift:
  SENSE_FOOD R9, R10
  TURN R9
  MOVE 2
  EAT
end:
  YIELD
  JMP seek`,
  },
  {
    id: 'hive',
    name: 'MAGI-SWARM',
    tag: 'HIVE',
    description: 'Cooperative swarm that lays pheromone highways and shares energy with wounded kin.',
    source: `; MAGI-SWARM: Cooperative pheromone & energy-sharing hive
step:
  SENSE_FOOD R4, R5
  TURN R4
  MOVE 2
  EAT
  EMIT_PHER 24        ; Mark rich feeding zones
  SENSE_KIN R6, R7    ; R6=isKin, R7=kin energy
  CMP_GTI R6, 0
  JZ check_fork
  CMP_GTI R0, 120     ; Do I have surplus energy?
  JZ check_fork
  SHARE               ; Transfer energy to kin
check_fork:
  CMP_GTI R0, 165
  JZ sleep
  FORK
sleep:
  YIELD
  JMP step`,
  },
];

export function compilePreset(id: string): Uint32Array {
  const preset = SPECIES_PRESETS.find((p) => p.id === id) ?? SPECIES_PRESETS[0];
  const res = assemble(preset.source);
  if (!res.ok) {
    throw new Error(`Preset ${preset.id} failed to assemble: ${res.errors.join('; ')}`);
  }
  return res.bytecode;
}
