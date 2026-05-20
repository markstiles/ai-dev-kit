/**
 * `vxa design-system:state` — typed accessors for `.solution/design-system-state.json`.
 *
 * Schema v2 (current): adds `phases.fetch` (the new dedicated Figma-fetch phase),
 * `phases.tokens.lastFetchHash`, and `phases.textUtility.lastFontClassesHash`.
 * v1 state files are migrated lazily on read — see `readState`.
 *
 * All writes are atomic (temp file + rename). All reads validate `schemaVersion`.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import os from 'os';

export const SCHEMA_VERSION = 2;

export const STATE_FILENAME = 'design-system-state.json';
export const STATE_DIR = '.solution';

/**
 * Kebab-case slugs of the Figma collections the fetch phase must retrieve.
 * Used by `nextUnit()` to enable per-collection sub-agent dispatching and
 * Option A dirty-check auto-recovery.
 */
export const EXPECTED_FETCH_COLLECTIONS = [
  'color-theming',
  'color-semantics',
  'tailwind-css-classes',
  'tailwind-css-font-classes',
] as const;

export type ExtractionPath = 'A' | 'A_DEFERRED' | 'B';
export type PhaseStatus = 'pending' | 'in-progress' | 'complete' | 'failed' | 'skipped';

export const PHASE_ORDER = [
  'preflight',
  'fetch',
  'tokens',
  'fonts',
  'textUtility',
  'baseComponents',
  'componentRules',
] as const;
export type PhaseName = (typeof PHASE_ORDER)[number];

export interface PhaseBase {
  status: PhaseStatus;
  startedAt: string | null;
  completedAt: string | null;
  errorMessage: string | null;
}

export interface AuditGate {
  command: string;
  passed: boolean;
  missingRefs: string[];
}

/** One persisted Figma variable collection — the unit of `phases.fetch.collections`. */
export interface FetchCollectionEntry {
  filePath: string;
  hash: string;
  fetchedAt: string;
  collectionName: string;
}

export interface FetchPhase extends PhaseBase {
  /** Map of kebab-case collection slug → entry. */
  collections?: Record<string, FetchCollectionEntry>;
  /** Slugs of collections discovered in Figma but not in the expected list. */
  extras?: string[];
  /** Aggregate sha256 of the three collections that feed `tokens` (color-theming + color-semantics + tailwind-css-classes). */
  collectionsHash?: string | null;
}

export interface TokensPhase extends PhaseBase {
  tokenHash?: string;
  themeFiles?: string[];
  instructionFiles?: string[];
  auditGate?: AuditGate;
  /** sha256 fingerprint of `phases.fetch.collectionsHash` at the time `tokens` last completed. */
  lastFetchHash?: string | null;
}

export interface FontsPhase extends PhaseBase {
  googleFonts?: string[];
  localFonts?: string[];
  fontContextUpdated?: boolean;
  /** sha256 of the `phases.tokens.tokenHash` at the time `fonts` last completed. */
  lastTokenHash?: string | null;
}

export interface TextUtilityPhase extends PhaseBase {
  outputFile?: string;
  breakpoints?: Record<string, string>;
  auditGate?: AuditGate;
  /** Per-collection hash for the `tailwind-css-font-classes` collection at last completion. */
  lastFontClassesHash?: string | null;
  /** Deprecated (v1 field). Retained for backward compat; no longer authoritative. */
  lastCollectionSnapshotAt?: string;
  /** Deprecated (v1 field). Retained for backward compat. */
  lastTokenHash?: string | null;
}

export interface BaseComponentDiscovered {
  name: string;
  filePath: string;
  figmaNodeId: string;
}

export interface BaseComponentCompleted {
  name: string;
  completedAt: string;
  /** Component source file (relative to repo root) recorded by `component:complete`. */
  filePath?: string;
  variantsSynced?: number;
  /** Short, single-line summary of class changes. */
  changesSummary?: string;
  closestTokenSubstitutions?: number;
  screenshotDiffPath?: string;
}

export interface BaseComponentSkipped {
  name: string;
  reason: string;
  /** ISO timestamp written by `component:skip`. Optional for backwards-compat. */
  skippedAt?: string;
}

