# Standalone Installation Guide

This guide covers installing and configuring the CloudFormation Language Server for standalone editors.

> Choose the integration based on the features you need:
>
> - **AWS CloudFormation extension for Visual Studio Code:** Provides local template authoring features such as completion, validation, navigation, and quick fixes. It does not require AWS credentials. Install it from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=AmazonWebServices.aws-iac-vscode) or [Open VSX](https://open-vsx.org/extension/amazonwebservices/aws-iac-vscode).
> - **AWS Toolkit for Visual Studio Code or JetBrains IDEs:** Includes the same local authoring features and adds AWS-connected workflows such as browsing stacks and resources, service-side validation, deployment, change set comparison, and stack event monitoring. These connected workflows require AWS credentials. Install it for [Visual Studio Code](https://marketplace.visualstudio.com/items?itemName=AmazonWebServices.aws-toolkit-vscode) or [JetBrains IDEs](https://plugins.jetbrains.com/plugin/11349-aws-toolkit).

## Prerequisites

The platform ZIPs run on [Node.js](https://nodejs.org/en) 18.15.0 or later in the 18.x series, or on Node.js 20 and newer. On Linux systems that need glibc 2.28 compatibility, choose the legacy Linux ZIP for your architecture.

## Install from npm

Production releases are published to npm as [`@aws/cloudformation-languageserver`](https://www.npmjs.com/package/@aws/cloudformation-languageserver) (Node.js 20 or newer):

```bash
npm install -g @aws/cloudformation-languageserver
cloudformation-languageserver --stdio
```

The package installs a `cloudformation-languageserver` executable. When installed this way, replace
`node /path/to/install-location/cfn-lsp-server-standalone.js` in the client configurations below with
`cloudformation-languageserver`. The npm package does not include the `cfn-init` binary or the legacy glibc 2.28
builds; use the GitHub Releases downloads for those.

## Download

Download the latest release for your platform from [GitHub Releases](https://github.com/aws-cloudformation/cloudformation-languageserver/releases/latest).

### Available Builds

| Platform | Architecture | Build-time Node Version | Asset |
|----------|--------------|--------------|-------|
| macOS | ARM64 (Apple Silicon) | 24 | `cloudformation-languageserver-*-darwin-arm64-node24.zip` |
| macOS | x64 (Intel) | 24 | `cloudformation-languageserver-*-darwin-x64-node24.zip` |
| Linux | ARM64 | 24 | `cloudformation-languageserver-*-linux-arm64-node24.zip` |
| Linux | x64 | 24 | `cloudformation-languageserver-*-linux-x64-node24.zip` |
| Linux (glibc 2.28) | ARM64 | 18 | `cloudformation-languageserver-*-linuxglib2.28-arm64-node18.zip` |
| Linux (glibc 2.28) | x64 | 18 | `cloudformation-languageserver-*-linuxglib2.28-x64-node18.zip` |
| Windows | ARM64 | 24 | `cloudformation-languageserver-*-win32-arm64-node24.zip` |
| Windows | x64 | 24 | `cloudformation-languageserver-*-win32-x64-node24.zip` |

### Example: macOS ARM64

```bash
curl -L -o cfn-lsp.zip \
  https://github.com/aws-cloudformation/cloudformation-languageserver/releases/latest/download/cloudformation-languageserver-darwin-arm64-node24.zip

unzip cfn-lsp.zip -d /path/to/install-location
```

## Server Configuration

### Initialization Options

The language server accepts initialization options via the LSP `initialize` request:

```json
{
  "initializationOptions": {
    "aws": {
      "clientInfo": {
        "extension": {
          "name": "your-editor-name",
          "version": "1.0.0"
        }
      },
      "telemetryEnabled": true,
      "logLevel": "info"
    }
  }
}
```

| Option | Type              | Description |
|--------|-------------------|-------------|
| `aws.clientInfo.extension.name` | string            | Your editor/client name |
| `aws.clientInfo.extension.version` | string            | Your editor/client version |
| `aws.clientInfo.clientId` | string (optional) | Unique identifier for the client instance |
| `aws.commandSuffix` | string (optional) | Appended to the server's command ids (for example `/command/region/update.<suffix>`) so several clients hosting the server in one editor never register the same command. Omit it to keep the unsuffixed ids; either way read command ids from the initialize result or code actions rather than hard-coding them |
| `aws.telemetryEnabled` | boolean           | Enable anonymous usage metrics (default: `false`) |
| `aws.storageDir` | string (optional) | Custom directory for logs, caches, and databases. Defaults to platform-specific location (see below) |
| `aws.settings` | object (optional) | Settings overrides applied before workspace configuration sync. Useful for editors that don't support `workspace/configuration` reliably. See [Settings](#settings) below. |

For the full initialization options schema, see [`src/server/InitParams.ts`](src/server/InitParams.ts).

### Settings

The `aws.settings` object (and the `aws.cloudformation` workspace configuration) controls server behavior. All fields are optional with sensible defaults. For the complete schema and defaults, see [`src/settings/Settings.ts`](src/settings/Settings.ts).

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `profile.region` | string | `us-east-1` | AWS region for resource operations |
| `profile.profile` | string | `default` | AWS credentials profile name |

Example with profile and diagnostics customization:

```json
{
  "aws": {
    "settings": {
      "profile": {
        "region": "eu-west-1",
        "profile": "my-profile"
      },
      "diagnostics": {
        "cfnLint": {
          "ignoreChecks": ["E3012"]
        },
        "cfnGuard": {
          "enabledRulePacks": ["cis-aws-benchmark-level-1", "wa-Reliability-Pillar"]
        }
      }
    }
  }
}
```

#### Storage

If `aws.storageDir` is not specified, the server uses platform-specific defaults:

| Platform | Default Location |
|----------|------------------|
| macOS | `~/Library/Application Support/aws-cloudformation-languageserver` |
| Linux | `$XDG_STATE_HOME/aws-cloudformation-languageserver` (or `~/.local/state/...`) |
| Windows | `%LOCALAPPDATA%\aws-cloudformation-languageserver` |

You can also set the `CFN_LSP_STORAGE_DIR` environment variable to override the default location.

See [Telemetry](src/telemetry/README.md) for details on collected metrics.

### Supported File Types

- `yaml` - YAML CloudFormation templates
- `json` - JSON CloudFormation templates
- `cfn`, `template` - Custom CloudFormation template extensions

---

## Client Setup

### Neovim

```lua
local lspconfig = require("lspconfig")
local configs = require("lspconfig.configs")

if not configs.cfn_lsp then
  configs.cfn_lsp = {
    default_config = {
      cmd = { "node", "/path/to/install-location/cfn-lsp-server-standalone.js", "--stdio" },
      filetypes = { "json", "yaml", "yml", "cfn", "template" },
      root_dir = function(fname)
        return lspconfig.util.root_pattern(".git", "package.json")(fname) or vim.fn.getcwd()
      end,
      init_options = {
        aws = {
          clientInfo = {
            extension = { name = "neovim", version = vim.version().major .. "." .. vim.version().minor },
          },
          telemetryEnabled = true,
        },
      },
    },
  }
end

lspconfig.cfn_lsp.setup({})
```

Verify: Open a YAML/JSON file and run `:LspInfo`

### Kiro CLI

[Kiro CLI](https://kiro.dev/docs/cli/) supports [custom language servers](https://kiro.dev/docs/cli/code-intelligence/#custom-language-servers) via its LSP integration. To configure the CloudFormation Language Server:

1. Run `/code init` in your project root (if not already initialized)

2. Edit the generated `lsp.json` (located at `.kiro/settings/lsp.json`) and add the `cloudformation` entry:

```json
{
  "languages": {
    "cfn-lsp": {
      "name": "cloudformation-languageserver",
      "command": "node",
      "args": ["/path/to/install-location/cfn-lsp-server-standalone.js", "--stdio"],
      "file_extensions": ["json", "yaml", "yml", "cfn", "template"],
      "project_patterns": [],
      "exclude_patterns": [],
      "multi_workspace": false,
      "initialization_options": {
        "aws": {
          "clientInfo": {
            "extension": {
              "name": "kiro-cli", 
              "version": "1.0.0"
            }
          },
          "telemetryEnabled": true,
          "logLevel": "warn"
        }
      },
      "request_timeout_secs": 60
    }
  }
}
```

3. Restart Kiro CLI to load the new configuration, or run `/code init -f` to force re-initialization

Verify: Run `/code status` to confirm the `cfn-lsp` server is initialized.

### Sublime Text (LSP package)

Add to LSP settings:

```json
{
  "clients": {
    "cfn-lsp": {
      "enabled": true,
      "command": [
        "node",
        "/path/to/install-location/cfn-lsp-server-standalone.js",
        "--stdio"
      ],
      "selector": "source.yaml | source.json",
      "initializationOptions": {
        "aws": {
          "clientInfo": {
            "extension": {
              "name": "sublime",
              "version": "4.0"
            }
          },
          "telemetryEnabled": true
        }
      }
    }
  }
}
```

## Download and Verify Release Artifacts

Signed artifacts are attached to each GitHub release. A release contains the
artifacts (`cloudformation-languageserver-*.zip`) for each one, a detached signature
(`<artifact>.sig`), the public key (`signing-key.pem`), and the key's SHA-256
fingerprint (`signing-key.pem.sha256`). Artifacts are signed with an AWS KMS RSA
key (`RSASSA_PKCS1_V1_5_SHA_256`).

Download the artifact you want, its `.sig`, and `signing-key.pem` from the same
release, then verify the signature:

```bash
openssl dgst -sha256 -verify signing-key.pem -signature [artifact].sig [artifact]
# openssl dgst -sha256 -verify signing-key.pem -signature cloudformation-languageserver-1.7.0-darwin-arm64-node22.zip.sig cloudformation-languageserver-1.7.0-darwin-arm64-node22.zip
```

A valid artifact prints `Verified OK`. Any other output means verification
failed - do not use the artifact.

Optionally, confirm the bundled key is the real signing key by matching its
fingerprint against one you trust:

```bash
openssl pkey -pubin -in signing-key.pem -outform DER | openssl dgst -sha256
cat signing-key.pem.sha256
```
