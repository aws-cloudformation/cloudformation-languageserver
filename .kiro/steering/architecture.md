---
inclusion: auto
name: architecture
description: Use when tracing an LSP request or document change through handlers, syntax trees, schemas, diagnostic services, persistence, or telemetry.
---

# Server architecture

## Startup, registration and shutdown

Editors exchange JSON-RPC requests and notifications with the language server. During `initialize`, the standalone
entry point sets up storage, logging and telemetry, dynamically loads the server, and awaits the data store before
returning LSP capabilities. For a capability or command change, check what the server advertises as well as which
handler it registers. [Entry point](../../src/app/standalone.ts) · [Capabilities](../../src/protocol/LspCapabilities.ts) · [Commands](../../src/protocol/LspCommands.ts)

The server builds its handler dependencies in three places. Follow the owner of the affected dependency when changing its construction.

| Owner | Examples |
| --- | --- |
| [CfnInfraCore](../../src/server/CfnInfraCore.ts) | Settings, document and syntax tree managers, credentials, persistence, diagnostic coordinator |
| [CfnExternal](../../src/server/CfnExternal.ts) | AWS services, schema retrieval, cfn-lint, Guard and the cloudformation-validate comparison service |
| [CfnLspProviders](../../src/server/CfnLspProviders.ts) | Completion, hover, definition, code actions, stack and resource workflows, hook management |

`CfnServer` combines these dependencies into `ServerComponents` and registers handlers. On the client's
`initialized` notification it wires settings subscribers, then starts configuration sync and schema initialization.
Shutdown closes providers, external services, then the core. The core closes the data store last.
[Handler registration and lifecycle](../../src/server/CfnServer.ts) · [Initialized handler](../../src/handlers/Initialize.ts)

## From an edit to a suggestion

1. On `didOpen`, the document handler creates a tree for a CloudFormation template or an empty document.
   Tree-sitter's YAML and JSON grammars can return partial trees while the user types.
2. On `didChange`, the LSP text document already contains the final text. The tree still contains the previous text.
   `LspDocuments` exposes the raw change ranges so the handler can apply each edit against the preceding tree state.
   Full replacements rebuild the tree. A document reclassified as `Other` loses its tree.
   [Document notifications](../../src/protocol/LspDocuments.ts) · [Tree update path](../../src/handlers/DocumentHandler.ts)
3. On `completion`, `CompletionRouter` asks `ContextManager.getContext` for the node, entity and property path at
   the cursor. Hover and definition call `getContextAndRelatedEntities` so they can also follow logical IDs.
   `FileContextManager` builds a separate file-wide view of template sections from document text.
   [Context lookup](../../src/context/ContextManager.ts) · [File-wide context](../../src/context/FileContextManager.ts)
4. Open, change and save events also trigger cfn-lint and Guard according to settings. The diagnostic coordinator
   merges publications by URI and source. Closing the document cancels delayed lint and Guard work, removes the tree
   and clears its diagnostics. For a missing or stale finding, follow the [diagnostic verification guide](diagnostic-verification.md).

## Schemas and persistence

`SchemaRetriever` schedules missing or stale regional public schemas and SAM schemas. Profile changes trigger
regional and private lookup, and `diagnostics.cfnLint.registrySchemas` selects local schema directories.
`SchemaStore` supplies the combined view used by editor features. When type names collide, the combined map applies
private, regional, SAM and local entries in that order, so a local entry wins. [Retriever](../../src/schema/SchemaRetriever.ts) · [Schema store](../../src/schema/SchemaStore.ts) · [Merge order](../../src/schema/CombinedSchemas.ts)

Public, SAM and local schemas persist across sessions. Private schemas live in memory. For persisted data,
`MultiDataStoreFactoryProvider` selects the file store on Windows, when the `FileDb` flag is enabled, or when
the native LMDB module cannot load. Other hosts use LMDB. Both backends use versioned directories under the storage
root. When changing the disk layout, inspect how different server versions can share that root.
[Backend selection](../../src/datastore/DataStore.ts) · [Version directories](../../src/datastore/VersionDirectory.ts)

## AWS operations and telemetry

The client supplies and clears in-memory credentials with `aws/credentials/iam/update` and
`aws/credentials/iam/delete`. Check the individual registration when working on a stack, resource or hook method.
For example, creating a stack validation uses `withOnlineGuard`, while reading template parameters uses the local
handler directly. The wrapper checks credential availability and maps AWS failures to LSP errors.
[Auth protocol](../../src/auth/AuthProtocol.ts) · [Online wrapper](../../src/utils/OnlineFeatureWrapper.ts) · [Registrations](../../src/server/CfnServer.ts)

`withTelemetryContext` gives registered operations a handler name and request ID. For class methods use
`@Track`, `@Measure` or `@Count` according to the metric needed. For an explicit `ScopedTelemetry` field, apply
`@Telemetry()` to the field. Metrics export over OTLP/HTTP when enabled. The client can set
`initializationOptions.aws.telemetryEnabled`. The default is enabled in alpha and disabled in beta and production.
[Decorators](../../src/telemetry/TelemetryDecorator.ts) · [Export and client settings](../../src/telemetry/README.md)