export interface BaseComponentFailed {
  name: string;
  reason: string;
  /** Legacy timestamp field; preserved for backwards-compat. */
  at?: string;
  /** ISO timestamp written by `component:fail`. */
  failedAt?: string;
}

export interface BaseComponentsPhase extends PhaseBase {
  discovered: BaseComponentDiscovered[];
  completed: BaseComponentCompleted[];
  skipped: BaseComponentSkipped[];
  failed: BaseComponentFailed[];
  /** Optional. When set, the orchestrator halts automatically after this component completes instead of prompting. */
  stopAfterComponent?: string | null;
  /**
   * When `true`, the orchestrator continues silently to the next base
   * component after each completion (auto-pilot). When `false` (default),
   * the orchestrator MUST stop and present the user-checkpoint prompt
   * after each base-component completion.
   *
   * Reset to `false` at the start of every fresh pipeline run — users must
   * opt-in to auto-continue every run.
   */
  autoContinueAfterEach?: boolean;
}

export interface ComponentRulesPhase extends PhaseBase {
  outputFile?: string;
  alreadyExisted?: boolean;
}

export type IssueSeverity = 'info' | 'warn' | 'error';

export interface KnownIssue {
  phase: PhaseName;
  issue: string;
  resolution: string;
  loggedAt: string;
  // Optional structured fields (added for richer triage; backwards-compat).
  severity?: IssueSeverity;
  category?: string;
  ref?: string;
  suggestedAction?: string;
  source?: string;
}

export interface DesignSystemState {
  schemaVersion: number;
  fileKey: string;
  extractionPath: ExtractionPath;
  exportFilePath: string | null;
  docsDir: string;
  lastSyncedAt: string;
  phases: {
    preflight: PhaseBase;
    fetch: FetchPhase;
    tokens: TokensPhase;
    fonts: FontsPhase;
    textUtility: TextUtilityPhase;
    baseComponents: BaseComponentsPhase;
    componentRules: ComponentRulesPhase;
  };
  knownIssues: KnownIssue[];
}

export interface NextUnit {
  phase: PhaseName | null;
  unit: string | null;
  done: boolean;
  /**
   * When `true`, the orchestrator MUST stop after the previous base-component
   * completion and present the user-checkpoint prompt before dispatching
   * `unit`. Set only by the `baseComponents` phase when at least one
   * component has completed and `autoContinueAfterEach` is not `true`
   * (and no `stopAfterComponent` override is in play — that is handled
   * separately by the orchestrator).
   */
  requiresUserCheckpoint?: boolean;
  /**
   * The phase the orchestrator should advance to if the user opts to stop
   * the base-component sync at this checkpoint. Always paired with
   * `requiresUserCheckpoint: true`.
   */
  nextPhaseIfStop?: PhaseName | null;
}

// ---------------------------------------------------------------------------
// Path resolution
// ---------------------------------------------------------------------------

/**
 * Walk up from `cwd` looking for a `.solution` directory; return the workspace
 * root that contains it. Falls back to `cwd` if nothing is found.
 */
