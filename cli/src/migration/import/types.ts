/**
 * Import-phase types and definition helpers.
 */

import type { ImportDefinition, DefinitionRef, PlanTarget, Locale } from '../types';
import { randomUUID } from 'crypto';

export interface CreateImportOptions {
  name: string;
  planRef: DefinitionRef;
  /** Subset of plan groups to execute. Empty = all. */
  groupFilter?: string[];
  /** Subset of locales to import. Empty = all. */
  localeFilter?: Locale[];
  /** Target override if different from plan target */
  targetOverride?: PlanTarget;
}

/** Create a new import definition with defaults */
export function createImportDefinition(opts: CreateImportOptions): ImportDefinition {
  const now = new Date().toISOString();
  return {
    version: '1.0',
    id: randomUUID(),
    name: opts.name,
    createdAt: now,
    updatedAt: now,
    status: 'pending',
    planRef: opts.planRef,
    groupFilter: opts.groupFilter,
    localeFilter: opts.localeFilter,
    targetOverride: opts.targetOverride,
    log: [],
  };
}
