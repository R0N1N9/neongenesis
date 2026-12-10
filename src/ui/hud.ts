import { NeonSynth } from '../audio/synth';
import { InterventionType, MagiDecision, MagiSystem } from '../magi/engine';
import { WorldRenderer } from '../render/webgl';
import { WORLD_H, WORLD_W, World } from '../sim/world';
import { EVOLVED_FOSSILS } from '../vm/fossils';
import { assemble, disassembleGenome } from '../vm/isa';
import { SPECIES_PRESETS } from '../vm/presets';
import { PhylogenyView } from './phylo';

export class HudController {
  private world: World;
  private renderer: WorldRenderer;
  private magi: MagiSystem;
  private synth: NeonSynth;
  private phyloView: PhylogenyView;

  public paused = false;
  public speed = 1;
  public followSelected = false;
  public dropMode = false;

  private compiledInjectGenome: Uint32Array | null = null;
  private geminiKey = '';
  private geminiReportOverride: { id: number; text: string } | null = null;

  // Cached DOM refs
  private elTick = document.getElementById('kpi-tick')!;
  private elPop = document.getElementById('kpi-pop')!;
  private elSpecies = document.getElementById('kpi-species')!;
  private elGen = document.getElementById('kpi-gen')!;
  private elDiv = document.getElementById('kpi-div')!;
  private elSplices = document.getElementById('kpi-splices')!;
  private elFps = document.getElementById('kpi-fps')!;
  private elEventBanner = document.getElementById('event-banner')!;
  private elEventText = document.getElementById('event-banner-text')!;
  private elSpeciesList = document.getElementById('species-list')!;
  private elSparkline = document.getElementById('sparkline-canvas') as HTMLCanvasElement;
  private elModeIndicator = document.getElementById('mode-indicator')!;
  private elTimelineSlider = document.getElementById('timeline-slider') as HTMLInputElement;
  private elTimelineInfo = document.getElementById('timeline-info')!;
  private elPhyloCount = document.getElementById('phylo-count')!;

  private elInspEmpty = document.getElementById('inspector-empty')!;
  private elInspBody = document.getElementById('inspector-body')!;
  private elInspId = document.getElementById('insp-id')!;
  private elInspArch = document.getElementById('insp-arch')!;
  private elInspHash = document.getElementById('insp-hash')!;
  private elInspEnergy = document.getElementById('insp-energy')!;
  private elInspGen = document.getElementById('insp-gen')!;
  private elInspAge = document.getElementById('insp-age')!;
  private elInspKills = document.getElementById('insp-kills')!;
  private elInspOffspring = document.getElementById('insp-offspring')!;
  private elInspSplices = document.getElementById('insp-splices')!;
  private elInspCasper = document.getElementById('insp-casper')!;
  private elInspRegs = document.getElementById('insp-regs')!;
  private elInspIp = document.getElementById('insp-ip')!;
  private elInspAsm = document.getElementById('insp-asm')!;

  private elPresetSelect = document.getElementById('preset-select') as HTMLSelectElement;
  private elAsmEditor = document.getElementById('asm-editor') as HTMLTextAreaElement;
  private elAsmStatus = document.getElementById('asm-status')!;
  private elBtnDropMode = document.getElementById('btn-drop-mode')!;

  private elMagiNodes = document.getElementById('magi-nodes')!;
  private elMagiLog = document.getElementById('magi-log')!;

  constructor(world: World, renderer: WorldRenderer, magi: MagiSystem, synth: NeonSynth) {
    this.world = world;
    this.renderer = renderer;
    this.magi = magi;
    this.synth = synth;

    const phyloCanvas = document.getElementById('phylo-canvas') as HTMLCanvasElement;
    this.phyloView = new PhylogenyView(phyloCanvas, (sampleId) => this.selectOrganism(sampleId, true));

    const badge = document.getElementById('renderer-badge');
    if (badge) badge.textContent = renderer.isWebGL() ? 'WEBGL2' : 'CANVAS2D';

    try {
      this.geminiKey = localStorage.getItem('neongenesis_gemini_key') || '';
    } catch {
      this.geminiKey = '';
    }

    this.bindControls();
    this.initInjector();
  }