export function resolveStateDir(cwd: string = process.cwd()): string {
  let dir = path.resolve(cwd);
  while (true) {
    if (fs.existsSync(path.join(dir, STATE_DIR))) {
      return path.join(dir, STATE_DIR);
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  // Fall back: create `.solution` under the original cwd
  return path.join(path.resolve(cwd), STATE_DIR);
}

export function resolveStatePath(cwd: string = process.cwd()): string {
  return path.join(resolveStateDir(cwd), STATE_FILENAME);
}

// ---------------------------------------------------------------------------
// I/O
// ---------------------------------------------------------------------------

function nowIso(): string {
  return new Date().toISOString();
}

function emptyPhase(): PhaseBase {
  return { status: 'pending', startedAt: null, completedAt: null, errorMessage: null };
}

function emptyBaseComponentsPhase(): BaseComponentsPhase {
  return {
    ...emptyPhase(),
    discovered: [],
    completed: [],
    skipped: [],
    failed: [],
    autoContinueAfterEach: false,
  };
}

function emptyFetchPhase(): FetchPhase {
  return {
    ...emptyPhase(),
    collections: {},
    extras: [],
    collectionsHash: null,
  };
}

export function defaultState(opts: {
  fileKey: string;
  extractionPath?: ExtractionPath;
  exportFilePath?: string | null;
  docsDir?: string;
}): DesignSystemState {
  return {
    schemaVersion: SCHEMA_VERSION,
    fileKey: opts.fileKey,
    extractionPath: opts.extractionPath ?? 'A',
    exportFilePath: opts.exportFilePath ?? null,
    docsDir: opts.docsDir ?? '.github/instructions/design-system',
    lastSyncedAt: nowIso(),
    phases: {
      preflight: emptyPhase(),
      fetch: emptyFetchPhase(),
      tokens: emptyPhase() as TokensPhase,
      fonts: emptyPhase() as FontsPhase,
      textUtility: emptyPhase() as TextUtilityPhase,
      baseComponents: emptyBaseComponentsPhase(),
      componentRules: emptyPhase() as ComponentRulesPhase,
    },
    knownIssues: [],
  };
}

export function readState(statePath: string = resolveStatePath()): DesignSystemState {
  if (!fs.existsSync(statePath)) {
    throw new Error(
      `design-system-state.json not found at ${statePath}. Run 'vxa design-system:state init' first.`
    );
  }
  const raw = fs.readFileSync(statePath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse ${statePath}: ${(err as Error).message}`);
  }
  const state = parsed as DesignSystemState;
  if (typeof state !== 'object' || state === null || typeof state.schemaVersion !== 'number') {
    throw new Error(`Invalid state file: missing schemaVersion`);
  }
  if (state.schemaVersion > SCHEMA_VERSION) {
    throw new Error(
      `Unsupported schemaVersion ${state.schemaVersion} (CLI supports up to ${SCHEMA_VERSION}). Upgrade the CLI.`
    );
  }
  if (state.schemaVersion < SCHEMA_VERSION) {
    const migrated = migrateState(state);
    if (migrated) {
      // Write back atomically before returning so subsequent reads are v2-shaped.
      writeState(state, statePath);
      // eslint-disable-next-line no-console
      console.error(
        `\u2139\ufe0f  Migrated state file v${migrated.from} → v${migrated.to} (added phases.fetch).`
      );
    }
  }
  return state;
}

/**
 * Lazy v1 → v2 migration. Mutates `state` in place. Returns `{from, to}` if a
 * migration was performed, or `null` if nothing changed.
 */
function migrateState(state: DesignSystemState): { from: number; to: number } | null {
  const from = state.schemaVersion;
  if (from >= SCHEMA_VERSION) return null;

  if (from < 2) {
    // v1 → v2: inject phases.fetch and seed the new companion fields on tokens / textUtility.
    if (!state.phases) {
      state.phases = {} as DesignSystemState['phases'];
    }
    if (!state.phases.fetch) {
      state.phases.fetch = emptyFetchPhase();
    }
    if (state.phases.tokens && state.phases.tokens.lastFetchHash === undefined) {
      state.phases.tokens.lastFetchHash = null;
    }
    if (state.phases.textUtility && state.phases.textUtility.lastFontClassesHash === undefined) {
      state.phases.textUtility.lastFontClassesHash = null;
    }
  }

  state.schemaVersion = SCHEMA_VERSION;
  return { from, to: SCHEMA_VERSION };
}

/** Atomic write: write to temp file in same dir, then rename. */
export function writeState(state: DesignSystemState, statePath: string = resolveStatePath()): void {
  state.lastSyncedAt = nowIso();
  const dir = path.dirname(statePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmp = path.join(dir, `.${STATE_FILENAME}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, statePath);
}

// ---------------------------------------------------------------------------
// Hash (deterministic across re-runs)
// ---------------------------------------------------------------------------

/**
 * Recursively sort object keys so JSON.stringify produces a canonical form.
 * Arrays are kept in their original order (input order matters for tokens).
 */
export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = canonicalize(obj[key]);
    }
    return sorted;
  }
  return value;
}

export function hashTokens(input: unknown): string {
  const canonical = JSON.stringify(canonicalize(input));
  const digest = crypto.createHash('sha256').update(canonical).digest('hex');
  return `sha256:${digest}`;
}

