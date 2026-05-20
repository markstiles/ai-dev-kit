/**
 * Run reports for @DesignSystem orchestrator — per-run JSON artifacts tracking
 * dispatch decisions, terminal outcomes, and state progression.
 *
 * Storage: `.solution/runs/<runId>.json`
 *
 * Schema:
 * ```
 * {
 *   runId: string;
 *   startedAt: string;
 *   finishedAt: string | null;
 *   exitReason: string | null;
 *   events: Event[];
 *   summary: Summary | null;
 *   stateSnapshotInitial: Partial<DesignSystemState>;
 *   stateSnapshotFinal: Partial<DesignSystemState> | null;
 * }
 * ```
 *
 * Event kinds:
 * - `dispatch` — skill dispatched for a phase/unit
 * - `complete` — unit reached completed state
 * - `skip` — unit reached skipped state
 * - `fail` — unit reached failed state
 * - `checkpoint` — checkpoint prompt displayed
 * - `stop` — user chose to stop at checkpoint
 * - `auto-continue` — checkpoint was skipped via autoContinueAfterEach
 * - `exit` — orchestrator exited cleanly
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { type DesignSystemState, type PhaseName } from './designSystemState';

export interface RunReportEvent {
  at: string;
  kind: 'dispatch' | 'complete' | 'skip' | 'fail' | 'checkpoint' | 'stop' | 'auto-continue' | 'exit';
  phase?: PhaseName;
  unit?: string;
  data?: Record<string, unknown>;
}

export interface RunReportSummary {
  phasesVisited: PhaseName[];
  componentsCompleted: string[];
  componentsSkipped: string[];
  componentsFailed: string[];
  newKnownIssues: number;
}

export interface RunReport {
  runId: string;
  startedAt: string;
  finishedAt: string | null;
  exitReason: string | null;
  events: RunReportEvent[];
  summary: RunReportSummary | null;
  stateSnapshotInitial: Partial<DesignSystemState>;
  stateSnapshotFinal: Partial<DesignSystemState> | null;
}

const RUNS_DIR_DEFAULT = '.solution/runs';

export function resolveRunsDir(cwd: string = process.cwd()): string {
  // Walk up to find .solution
  let dir = path.resolve(cwd);
  while (true) {
    const candidate = path.join(dir, '.solution');
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      return path.join(candidate, 'runs');
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  // Fall back: create runs dir under cwd/.solution
  return path.join(path.resolve(cwd), RUNS_DIR_DEFAULT);
}

/**
 * Generate a unique runId: `<ISO-stripped>-<8-hex>`
 * Example: `20260505T143022Z-abc12345`
 */
