/** Keep the full report-only policy alongside any staged enforcement.
 * Never broaden an origin list. Unknown modes and missing directives stay report-only.
 */
export function stagedCspHeaders(mode: string | undefined, reportPolicy: string) {
  const required = mode === "objects" ? ["object-src"] :
    mode === "structure" ? ["object-src", "base-uri", "frame-ancestors"] : [];
  if (!required.length) return [];
  const directives = reportPolicy.split(";").map(v => v.trim());
  const parts = required.map(name => directives.find(d => d === name + (name === "base-uri" ? " 'self'" : " 'none'")));
  if (parts.some(v => !v)) return [];
  const reports = directives.filter(d => d.startsWith("report-uri ") || d.startsWith("report-to "));
  return [{ key: "Content-Security-Policy", value: [...parts, ...reports].join("; ") }];
}