// ---------------------------------------------------------------------------
// Phase progression
// ---------------------------------------------------------------------------

const TERMINAL_STATUSES: PhaseStatus[] = ['complete', 'skipped'];

export function isPhaseDone(phase: PhaseBase): boolean {
  return TERMINAL_STATUSES.includes(phase.status);
}

/**
 * Compute the next phase + unit. For `baseComponents`, the "unit" is the
 * first discovered component not yet in completed/skipped/failed.
 * For `fetch`, the "unit" is the kebab-case slug of the first expected
 * collection that has not yet been fetched (enabling one-collection-per-
 * subagent dispatching). When all expected collections exist on disk with
 * matching hashes the phase is auto-recovered from a stuck `in-progress`
 * state (Option A dirty-check guard).
 *
 * After at least one base-component completion, when
 * `phases.baseComponents.autoContinueAfterEach` is not `true`, the response
 * is annotated with `requiresUserCheckpoint: true` and `nextPhaseIfStop`
 * pointing at the phase the orchestrator should advance to if the user
 * opts to stop. `nextUnit` itself remains read-only — the actual
 * "stop now" mutation lives in `stopBaseComponents`.
 */
export function nextUnit(state: DesignSystemState): NextUnit {
  for (const name of PHASE_ORDER) {
    const phase = state.phases[name];
    if (isPhaseDone(phase)) continue;

    // -----------------------------------------------------------------------
    // fetch — per-collection unit tracking + auto-recovery of stuck in-progress
    // -----------------------------------------------------------------------
    if (name === 'fetch') {
      const fetch = state.phases.fetch;
      const existing = fetch.collections ?? {};
      const pending = EXPECTED_FETCH_COLLECTIONS.filter((slug) => !existing[slug]);

      if (pending.length > 0) {
        // Return the next un-fetched collection as the unit.
        return { phase: 'fetch', unit: pending[0], done: false };
      }

      // All expected collections present in state — verify files exist on disk
      // with matching hashes. If they do, auto-recover a stuck in-progress phase
      // rather than re-dispatching the entire fetch (Option A dirty-check guard).
      if (fetch.status === 'in-progress' || fetch.status === 'pending') {
        const allMatch = EXPECTED_FETCH_COLLECTIONS.every((slug) => {
          const entry = existing[slug];
          if (!entry?.filePath || !entry.hash) return false;
          const abs = path.isAbsolute(entry.filePath)
            ? entry.filePath
            : path.resolve(entry.filePath);
          if (!fs.existsSync(abs)) return false;
          try {
            const raw = fs.readFileSync(abs, 'utf8');
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            const withoutFetchedAt = Object.fromEntries(
              Object.entries(parsed).filter(([k]) => k !== 'fetchedAt')
            );
            const digest = crypto.createHash('sha256').update(JSON.stringify(withoutFetchedAt)).digest('hex');
            return `sha256:${digest}` === entry.hash;
          } catch {
            return false;
          }
        });

        if (allMatch) {
          // Auto-advance: mark complete so the orchestrator can proceed to tokens.
          fetch.status = 'complete';
          fetch.completedAt = new Date().toISOString();
          fetch.errorMessage = null;
          // Recompute collectionsHash if missing.
          if (!fetch.collectionsHash) {
            const COLOR_SLUGS = ['color-theming', 'color-semantics', 'tailwind-css-classes'];
            const hashInput = COLOR_SLUGS.map((s) => existing[s]?.hash ?? '').join('');
            fetch.collectionsHash = `sha256:${crypto.createHash('sha256').update(hashInput).digest('hex')}`;
          }
          // Note: caller is responsible for calling writeState if they act on this mutation.
          continue; // phase is now done — move to next
        }
      }

      // No collections fetched yet and no auto-recovery possible — dispatch normally.
      return { phase: 'fetch', unit: null, done: false };
    }

    // -----------------------------------------------------------------------
    // baseComponents — per-component unit tracking
    // -----------------------------------------------------------------------
    if (name === 'baseComponents') {
      const bc = state.phases.baseComponents;
      const terminal = new Set<string>([
        ...bc.completed.map((c) => c.name),
        ...bc.skipped.map((s) => s.name),
        ...bc.failed.map((f) => f.name),
      ]);
      const next = bc.discovered.find((d) => !terminal.has(d.name));
      const unit = next?.name ?? null;

      // Component-sync gate: after at least one completion, stop-and-advance
      // is the default unless the user has opted in to auto-continue.
      const justCompleted = bc.completed.length > 0;
      const autoContinue = bc.autoContinueAfterEach === true;
      const stopAfter = bc.stopAfterComponent ?? null;
      if (justCompleted && !autoContinue && !stopAfter) {
        return {
          phase: name,
          unit,
          done: false,
          requiresUserCheckpoint: true,
          nextPhaseIfStop: phaseAfter(name),
        };
      }

      if (next) {
        return { phase: name, unit: next.name, done: false };
      }
      // No discovered list yet, OR all units terminal but phase not marked done
      return { phase: name, unit: null, done: false };
    }

    return { phase: name, unit: null, done: false };
  }
  return { phase: null, unit: null, done: true };
}

