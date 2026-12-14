# AWS CloudFormation Language Server

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Main CI](https://github.com/aws-cloudformation/cloudformation-languageserver/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aws-cloudformation/cloudformation-languageserver/actions/workflows/ci.yml)
[![CodeQL](https://github.com/aws-cloudformation/cloudformation-languageserver/actions/workflows/github-code-scanning/codeql/badge.svg?branch=main)](https://github.com/aws-cloudformation/cloudformation-languageserver/actions/workflows/github-code-scanning/codeql)

[![Node.js](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Faws-cloudformation%2Fcloudformation-languageserver%2Frefs%2Fheads%2Fmain%2Fpackage.json&query=%24.engines.node&label=Node.js&color=339933&logo=node.js&logoColor=white)](https://github.com/aws-cloudformation/cloudformation-languageserver/blob/main/package.json)
[![Latest Release](https://img.shields.io/github/v/release/aws-cloudformation/cloudformation-languageserver?include_prereleases&sort=semver)](https://github.com/aws-cloudformation/cloudformation-languageserver/releases)
[![npm version](https://img.shields.io/npm/v/%40aws%2Fcloudformation-languageserver.svg?logo=npm)](https://www.npmjs.com/package/@aws/cloudformation-languageserver)
[![Downloads](https://img.shields.io/github/downloads/aws-cloudformation/cloudformation-languageserver/total.svg)](https://github.com/aws-cloudformation/cloudformation-languageserver/releases)

The AWS CloudFormation Language Server provides auto-completion, validation, navigation, and refactoring for CloudFormation templates.
The server implements the Language Server Protocol (LSP) to enable code editors to offer intelligent editing support for JSON and YAML Infrastructure as Code templates.

## Features

### Code Completion
- **Resource Types** - Auto-completes AWS resource types with fuzzy matching
- **Properties** - Context-aware property suggestions for CloudFormation resources
- **Intrinsic Functions** - Function names and parameter suggestions
- **Parameters & References** - Template parameters, conditions, and mappings
- **Template Sections** - Top-level CloudFormation sections

### Validation
- **Syntax** - Immediate feedback on JSON and YAML syntax errors
- **Schema** - CloudFormation resource schema enforcement with regional support
- **cfn-lint** - Python-based linting with comprehensive rules
- **AWS Guard** - Policy-as-code validation for security and compliance

### Code Actions & Refactoring
- **Quick Fixes** - Fixes for common template errors
- **Extract to Parameter** - Refactors hardcoded values into template parameters
- **Related Resources** - Inserts related AWS resources based on template context
- **Diagnostic Actions** - Actionable suggestions for validation errors

### Documentation & Navigation
- **Hover Documentation** - Contextual help for resources, properties, and functions
- **Go-to-Definition** - Navigate to CloudFormation reference definitions
- **Document Symbols** - Template structure navigation and outline view
- **Parameter Information** - Type and constraint documentation

### AWS Integration
- **Stack Operations** - List and manage CloudFormation stacks
- **Resource Discovery** - Browse available AWS resource types by region
- **Template Validation** - Server-side template validation using CloudFormation
- **Template Deployment** - Deploy templates directly from the editor
- **Resource State Import** - Import existing AWS resources into templates
- **Clone Resource** - Create new resources using existing resource configurations as reference
- **IaC Generator** - Scan AWS accounts and generate CloudFormation templates from existing resources
- **Artifact Export** - Export and upload template artifacts to S3 for deployment

### Code Lens Actions
- **Validate and Deploy** - Validate and deploy templates with a single click
- **Open Stack Template** - Open managed stack templates for resources

### Advanced Capabilities
- **Multi-Format Support** - JSON and YAML CloudFormation template processing
- **Partial Parsing** - Completion in incomplete or malformed templates
- **Regional Schemas** - Automatic schema retrieval and caching for different AWS regions
- **Tree-sitter Parsing** - Fast and accurate syntax parsing

## Installation

For standalone editors like Neovim, Emacs, Helix, or Sublime Text, install the [`@aws/cloudformation-languageserver`](https://www.npmjs.com/package/@aws/cloudformation-languageserver) package with `npm install -g @aws/cloudformation-languageserver` or download a platform build from GitHub Releases; see the [Installation Guide](INSTALLATION.md).

Choose the integration based on the features you need:

- **AWS CloudFormation extension for Visual Studio Code:** Provides local template authoring features such as completion, validation, navigation, and quick fixes. It does not require AWS credentials. Install it from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=AmazonWebServices.aws-iac-vscode) or [Open VSX](https://open-vsx.org/extension/amazonwebservices/aws-iac-vscode).
- **AWS Toolkit for Visual Studio Code or JetBrains IDEs:** Includes the same local authoring features and adds AWS-connected workflows such as browsing stacks and resources, service-side validation, deployment, change set comparison, and stack event monitoring. These connected workflows require AWS credentials. Install it for [Visual Studio Code](https://marketplace.visualstudio.com/items?itemName=AmazonWebServices.aws-toolkit-vscode) or [JetBrains IDEs](https://plugins.jetbrains.com/plugin/11349-aws-toolkit).

## Telemetry

The CloudFormation Language Server collects anonymous usage metrics. See [Telemetry](src/telemetry/README.md) for details on what is collected and how to control telemetry settings.

## License

This project is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) for details.
