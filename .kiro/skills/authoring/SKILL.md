---
name: authoring
description: Draft or revise requirements, designs, implementation plans, user documentation, and PR descriptions for the AWS CloudFormation Language Server.
---

# Authoring for the language server

Describe the observable outcome for the intended reader. For an editor feature, a small template, cursor position or selection, and expected response usually explain the change better than an internal class diagram. Specify YAML or JSON when the format affects the result.

- **Requirements and designs.** Trace the current behavior from the registration in `src/server/CfnServer.ts` through the handler to the feature implementation. For a protocol change, identify the method, request and response shape, and what an existing editor client will observe. Label proposed behavior clearly.
- **Implementation plans.** Name the affected symbols and the check that will demonstrate the change. Match the test to the boundary described in `tst/README.md`. An existing unit test can demonstrate a provider change, while an end-to-end test can exercise the LSP exchange.
- **User documentation.** Check editor and feature claims against `README.md` and setup instructions against `INSTALLATION.md`. Give users a template or command they can try and the result they should expect.
- **PR descriptions.** Read the actual diff and `CONTRIBUTING.md`. Explain the problem, the resulting behavior, any client compatibility implications, and which checks ran. Distinguish observed results from proposed verification.
