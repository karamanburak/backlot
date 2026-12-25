// The only file that reaches into exposure. The package is installed from its GitHub tag (see package.json).
// When exposure is on npm, change the dependency there; these lines stay.
export { scanSources } from "exposure-cli/src/core";
export { auditSources, type AuditSources } from "exposure-cli/src/audit/run";
export type { Finding } from "exposure-cli/src/types";
