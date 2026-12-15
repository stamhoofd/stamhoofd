/**
 * Compares decoded values and partial object edits to produce audit log entries.
 * The entries describe changes for display and cannot reconstruct the original data.
 *
 * @packageDocumentation
 */

export { ObjectDiffer, transformValueForDiff } from './ObjectDiffer.js';
export type { PatchExplainer } from './ObjectDiffer.js';
