/**
 * Export-phase types and definition helpers.
 */

import type { ExportDefinition, ExportSource, DataFormat, Locale } from '../types';
import { randomUUID } from 'crypto';

/** Options for creating a new export definition */
export interface CreateExportOptions {
  name: string;
  source: ExportSource;
  /** What content type this export captures, e.g. "pages", "media", "recipes" */
  contentType: string;
  /** Data formats to capture */
  formats: DataFormat[];
  /** Locale codes to initialize status for */
  locales: Locale[];
}

/** Create a new export definition with defaults */
export function createExportDefinition(opts: CreateExportOptions): ExportDefinition {
  const now = new Date().toISOString();

  const localeStatus: Record<Locale, { status: 'pending' }> = {};
  for (const loc of opts.locales) {
    localeStatus[loc] = { status: 'pending' };
  }

  return {
    version: '1.0',
    id: randomUUID(),
    name: opts.name,
    createdAt: now,
    updatedAt: now,
    status: 'pending',
    source: opts.source,
    contentType: opts.contentType,
    formats: opts.formats,
    localeStatus,
  };
}
