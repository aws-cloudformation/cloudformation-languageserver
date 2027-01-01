---
inclusion: auto
name: tech
description: Use when choosing Node.js and npm versions or commands to build, lint, test, bundle, debug a syntax tree, or benchmark the language server.
---

# Build, test and debug the language server

Run npm commands from the repository root. Use the Node.js and npm ranges in [package.json](../../package.json)
and install the locked dependencies with `npm ci` on a fresh checkout. The Go CLI has a separate [module](../../cfn-init/go.mod).

## Choose a test

| Behavior to verify | Where to exercise it |
| --- | --- |
| One provider, converter or service | Use `tst/unit/` and the corresponding helpers in `tst/utils/`. |
| A template's parse tree, cursor context or feature result | Use `tst/integration/`. The context tests exercise JSON and YAML fixtures and partially typed templates. |
| Messages an editor sends or receives | Use `tst/e2e/`. [TestExtension](../../tst/utils/TestExtension.ts) runs the server in-process over JSON-RPC streams with local schema fixtures and a cfn-lint stub. |
| Standalone startup, packaged assets or runtime dependencies | [LspStartup.test.ts](../../tst/e2e/LspStartup.test.ts) builds the alpha bundle, copies it outside the repository and starts it over IPC so missing runtime files surface. |
| The Go project CLI | Run `npm run test:go` or `go test -C cfn-init ./...`. |

The shared Vitest config enables V8 coverage and repository-wide thresholds. Disable coverage for a focused run.
`test:integration` selects files in both `tst/integration/` and `tst/e2e/`. Use `npm test` for the full coverage run.

```bash
npm run test:unit -- --coverage.enabled=false tst/unit/services/DiagnosticCoordinator.test.ts
npm run test:integration -- --coverage.enabled=false tst/integration/context/TypingContext.test.ts
```

## Build and package

- `npm run build` clears `out/` and compiles the TypeScript source, tests and tools. PR checks also run `npm run lint` (zero warnings), `npm run check:duplicates` and the full test suite on Linux, macOS and Windows. The Go build and tests run in a separate job. [PR workflow](../../.github/workflows/pr.yml)
- `npm run bundle` produces the development webpack bundle and builds the Go executable. `npm run bundle:alpha` produces a production-mode bundle for the alpha environment. The standalone server, cfn-lint's Pyodide worker and the cloudformation-validate worker each have a webpack entry. Check those entries and their runtime dependencies when changing worker loading or packaging. [Webpack configuration](../../webpack.config.js)

## Investigate a parser or performance regression

Use `debug-tree` on the failing template to inspect tree-sitter nodes and cursor contexts. Once it prints all three
Markdown report paths, the reports are complete. Press Ctrl-C if the process stays open. For a latency comparison,
use the same template file and iteration count across runs. Both examples write their reports under `tmp/`.

```bash
npm run debug-tree -- --file tst/resources/templates/simple.yaml --output-dir tmp/debug-tree
npm run benchmark -- --templates tst/resources/templates/simple.yaml --iterations 100 --output tmp/benchmark.md
```
