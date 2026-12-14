/**
 * Renders OpenTelemetry spans as live terminal progress or completed trace views
 * in Node.js. The `application-logs` entry point links SDK logs to those views
 * using the same short trace reference.
 *
 * @packageDocumentation
 */

export { TerminalRenderer } from './src/terminal.js';
export type { TerminalRendererOptions, TerminalVerbosity } from './src/terminal.js';
export { createTraceView, traceDetails } from './src/trace-view.js';
export type { TraceDetail, TraceViewOptions, TraceViewSpan } from './src/trace-view.js';
