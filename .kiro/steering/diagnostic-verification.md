---
inclusion: auto
name: diagnostic-verification
description: Trace a missing, stale, duplicated or misplaced CloudFormation language server diagnostic from its producer to the editor.
---

# Verify a diagnostic in the editor

Reproduce the report with a small template. Record the document format, settings, event (open, change or save), source, expected message and zero-based LSP range. For a stale finding, include the edit that should clear it.

| Symptom | Where to trace it |
| --- | --- |
| A local finding is missing or has the wrong range | Start at the open, change or save handler in `src/handlers/DocumentHandler.ts`. For `cfn-lint`, check `diagnostics.cfnLint.path` to see whether to trace the configured executable or the bundled Pyodide worker. For `cfn-guard`, follow `src/services/guard/GuardService.ts`. Check the trigger settings and range conversion on the affected path. |
| A stack validation reports the wrong location | For source `CFN Dry-Run`, follow `publishValidationDiagnostics` in `src/stacks/actions/StackActionOperations.ts`. A property path requests a key range from the syntax tree. A detail with only a logical ID uses the resource range. On edits the document handler republishes saved validation details against the updated tree. |
| A finding disappears when another source publishes, or survives closing a document | Trace `publishDiagnostics` and `clearDiagnosticsForUri` in `src/services/DiagnosticCoordinator.ts`. Check the final `textDocument/publishDiagnostics` payload for the affected URI after the debounced publish. |
| The comparison between cfn-lint and cloudformation-validate changes | `src/services/cfnValidate/CfnValidateService.ts` observes cfn-lint results behind the `CfnValidate` flag and records comparison telemetry. The cfn-lint service owns its editor publication. |

Choose the test that crosses the boundary where the result changes. The [coordinator unit tests](../../tst/unit/services/DiagnosticCoordinator.test.ts) cover per-source and per-document state. The [Guard integration tests](../../tst/integration/diagnostics/Guard.test.ts) check ranges in actual YAML and JSON. The [diagnostics end-to-end tests](../../tst/e2e/Diagnostics.test.ts) capture notifications received by a client across document edits.