/** Return the phase that immediately follows `name` in PHASE_ORDER, or null. */
function phaseAfter(name: PhaseName): PhaseName | null {
  const idx = PHASE_ORDER.indexOf(name);
  if (idx < 0 || idx >= PHASE_ORDER.length - 1) return null;
  return PHASE_ORDER[idx + 1];
}

// ---------------------------------------------------------------------------
// Mutators
// ---------------------------------------------------------------------------

export interface SetOptions {
  status?: PhaseStatus;
  fields?: Record<string, unknown>;
  /** Allow status to move backward (e.g., complete → pending). */
  force?: boolean;
}

const STATUS_RANK: Record<PhaseStatus, number> = {
  pending: 0,
  'in-progress': 1,
  failed: 2,
  skipped: 3,
  complete: 3,
};

export function setPhase(
  state: DesignSystemState,
  phaseName: PhaseName,
  opts: SetOptions
): DesignSystemState {
  const phase = state.phases[phaseName] as PhaseBase & Record<string, unknown>;
  if (!phase) {
    throw new Error(`Unknown phase: ${phaseName}`);
  }

  if (opts.status) {
    const prev = phase.status;
    const goingBackward = STATUS_RANK[opts.status] < STATUS_RANK[prev];
    if (goingBackward && !opts.force) {
      throw new Error(
        `Refusing to move ${phaseName} from '${prev}' to '${opts.status}' without --force`
      );
    }
    phase.status = opts.status;
    if (opts.status === 'in-progress' && !phase.startedAt) {
      phase.startedAt = nowIso();
    }
    if (opts.status === 'complete' || opts.status === 'skipped') {
      phase.completedAt = nowIso();
      phase.errorMessage = null;
    }
    if (opts.status === 'pending') {
      phase.startedAt = null;
      phase.completedAt = null;
      phase.errorMessage = null;
      // Reset baseComponents auto-continue opt-in on full phase reset.
      if (phaseName === 'baseComponents') {
        (phase as unknown as BaseComponentsPhase).autoContinueAfterEach = false;
      }
    }
  }

  if (opts.fields) {
    for (const [key, value] of Object.entries(opts.fields)) {
      phase[key] = value;
    }
  }

  return state;
}

/**
 * Reset a single component within `baseComponents` (move it back from
 * completed/skipped/failed → un-started). Discovered list is preserved.
 */
export function resetBaseComponent(state: DesignSystemState, name: string): DesignSystemState {
  const bc = state.phases.baseComponents;
  bc.completed = bc.completed.filter((c) => c.name !== name);
  bc.skipped = bc.skipped.filter((s) => s.name !== name);
  bc.failed = bc.failed.filter((f) => f.name !== name);
  if (bc.status === 'complete') {
    bc.status = 'in-progress';
    bc.completedAt = null;
  }
  return state;
}

/**
 * User-checkpoint stop: at a base-component checkpoint the user chose to
 * stop syncing more components. Move every still-pending discovered entry
 * (i.e. anything not already completed/skipped/failed) into `skipped` with
 * the supplied reason, then mark the phase complete.
 *
 * Returns the names that were moved to `skipped`.
 */