  private bindControls(): void {
    const btnPlay = document.getElementById('btn-play')!;
    btnPlay.addEventListener('click', () => {
      this.paused = !this.paused;
      btnPlay.textContent = this.paused ? 'RESUME' : 'PAUSE';
    });

    const speeds = [1, 4, 12];
    const btnSpeed = document.getElementById('btn-speed')!;
    btnSpeed.addEventListener('click', () => {
      const idx = (speeds.indexOf(this.speed) + 1) % speeds.length;
      this.speed = speeds[idx];
      btnSpeed.textContent = `${this.speed}X`;
    });

    document.getElementById('btn-fit')!.addEventListener('click', () => {
      this.followSelected = false;
      this.updateFollowBtn();
      this.renderer.fitWorld();
    });

    const btnAudio = document.getElementById('btn-audio')!;
    btnAudio.addEventListener('click', () => {
      const on = this.synth.toggle();
      btnAudio.textContent = on ? 'AUDIO ON' : 'AUDIO OFF';
      btnAudio.classList.toggle('btn-cyan', on);
    });

    document.getElementById('btn-reset')!.addEventListener('click', () => {
      this.world.reset();
      this.renderer.selectedId = -1;
      this.followSelected = false;
      this.geminiReportOverride = null;
      this.updateFollowBtn();
      this.renderer.fitWorld();
      this.elMagiLog.textContent = 'UNIVERSE RE-INITIALIZED · NEW PRIMORDIAL SEED DEPLOYED';
    });

    // Time-Travel Scrubber
    document.getElementById('btn-rewind')!.addEventListener('click', () => {
      const targetIdx = Math.max(0, this.world.snapshots.length - 2);
      if (this.world.restoreSnapshot(targetIdx)) {
        this.elMagiLog.textContent = `[TIME-TRAVEL] Restored biosphere to T${this.world.tick} — new timeline branched.`;
        this.renderer.render(this.world);
      }
    });

    this.elTimelineSlider.addEventListener('change', () => {
      const idx = Number(this.elTimelineSlider.value);
      if (this.world.restoreSnapshot(idx)) {
        this.elMagiLog.textContent = `[TIME-TRAVEL] Jumped to snapshot #${idx + 1} (T${this.world.tick}) — timeline branched.`;
        this.renderer.render(this.world);
      }
    });

    // Tabs (CPU / INJECT / PHYLO)
    const tabInsp = document.getElementById('tab-inspector')!;
    const tabInj = document.getElementById('tab-injector')!;
    const tabPhylo = document.getElementById('tab-phylo')!;
    const paneInsp = document.getElementById('pane-inspector')!;
    const paneInj = document.getElementById('pane-injector')!;
    const panePhylo = document.getElementById('pane-phylo')!;

    const activateTab = (which: 'inspector' | 'injector' | 'phylo') => {
      tabInsp.classList.toggle('active', which === 'inspector');
      paneInsp.classList.toggle('active', which === 'inspector');
      tabInj.classList.toggle('active', which === 'injector');
      paneInj.classList.toggle('active', which === 'injector');
      tabPhylo.classList.toggle('active', which === 'phylo');
      panePhylo.classList.toggle('active', which === 'phylo');
      if (which === 'phylo') this.phyloView.render(this.world);
    };
    tabInsp.addEventListener('click', () => activateTab('inspector'));
    tabInj.addEventListener('click', () => activateTab('injector'));
    tabPhylo.addEventListener('click', () => activateTab('phylo'));

    document.getElementById('btn-lock-top')!.addEventListener('click', () => {
      if (this.world.topSpecies.length > 0) {
        this.selectOrganism(this.world.topSpecies[0].sampleId, true);
      }
    });

    document.getElementById('btn-follow')!.addEventListener('click', () => {
      this.followSelected = !this.followSelected;
      this.updateFollowBtn();
    });

    document.getElementById('btn-hijack')!.addEventListener('click', () => {
      const snap = this.world.getOrganismSnapshot(this.renderer.selectedId);
      if (!snap) return;
      const lines = disassembleGenome(snap.genome);
      // Trim trailing NOPs for cleaner editing
      let lastNonNop = lines.length - 1;
      while (lastNonNop > 0 && lines[lastNonNop] === 'NOP') lastNonNop--;
      const src = `; HIJACKED FROM #${snap.id} (CLADE 0x${snap.speciesHash.toString(16).toUpperCase()} · GEN ${snap.generation})\n` +
        lines.slice(0, lastNonNop + 1).join('\n');
      this.elAsmEditor.value = src;
      this.validateEditor();
      activateTab('injector');
    });

    // Optional BYOK Gemini API dissection
    const apiRow = document.getElementById('apikey-row')!;
    const apiInput = document.getElementById('input-apikey') as HTMLInputElement;
    document.getElementById('btn-apikey')!.addEventListener('click', () => {
      apiRow.classList.toggle('hidden');
      apiInput.value = this.geminiKey;
    });
    document.getElementById('btn-save-apikey')!.addEventListener('click', () => {
      this.geminiKey = apiInput.value.trim();
      try {
        if (this.geminiKey) localStorage.setItem('neongenesis_gemini_key', this.geminiKey);
        else localStorage.removeItem('neongenesis_gemini_key');
      } catch {
        // ignore storage errors
      }
      apiRow.classList.add('hidden');
    });

    const btnGemini = document.getElementById('btn-gemini')!;
    btnGemini.addEventListener('click', async () => {
      const snap = this.world.getOrganismSnapshot(this.renderer.selectedId);
      if (!snap) return;
      if (!this.geminiKey) {
        apiRow.classList.remove('hidden');
        apiInput.focus();
        return;
      }
      btnGemini.textContent = 'ANALYZING...';
      try {
        const report = await MagiSystem.requestGeminiDissection(this.geminiKey, snap, this.world);
        this.geminiReportOverride = { id: snap.id, text: `[GEMINI-AI] ${report}` };
        this.elInspCasper.textContent = this.geminiReportOverride.text;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.geminiReportOverride = { id: snap.id, text: `[GEMINI ERROR] ${msg}` };
        this.elInspCasper.textContent = this.geminiReportOverride.text;
      } finally {
        btnGemini.textContent = 'GEMINI AI DISSECTION';
      }
    });

    // Auto-MAGI toggle
    const btnAutoMagi = document.getElementById('btn-auto-magi')!;
    btnAutoMagi.addEventListener('click', () => {
      this.magi.autoMode = !this.magi.autoMode;
      btnAutoMagi.textContent = `AUTO-MAGI: ${this.magi.autoMode ? 'ON' : 'OFF'}`;
      btnAutoMagi.classList.toggle('btn-amber', this.magi.autoMode);
    });

    // World intervention buttons
    document.querySelectorAll<HTMLButtonElement>('[data-intervention]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.intervention as InterventionType;
        const decision = this.magi.voteAndExecute(this.world, type, true);
        this.renderMagiDecision(decision);
        this.synth.playInterventionAlarm();
      });
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        btnPlay.click();
      } else if (e.key === 'f' || e.key === 'F') {
        this.renderer.fitWorld();
      }
    });
  }

  private initInjector(): void {
    const allTemplates = [...SPECIES_PRESETS, ...EVOLVED_FOSSILS];

    const grpBase = document.createElement('optgroup');
    grpBase.label = 'PRIMORDIAL PRESETS';
    for (const p of SPECIES_PRESETS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name} [${p.tag}]`;
      grpBase.appendChild(opt);
    }
    this.elPresetSelect.appendChild(grpBase);

    if (EVOLVED_FOSSILS.length > 0) {
      const grpFossils = document.createElement('optgroup');
      grpFossils.label = 'EVOLVED ARENA FOSSILS';
      for (const f of EVOLVED_FOSSILS) {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = f.name;
        grpFossils.appendChild(opt);
      }
      this.elPresetSelect.appendChild(grpFossils);
    }

    const loadPreset = (id: string) => {
      const found = allTemplates.find((p) => p.id === id) ?? SPECIES_PRESETS[0];
      this.elAsmEditor.value = found.source;
      this.validateEditor();
    };

    this.elPresetSelect.addEventListener('change', () => loadPreset(this.elPresetSelect.value));
    this.elAsmEditor.addEventListener('input', () => this.validateEditor());
    loadPreset(SPECIES_PRESETS[0].id);

    document.getElementById('btn-spawn-center')!.addEventListener('click', () => {
      this.spawnEdited(this.renderer.camX, this.renderer.camY, 12);
    });

    this.elBtnDropMode.addEventListener('click', () => {
      this.dropMode = !this.dropMode;
      this.elBtnDropMode.textContent = `CLICK-TO-DROP: ${this.dropMode ? 'ON' : 'OFF'}`;
      this.elBtnDropMode.classList.toggle('btn-cyan', this.dropMode);
      this.elModeIndicator.textContent = this.dropMode
        ? 'INJECT MODE · CLICK BIOSPHERE TO DROP CUSTOM BYTECODE'
        : 'SELECT MODE · DRAG PAN · SCROLL ZOOM';
      this.elModeIndicator.classList.toggle('injecting', this.dropMode);
    });
  }

  public validateEditor(): boolean {
    const res = assemble(this.elAsmEditor.value);
    if (res.ok) {
      this.compiledInjectGenome = res.bytecode;
      this.elAsmStatus.textContent = 'ASSEMBLE OK · READY TO INJECT';
      this.elAsmStatus.className = 'asm-status ok';
      return true;
    } else {
      this.compiledInjectGenome = null;
      this.elAsmStatus.textContent = res.errors[0];
      this.elAsmStatus.className = 'asm-status err';
      return false;
    }
  }

  public spawnEdited(wx: number, wy: number, count: number): void {
    if (!this.compiledInjectGenome) return;
    const cx = Math.max(8, Math.min(WORLD_W - 8, wx));
    const cy = Math.max(8, Math.min(WORLD_H - 8, wy));
    let lastId = -1;
    for (let i = 0; i < count; i++) {
      const id = this.world.spawnOrganism(
        cx + (Math.random() - 0.5) * 44,
        cy + (Math.random() - 0.5) * 44,
        this.compiledInjectGenome,
        165,
        1,
        false,
      );
      if (id !== -1) lastId = id;
    }
    if (lastId !== -1) {
      this.selectOrganism(lastId, false);
    }
  }

  public selectOrganism(id: number, centerCamera = false): void {
    this.renderer.selectedId = id;
    this.geminiReportOverride = null;
    if (id !== -1 && centerCamera && this.world.alive[id]) {
      this.renderer.camX = this.world.x[id];
      this.renderer.camY = this.world.y[id];
      if (this.renderer.zoom < 1.3) this.renderer.zoom = 1.6;
    }
    // Switch right rail to inspector
    document.getElementById('tab-inspector')?.click();
    this.updateInspector();
  }

  private updateFollowBtn(): void {
    const btn = document.getElementById('btn-follow')!;
    btn.classList.toggle('btn-cyan', this.followSelected);
    btn.textContent = this.followSelected ? 'FOLLOWING' : 'FOLLOW';
  }

  public renderMagiDecision(decision: MagiDecision): void {
    const cards = this.elMagiNodes.querySelectorAll<HTMLElement>('.magi-card');
    decision.votes.forEach((v, i) => {
      const card = cards[i];
      if (!card) return;
      const badge = card.querySelector('.magi-vote')!;
      const reason = card.querySelector('.magi-reason')!;
      badge.textContent = v.vote;
      badge.className = `magi-vote ${v.vote === 'APPROVE' ? 'approve' : 'reject'}`;
      reason.textContent = v.reason;
    });
    this.elMagiLog.textContent = `[T${decision.tick}] ${decision.proposal} -> ${decision.outcome}`;
  }

  public update(fps: number): void {
    const w = this.world;

    // Follow camera
    if (this.followSelected && this.renderer.selectedId !== -1 && w.alive[this.renderer.selectedId]) {
      this.renderer.camX += (w.x[this.renderer.selectedId] - this.renderer.camX) * 0.18;
      this.renderer.camY += (w.y[this.renderer.selectedId] - this.renderer.camY) * 0.18;
    }

    // KPIs
    this.elTick.textContent = w.tick.toLocaleString();
    this.elPop.textContent = w.aliveCount.toLocaleString();
    this.elSpecies.textContent = String(w.speciesCount);
    this.elGen.textContent = String(w.maxGeneration);
    this.elDiv.textContent = w.shannonDiversity.toFixed(2);
    this.elSplices.textContent = w.totalSplices.toLocaleString();
    this.elFps.textContent = String(Math.round(fps));

    // Active event alert
    if (w.activeEventTicks > 0 && w.activeEventName) {
      this.elEventBanner.classList.remove('hidden');
      this.elEventText.textContent = `${w.activeEventName} (${w.activeEventTicks}T)`;
    } else {
      this.elEventBanner.classList.add('hidden');
    }

    this.drawSparkline();
    this.updateSpeciesList();
    this.updateInspector();

    // Time-travel slider sync
    const snapCount = w.snapshots.length;
    if (snapCount > 0) {
      this.elTimelineSlider.max = String(snapCount - 1);
      if (document.activeElement !== this.elTimelineSlider) {
        this.elTimelineSlider.value = String(snapCount - 1);
      }
      const firstT = w.snapshots[0].tick;
      const lastT = w.snapshots[snapCount - 1].tick;
      this.elTimelineInfo.textContent = `T${firstT}..T${lastT} (${snapCount} SNAPS)`;
    }

    // Phylogeny tree sync
    this.elPhyloCount.textContent = `${w.phylogeny.size} CLADES`;
    if (document.getElementById('pane-phylo')?.classList.contains('active')) {
      this.phyloView.render(w);
    }
  }

  private drawSparkline(): void {
    const ctx = this.elSparkline.getContext('2d');
    if (!ctx) return;
    const hist = this.world.history;
    const cw = this.elSparkline.width;
    const ch = this.elSparkline.height;

    ctx.fillStyle = '#04060a';
    ctx.fillRect(0, 0, cw, ch);

    // Subtle horizontal grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, ch * 0.5);
    ctx.lineTo(cw, ch * 0.5);
    ctx.stroke();

    if (hist.length < 2) return;

    let maxPop = 300;
    let maxDiv = 2.0;
    let maxKills = 6;
    for (let i = 0; i < hist.length; i++) {
      if (hist[i].pop > maxPop) maxPop = hist[i].pop;
      if (hist[i].diversity > maxDiv) maxDiv = hist[i].diversity;
      if (hist[i].kills > maxKills) maxKills = hist[i].kills;
    }

    const drawSeries = (getter: (i: number) => number, maxVal: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < hist.length; i++) {
        const px = (i / (hist.length - 1)) * cw;
        const norm = Math.min(1, getter(i) / Math.max(0.001, maxVal));
        const py = ch - 4 - norm * (ch - 8);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    };

    drawSeries((i) => hist[i].pop, maxPop, '#2ef2a5');
    drawSeries((i) => hist[i].diversity, maxDiv * 1.1, '#00e5ff');
    drawSeries((i) => hist[i].kills, maxKills * 1.1, '#ff2a55');
  }

  private updateSpeciesList(): void {
    const list = this.world.topSpecies;
    const frag = document.createDocumentFragment();
    for (const s of list) {
      const row = document.createElement('div');
      row.className = 'species-row';
      row.innerHTML = `
        <span class="species-swatch" style="background:hsl(${s.hue},92%,58%)"></span>
        <div class="species-main">
          <div class="species-title"><span>${s.archetype}</span><span class="muted">0x${s.hash.toString(16).slice(0, 6).toUpperCase()}</span></div>
          <div class="species-sub">GEN ${s.maxGen} · AVG ${s.avgEnergy.toFixed(0)}E</div>
        </div>
        <span class="species-count">${s.count}</span>
      `;
      row.addEventListener('click', () => this.selectOrganism(s.sampleId, true));
      frag.appendChild(row);
    }
    this.elSpeciesList.replaceChildren(frag);
  }

  private updateInspector(): void {
    const snap = this.world.getOrganismSnapshot(this.renderer.selectedId);
    if (!snap) {
      this.elInspEmpty.classList.remove('hidden');
      this.elInspBody.classList.add('hidden');
      return;
    }

    this.elInspEmpty.classList.add('hidden');
    this.elInspBody.classList.remove('hidden');

    this.elInspId.textContent = `#${snap.id}`;
    this.elInspArch.textContent = snap.archetype;
    this.elInspHash.textContent = `CLADE 0x${snap.speciesHash.toString(16).toUpperCase()}`;
    this.elInspEnergy.textContent = snap.energy.toFixed(1);
    this.elInspGen.textContent = String(snap.generation);
    this.elInspAge.textContent = String(snap.age);
    this.elInspKills.textContent = String(snap.kills);
    this.elInspOffspring.textContent = String(snap.offspring);
    this.elInspSplices.textContent = String(snap.splices);
    this.elInspIp.textContent = String(snap.ip).padStart(2, '0');

    if (this.geminiReportOverride && this.geminiReportOverride.id === snap.id) {
      this.elInspCasper.textContent = this.geminiReportOverride.text;
    } else {
      this.elInspCasper.textContent = MagiSystem.analyzeGenome(snap);
    }

    // Registers R0..R15
    const regFrag = document.createDocumentFragment();
    for (let r = 0; r < snap.regs.length; r++) {
      const cell = document.createElement('div');
      cell.className = 'reg-cell';
      cell.innerHTML = `<span>R${r}</span><span>${snap.regs[r]}</span>`;
      regFrag.appendChild(cell);
    }
    this.elInspRegs.replaceChildren(regFrag);

    // Disassembled bytecode with live IP highlight
    const asmLines = disassembleGenome(snap.genome);
    const asmFrag = document.createDocumentFragment();
    for (let i = 0; i < asmLines.length; i++) {
      const line = asmLines[i];
      const div = document.createElement('div');
      const isPc = i === snap.ip;
      div.className = `asm-line${isPc ? ' active-pc' : ''}${line === 'NOP' ? ' nop' : ''}`;
      div.innerHTML = `<span class="asm-pc">${String(i).padStart(2, '0')}</span><span>${line}</span>`;
      asmFrag.appendChild(div);
    }
    this.elInspAsm.replaceChildren(asmFrag);
  }
}