export function generateRunId(): string {
  const iso = new Date().toISOString();
  const stripped = iso.replace(/[-:.]/g, '').replace('T', 'T').replace('Z', 'Z');
  const hex = crypto.randomBytes(4).toString('hex');
  return `${stripped}-${hex}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Condense a DesignSystemState into a snapshot for storage — omit large
 * arrays and keep only status + key fields.
 */
function snapshotState(state: DesignSystemState): Partial<DesignSystemState> {
  return {
    fileKey: state.fileKey,
    extractionPath: state.extractionPath,
    lastSyncedAt: state.lastSyncedAt,
    phases: {
      preflight: { status: state.phases.preflight.status },
      tokens: { status: state.phases.tokens.status },
      fonts: { status: state.phases.fonts.status },
      textUtility: { status: state.phases.textUtility.status },
      baseComponents: {
        status: state.phases.baseComponents.status,
        autoContinueAfterEach: state.phases.baseComponents.autoContinueAfterEach,
        stopAfterComponent: state.phases.baseComponents.stopAfterComponent ?? null,
        discovered: state.phases.baseComponents.discovered.map((d) => ({ name: d.name })),
        completed: state.phases.baseComponents.completed.map((c) => ({ name: c.name })),
        skipped: state.phases.baseComponents.skipped.map((s) => ({ name: s.name })),
        failed: state.phases.baseComponents.failed.map((f) => ({ name: f.name })),
      },
      componentRules: { status: state.phases.componentRules.status },
    } as any,
    knownIssues: state.knownIssues.map((i) => ({
      phase: i.phase,
      issue: i.issue,
      severity: i.severity,
    })) as any,
  };
}

/**
 * Create a new run report. Returns the runId.
 */
export function startRun(opts: {
  runsDir?: string;
  stateSnapshot: DesignSystemState;
}): { runId: string; filePath: string } {
  const runsDir = opts.runsDir ? path.resolve(opts.runsDir) : resolveRunsDir();
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }

  const runId = generateRunId();
  const filePath = path.join(runsDir, `${runId}.json`);

  const report: RunReport = {
    runId,
    startedAt: nowIso(),
    finishedAt: null,
    exitReason: null,
    events: [],
    summary: null,
    stateSnapshotInitial: snapshotState(opts.stateSnapshot),
    stateSnapshotFinal: null,
  };

  fs.writeFileSync(filePath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return { runId, filePath };
}

/**
 * Append an event to an existing run report.
 */
export function appendEvent(opts: {
  runId: string;
  runsDir?: string;
  kind: RunReportEvent['kind'];
  phase?: PhaseName;
  unit?: string;
  data?: Record<string, unknown>;
}): void {
  const runsDir = opts.runsDir ? path.resolve(opts.runsDir) : resolveRunsDir();
  const filePath = path.join(runsDir, `${opts.runId}.json`);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Run report not found: ${filePath}. Did you call 'vxa design-system:run start' first?`);
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  const report: RunReport = JSON.parse(raw);

  report.events.push({
    at: nowIso(),
    kind: opts.kind,
    phase: opts.phase,
    unit: opts.unit,
    data: opts.data,
  });

  fs.writeFileSync(filePath, JSON.stringify(report, null, 2) + '\n', 'utf8');
}

/**
 * Finish a run: compute summary, set exitReason, capture final state snapshot.
 * Idempotent — if finishedAt is already set, no-op + warn.
 */
export function finishRun(opts: {
  runId: string;
  runsDir?: string;
  reason: string;
  stateSnapshot: DesignSystemState;
}): { alreadyFinished: boolean } {
  const runsDir = opts.runsDir ? path.resolve(opts.runsDir) : resolveRunsDir();
  const filePath = path.join(runsDir, `${opts.runId}.json`);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Run report not found: ${filePath}.`);
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  const report: RunReport = JSON.parse(raw);

  if (report.finishedAt) {
    // Idempotency: already finished, no-op.
    return { alreadyFinished: true };
  }

  report.finishedAt = nowIso();
  report.exitReason = opts.reason;
  report.stateSnapshotFinal = snapshotState(opts.stateSnapshot);

  // Compute summary by diffing initial/final snapshots.
  const initial = report.stateSnapshotInitial.phases?.baseComponents;
  const final = report.stateSnapshotFinal.phases?.baseComponents;

  const phasesVisited = new Set<PhaseName>();
  for (const evt of report.events) {
    if (evt.phase) phasesVisited.add(evt.phase);
  }

  const componentsCompleted =
    final?.completed?.map((c: any) => c.name).filter((n: string) => {
      return !initial?.completed?.some((i: any) => i.name === n);
    }) ?? [];

  const componentsSkipped =
    final?.skipped?.map((s: any) => s.name).filter((n: string) => {
      return !initial?.skipped?.some((i: any) => i.name === n);
    }) ?? [];

  const componentsFailed =
    final?.failed?.map((f: any) => f.name).filter((n: string) => {
      return !initial?.failed?.some((i: any) => i.name === n);
    }) ?? [];

  const newKnownIssues =
    (report.stateSnapshotFinal.knownIssues?.length ?? 0) -
    (report.stateSnapshotInitial.knownIssues?.length ?? 0);

  report.summary = {
    phasesVisited: Array.from(phasesVisited),
    componentsCompleted,
    componentsSkipped,
    componentsFailed,
    newKnownIssues: Math.max(0, newKnownIssues),
  };

  fs.writeFileSync(filePath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return { alreadyFinished: false };
}

/**
 * Read an existing run report.
 */
export function readRun(opts: { runId: string; runsDir?: string }): RunReport {
  const runsDir = opts.runsDir ? path.resolve(opts.runsDir) : resolveRunsDir();
  const filePath = path.join(runsDir, `${opts.runId}.json`);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Run report not found: ${filePath}.`);
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}
