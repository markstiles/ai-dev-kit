/**
 * `vxa design-system:state` CLI registration.
 *
 * Subcommands:
 *   init            — create or refresh `.solution/design-system-state.json`
 *   read            — print the file (optionally filtered by --phase, --json)
 *   get             — read a single field by dotted path (e.g. phases.tokens.tokenHash); raw stdout, no noise
 *   set             — set status / fields on a phase
 *   fetch:complete  — close out the fetch phase from disk (no --field JSON blob needed)
 *   next            — print the next phase + unit (exit 0)
 *   check           — exit non-zero if state is stale or in-progress
 *   hash            — compute deterministic sha256 of a token JSON input
 */

import chalk from 'chalk';
import { Command } from 'commander';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import {
  validateGeneratedCss,
  type ValidationResult,
} from './utils/themeCssValidator';
import { getActiveProject, parseFileKeyFromUrl, readProjectConfig } from './utils/projectConfig';

import {
  type DesignSystemState,
  type ExtractionPath,
  type IssueSeverity,
  type PhaseName,
  type PhaseStatus,
  PHASE_ORDER,
  SCHEMA_VERSION,
  addKnownIssue,
  checkStale,
  componentComplete,
  componentFail,
  componentSkip,
  defaultState,
  hashTokens,
  listKnownIssues,
  loadHashInput,
  nextUnit,
  parseDuration,
  parseFieldArgs,
  readState,
  resetBaseComponent,
  resolveStatePath,
  setPhase,
  stopBaseComponents,
  verifyFileTouched,
  writeState,
} from './utils/designSystemState';

import { auditTokenRefs } from './utils/auditTokenRefs';

const VALID_STATUSES: PhaseStatus[] = ['pending', 'in-progress', 'complete', 'failed', 'skipped'];
const VALID_EXTRACTION_PATHS: ExtractionPath[] = ['A', 'A_DEFERRED', 'B'];
const VALID_SEVERITIES: IssueSeverity[] = ['info', 'warn', 'error'];

function isPhaseName(value: string): value is PhaseName {
  return (PHASE_ORDER as readonly string[]).includes(value);
}

function pickPhase(state: DesignSystemState, phase: PhaseName) {
  return state.phases[phase];
}

/**
 * Generated design-system instruction docs that are rebuilt by downstream phases.
 * Cleared when the Figma fileKey changes so stale data (e.g. previous brand's
 * fonts/colors) cannot leak into the next sync via doc reads in later phases.
 *
 * `components.instructions.md` is intentionally NOT included — it is hand-authored
 * and not tied to the Figma file.
 */
const GENERATED_DOCS = ['colors.instructions.md', 'typography.instructions.md', 'spacing.instructions.md'];

function clearGeneratedDocs(docsDir: string): string[] {
  const cleared: string[] = [];
  if (!docsDir) return cleared;
  const resolvedDir = path.resolve(docsDir);
  if (!fs.existsSync(resolvedDir)) return cleared;
  for (const name of GENERATED_DOCS) {
    const filePath = path.join(resolvedDir, name);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      cleared.push(name);
    }
  }
  return cleared;
}

const HEADAPP_ROOT = 'headapps/nextjs-content-sdk';

/**
 * Run the appropriate generated-CSS validation for a phase. Returns null
 * if the phase has no CSS to validate.
 */
function runPhaseValidation(phase: string): ValidationResult | null {
  let projectFileKey: string | undefined;
  try {
    const config = readProjectConfig();
    const { entry } = getActiveProject(config);
    const url = entry.figmaFileUrl ?? '';
    projectFileKey = parseFileKeyFromUrl(url) ?? undefined;
  } catch {
    projectFileKey = undefined;
  }

  const themesDir = path.resolve(HEADAPP_ROOT, 'src/styles/themes');
  const textVxaPath = path.resolve(HEADAPP_ROOT, 'src/styles/text-vxa.css');

  if (phase === 'tokens' || phase === 'fonts') {
    return validateGeneratedCss({ themesDir, projectFileKey });
  }
  if (phase === 'textUtility') {
    return validateGeneratedCss({ textVxaPath });
  }
  return null;
}

