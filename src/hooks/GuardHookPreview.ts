import { SyntaxNode } from 'tree-sitter';
import { DiagnosticSeverity, Position, Range } from 'vscode-languageserver';
import { JsonSyntaxTree } from '../context/syntaxtree/JsonSyntaxTree';
import { SyntaxTree } from '../context/syntaxtree/SyntaxTree';
import { NodeType } from '../context/syntaxtree/utils/NodeType';
import { FieldNames } from '../context/syntaxtree/utils/TreeSitterTypes';
import { YamlSyntaxTree } from '../context/syntaxtree/YamlSyntaxTree';
import { DocumentType } from '../document/Document';
import { detectDocumentType } from '../document/DocumentUtils';
import { GuardViolation, RuleEvaluation } from '../services/guard/GuardEngine';
import { LoggerFactory } from '../telemetry/LoggerFactory';
import { extractErrorMessage } from '../utils/errors/ErrorUtils';
import { buildStackHookContext, buildStackHookInput } from './GuardHookInput';
import {
    DetailedHook,
    GuardHookPreviewEntry,
    GuardHookPreviewViolation,
    PreviewGuardHooksResult,
} from './HooksRequestType';

const log = LoggerFactory.getLogger('GuardHookPreview');

const PreviewConcurrency = 10;

const StackTargetOperation = 'STACK';

export type PreviewableGuardHook = DetailedHook & { ruleUri: string };

export interface GuardHookPreviewDeps {
    listHooksDetailed: () => Promise<DetailedHook[]>;
    fetchRuleContent: (ruleUri: string) => Promise<string>;
    accountId?: string;
    evaluateRule: (params: {
        ruleContent: string;
        data: string;
        severity: DiagnosticSeverity;
        name: string;
    }) => RuleEvaluation;
}

export function isPreviewableGuardHook(hook: DetailedHook): hook is PreviewableGuardHook {
    if (!hook.configured || hook.invocationStatus !== 'ENABLED' || !hook.ruleUri) {
        return false;
    }
    const targets = hook.targetOperations;
    return targets === undefined || targets.length === 0 || targets.includes(StackTargetOperation);
}

export async function previewGuardHooks(
    deps: GuardHookPreviewDeps,
    templateContent: string,
): Promise<PreviewGuardHooksResult> {
    const detailed = await deps.listHooksDetailed();
    const applicable = detailed.filter(isPreviewableGuardHook);
    const ruleContentByUri = new Map<string, Promise<string>>();
    const locate = violationLocator(templateContent);
    const hooks: GuardHookPreviewEntry[] = [];

    for (let i = 0; i < applicable.length; i += PreviewConcurrency) {
        const batch = applicable.slice(i, i + PreviewConcurrency);
        const resolved = await Promise.all(
            batch.map((hook) => previewSingleHook(deps, templateContent, hook, ruleContentByUri, locate)),
        );
        hooks.push(...resolved);
    }

    return { hooks };
}

async function previewSingleHook(
    deps: GuardHookPreviewDeps,
    templateContent: string,
    hook: PreviewableGuardHook,
    ruleContentByUri: Map<string, Promise<string>>,
    locate: (violation: GuardViolation) => Range | undefined,
): Promise<GuardHookPreviewEntry> {
    const ruleUri = hook.ruleUri;
    const severity = hook.failureMode === 'WARN' ? DiagnosticSeverity.Warning : DiagnosticSeverity.Error;
    const base = { typeName: hook.typeName, ruleUri, failureMode: hook.failureMode };

    try {
        let pendingContent = ruleContentByUri.get(ruleUri);
        if (!pendingContent) {
            pendingContent = deps.fetchRuleContent(ruleUri);
            ruleContentByUri.set(ruleUri, pendingContent);
        }
        const ruleContent = await pendingContent;

        const hookContext = buildStackHookContext({
            hookTypeName: hook.typeName,
            hookTypeVersion: hook.defaultVersionId,
            accountId: deps.accountId,
        });

        const data = buildStackHookInput(templateContent, hookContext);
        const toSource = sourcePositionMapper(templateContent, data);
        const evaluation = deps.evaluateRule({
            ruleContent,
            data,
            severity,
            name: hook.typeName,
        });

        if (!evaluation.valid) {
            return {
                ...base,
                valid: false,
                violations: [],
                error: `The hook's Guard rule could not be evaluated: ${evaluation.parseErrors.join(' ')}`,
            };
        }

        return {
            ...base,
            valid: evaluation.violations.length === 0,
            violations: evaluation.violations.map((violation) =>
                toPreviewViolation(violation, locate(violation) ?? toSource(violation.location)),
            ),
        };
    } catch (error) {
        log.warn(error, `Failed to preview Guard hook ${hook.typeName} using rule ${ruleUri}`);
        return {
            ...base,
            valid: false,
            violations: [],
            error: extractErrorMessage(error),
        };
    }
}

