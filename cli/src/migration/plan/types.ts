/**
 * Plan-phase types and definition helpers.
 */

import type { MigrationPlan, PlanTarget, TransformGroup, DefinitionRef } from '../types';
import { randomUUID } from 'crypto';

export interface CreatePlanOptions {
  name: string;
  exportRef: DefinitionRef;
  target: PlanTarget;
  groups: Omit<TransformGroup, 'status'>[];
}

/** Create a new migration plan with defaults */
export function createMigrationPlan(opts: CreatePlanOptions): MigrationPlan {
  const now = new Date().toISOString();
  return {
    version: '1.0',
    id: randomUUID(),
    name: opts.name,
    createdAt: now,
    updatedAt: now,
    status: 'pending',
    exportRef: opts.exportRef,
    target: opts.target,
    groups: opts.groups.map((g) => ({ ...g, status: 'pending' as const })),
  };
}