export function registerDesignSystemStateCommands(program: Command): void {
  const ds = program
    .command('design-system:state')
    .description('Read/write `.solution/design-system-state.json` (the design-system sync state file).');

  // -------------------------------------------------------------------------
  // init
  // -------------------------------------------------------------------------
  ds
    .command('init')
    .description('Create or refresh the state file for a Figma file.')
    .requiredOption('--file-key <key>', 'Figma file key')
    .option('--extraction-path <path>', `Extraction path (${VALID_EXTRACTION_PATHS.join('|')})`, 'A')
    .option('--export-file <path>', 'Path to exported variables JSON (required when --extraction-path B)')
    .option('--docs-dir <path>', 'Instruction docs directory', 'instructions/design-system')
    .option('--state-path <path>', 'Override state file path (default: <repo>/.solution/design-system-state.json)')
    .option('--no-clear-docs', 'Do not delete generated instruction docs (overrides the default fileKey-changed / first-init clearing).')
    .option('--force', 'Overwrite an existing state file')
    .action((opts) => {
      try {
        const extractionPath = opts.extractionPath as ExtractionPath;
        if (!VALID_EXTRACTION_PATHS.includes(extractionPath)) {
          throw new Error(`Invalid --extraction-path '${opts.extractionPath}'. Use ${VALID_EXTRACTION_PATHS.join(' | ')}.`);
        }
        if (extractionPath === 'B' && !opts.exportFile) {
          throw new Error(`--export-file is required when --extraction-path is 'B'.`);
        }
        if (opts.exportFile) {
          const resolved = path.resolve(opts.exportFile);
          if (!fs.existsSync(resolved)) {
            throw new Error(`--export-file path does not exist: ${resolved}`);
          }
        }

        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();

        // Detect whether --state-path / --docs-dir / --no-clear-docs were
        // explicitly passed (Commander would otherwise hide that information
        // behind the default value). Without this guard, running
        // `init --state-path /tmp/foo` would silently delete the live
        // workspace's `instructions/design-system/*.instructions.md`
        // because --docs-dir falls back to its default.
        const argv = process.argv;
        const statePathExplicit = argv.includes('--state-path');
        const docsDirExplicit = argv.includes('--docs-dir');
        const noClearDocsRequested = opts.clearDocs === false; // commander maps --no-clear-docs → clearDocs:false
        const docsDirImplied = statePathExplicit && !docsDirExplicit;
        const skipClearReason = noClearDocsRequested
          ? '--no-clear-docs was passed'
          : docsDirImplied
            ? '--state-path was overridden but --docs-dir was not — refusing to clear the live tree'
            : null;

        const tryClearDocs = (label: string): void => {
          if (skipClearReason) {
            console.log(chalk.yellow(`⚠️  Skipped clearing generated docs (${label}): ${skipClearReason}.`));
            return;
          }
          const cleared = clearGeneratedDocs(opts.docsDir);
          if (cleared.length > 0) {
            console.log(chalk.yellow(`   Cleared ${label}: ${cleared.join(', ')}`));
          }
        };

        if (fs.existsSync(statePath) && !opts.force) {
          const existing = readState(statePath);
          const previousFileKey = existing.fileKey;
          const fileKeyChanged = previousFileKey !== opts.fileKey;
          existing.fileKey = opts.fileKey;
          existing.extractionPath = extractionPath;
          existing.exportFilePath = opts.exportFile ? path.resolve(opts.exportFile) : null;
          existing.docsDir = opts.docsDir;
          if (fileKeyChanged) {
            // FileKey changed (project switch) — reset all phases to avoid stale state.
            const fresh = defaultState({ fileKey: opts.fileKey, extractionPath, exportFilePath: existing.exportFilePath, docsDir: opts.docsDir });
            existing.phases = fresh.phases;
            existing.knownIssues = [];
            console.log(chalk.yellow(`⚠️  fileKey changed (${previousFileKey} → ${opts.fileKey}) — all phases reset.`));
            tryClearDocs('stale generated docs');
          }
          writeState(existing, statePath);
          console.log(chalk.green(`✅ Updated existing state at ${statePath}`));
          return;
        }

        const state = defaultState({
          fileKey: opts.fileKey,
          extractionPath,
          exportFilePath: opts.exportFile ? path.resolve(opts.exportFile) : null,
          docsDir: opts.docsDir,
        });
        writeState(state, statePath);
        // First-ever init for this repo — also clear any leftover generated docs
        // from a prior project so downstream phases regenerate from scratch.
        tryClearDocs('stale generated docs from previous project');
        console.log(chalk.green(`✅ Initialized state at ${statePath}`));
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // read
  // -------------------------------------------------------------------------
  ds
    .command('read')
    .description('Print the state file (or a single phase).')
    .option('--phase <name>', 'Print only this phase')
    .option('--component <name>', 'When --phase baseComponents, print only this entry (with sync-plan hints)')
    .option('--json', 'Emit JSON to stdout (default is JSON; flag retained for clarity)')
    .option('--state-path <path>', 'Override state file path')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        if (opts.component && opts.phase !== 'baseComponents') {
          throw new Error(`--component is only valid with --phase baseComponents`);
        }
        if (opts.phase) {
          if (!isPhaseName(opts.phase)) {
            throw new Error(`Unknown phase '${opts.phase}'. Valid: ${PHASE_ORDER.join(', ')}`);
          }
          const phaseValue = pickPhase(state, opts.phase);
          if (opts.component) {
            const bc = state.phases.baseComponents;
            const discovered = bc.discovered.find((d) => d.name === opts.component);
            if (!discovered) {
              const names = bc.discovered.map((d) => d.name).join(', ') || '(none)';
              throw new Error(
                `Component '${opts.component}' not in phases.baseComponents.discovered. Available: ${names}`
              );
            }
            const completed = bc.completed.find((c) => c.name === opts.component) ?? null;
            const skipped = bc.skipped.find((s) => s.name === opts.component) ?? null;
            const failed = bc.failed.find((f) => f.name === opts.component) ?? null;
            const status: 'pending' | 'completed' | 'skipped' | 'failed' = completed
              ? 'completed'
              : skipped
                ? 'skipped'
                : failed
                  ? 'failed'
                  : 'pending';
            const hints: string[] = [];
            if (status === 'pending') {
              hints.push(
                `No sync plan recorded yet — run 'vxa figma:sync-component ${opts.component}' (Phase 1.8b).`
              );
            }
            process.stdout.write(
              JSON.stringify({ component: discovered, status, completed, skipped, failed, hints }, null, 2) + '\n'
            );
            return;
          }
          process.stdout.write(JSON.stringify(phaseValue, null, 2) + '\n');
        } else {
          process.stdout.write(JSON.stringify(state, null, 2) + '\n');
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // get
  // -------------------------------------------------------------------------
  ds
    .command('get')
    .description('Read a single field value from the state file by dotted path. Outputs the raw value only — no decorators, no JSON wrapping for strings.')
    .requiredOption('--field <path>', 'Dotted field path, e.g. phases.tokens.tokenHash')
    .option('--state-path <path>', 'Override state file path')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        const parts = (opts.field as string).split('.');
        let value: unknown = state;
        for (const part of parts) {
          if (value === null || value === undefined || typeof value !== 'object') {
            throw new Error(`Field path '${opts.field}' not found at segment '${part}'`);
          }
          value = (value as Record<string, unknown>)[part];
        }
        if (value === undefined) {
          throw new Error(`Field '${opts.field}' is undefined in state`);
        }
        // Raw output only — no chalk, no noise. Strings are written as-is so
        // callers can capture with $() without stripping JSON quotes.
        if (typeof value === 'string') {
          process.stdout.write(value + '\n');
        } else {
          process.stdout.write(JSON.stringify(value) + '\n');
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // set
  // -------------------------------------------------------------------------
  ds
    .command('set')
    .description('Set the status and/or fields of a phase. Repeatable --field key=value (JSON-decoded if possible).')
    .requiredOption('--phase <name>', `Phase to mutate (${PHASE_ORDER.join('|')})`)
    .option('--status <status>', `New status (${VALID_STATUSES.join('|')})`)
    .option('--field <kv...>', 'key=value pair (repeatable). Dotted keys allowed (auditGate.passed=true).')
    .option('--reset-component <name>', 'Reset a single baseComponents entry (only with --phase baseComponents)')
    .option('--stop-after-component <name>', 'Set stopAfterComponent on the baseComponents phase (orchestrator halts after this unit)')
    .option('--clear-stop-after', 'Clear stopAfterComponent (resume autopilot for base components)')
    .option(
      '--auto-continue',
      'Set phases.baseComponents.autoContinueAfterEach=true (orchestrator continues silently after each component). Only valid with --phase baseComponents. Pass --no-auto-continue to set false (default).'
    )
    .option(
      '--no-auto-continue',
      'Set phases.baseComponents.autoContinueAfterEach=false. Only valid with --phase baseComponents.'
    )
    .option('--force', 'Allow status to move backward (e.g., complete → pending)')
    .option('--state-path <path>', 'Override state file path')
    .action((opts) => {
      try {
        if (!isPhaseName(opts.phase)) {
          throw new Error(`Unknown --phase '${opts.phase}'. Valid: ${PHASE_ORDER.join(', ')}`);
        }
        if (opts.status && !VALID_STATUSES.includes(opts.status)) {
          throw new Error(`Invalid --status '${opts.status}'. Valid: ${VALID_STATUSES.join(', ')}`);
        }
        if (opts.resetComponent && opts.phase !== 'baseComponents') {
          throw new Error(`--reset-component is only valid with --phase baseComponents`);
        }
        if ((opts.stopAfterComponent || opts.clearStopAfter) && opts.phase !== 'baseComponents') {
          throw new Error(`--stop-after-component / --clear-stop-after are only valid with --phase baseComponents`);
        }

        // --auto-continue / --no-auto-continue are detected from raw argv so we
        // can distinguish "user did not pass either flag" from "user passed
        // --no-auto-continue". Commander would otherwise collapse them onto a
        // single boolean.
        const wantAutoContinueTrue = process.argv.includes('--auto-continue');
        const wantAutoContinueFalse = process.argv.includes('--no-auto-continue');
        if ((wantAutoContinueTrue || wantAutoContinueFalse) && opts.phase !== 'baseComponents') {
          throw new Error(
            `--auto-continue / --no-auto-continue are only valid with --phase baseComponents`
          );
        }

        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);

        if (opts.resetComponent) {
          resetBaseComponent(state, opts.resetComponent);
        }

        if (opts.stopAfterComponent) {
          state.phases.baseComponents.stopAfterComponent = opts.stopAfterComponent;
        }
        if (opts.clearStopAfter) {
          state.phases.baseComponents.stopAfterComponent = null;
        }

        if (wantAutoContinueTrue) {
          state.phases.baseComponents.autoContinueAfterEach = true;
        } else if (wantAutoContinueFalse) {
          state.phases.baseComponents.autoContinueAfterEach = false;
        }

        const fields = opts.field ? parseFieldArgs(opts.field as string[]) : undefined;

        // Generated-CSS validation gate: if a CSS-producing phase is being
        // marked complete, validate the generated files first. Refuse to
        // mark the phase complete if any error-severity findings exist.
        // Bypass with --force.
        const CSS_PHASES = new Set(['tokens', 'fonts', 'textUtility']);
        if (
          opts.status === 'complete' &&
          CSS_PHASES.has(opts.phase) &&
          !opts.force
        ) {
          const validation = runPhaseValidation(opts.phase);
          if (validation && validation.errorCount > 0) {
            console.error(
              chalk.red(
                `\n❌ Generated CSS validation failed for phase '${opts.phase}': ` +
                  `${validation.errorCount} error(s) across ${validation.filesChecked} file(s). ` +
                  `Phase will not be marked complete.`
              )
            );
            for (const f of validation.findings.filter((x) => x.severity === 'error').slice(0, 20)) {
              console.error(`  ${chalk.red(f.file)}  L${f.line}  ${f.message}  ${chalk.gray('(check #' + f.check + ')')}`);
            }
            const remaining = validation.findings.filter((x) => x.severity === 'error').length - 20;
            if (remaining > 0) {
              console.error(chalk.gray(`  ... and ${remaining} more (run 'vxa audit:generated-css' for the full list)`));
            }
            console.error(
              chalk.gray(`\nFix the errors and re-run, or pass --force to bypass (not recommended).`)
            );
            process.exit(1);
          }
        }

        if (opts.status || fields) {
          setPhase(state, opts.phase, {
            status: opts.status as PhaseStatus | undefined,
            fields,
            force: opts.force,
          });
        }

        writeState(state, statePath);
        console.log(chalk.green(`✅ Updated phase '${opts.phase}'`));
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // stop-base-components
  // -------------------------------------------------------------------------
  // Called by the orchestrator when the user opts to stop the base-component
  // sync at a checkpoint. Moves all still-pending discovered entries into
  // skipped[] (with the supplied reason), then marks the phase complete so
  // the next call to `state next` advances to componentRules.
  ds
    .command('stop-base-components')
    .description(
      'Stop the base-component sync: move all pending discovered entries to skipped[] and mark phases.baseComponents complete.'
    )
    .requiredOption('--reason <text>', 'Why the run is stopping (recorded on each newly-skipped entry)')
    .option('--state-path <path>', 'Override state file path')
    .option('--json', 'Emit JSON to stdout')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        const result = stopBaseComponents(state, opts.reason);
        writeState(state, statePath);
        if (opts.json) {
          process.stdout.write(JSON.stringify(result) + '\n');
        } else {
          console.log(
            chalk.green(
              `✅ baseComponents marked complete; ${result.stopped.length} pending component(s) moved to skipped.`
            )
          );
          if (result.stopped.length > 0) {
            console.log(chalk.gray(`   Skipped: ${result.stopped.join(', ')}`));
          }
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // fetch:complete
  // -------------------------------------------------------------------------
  // Purpose-built command to close out the fetch phase without requiring the
  // agent to pass a large JSON blob via --field. Reads every *.json file from
  // --collections-dir, computes per-file sha256 hashes, builds the collections
  // map, and marks the phase complete. The agent only needs to run one command.
  ds
    .command('fetch:complete')
    .description(
      'Mark the fetch phase complete by reading collection files from disk. ' +
        'Replaces the error-prone --field collections=<large-JSON> pattern.'
    )
    .requiredOption(
      '--collections-dir <path>',
      'Directory of per-collection *.json files (e.g. .solution/collections)'
    )
    .option('--state-path <path>', 'Override state file path')
    .option('--force', 'Allow the phase to move backward to complete (e.g. from failed)')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);

        const dir = path.resolve(opts.collectionsDir as string);
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
          throw new Error(`--collections-dir does not exist or is not a directory: ${dir}`);
        }

        const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
        if (files.length === 0) {
          throw new Error(`--collections-dir is empty (no .json files): ${dir}`);
        }

        const collections: Record<string, import('./utils/designSystemState').FetchCollectionEntry> = {};
        for (const f of files) {
          const abs = path.join(dir, f);
          const raw = fs.readFileSync(abs, 'utf8');
          let parsed: Record<string, unknown>;
          try {
            parsed = JSON.parse(raw) as Record<string, unknown>;
          } catch (err) {
            throw new Error(`Failed to parse ${f}: ${(err as Error).message}`);
          }
          // Slug = file name without .json extension (already kebab-case from fetch skill)
          const slug = f.replace(/\.json$/, '');
          const collectionName =
            typeof parsed.collectionName === 'string' ? parsed.collectionName : slug;

          // Hash is sha256 of the file content with `fetchedAt` field excluded
          // (mirrors the fetch skill's per-collection hash rule for stability).
          const withoutFetchedAt = Object.fromEntries(
            Object.entries(parsed).filter(([k]) => k !== 'fetchedAt')
          );
          const digest = crypto
            .createHash('sha256')
            .update(JSON.stringify(withoutFetchedAt))
            .digest('hex');
          const hash = `sha256:${digest}`;

          collections[slug] = {
            filePath: path.relative(process.cwd(), abs),
            hash,
            fetchedAt: typeof parsed.fetchedAt === 'string' ? parsed.fetchedAt : new Date().toISOString(),
            collectionName,
          };
        }

        // Compute aggregate collectionsHash from the three color+layout collections.
        const COLOR_SLUGS = ['color-theming', 'color-semantics', 'tailwind-css-classes'];
        const hashInput = COLOR_SLUGS.map((s) => collections[s]?.hash ?? '').join('');
        const collectionsHash = `sha256:${crypto.createHash('sha256').update(hashInput).digest('hex')}`;

        const extras: string[] = Object.keys(collections).filter(
          (s) =>
            !['color-theming', 'color-semantics', 'tailwind-css-classes', 'tailwind-css-font-classes'].includes(s)
        );

        setPhase(state, 'fetch', {
          status: 'complete',
          fields: { collections, extras, collectionsHash },
          force: opts.force,
        });
        writeState(state, statePath);

        console.log(chalk.green(`✅ fetch phase marked complete`));
        console.log(chalk.gray(`   Collections: ${Object.keys(collections).join(', ')}`));
        console.log(chalk.gray(`   collectionsHash: ${collectionsHash}`));
        if (extras.length) {
          console.log(chalk.yellow(`   extras (not in expected list): ${extras.join(', ')}`));
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // next
  // -------------------------------------------------------------------------
  ds
    .command('next')
    .description('Print the next phase + unit. Exit 0 in all cases.')
    .option('--json', 'Emit JSON instead of human-readable')
    .option('--state-path <path>', 'Override state file path')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        const next = nextUnit(state);
        if (opts.json) {
          process.stdout.write(JSON.stringify(next) + '\n');
          return;
        }
        if (next.done) {
          console.log(chalk.green('✅ All phases complete.'));
        } else if (next.unit) {
          console.log(`Next: ${chalk.cyan(next.phase)} → ${chalk.bold(next.unit)}`);
        } else {
          console.log(`Next: ${chalk.cyan(next.phase ?? 'unknown')}`);
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // check
  // -------------------------------------------------------------------------
  ds
    .command('check')
    .description('Exit non-zero if the state is stale (--max-age) or any phase is in-progress.')
    .option('--max-age <duration>', "Maximum age, e.g. '7d', '30m', '1500ms'")
    .option('--json', 'Emit JSON result')
    .option('--state-path <path>', 'Override state file path')
    .option('--with-audit', "Also run 'audit:token-refs' when phases.tokens or phases.textUtility are complete")
    .option('--strict', "Alias for --with-audit (matches the wider CLI convention)")
    .option('--audit-root <path>', 'Project root for audit:token-refs', 'headapps/nextjs-content-sdk')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        const maxAgeMs = opts.maxAge ? parseDuration(opts.maxAge) : undefined;
        const result = checkStale(state, maxAgeMs);

        let auditResult: ReturnType<typeof auditTokenRefs> | undefined;
        const wantAudit = (opts.withAudit || opts.strict) === true;
        const tokensComplete = state.phases.tokens.status === 'complete';
        const textUtilityComplete = state.phases.textUtility.status === 'complete';
        if (wantAudit && (tokensComplete || textUtilityComplete)) {
          auditResult = auditTokenRefs({ root: path.resolve(opts.auditRoot) });
        }

        const overallOk = result.ok && (!auditResult || auditResult.ok);

        if (opts.json) {
          process.stdout.write(
            JSON.stringify({ ...result, ok: overallOk, audit: auditResult }, null, 2) + '\n'
          );
        } else {
          if (result.ok) console.log(chalk.green('✅ State is fresh.'));
          else console.log(chalk.yellow(`⚠️  ${result.reason}`));

          if (auditResult) {
            if (auditResult.ok) {
              console.log(chalk.green(`✅ audit:token-refs: ${auditResult.scannedFiles} files clean.`));
            } else {
              console.log(
                chalk.red(`❌ audit:token-refs: ${auditResult.unresolved.length} unresolved reference(s)`)
              );
              for (const ref of auditResult.unresolved.slice(0, 10)) {
                console.log(`   ${chalk.yellow(ref.token)} ${chalk.gray(ref.file + ':' + ref.line)}`);
              }
              if (auditResult.unresolved.length > 10) {
                console.log(chalk.gray(`   ...and ${auditResult.unresolved.length - 10} more (run 'vxa audit:token-refs' for the full list)`));
              }
            }
          }
        }

        if (!overallOk) process.exit(1);
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // hash
  // -------------------------------------------------------------------------
  ds
    .command('hash')
    .description('Compute deterministic sha256 hash of a canonicalized JSON token input.')
    .requiredOption('--input <path>', "Path to JSON file (use '-' for stdin)")
    .action((opts) => {
      try {
        const input = loadHashInput(opts.input);
        const hash = hashTokens(input);
        process.stdout.write(hash + '\n');
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // issue add / issue list
  // -------------------------------------------------------------------------
  const issue = ds
    .command('issue')
    .description('Append/inspect entries in `knownIssues[]` (per-phase triage log).');

  issue
    .command('add')
    .description('Append a new entry to knownIssues. Prefer this over rewriting the array via `set --field`.')
    .requiredOption('--phase <name>', `Phase the issue belongs to (${PHASE_ORDER.join('|')})`)
    .requiredOption('--message <text>', 'Short description of the issue')
    .option('--resolution <text>', 'How the run handled it (if at all)')
    .option('--severity <level>', `One of ${VALID_SEVERITIES.join('|')}`)
    .option('--category <slug>', 'Free-form category, e.g. missing-var, parity, cli-gap, token-mismatch')
    .option('--ref <value>', 'Token / component / file the issue refers to')
    .option('--suggested-action <text>', 'What a human should do next')
    .option('--source <slug>', 'Skill or tool that logged the issue, e.g. figma-extract-tokens')
    .option('--dedupe', 'Skip if an entry with same phase + ref + category exists')
    .option('--state-path <path>', 'Override state file path')
    .option('--json', 'Emit the resulting entry as JSON')
    .action((opts) => {
      try {
        if (!isPhaseName(opts.phase)) {
          throw new Error(`Unknown --phase '${opts.phase}'. Valid: ${PHASE_ORDER.join(', ')}`);
        }
        if (opts.severity && !VALID_SEVERITIES.includes(opts.severity)) {
          throw new Error(`Invalid --severity '${opts.severity}'. Valid: ${VALID_SEVERITIES.join(', ')}`);
        }
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        const result = addKnownIssue(state, {
          phase: opts.phase as PhaseName,
          issue: opts.message,
          resolution: opts.resolution,
          severity: opts.severity as IssueSeverity | undefined,
          category: opts.category,
          ref: opts.ref,
          suggestedAction: opts.suggestedAction,
          source: opts.source,
          dedupe: opts.dedupe === true,
        });
        if (result.added) {
          writeState(state, statePath);
        }
        if (opts.json) {
          process.stdout.write(JSON.stringify({ added: result.added, issue: result.issue }, null, 2) + '\n');
        } else if (result.added) {
          console.log(chalk.green(`✅ Logged ${opts.severity ?? 'info'} issue on ${opts.phase}${opts.ref ? ` (${opts.ref})` : ''}`));
        } else {
          console.log(chalk.gray(`↩︎  Duplicate — skipped (use without --dedupe to force)`));
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  issue
    .command('list')
    .description('Print knownIssues, optionally filtered.')
    .option('--phase <name>', `Filter by phase (${PHASE_ORDER.join('|')})`)
    .option('--severity <level>', `Filter by severity (${VALID_SEVERITIES.join('|')})`)
    .option('--category <slug>', 'Filter by category')
    .option('--json', 'Emit JSON to stdout')
    .option('--state-path <path>', 'Override state file path')
    .action((opts) => {
      try {
        if (opts.phase && !isPhaseName(opts.phase)) {
          throw new Error(`Unknown --phase '${opts.phase}'. Valid: ${PHASE_ORDER.join(', ')}`);
        }
        if (opts.severity && !VALID_SEVERITIES.includes(opts.severity)) {
          throw new Error(`Invalid --severity '${opts.severity}'. Valid: ${VALID_SEVERITIES.join(', ')}`);
        }
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        const issues = listKnownIssues(state, {
          phase: opts.phase as PhaseName | undefined,
          severity: opts.severity as IssueSeverity | undefined,
          category: opts.category,
        });
        if (opts.json) {
          process.stdout.write(JSON.stringify(issues, null, 2) + '\n');
          return;
        }
        if (issues.length === 0) {
          console.log(chalk.gray('(no issues match)'));
          return;
        }
        for (const i of issues) {
          const sev = i.severity ?? 'info';
          const tag =
            sev === 'error' ? chalk.red(sev) : sev === 'warn' ? chalk.yellow(sev) : chalk.gray(sev);
          console.log(
            `${tag} ${chalk.cyan(i.phase)}${i.category ? ' / ' + i.category : ''}${i.ref ? ' [' + chalk.bold(i.ref) + ']' : ''}`
          );
          console.log(`   ${i.issue}`);
          if (i.resolution) console.log(chalk.gray(`   resolution: ${i.resolution}`));
          if (i.suggestedAction) console.log(chalk.gray(`   action:     ${i.suggestedAction}`));
          if (i.source) console.log(chalk.gray(`   source:     ${i.source} @ ${i.loggedAt}`));
          console.log('');
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // component:complete / component:skip / component:fail
  // -------------------------------------------------------------------------
  // Skills MUST use these subcommands to record terminal outcomes for a
  // baseComponents unit. Do not edit `design-system-state.json` directly or
  // via inline `node --input-type=module` heredocs.

  ds
    .command('component:complete')
    .description('Mark a baseComponents unit as completed (with mtime guard).')
    .requiredOption('--name <component>', 'Component name (must exist in phases.baseComponents.discovered)')
    .requiredOption('--file <relative-path>', 'Component source file modified during this sync')
    .option('--variants <n>', 'Number of variants synced', (v) => Number.parseInt(v, 10))
    .option('--summary <str>', 'Short single-line changes summary')
    .option('--substitutions <n>', 'Closest-token substitution count', (v) => Number.parseInt(v, 10))
    .option('--screenshot-diff <path>', 'Optional path to a screenshot diff artifact')
    .option(
      '--phase-started-at <ISO>',
      'Reference timestamp for the mtime guard (defaults to phases.baseComponents.startedAt)'
    )
    .option('--allow-stale-mtime', 'Bypass the mtime guard (escape hatch for tests)')
    .option('--force', 'Overwrite an existing terminal record (logs a warn known-issue)')
    .option('--state-path <path>', 'Override state file path')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);

        // mtime guard (F-4): refuse if the file wasn't touched since phase start.
        if (!opts.allowStaleMtime) {
          const phaseStart =
            (opts.phaseStartedAt as string | undefined) ?? state.phases.baseComponents.startedAt;
          const filePath = path.isAbsolute(opts.file) ? opts.file : path.resolve(opts.file);
          const guard = verifyFileTouched(filePath, phaseStart);
          if (!guard.ok && phaseStart) {
            throw new Error(
              `mtime guard: refusing component:complete for '${opts.name}' — ${guard.reason}. ` +
                `Pass --allow-stale-mtime to override.`
            );
          }
          if (!phaseStart) {
            // No reference → log a warn and continue.
            addKnownIssue(state, {
              phase: 'baseComponents',
              issue: `component:complete '${opts.name}' ran with no phase startedAt; mtime guard skipped`,
              severity: 'warn',
              category: 'mtime-guard',
              ref: opts.name,
              source: 'design-system:state component:complete',
            });
          }
        }

        const entry = componentComplete(state, {
          name: opts.name,
          filePath: opts.file,
          variantsSynced: typeof opts.variants === 'number' && !Number.isNaN(opts.variants) ? opts.variants : undefined,
          changesSummary: opts.summary,
          closestTokenSubstitutions:
            typeof opts.substitutions === 'number' && !Number.isNaN(opts.substitutions) ? opts.substitutions : undefined,
          screenshotDiffPath: opts.screenshotDiff,
          force: opts.force === true,
          source: 'design-system:state component:complete',
        });

        writeState(state, statePath);
        console.log(chalk.green(`✅ Marked '${opts.name}' as completed.`));
        process.stdout.write(JSON.stringify(entry) + '\n');
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  ds
    .command('component:skip')
    .description('Mark a baseComponents unit as skipped for this run.')
    .requiredOption('--name <component>', 'Component name (must exist in phases.baseComponents.discovered)')
    .requiredOption('--reason <str>', 'Why this component is being skipped')
    .option('--force', 'Overwrite an existing terminal record (logs a warn known-issue)')
    .option('--state-path <path>', 'Override state file path')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        const entry = componentSkip(state, {
          name: opts.name,
          reason: opts.reason,
          force: opts.force === true,
          source: 'design-system:state component:skip',
        });
        writeState(state, statePath);
        console.log(chalk.yellow(`↩︎  Skipped '${opts.name}'.`));
        process.stdout.write(JSON.stringify(entry) + '\n');
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  ds
    .command('component:fail')
    .description('Mark a baseComponents unit as failed.')
    .requiredOption('--name <component>', 'Component name (must exist in phases.baseComponents.discovered)')
    .requiredOption('--reason <str>', 'Failure reason')
    .option('--force', 'Overwrite an existing terminal record (logs a warn known-issue)')
    .option('--state-path <path>', 'Override state file path')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);
        const entry = componentFail(state, {
          name: opts.name,
          reason: opts.reason,
          force: opts.force === true,
          source: 'design-system:state component:fail',
        });
        writeState(state, statePath);
        console.log(chalk.red(`✗ Failed '${opts.name}'.`));
        process.stdout.write(JSON.stringify(entry) + '\n');
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // schema-version (helper, not in spec but useful for tooling)
  // -------------------------------------------------------------------------
  ds
    .command('schema-version')
    .description('Print the schema version this CLI supports.')
    .action(() => {
      console.log(String(SCHEMA_VERSION));
    });
}