export function stopBaseComponents(
  state: DesignSystemState,
  reason: string
): { stopped: string[] } {
  const bc = state.phases.baseComponents;
  const terminal = new Set<string>([
    ...bc.completed.map((c) => c.name),
    ...bc.skipped.map((s) => s.name),
    ...bc.failed.map((f) => f.name),
  ]);
  const stopped: string[] = [];
  const skippedAt = nowIso();
  for (const d of bc.discovered) {
    if (terminal.has(d.name)) continue;
    bc.skipped.push({ name: d.name, reason, skippedAt });
    stopped.push(d.name);
  }
  bc.status = 'complete';
  bc.completedAt = nowIso();
  bc.errorMessage = null;
  return { stopped };
}

// ---------------------------------------------------------------------------
// Base-component terminal helpers (used by `vxa design-system:state component:*`)
// ---------------------------------------------------------------------------

export type ComponentTerminalStatus = 'completed' | 'skipped' | 'failed';

/** Look up a component's current terminal status (if any). */
export function findComponentTerminal(
  state: DesignSystemState,
  name: string
): ComponentTerminalStatus | null {
  const bc = state.phases.baseComponents;
  if (bc.completed.some((c) => c.name === name)) return 'completed';
  if (bc.skipped.some((s) => s.name === name)) return 'skipped';
  if (bc.failed.some((f) => f.name === name)) return 'failed';
  return null;
}

function assertDiscovered(state: DesignSystemState, name: string): void {
  const bc = state.phases.baseComponents;
  if (!bc.discovered.some((d) => d.name === name)) {
    const names = bc.discovered.map((d) => d.name).join(', ') || '(none)';
    throw new Error(
      `Component '${name}' not in phases.baseComponents.discovered. Available: ${names}`
    );
  }
}

function guardNotTerminal(
  state: DesignSystemState,
  name: string,
  opts: { force?: boolean; logSource?: string }
): void {
  const existing = findComponentTerminal(state, name);
  if (!existing) return;
  if (!opts.force) {
    throw new Error(
      `Component '${name}' is already recorded as ${existing}. Pass --force to override or run 'vxa design-system:state set --phase baseComponents --reset-component ${name}' to retry.`
    );
  }
  resetBaseComponent(state, name);
  addKnownIssue(state, {
    phase: 'baseComponents',
    issue: `Forced overwrite of '${name}' (was ${existing})`,
    severity: 'warn',
    category: 'force-overwrite',
    ref: name,
    source: opts.logSource ?? 'design-system:state',
  });
}

export interface ComponentCompleteOptions {
  name: string;
  filePath: string;
  variantsSynced?: number;
  changesSummary?: string;
  closestTokenSubstitutions?: number;
  screenshotDiffPath?: string;
  force?: boolean;
  /** Override the timestamp (tests). */
  now?: string;
  /** Source for known-issues logging when forced. */
  source?: string;
}

export function componentComplete(
  state: DesignSystemState,
  opts: ComponentCompleteOptions
): BaseComponentCompleted {
  assertDiscovered(state, opts.name);
  guardNotTerminal(state, opts.name, { force: opts.force, logSource: opts.source });
  const entry: BaseComponentCompleted = {
    name: opts.name,
    completedAt: opts.now ?? nowIso(),
    filePath: opts.filePath,
  };
  if (typeof opts.variantsSynced === 'number') entry.variantsSynced = opts.variantsSynced;
  if (opts.changesSummary) entry.changesSummary = opts.changesSummary;
  if (typeof opts.closestTokenSubstitutions === 'number') {
    entry.closestTokenSubstitutions = opts.closestTokenSubstitutions;
  }
  if (opts.screenshotDiffPath) entry.screenshotDiffPath = opts.screenshotDiffPath;
  state.phases.baseComponents.completed.push(entry);
  return entry;
}

export interface ComponentSkipOptions {
  name: string;
  reason: string;
  force?: boolean;
  now?: string;
  source?: string;
}

