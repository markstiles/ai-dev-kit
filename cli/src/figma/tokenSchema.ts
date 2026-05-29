/**
 * Canonical schema for the Figma token JSON consumed by
 * `vxa figma:write-theme-files`.
 *
 * This schema is the single source of truth for what a normalized Figma
 * variable dump looks like once an extraction (Path 1 plugin script,
 * Path 2 design-context, Path 5 manual export, etc.) has been performed.
 *
 * Phase 1 scope: cover COLOR (raw RGBA + alias), FLOAT (raw number +
 * alias), and STRING (raw + alias). Add new variable types in
 * subsequent phases as concrete fixtures arrive.
 */

import { z } from 'zod';

// ---------------------------------------------------------------------------
// Value shapes (per-mode value of a variable)
// ---------------------------------------------------------------------------

export const RawColorValueSchema = z.object({
  kind: z.literal('raw'),
  r: z.number().min(0).max(1),
  g: z.number().min(0).max(1),
  b: z.number().min(0).max(1),
  a: z.number().min(0).max(1).optional(),
});
export type RawColorValue = z.infer<typeof RawColorValueSchema>;

export const RawFloatValueSchema = z.object({
  kind: z.literal('raw'),
  value: z.number(),
});
export type RawFloatValue = z.infer<typeof RawFloatValueSchema>;

export const RawStringValueSchema = z.object({
  kind: z.literal('raw'),
  value: z.string(),
});
export type RawStringValue = z.infer<typeof RawStringValueSchema>;

export const AliasValueSchema = z.object({
  kind: z.literal('alias'),
  /** Variable name being referenced (e.g. `color/secondary`). */
  ref: z.string().min(1),
  /**
   * Optional collection name for the referenced variable. When omitted, the
   * resolver looks in the same collection as the alias.
   */
  refCollection: z.string().min(1).optional(),
});
export type AliasValue = z.infer<typeof AliasValueSchema>;

export const ValueByModeSchema = z.union([
  RawColorValueSchema,
  RawFloatValueSchema,
  RawStringValueSchema,
  AliasValueSchema,
]);
export type ValueByMode = z.infer<typeof ValueByModeSchema>;

// ---------------------------------------------------------------------------
// Variable + collection
// ---------------------------------------------------------------------------

export const VariableTypeSchema = z.enum(['COLOR', 'FLOAT', 'STRING']);
export type VariableType = z.infer<typeof VariableTypeSchema>;

export const VariableSchema = z.object({
  type: VariableTypeSchema,
  /**
   * Map of modeId → resolved value. Every modeId here MUST appear in the
   * parent collection's `modes` array.
   */
  valuesByMode: z.record(z.string(), ValueByModeSchema),
});
export type Variable = z.infer<typeof VariableSchema>;

export const CollectionSchema = z.object({
  modes: z.array(z.string().min(1)).min(1),
  /** Map of variable name (e.g. `color/primary`) → variable definition. */
  variables: z.record(z.string(), VariableSchema),
});
export type Collection = z.infer<typeof CollectionSchema>;

// ---------------------------------------------------------------------------
// Top-level document
// ---------------------------------------------------------------------------

/**
 * Theme name → collection name → modeId.
 * The writer uses this to look up which mode to read for a given theme/collection
 * pair when emitting CSS.
 */
export const ModeMapSchema = z.record(
  z.string().min(1), // theme name (e.g. "brand-a-dark")
  z.record(z.string().min(1), z.string().min(1)) // collection name → modeId
);
export type ModeMap = z.infer<typeof ModeMapSchema>;

export const TokenDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  fileKey: z.string().min(1),
  fetchedAt: z.string().min(1), // ISO-8601 — kept for traceability, never written into CSS
  modes: ModeMapSchema,
  collections: z.record(z.string().min(1), CollectionSchema),
  /**
   * Collection names that are present in `collections` for alias resolution
   * but should NOT be directly emitted to CSS. Typically used for palette
   * collections like "Color Theming" that contain raw color swatches used as
   * references, not as theme variables.
   */
  paletteCollections: z.array(z.string().min(1)).optional(),
});
export type TokenDocument = z.infer<typeof TokenDocumentSchema>;

/**
 * Parse + validate a raw object as a TokenDocument. Throws ZodError on failure.
 */
export function parseTokenDocument(input: unknown): TokenDocument {
  return TokenDocumentSchema.parse(input);
}
