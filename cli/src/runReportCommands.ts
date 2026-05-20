/**
 * `vxa design-system:run` CLI registration — per-run reports for the
 * @DesignSystem orchestrator.
 *
 * Subcommands:
 *   start  — create a new run report with initial state snapshot
 *   event  — append an event to an existing run
 *   finish — compute summary, set exitReason + final snapshot
 */

import chalk from 'chalk';
import { Command } from 'commander';
import path from 'path';

import { readState, resolveStatePath, type PhaseName, PHASE_ORDER } from './utils/designSystemState';
import { startRun, appendEvent, finishRun, readRun, type RunReportEvent } from './utils/runReports';

const VALID_EVENT_KINDS: RunReportEvent['kind'][] = [
  'dispatch',
  'complete',
  'skip',
  'fail',
  'checkpoint',
  'stop',
  'auto-continue',
  'exit',
];

function isPhaseName(value: string): value is PhaseName {
  return (PHASE_ORDER as readonly string[]).includes(value);
}

export function registerRunReportCommands(program: Command): void {
  const run = program
    .command('design-system:run')
    .description('Per-run reports for the @DesignSystem orchestrator.');

  // -------------------------------------------------------------------------
  // start
  // -------------------------------------------------------------------------
  run
    .command('start')
    .description('Create a new run report with initial state snapshot.')
    .option('--state-path <path>', 'Override state file path')
    .option('--runs-dir <path>', 'Override runs directory (default: <repo>/.solution/runs)')
    .option('--json', 'Emit JSON to stdout ({runId, filePath})')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);

        const { runId, filePath } = startRun({
          runsDir: opts.runsDir ? path.resolve(opts.runsDir) : undefined,
          stateSnapshot: state,
        });

        if (opts.json) {
          process.stdout.write(JSON.stringify({ runId, filePath }, null, 2) + '\n');
        } else {
          console.log(chalk.green(`✅ Run started: ${runId}`));
          console.log(chalk.gray(`   Report: ${filePath}`));
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // event
  // -------------------------------------------------------------------------
  run
    .command('event')
    .description('Append an event to an existing run report.')
    .requiredOption('--run-id <id>', 'Run ID (from `vxa design-system:run start`)')
    .requiredOption('--kind <slug>', `Event kind (${VALID_EVENT_KINDS.join('|')})`)
    .option('--phase <name>', `Phase name (${PHASE_ORDER.join('|')})`)
    .option('--unit <name>', 'Unit name (for baseComponents phase)')
    .option('--data <json>', 'JSON data payload (optional)')
    .option('--runs-dir <path>', 'Override runs directory')
    .action((opts) => {
      try {
        if (!VALID_EVENT_KINDS.includes(opts.kind)) {
          throw new Error(
            `Invalid --kind '${opts.kind}'. Valid: ${VALID_EVENT_KINDS.join(', ')}`
          );
        }
        if (opts.phase && !isPhaseName(opts.phase)) {
          throw new Error(`Invalid --phase '${opts.phase}'. Valid: ${PHASE_ORDER.join(', ')}`);
        }

        let data: Record<string, unknown> | undefined;
        if (opts.data) {
          try {
            data = JSON.parse(opts.data);
          } catch (e) {
            throw new Error(`Invalid JSON for --data: ${(e as Error).message}`);
          }
        }

        appendEvent({
          runId: opts.runId,
          runsDir: opts.runsDir ? path.resolve(opts.runsDir) : undefined,
          kind: opts.kind as RunReportEvent['kind'],
          phase: opts.phase as PhaseName | undefined,
          unit: opts.unit,
          data,
        });

        // Silent success (CLI is called from orchestrator in tight loops).
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  // -------------------------------------------------------------------------
  // finish
  // -------------------------------------------------------------------------
  run
    .command('finish')
    .description('Finish a run: compute summary, set exitReason, capture final state snapshot.')
    .requiredOption('--run-id <id>', 'Run ID')
    .requiredOption('--reason <slug>', 'Exit reason (e.g., done, user-stop, error)')
    .option('--state-path <path>', 'Override state file path')
    .option('--runs-dir <path>', 'Override runs directory')
    .option('--json', 'Emit JSON to stdout (summary + filePath)')
    .action((opts) => {
      try {
        const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
        const state = readState(statePath);

        const { alreadyFinished } = finishRun({
          runId: opts.runId,
          runsDir: opts.runsDir ? path.resolve(opts.runsDir) : undefined,
          reason: opts.reason,
          stateSnapshot: state,
        });

        if (alreadyFinished && !opts.json) {
          console.log(chalk.yellow(`⚠️  Run ${opts.runId} was already finished (no-op).`));
          return;
        }

        if (opts.json) {
          const report = readRun({
            runId: opts.runId,
            runsDir: opts.runsDir ? path.resolve(opts.runsDir) : undefined,
          });
          process.stdout.write(
            JSON.stringify({ summary: report.summary, filePath: `<runs-dir>/${opts.runId}.json` }, null, 2) + '\n'
          );
        } else {
          console.log(chalk.green(`✅ Run ${opts.runId} finished (reason: ${opts.reason}).`));
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });
}
