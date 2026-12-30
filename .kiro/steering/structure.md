---
inclusion: auto
name: structure
description: Use when locating a language server feature, choosing where a handler or service belongs, or finding its tests, fixtures, and shared helpers.
---

# Project Structure

Feature implementations live under `src/`. The server registration, wire protocol and request handlers each have a
shared directory. Most unit tests mirror a source directory. Integration and end-to-end tests are grouped by behavior.

## Source (`src/`)

### Entry points

- `src/app/` — `standalone.ts` (CLI entry), `initialize.ts`, polyfills
- `src/server/` — `CfnServer.ts` registers handlers. `CfnInfraCore.ts` builds shared state, `CfnExternal.ts` builds
  external services and `CfnLspProviders.ts` assembles the feature providers.

### LSP request handlers

These wrap implementation classes and are registered in `CfnServer.ts`:

- `src/handlers/` — Request and notification implementations grouped by feature, such as `StackHandler.ts`
- `src/protocol/` — LSP connection adapters, capability advertisement and command IDs. Follow an adapter's imports to
  the wire types. For example, `src/protocol/LspAuthHandlers.ts` imports the methods from `src/auth/AuthProtocol.ts`.

### Feature implementations

- `src/autocomplete/` — `CompletionRouter` + per-position completion providers
- `src/hover/` — `HoverRouter` + per-position hover providers
- `src/definition/` — `DefinitionProvider` (go-to-definition)
- `src/codeLens/` — CodeLens providers (validate / deploy / open stack template)
- `src/documentSymbol/` — `DocumentSymbolRouter` (outline view)
- `src/relatedResources/` — Snippet insertion for the custom requests handled in `src/handlers/RelatedResourcesHandler.ts`
- `src/artifacts/` — Built-in documentation for hover and completion, including intrinsic functions, pseudo parameters and resource attributes

### Semantic model

- `src/context/` — Cursor context, intrinsic resolution, file-level entity index
  (`ContextManager`, `FileContext`, `IntrinsicContext`)
- `src/context/syntaxtree/` — `SyntaxTreeManager`, `SyntaxTree`, tree-sitter grammars
- `src/context/semantic/` — `EntityBuilder`, `LogicalIdReferenceFinder`

### Schema, validation, and services

- `src/schema/` — CloudFormation type schemas, regional/SAM/private/local schema sources, transformers
- `src/services/cfnLint/` — `cfn-lint` integration
- `src/services/guard/` — `cfn-guard` integration
- `src/services/cfnValidate/` — Worker-based comparison of cloudformation-validate results against cfn-lint for telemetry
- `src/services/extractToParameter/` — "Extract to parameter" refactor
- `src/services/DiagnosticCoordinator.ts` — Merges diagnostics from all sources, debounces publish
- `src/services/CodeActionService.ts` — Diagnostic quick fixes and extract-to-parameter refactors

### Persistence

- `src/datastore/` — Pluggable `DataStore` interface with three implementations:
    - `src/datastore/lmdb/` — Default persisted store on macOS / Linux
    - `src/datastore/file/` — Encrypted-file-per-key store; default on Windows, when the `FileDb`
      feature flag is enabled, or when the `lmdb` native module cannot be loaded on the host
    - `src/datastore/MemoryStore.ts` — In-memory, used for non-persisted stores
- `src/utils/Storage.ts` — Resolves platform-specific storage root

### Online features (require AWS credentials)

- `src/auth/` — Credential receipt and storage
- `src/stacks/` — Stack list/describe/deploy, change sets, events
- `src/resourceState/` — Cloud Control API resource state, IaC import
- `src/artifactexporter/` — Finds and exports files referenced by a template. `src/s3/` owns upload request types
  and parsing. `src/services/S3Service.ts` makes the S3 calls.
- `src/hooks/` — CloudFormation Hook management, result lookup and Guard preview, exposed through `src/handlers/HooksHandler.ts`

### Cross-cutting

- `src/document/` — `DocumentManager`, YAML/JSON parsers
- `src/settings/` — Settings parsing and subscription
- `src/featureFlag/` — Local + dynamic feature flags (e.g. `FileDb`)
- `src/cfnEnvironments/` — Parses deployment environment files, including the template path, parameters and tags
- `src/telemetry/` — `ScopedTelemetry`, `@Telemetry` / `@Track` decorators, OpenTelemetry export
- `src/usageTracker/` — Anonymous usage metrics
- `src/utils/` — Shared utilities (paths, retries, fault suppression, AWS error mapping, etc.)

## Tests (`tst/`)

- `tst/unit/` — Unit tests (Vitest)
- `tst/integration/` — Integration tests (autocomplete, context, hover, goto, diagnostics)
- `tst/e2e/` — Editor request and notification tests using `tst/utils/TestExtension.ts`, which exchanges JSON-RPC
  messages with a server in the same process. `tst/e2e/LspStartup.test.ts` launches the built standalone bundle.
- `tst/resources/` — Test fixtures (templates, schemas, private schemas, guard rules)
- `tst/utils/` — Shared test utilities (`MockServerComponents`, `TemplateBuilder`, `MockContext`, etc.)

## Tooling (`tools/`)

- `tools/debug_tree.ts` — Diagnostic tool for parse/context issues (`npm run debug-tree`)
- `tools/benchmark.ts` — Latency benchmark (`npm run benchmark`)
- `tools/lspClient/` — Minimal LSP client used by tooling
- `tools/generate-release-manifest.ts`, `tools/generate-attribution.ts` — Release helpers
- `cfn-init/` — Separate Go module for creating projects and configuring deployment environments. Commands live
  under `cfn-init/cmd/`, implementation under `cfn-init/internal/`, and Go tests alongside the packages.

## Conventions

- **Reuse utils before writing new code.** Search `src/utils/` for shared source-side helpers and `tst/utils/` for
  shared test helpers (e.g., `MockServerComponents`, `TemplateBuilder`, `MockContext`, `Expect`, `SchemaUtils`)
  before introducing a new helper of your own.
- Put new request handlers beside related handlers in `src/handlers/` and delegate to the owning feature.
  For a protocol regression, look for an existing client-facing test under `tst/e2e/`.
