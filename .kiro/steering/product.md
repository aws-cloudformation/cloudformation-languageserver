---
inclusion: auto
name: product
description: Use when defining the scope of a CloudFormation editor feature, identifying its users, or describing which editing and AWS operations the server supports.
---

# Product Overview

The AWS CloudFormation Language Server provides completion, validation, navigation and refactoring for JSON and YAML
CloudFormation templates. An editor can request completion or hover while a template is still incomplete.

## Client integrations

| Client | What a user can expect |
| --- | --- |
| AWS CloudFormation extension for VS Code | Template authoring, including completion, diagnostics, quick fixes and navigation, works without AWS credentials. |
| AWS Toolkit for VS Code or JetBrains | Adds authenticated workflows for stacks, resources, service-side validation, change sets, deployment and stack events. |
| Standalone LSP client | Editors such as Neovim and Emacs can launch the npm executable or a platform build over stdio. The initialize result advertises standard capabilities. AWS-specific requests and client commands require matching client support. |

When describing a feature, identify the client and the action it exposes. For example, the “Validate and Deploy” code
lens returns a command for the editor to run. The resulting stack workflow uses AWS credentials.
[Client integrations](../../README.md#installation) · [Standalone setup](../../INSTALLATION.md) · [Server capabilities](../../src/protocol/LspCapabilities.ts)

## Key Features

- **Code Completion** — Resource types, properties, intrinsic functions, parameters, references
- **Validation** — Syntax, schema, cfn-lint, AWS Guard
- **Editing actions** — Quick fixes and extract-to-parameter refactors through standard code actions, related-resource insertion through a custom request
- **Documentation** — Hover docs, go-to-definition, document symbols
- **AWS Integration** — Stack operations, resource discovery and import, template deployment, CloudFormation Hooks
- **Code Lens** — Validate/deploy actions, open stack templates
