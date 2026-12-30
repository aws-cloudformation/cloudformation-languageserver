---
name: cfn-lsp-development
description: Implement features, fix bugs, and update tests in the AWS CloudFormation Language Server. Use for changes to server behavior, LSP contracts, or the cfn-init CLI.
license: Apache-2.0
---

# CFN LSP Development Workflow

## Constraints

- **Client compatibility** — Preserve method names and the request and response shapes used by shipped clients.
  Make protocol extensions additive.
- **Cross-platform** — All changes must work on macOS, Linux, and Windows. The DataStore layer in particular has two
  persisted backends (LMDB on macOS / Linux, encrypted file store on Windows, when the `FileDb` feature flag is on, or
  when the `lmdb` native module cannot be loaded on the host). Verify shared persistence changes against both.
  See the [architecture guide](../../../.kiro/steering/architecture.md).
- **Concurrent access** — Multiple server processes can use the same storage root. Keep lock scopes short and
  follow the existing [LMDB ownership protocol](../../../src/datastore/lmdb/OwnershipTracker.ts) for shared maintenance.
- **Performance** — Keep synchronous I/O off request paths. For changes to tree creation or cursor lookup, compare
  timings on the same templates using the [benchmark command](../../../.kiro/steering/tech.md).

## Code Quality

Use the [source rules](references/source-code-rules.md) when changing production code and the
[test rules](references/test-code-rules.md) when writing or updating tests.

- Keep LSP handlers thin. Put feature behavior in its provider or service and wire dependencies through the
  existing server components. The [source map](../../../.kiro/steering/structure.md) identifies the owner.
- Search `src/utils/` and `tst/utils/` for reusable helpers. Keep a feature-specific helper with its callers.
  Put throwaway templates, debug scripts and benchmark reports under the repository's ignored `tmp/` directory.

## Implement

Start at the caller that exhibits the behavior and read the nearest test. For an editor bug, reproduce the template
format, cursor position or document event from the report. Use the tree debugger in the
[tooling guide](../../../.kiro/steering/tech.md) if the shared cursor context looks wrong.

1. Create a local branch for your changes.
2. Capture the expected behavior in a test at the affected boundary. For a regression, exercise the failing case
   before applying the fix. An incremental editing bug may need a client sending consecutive document changes.
3. Implement the minimum code to make tests pass.
4. Follow existing patterns in the relevant feature directory.
5. Refactor for clarity while keeping tests green.

For new persisted state, decide whether it belongs in `PersistedStores` (survives editor restart) or as a non-persisted
`MemoryStore`. See `src/datastore/DataStore.ts`.

## Telemetry

Wire telemetry on new handlers and any code path you care about observing in production.

Use `@Track({ name: '…' })` on a method to record calls, latency and faults. When a class also emits a metric inside
a method, `@Telemetry() private readonly telemetry!: ScopedTelemetry` exposes the scoped metrics object on that
field. [CodeActionService](../../../src/services/CodeActionService.ts) demonstrates both forms.

## Verify

Before creating a PR, **all of these must pass**:

```bash
npm run build                # TypeScript compilation
npm run lint                 # Linting (zero warnings — `--max-warnings 0`)
npm run check:duplicates     # Duplicate detection in CI
npm run test                 # Unit + integration + e2e + coverage
```

Coverage runs automatically with `npm run test` and thresholds are enforced from `vitest.config.mjs`.
Use the [tooling guide](../../../.kiro/steering/tech.md) for single-file tests and the Go CLI checks.

## Client-side changes

For a new command, code lens or UI action, identify which side executes it. Call out any required client changes
in the PR description. [VS Code Toolkit integration](https://github.com/aws/aws-toolkit-vscode/tree/master/packages/core/src/awsService/cloudformation) · [JetBrains Toolkit integration](https://github.com/aws/aws-toolkit-jetbrains/tree/main/plugins/toolkit/jetbrains-core/src/software/aws/toolkits/jetbrains/services/cfnlsp)
