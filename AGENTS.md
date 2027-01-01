# AWS CloudFormation Language Server

This TypeScript server provides CloudFormation editing features for JSON and YAML over the Language Server Protocol (LSP). Local template editing works without AWS credentials. The AWS Toolkits also use custom requests for service operations such as stack validation and deployment.

## Choose the workflow

| Task | Project skill |
| --- | --- |
| Implement a feature, fix a bug or change tests | [cfn-lsp-development](.kiro/skills/cfn-lsp-development/SKILL.md) |
| Draft a requested design, implementation plan, user guide or PR description | [authoring](.kiro/skills/authoring/SKILL.md) |
| Review a diff, commit or pull request | [pr-reviewing](.kiro/skills/pr-reviewing/SKILL.md) |

Open the linked skill directly if the client does not list it. For client setup and discovery checks, see the [workspace setup guide](.kiro/steering/agent-setup.md).

## Find the path from the editor to the code

- For an editing bug, capture the template, format, cursor or range, editor action and expected response. Follow the registration in `src/server/CfnServer.ts` through `src/handlers/` to the feature implementation. Completion, hover and definition share context built from the tree-sitter tree. Include partial templates when the bug occurs while typing.
- For diagnostics, identify the producer and the document event that triggered it. Follow the [diagnostic verification guide](.kiro/steering/diagnostic-verification.md) to trace the finding to the editor and choose a test.
- For a protocol change, check what `src/protocol/LspCapabilities.ts` advertises during initialization and what `CfnServer` registers. For an AWS-specific request, follow the adapter in `src/protocol/` to the owning feature's wire types. Preserve method names and payloads used by shipped clients.
- Read [product](.kiro/steering/product.md) for feature scope, [structure](.kiro/steering/structure.md) for file ownership, [architecture](.kiro/steering/architecture.md) for request flow, and [tech](.kiro/steering/tech.md) for tools and verification as needed.

## Verify the affected behavior

Use the Node and npm versions in [package.json](package.json). Tests live under `tst/`. The [test guide](tst/README.md) describes the test layers and external dependencies to mock. Put throwaway templates and command output in `tmp/`.

- Run one test while iterating, for example `npm run test:unit -- --coverage.enabled=false tst/unit/services/DiagnosticCoordinator.test.ts`. Use `npm test` for the full suite with repository coverage thresholds.
- For client-visible behavior, use the in-process JSON-RPC harness in `tst/e2e/`. For a startup or packaging regression, use `tst/e2e/LspStartup.test.ts`, which launches the built server. For the Go project CLI in `cfn-init/`, run `npm run test:go`.
- The [build workflow](.github/workflows/build-and-test.yml) defines the CI checks, including TypeScript build, lint, duplicate detection and the full test suite.
