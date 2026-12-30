---
name: pr-reviewing
description: Review a CloudFormation Language Server pull request, commit range, staged diff, or working-tree change for functional regressions, client compatibility, and gaps in verification.
---

# Review a language server change

Identify the requested review target. For a branch comparison use the merge base and head. For staged changes use `git diff --cached`. For the whole working tree use `git diff HEAD` and inspect relevant untracked files from `git status --short`. Leave the reviewed files and Git state intact.

Trace each material change from a caller to its observable effect. Choose checks for the surface touched.

- **LSP contracts.** Follow registration in `src/server/CfnServer.ts`, types in `src/protocol/` or the feature directory, and the handler in `src/handlers/`. Check how existing VS Code and JetBrains clients handle the method, payload and result.
- **Editor features.** For completion, hover, navigation or edits, inspect the actual cursor position or range in a representative template. Check both YAML and JSON when shared parsing or position logic changes.
- **Diagnostics.** Follow the affected producer through `src/services/DiagnosticCoordinator.ts` to the published document URI and diagnostic range. Check whether an update or clear from one source can discard findings from another source or affect another document.
- **Verification.** Use the nearest tests in `tst/unit/`, `tst/integration/` or `tst/e2e/` to check the suspected failure. Run a focused check when it can settle a finding. Use `tst/README.md` to identify the test boundary and `package.json` for the command.

Report actionable findings in descending order of impact. Give the changed file and line, triggering input or sequence, and observed or expected consequence. Identify any material uncertainty or check that could not run. If you found no actionable defects, say so.
