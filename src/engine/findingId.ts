/** The one shared finding-id format: `${ruleId}::${stampedId}`. Stable across repeat scans (Req 4.5). */
export function deriveFindingId(ruleId: string, stampedId: string): string {
  return `${ruleId}::${stampedId}`;
}