function toPreviewViolation(violation: GuardViolation, keyRange: Range | Position): GuardHookPreviewViolation {
    const base = { ruleName: violation.ruleName, message: violation.message };
    if (!('start' in keyRange)) {
        return { ...base, line: keyRange.line, column: keyRange.character };
    }
    return {
        ...base,
        line: keyRange.start.line,
        column: keyRange.start.character,
        endLine: keyRange.end.line,
        endColumn: keyRange.end.character,
    };
}

function violationLocator(templateContent: string): (violation: GuardViolation) => Range | undefined {
    let parsed: { tree?: SyntaxTree } | undefined;
    return (violation) => {
        const path = violation.location.path;
        if (!path) {
            return;
        }
        parsed ??= { tree: parseTemplate(templateContent) };
        return parsed.tree ? keyRangeForPath(parsed.tree, path) : undefined;
    };
}

function parseTemplate(templateContent: string): SyntaxTree | undefined {
    try {
        return detectDocumentType('', templateContent.trimStart()).type === DocumentType.JSON
            ? new JsonSyntaxTree(templateContent)
            : new YamlSyntaxTree(templateContent);
    } catch (error) {
        log.warn(error, 'Failed to parse template for Guard hook violation locations');
        return undefined;
    }
}

function keyRangeForPath(tree: SyntaxTree, path: string): Range | undefined {
    const segments = path.replace(/^\//, '').split('/');
    const { node, fullyResolved } = tree.getNodeByPath(segments);
    if (!node || !fullyResolved) {
        return undefined;
    }
    const anchor = enclosingPair(node, tree.type)?.childForFieldName(FieldNames.KEY) ?? node;
    return {
        start: { line: anchor.startPosition.row, character: anchor.startPosition.column },
        end: { line: anchor.endPosition.row, character: anchor.endPosition.column },
    };
}

function identity(location: GuardViolation['location']): Position {
    return { line: location.line, character: location.column };
}

function sourcePositionMapper(
    templateContent: string,
    data: string,
): (location: GuardViolation['location']) => Position {
    const insertedLength = data.length - templateContent.length;
    if (insertedLength <= 0) {
        return identity;
    }
    let offset = 0;
    while (offset < templateContent.length && templateContent[offset] === data[offset]) {
        offset++;
    }
    if (data.slice(offset + insertedLength) !== templateContent.slice(offset)) {
        return identity;
    }
    const before = templateContent.slice(0, offset);
    const line = before.split('\n').length - 1;
    const column = offset - (before.lastIndexOf('\n') + 1);
    return (location) => {
        if (location.line !== line || location.column < column) {
            return identity(location);
        }
        return { line, character: Math.max(column, location.column - insertedLength) };
    };
}

function enclosingPair(node: SyntaxNode, type: DocumentType): SyntaxNode | undefined {
    if (NodeType.isPairNode(node, type)) {
        return node;
    }
    return node.parent && NodeType.isPairNode(node.parent, type) ? node.parent : undefined;
}
