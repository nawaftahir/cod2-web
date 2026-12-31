import type { MatchReport } from './types.js';

/**
 * The report for other tools: everything but the position samples. Times stay the server's, in milliseconds
 * (`start` is the demo's first).
 */
export function exportJson(report: MatchReport, fileName: string): string {
  const { tracks: _tracks, ...rest } = report;
  return JSON.stringify({ file: fileName, ...rest }, null, 2);
}