export function componentSkip(
  state: DesignSystemState,
  opts: ComponentSkipOptions
): BaseComponentSkipped {
  assertDiscovered(state, opts.name);
  guardNotTerminal(state, opts.name, { force: opts.force, logSource: opts.source });
  const entry: BaseComponentSkipped = {
    name: opts.name,
    reason: opts.reason,
    skippedAt: opts.now ?? nowIso(),
  };
  state.phases.baseComponents.skipped.push(entry);
  return entry;
}

export interface ComponentFailOptions {
  name: string;
  reason: string;
  force?: boolean;
  now?: string;
  source?: string;
}

export function componentFail(
  state: DesignSystemState,
  opts: ComponentFailOptions
): BaseComponentFailed {
  assertDiscovered(state, opts.name);
  guardNotTerminal(state, opts.name, { force: opts.force, logSource: opts.source });
  const entry: BaseComponentFailed = {
    name: opts.name,
    reason: opts.reason,
    failedAt: opts.now ?? nowIso(),
  };
  state.phases.baseComponents.failed.push(entry);
  return entry;
}

// ---------------------------------------------------------------------------
// mtime guard (Session 4 / F-4)
// ---------------------------------------------------------------------------

export interface VerifyFileTouchedResult {
  ok: boolean;
  mtime: string | null;
  reason?: string;
}

/**
 * Verify a file's mtime is newer than `sinceISO`. Used by `component:complete`
 * to refuse marking a component done when the source file was never modified
 * during the phase.
 *
 * - `sinceISO` may be null/undefined → treated as "no reference"; result.ok=true.
 * - File missing → result.ok=false with a clear reason.
 */
export function verifyFileTouched(
  filePath: string,
  sinceISO: string | null | undefined
): VerifyFileTouchedResult {
  if (!sinceISO) {
    return { ok: true, mtime: null, reason: 'no reference timestamp' };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    return {
      ok: false,
      mtime: null,
      reason: `cannot stat '${filePath}': ${(err as Error).message}`,
    };
  }
  const mtimeMs = stat.mtimeMs;
  const sinceMs = Date.parse(sinceISO);
  if (Number.isNaN(sinceMs)) {
    return {
      ok: false,
      mtime: stat.mtime.toISOString(),
      reason: `invalid reference timestamp '${sinceISO}'`,
    };
  }
  if (mtimeMs <= sinceMs) {
    return {
      ok: false,
      mtime: stat.mtime.toISOString(),
      reason: `file mtime (${stat.mtime.toISOString()}) is not newer than phase start (${sinceISO})`,
    };
  }
  return { ok: true, mtime: stat.mtime.toISOString() };
}

// ---------------------------------------------------------------------------
// Known issues
// ---------------------------------------------------------------------------

export interface AddIssueOptions {
  phase: PhaseName;
  issue: string;
  resolution?: string;
  severity?: IssueSeverity;
  category?: string;
  ref?: string;
  suggestedAction?: string;
  source?: string;
  /** If true, skip when an issue with same phase + ref + category already exists. */
  dedupe?: boolean;
}

export function addKnownIssue(state: DesignSystemState, opts: AddIssueOptions): { added: boolean; issue: KnownIssue } {
  if (!state.knownIssues) state.knownIssues = [];
  if (opts.dedupe && opts.ref) {
    const existing = state.knownIssues.find(
      (i) =>
        i.phase === opts.phase &&
        i.ref === opts.ref &&
        (i.category ?? null) === (opts.category ?? null)
    );
    if (existing) return { added: false, issue: existing };
  }
  const entry: KnownIssue = {
    phase: opts.phase,
    issue: opts.issue,
    resolution: opts.resolution ?? '',
    loggedAt: nowIso(),
  };
  if (opts.severity) entry.severity = opts.severity;
  if (opts.category) entry.category = opts.category;
  if (opts.ref) entry.ref = opts.ref;
  if (opts.suggestedAction) entry.suggestedAction = opts.suggestedAction;
  if (opts.source) entry.source = opts.source;
  state.knownIssues.push(entry);
  return { added: true, issue: entry };
}

export function listKnownIssues(
  state: DesignSystemState,
  filter?: { phase?: PhaseName; severity?: IssueSeverity; category?: string }
): KnownIssue[] {
  const all = state.knownIssues ?? [];
  if (!filter) return [...all];
  return all.filter(
    (i) =>
      (!filter.phase || i.phase === filter.phase) &&
      (!filter.severity || i.severity === filter.severity) &&
      (!filter.category || i.category === filter.category)
  );
}

// ---------------------------------------------------------------------------
// Staleness check
// ---------------------------------------------------------------------------

const DURATION_RE = /^(\d+)\s*(ms|s|m|h|d|w)$/i;

/** Parse durations like `7d`, `30m`, `1500ms`. Returns milliseconds. */
export function parseDuration(input: string): number {
  const m = input.trim().match(DURATION_RE);
  if (!m) {
    throw new Error(`Invalid duration '${input}'. Use e.g. '30m', '7d', '1500ms'.`);
  }
  const n = parseInt(m[1], 10);
  switch (m[2].toLowerCase()) {
    case 'ms':
      return n;
    case 's':
      return n * 1000;
    case 'm':
      return n * 60 * 1000;
    case 'h':
      return n * 60 * 60 * 1000;
    case 'd':
      return n * 24 * 60 * 60 * 1000;
    case 'w':
      return n * 7 * 24 * 60 * 60 * 1000;
    default:
      throw new Error(`Invalid duration unit in '${input}'`);
  }
}

export interface CheckResult {
  ok: boolean;
  reason: string | null;
  ageMs: number;
  inProgressPhases: PhaseName[];
}

export function checkStale(state: DesignSystemState, maxAgeMs?: number): CheckResult {
  const now = Date.now();
  const last = Date.parse(state.lastSyncedAt);
  const ageMs = Number.isFinite(last) ? now - last : Infinity;

  const inProgress = PHASE_ORDER.filter((p) => state.phases[p].status === 'in-progress');

  if (inProgress.length > 0) {
    return {
      ok: false,
      reason: `Phase(s) in-progress: ${inProgress.join(', ')}`,
      ageMs,
      inProgressPhases: inProgress,
    };
  }

  if (maxAgeMs !== undefined && ageMs > maxAgeMs) {
    return {
      ok: false,
      reason: `State is stale (age ${formatDuration(ageMs)} > max ${formatDuration(maxAgeMs)})`,
      ageMs,
      inProgressPhases: [],
    };
  }

  return { ok: true, reason: null, ageMs, inProgressPhases: [] };
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) return '∞';
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  return `${d}d`;
}

// ---------------------------------------------------------------------------
// Field parsing for CLI `--field key=value`
// ---------------------------------------------------------------------------

/**
 * Parse `key=value` pairs. Values are JSON-decoded if possible; otherwise
 * kept as strings. Supports dotted keys for shallow nesting (`auditGate.passed=true`).
 */
export function parseFieldArgs(pairs: string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq === -1) {
      throw new Error(`Invalid --field '${pair}'. Expected key=value.`);
    }
    const key = pair.slice(0, eq).trim();
    const rawValue = pair.slice(eq + 1);
    if (!key) {
      throw new Error(`Invalid --field '${pair}': empty key.`);
    }
    let value: unknown = rawValue;
    try {
      value = JSON.parse(rawValue);
    } catch {
      // keep as string
    }
    setDottedPath(result, key, value);
  }
  return result;
}

function setDottedPath(target: Record<string, unknown>, key: string, value: unknown): void {
  const parts = key.split('.');
  let cursor: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (typeof cursor[part] !== 'object' || cursor[part] === null) {
      cursor[part] = {};
    }
    cursor = cursor[part] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]] = value;
}

// ---------------------------------------------------------------------------
// Hash input loading (for `state hash --input <path>`)
// ---------------------------------------------------------------------------

/**
 * Read a hash input. `-` means stdin (synchronous). Otherwise load JSON from a file.
 */
export function loadHashInput(inputPath: string): unknown {
  if (inputPath === '-') {
    const raw = fs.readFileSync(0, 'utf8'); // fd 0 = stdin
    return JSON.parse(raw);
  }
  const resolved = path.resolve(inputPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Hash input file not found: ${resolved}`);
  }
  const raw = fs.readFileSync(resolved, 'utf8');
  return JSON.parse(raw);
}

// Re-export for tests that need to inject a tmp dir
export const _internal = { os, formatDuration };
