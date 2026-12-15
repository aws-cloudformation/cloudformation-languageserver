import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as guard from '@aws/cloudformation-guard/guard';
import { DiagnosticSeverity } from 'vscode-languageserver';
import { ALL_RULES } from '../../../../src/services/guard/GeneratedGuardRules';
import { GuardEngine, GuardRule, GuardViolation } from '../../../../src/services/guard/GuardEngine';

const unparsedRuleError =
    'cfn-guard evaluated no rules from this file. Check that it defines at least one top-level `rule <name> { ... }` block and that each clause is valid Guard syntax.';

describe('GuardEngine', () => {
    let guardEngine: GuardEngine;

    beforeEach(() => {
        guardEngine = new GuardEngine();
    });

    describe('validation', () => {
        it('should validate template with rules successfully', () => {
            const template = `
AWSTemplateFormatVersion: '2010-09-09'
Resources:
  MyBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: test-bucket
`;

            const rules: GuardRule[] = [
                {
                    name: 'S3_BUCKET_ENCRYPTION',
                    description: 'S3 buckets should have encryption enabled',
                    severity: DiagnosticSeverity.Error,
                    content: `
let s3_buckets = Resources.*[ Type == 'AWS::S3::Bucket' ]
rule S3_BUCKET_ENCRYPTION when %s3_buckets !empty {
    %s3_buckets.Properties.BucketEncryption exists
}
`,
                    tags: ['security', 's3'],
                    pack: 'aws-guard-rules-registry',
                    message:
                        'Violation: S3 bucket must have encryption enabled\nFix: Add BucketEncryption property to the S3 bucket\n',
                },
            ];

            const violations = guardEngine.validateTemplate(template, rules, DiagnosticSeverity.Error);

            expect(Array.isArray(violations)).toBe(true);
            expect(violations.length).toBeGreaterThan(0);
            expect(violations[0].ruleName).toBe('S3_BUCKET_ENCRYPTION');
            expect(violations[0].message).toContain('BucketEncryption');
        });

        it('should return empty array when no rules provided', () => {
            const template = `
AWSTemplateFormatVersion: '2010-09-09'
Resources:
  MyBucket:
    Type: AWS::S3::Bucket
`;

            const violations = guardEngine.validateTemplate(template, [], DiagnosticSeverity.Error);

            expect(violations).toEqual([]);
        });

        it('should handle invalid template gracefully', () => {
            const invalidTemplate = 'invalid yaml content {{{';
            const rules: GuardRule[] = [
                {
                    name: 'TEST_RULE',
                    description: 'Test rule',
                    severity: DiagnosticSeverity.Error,
                    content: 'rule TEST_RULE { true }',
                    tags: ['test'],
                    pack: 'test-pack',
                },
            ];

            // SingleLineSummary format is more forgiving - it returns empty array instead of throwing
            const violations = guardEngine.validateTemplate(invalidTemplate, rules, DiagnosticSeverity.Error);
            expect(Array.isArray(violations)).toBe(true);
        });
    });

    describe('error handling', () => {
        it('should handle validation errors gracefully', () => {
            // Test with malformed rules or content that might cause validation errors
            const result = guardEngine.validateTemplate('invalid content', [], DiagnosticSeverity.Information);
            expect(Array.isArray(result)).toBe(true);
        });
    });

    describe('validation output', () => {
        it('should return validation results', () => {
            const template = `
AWSTemplateFormatVersion: '2010-09-09'
Resources:
  MyBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: test-bucket
`;

            const rules: GuardRule[] = [
                {
                    name: 'S3_BUCKET_ENCRYPTION',
                    description: 'S3 buckets should have encryption enabled',
                    severity: DiagnosticSeverity.Error,
                    content: `
let s3_buckets = Resources.*[ Type == 'AWS::S3::Bucket' ]
rule S3_BUCKET_ENCRYPTION when %s3_buckets !empty {
    %s3_buckets.Properties.BucketEncryption exists
    <<
        Violation: S3 bucket must have encryption enabled
        Fix: Add BucketEncryption property to the S3 bucket
    >>
}
`,
                    tags: ['security', 's3'],
                    pack: 'aws-guard-rules-registry',
                },
            ];

            const result = guardEngine.validateTemplate(template, rules, DiagnosticSeverity.Error);

            expect(Array.isArray(result)).toBe(true);
            expect(result.length).toBeGreaterThan(0);
            expect(result[0].ruleName).toBe('S3_BUCKET_ENCRYPTION');
        });

        it('should handle empty rules array', () => {
            const template = `
AWSTemplateFormatVersion: '2010-09-09'
Resources:
  MyBucket:
    Type: AWS::S3::Bucket
`;

            const result = guardEngine.validateTemplate(template, [], DiagnosticSeverity.Error);

            expect(Array.isArray(result)).toBe(true);
            expect(result).toEqual([]);
        });

        it('should handle invalid template gracefully', () => {
            const invalidTemplate = 'invalid yaml content {{{';
            const rules: GuardRule[] = [
                {
                    name: 'TEST_RULE',
                    description: 'Test rule',
                    severity: DiagnosticSeverity.Error,
                    content: 'rule TEST_RULE { true }',
                    tags: ['test'],
                    pack: 'test-pack',
                },
            ];

            const result = guardEngine.validateTemplate(invalidTemplate, rules, DiagnosticSeverity.Error);

            expect(Array.isArray(result)).toBe(true);
        });

        it('should validate template correctly', () => {
            const template = `
AWSTemplateFormatVersion: '2010-09-09'
Resources:
  MyBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: test-bucket
`;

            const rules: GuardRule[] = [
                {
                    name: 'S3_BUCKET_ENCRYPTION',
                    content: `
let s3_buckets = Resources.*[ Type == 'AWS::S3::Bucket' ]
rule S3_BUCKET_ENCRYPTION when %s3_buckets !empty {
    %s3_buckets.Properties.BucketEncryption exists
}`,
                    description: 'S3 buckets must have encryption enabled',
                    severity: DiagnosticSeverity.Error,
                    tags: ['s3', 'encryption'],
                    pack: 'test',
                    message:
                        'Violation: S3 bucket must have encryption enabled\nFix: Add BucketEncryption property to the S3 bucket\n',
                },
            ];

            // Test the full validation flow
            const violations = guardEngine.validateTemplate(template, rules, DiagnosticSeverity.Error);

            expect(violations).toHaveLength(1);
            expect(violations[0].ruleName).toBe('S3_BUCKET_ENCRYPTION');
            expect(violations[0].message).toContain('BucketEncryption');
        });

        it('should extract messages from Guard rule content', () => {
            // Test that messages are pre-extracted in the generated rules
            // Check that a rule with a message has it extracted
            const ruleWithMessage = ALL_RULES['API_GW_CACHE_ENABLED_AND_ENCRYPTED'];
            expect(ruleWithMessage).toBeDefined();
            expect(ruleWithMessage.message).toBeDefined();
            expect(ruleWithMessage.message).toContain('CacheDataEncrypted');

            // The content should no longer contain << >> blocks
            expect(ruleWithMessage.content).not.toContain('<<');
            expect(ruleWithMessage.content).not.toContain('>>');
        });
    });

    describe('violation location', () => {
        const subnetRule: GuardRule = {
            name: 'SUBNET_AUTO_ASSIGN_PUBLIC_IP_DISABLED',
            description: 'Subnets must not auto-assign public IPs',
            severity: DiagnosticSeverity.Error,
            content: `rule SUBNET_AUTO_ASSIGN_PUBLIC_IP_DISABLED when Resources.*[ Type == 'AWS::EC2::Subnet' ] !empty {
  Resources.*[ Type == 'AWS::EC2::Subnet' ].Properties.MapPublicIpOnLaunch != true
}`,
            tags: ['ec2'],
            pack: 'test',
            message: 'remove the MapPublicIpOnLaunch property or set it to false',
        };

        const inlinePolicyRule: GuardRule = {
            name: 'IAM_NO_INLINE_POLICY_CHECK',
            description: 'IAM roles must not have inline policies',
            severity: DiagnosticSeverity.Error,
            content: `rule IAM_NO_INLINE_POLICY_CHECK when Resources.*[ Type == 'AWS::IAM::Role' ] !empty {
  Resources.*[ Type == 'AWS::IAM::Role' ].Properties.Policies not exists
}`,
            tags: ['iam'],
            pack: 'test',
            message: 'Remove the Policies list property from any IAM Users, Roles, or Groups.',
        };

        const minorVersionUpgradeRule: GuardRule = {
            name: 'RDS_AUTOMATIC_MINOR_VERSION_UPGRADE_ENABLED',
            description: 'RDS instances must enable automatic minor version upgrades',
            severity: DiagnosticSeverity.Error,
            content: `rule RDS_AUTOMATIC_MINOR_VERSION_UPGRADE_ENABLED when Resources.*[ Type == 'AWS::RDS::DBInstance' ] !empty {
  Resources.*[ Type == 'AWS::RDS::DBInstance' ].Properties.AutoMinorVersionUpgrade EXISTS
  Resources.*[ Type == 'AWS::RDS::DBInstance' ].Properties.AutoMinorVersionUpgrade == true
}`,
            tags: ['rds'],
            pack: 'test',
            message: 'Set the AutoMinorVersionUpgrade parameter to true.',
        };

        const yamlTemplate = `AWSTemplateFormatVersion: '2010-09-09'
Metadata:
  com.aws.cloudformation.Context:
    arch: subnet -> role -> database
Resources:
  PublicSubnet:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: vpc-123
      MapPublicIpOnLaunch: true
  LambdaRole:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument: {}
      Policies:
        - PolicyName: DatabaseAccess
          PolicyDocument: {}
  Database:
    Type: AWS::RDS::DBInstance
    Properties:
      Engine: mysql
`;

        const jsonTemplate = `{
  "AWSTemplateFormatVersion": "2010-09-09",
  "Metadata": {
    "com.aws.cloudformation.Context": {}
  },
  "Resources": {
    "PublicSubnet": {
      "Type": "AWS::EC2::Subnet",
      "Properties": {
        "VpcId": "vpc-123",
        "MapPublicIpOnLaunch": true
      }
    },
    "LambdaRole": {
      "Type": "AWS::IAM::Role",
      "Properties": {
        "AssumeRolePolicyDocument": {},
        "Policies": [
          { "PolicyName": "DatabaseAccess", "PolicyDocument": {} }
        ]
      }
    },
    "Database": {
      "Type": "AWS::RDS::DBInstance",
      "Properties": {
        "Engine": "mysql"
      }
    }
  }
}`;

        function violationFor(ruleName: string, template: string) {
            const violations = guardEngine.validateTemplate(
                template,
                [subnetRule, inlinePolicyRule, minorVersionUpgradeRule],
                DiagnosticSeverity.Error,
            );
            const violation = violations.find((candidate) => candidate.ruleName === ruleName);
            expect(violation, `expected a violation for ${ruleName}`).toBeDefined();
            return violation!;
        }

        it('should locate a failed comparison at the offending property in YAML', () => {
            const violation = violationFor(subnetRule.name, yamlTemplate);

            expect(violation.location).toEqual({
                path: '/Resources/PublicSubnet/Properties/MapPublicIpOnLaunch',
                line: 9,
                column: 27,
            });
        });

        it('should locate a failed comparison at the offending property in JSON', () => {
            const violation = violationFor(subnetRule.name, jsonTemplate);

            expect(violation.location).toEqual({
                path: '/Resources/PublicSubnet/Properties/MapPublicIpOnLaunch',
                line: 10,
                column: 31,
            });
        });

        it('should locate a failed "not exists" check at the value of the property that exists', () => {
            expect(violationFor(inlinePolicyRule.name, yamlTemplate).location).toEqual({
                path: '/Resources/LambdaRole/Properties/Policies',
                line: 15,
                column: 8,
            });
            expect(violationFor(inlinePolicyRule.name, jsonTemplate).location).toEqual({
                path: '/Resources/LambdaRole/Properties/Policies',
                line: 17,
                column: 20,
            });
        });

        it('should locate a missing property at the parent that was traversed', () => {
            expect(violationFor(minorVersionUpgradeRule.name, yamlTemplate).location).toEqual({
                path: '/Resources/Database/Properties',
                line: 20,
                column: 6,
            });
            expect(violationFor(minorVersionUpgradeRule.name, jsonTemplate).location).toEqual({
                path: '/Resources/Database/Properties',
                line: 24,
                column: 20,
            });
        });

        it('should never place a violation at the start of the document when cfn-guard reports a path', () => {
            for (const template of [yamlTemplate, jsonTemplate]) {
                const violations = guardEngine.validateTemplate(
                    template,
                    [subnetRule, inlinePolicyRule, minorVersionUpgradeRule],
                    DiagnosticSeverity.Error,
                );

                expect(violations).toHaveLength(3);
                expect(
                    violations.map((violation) => ({
                        rule: violation.ruleName,
                        startsInResources: violation.location.path?.startsWith('/Resources/') ?? false,
                        isBelowFirstLine: violation.location.line > 0,
                    })),
                ).toEqual(
                    [subnetRule, inlinePolicyRule, minorVersionUpgradeRule].map((rule) => ({
                        rule: rule.name,
                        startsInResources: true,
                        isBelowFirstLine: true,
                    })),
                );
            }
        });

        it('should keep violations on different properties separate even when their messages match', () => {
            const duplicateMessageRule: GuardRule = {
                ...inlinePolicyRule,
                message: subnetRule.message,
            };

            const violations = guardEngine.validateTemplate(
                yamlTemplate,
                [subnetRule, duplicateMessageRule],
                DiagnosticSeverity.Error,
            );

            expect(violations.map((violation) => violation.location.path).toSorted()).toEqual([
                '/Resources/LambdaRole/Properties/Policies',
                '/Resources/PublicSubnet/Properties/MapPublicIpOnLaunch',
            ]);
        });

        describe('SARIF results without an embedded path', () => {
            function convert(region: { startLine: number; startColumn: number } | undefined) {
                const sarif = {
                    runs: [
                        {
                            results: [
                                {
                                    ruleId: 'CUSTOM_RULE',
                                    message: { text: 'Check was not compliant.' },
                                    locations: region ? [{ physicalLocation: { region } }] : [],
                                },
                            ],
                        },
                    ],
                };
                return (guardEngine as any).convertSarifToViolations(
                    JSON.stringify(sarif),
                    [],
                    DiagnosticSeverity.Error,
                ) as GuardViolation[];
            }

            it('should treat the 1:1 placeholder region as an unknown location', () => {
                expect(convert({ startLine: 1, startColumn: 1 })[0].location).toEqual({ line: 0, column: 0 });
            });

            it('should treat a missing region as an unknown location', () => {
                expect(convert(undefined)[0].location).toEqual({ line: 0, column: 0 });
            });

            it('should use a populated region as 0-based coordinates', () => {
                expect(convert({ startLine: 17, startColumn: 6 })[0].location).toEqual({ line: 17, column: 6 });
            });
        });
    });

    describe('validateRule syntactic pre-check', () => {
        it('rejects a rule with an unclosed brace', () => {
            const result = guardEngine.validateRule('rule R when Resources !empty {\n  Resources.Foo exists');
            expect(result.valid).toBe(false);
            expect(result.parseErrors[0]).toBe("Unclosed '{'. A block is missing its closing bracket.");
        });

        it('rejects an empty rule', () => {
            const result = guardEngine.validateRule('   \n  ');
            expect(result.valid).toBe(false);
            expect(result.parseErrors[0]).toMatch(/empty/i);
        });

        it('rejects a comments-only rule (e.g. the untouched starter)', () => {
            const result = guardEngine.validateRule('# just a comment\n# another line');
            expect(result.valid).toBe(false);
            expect(result.parseErrors[0]).toMatch(/empty/i);
        });

        it('rejects mismatched brackets', () => {
            const result = guardEngine.validateRule('rule R { Resources.Foo exists )');
            expect(result.valid).toBe(false);
            expect(result.parseErrors[0]).toMatch(/Mismatched/i);
        });

        it('accepts a well-formed rule', () => {
            const result = guardEngine.validateRule('rule R when Resources !empty {\n  Resources.Foo exists\n}');
            expect(result.valid).toBe(true);
            expect(result.parseErrors).toHaveLength(0);
        });

        it('accepts a rule whose custom message contains brackets', () => {
            const result = guardEngine.validateRule(
                'rule R when Resources !empty {\n  Resources.Foo exists\n  << use s3:PutObject) here >>\n}',
            );
            expect(result.valid).toBe(true);
            expect(result.parseErrors).toHaveLength(0);
        });

        it.each([
            ['inclusive', 'r[0, 65535]'],
            ['half-open upper', 'r[0, 65535)'],
            ['half-open lower', 'r(0, 65535]'],
            ['exclusive', 'r(0, 65535)'],
        ])('accepts a %s range literal', (_name, range) => {
            const result = guardEngine.validateRule(
                `rule R when Resources !empty {\n  Resources.Foo.Properties.Port IN ${range}\n}`,
            );
            expect(result.parseErrors).toHaveLength(0);
        });

        it('still reports a genuine mismatch on a line containing a range literal', () => {
            const result = guardEngine.validateRule(
                'rule R when Resources !empty {\n  Resources.Foo.Properties.Port IN r[0, 65535)]\n}',
            );
            expect(result.parseErrors[0]).toContain("Mismatched ']'");
        });

        it('does not treat an indexed query ending in r as a range literal', () => {
            const result = guardEngine.validateRule(
                "rule R when Resources !empty {\n  let filter = Resources.*[ Type == 'AWS::S3::Bucket' ]\n  %filter !empty\n}",
            );
            expect(result.parseErrors).toHaveLength(0);
        });

        it('accepts a rule whose custom message contains an apostrophe', () => {
            const result = guardEngine.validateRule(
                "rule R when Resources !empty {\n  Resources.Foo exists\n  << bucket can't be public >>\n}",
            );
            expect(result.valid).toBe(true);
            expect(result.parseErrors).toHaveLength(0);
        });

        it('does not let an unterminated quote swallow following lines', () => {
            const result = guardEngine.validateRule("rule R when Resources !empty {\n  Resources.Name == 'a\n}");
            expect(result).toEqual({ valid: false, parseErrors: [unparsedRuleError], violations: [] });
        });

        it('ignores brackets inside strings', () => {
            const result = guardEngine.validateRule("rule R when Resources !empty {\n  Resources.Name == 'a}b{c'\n}");
            expect(result.valid).toBe(true);
        });

        it('does not treat # inside a string as a comment', () => {
            const result = guardEngine.validateRule(
                'rule R when Resources !empty {\n  Resources.Tag == "color#red"\n}',
            );
            expect(result.valid).toBe(true);
        });

        it('handles escaped quotes inside a string', () => {
            const result = guardEngine.validateRule('rule R when Resources !empty {\n  Resources.Name == "a\\"b"\n}');
            expect(result.valid).toBe(true);
        });

        it('ignores brackets inside a regex literal', () => {
            const result = guardEngine.validateRule(
                'rule R when Resources !empty {\n  Resources.Arn == /arn:aws[a-z0-9]*/\n}',
            );
            expect(result.valid).toBe(true);
        });

        it('ignores a slash inside a regex character class', () => {
            const result = guardEngine.validateRule(
                'rule R when Resources !empty {\n  Resources.X != /[A-Za-z0-9\\\\/+=]{4}/\n}',
            );
            expect(result.valid).toBe(true);
            expect(result.parseErrors).toHaveLength(0);
        });

        it('resets an unterminated regex literal at a newline', () => {
            const result = guardEngine.validateRule('rule R when Resources !empty {\n  Resources.Arn == /arn:aws\n}');
            expect(result).toEqual({ valid: false, parseErrors: [unparsedRuleError], violations: [] });
        });

        it('reports the unclosed brace when a regex runs to the end of input', () => {
            const result = guardEngine.validateRule('rule R when Resources !empty {\n  Resources.Arn == /arn:aws');
            expect(result.valid).toBe(false);
            expect(result.parseErrors[0]).toMatch(/Unclosed/i);
        });

        it('jumps to end of input for an unterminated << >> block but still reports an earlier unclosed brace', () => {
            const result = guardEngine.validateRule(
                'rule R when Resources !empty {\n  Resources.Foo exists\n  << unterminated message',
            );
            expect(result.valid).toBe(false);
            expect(result.parseErrors[0]).toMatch(/Unclosed/i);
        });

        it('does not let a trailing backslash in a string swallow the terminating newline', () => {
            const result = guardEngine.validateRule("rule R when Resources !empty {\n  Resources.Name == 'a\\\n}");
            expect(result).toEqual({ valid: false, parseErrors: [unparsedRuleError], violations: [] });
        });
    });

    describe('validateRule evaluation', () => {
        const encryptionRule = [
            "let buckets = Resources.*[ Type == 'AWS::S3::Bucket' ]",
            'rule S3_ENCRYPTED when %buckets !empty {',
            '  %buckets.Properties.BucketEncryption exists',
            '}',
        ].join('\n');

        it('returns violations when the rule fails against supplied sample data', () => {
            const sample = [
                'Resources:',
                '  B:',
                '    Type: AWS::S3::Bucket',
                '    Properties:',
                '      BucketName: b',
            ].join('\n');

            const result = guardEngine.validateRule(encryptionRule, sample);

            expect(result.valid).toBe(true);
            expect(result.parseErrors).toHaveLength(0);
            expect(result.violations.length).toBeGreaterThan(0);
        });

        it('returns no violations when the rule passes against supplied sample data', () => {
            const sample = [
                'Resources:',
                '  B:',
                '    Type: AWS::S3::Bucket',
                '    Properties:',
                '      BucketEncryption:',
                '        ServerSideEncryptionConfiguration: []',
            ].join('\n');

            const result = guardEngine.validateRule(encryptionRule, sample);

            expect(result.valid).toBe(true);
            expect(result.violations).toHaveLength(0);
        });

        it('falls back to an empty resource set when no sample data is given', () => {
            const result = guardEngine.validateRule(encryptionRule);

            expect(result.valid).toBe(true);
            expect(result.violations).toHaveLength(0);
        });

        it('treats blank sample data as absent', () => {
            const result = guardEngine.validateRule(encryptionRule, ' '.repeat(3));

            expect(result.valid).toBe(true);
            expect(result.violations).toHaveLength(0);
        });

        it('reports an unresolved variable as an invalid rule', () => {
            const result = guardEngine.validateRule('rule r when %nope !empty {\n    %nope.Properties.X exists\n}');

            expect(result.valid).toBe(false);
            expect(result.parseErrors).toEqual(["Could not resolve variable 'nope'."]);
        });

        it('keeps the validator failure prefix for other engine errors', () => {
            vi.spyOn(guardEngine, 'validateTemplate').mockImplementationOnce(() => {
                throw new Error('Guard validation failed: engine crashed', { cause: new Error('engine crashed') });
            });

            const result = guardEngine.validateRule(encryptionRule);

            expect(result.valid).toBe(false);
            expect(result.parseErrors).toEqual(['Guard validation failed: engine crashed']);
        });

        it.each([
            [
                'a trailing operator token',
                "let b = Resources.*[ Type == 'AWS::S3::Bucket' ]\nrule r when %b !empty {\n    %b.Properties.BucketEncryption exists --\n}",
            ],
            [
                'an unknown comparison operator',
                "let b = Resources.*[ Type == 'AWS::S3::Bucket' ]\nrule r when %b !empty { %b.Properties.X === 'a' }",
            ],
            ['text that is not Guard', 'hello world this is not guard'],
            [
                'a malformed rule after a valid one',
                "rule a { Resources.*.Type == 'x' }\nrule b { Resources.*.Type === 'y' }",
            ],
            ['a file with only a let statement', 'let x = Resources.*'],
        ])('reports %s as an invalid rule', (_description, ruleContent) => {
            const result = guardEngine.validateRule(ruleContent);

            expect(result.valid).toBe(false);
            expect(result.parseErrors).toEqual([unparsedRuleError]);
            expect(result.violations).toHaveLength(0);
        });

        it('reports an unparsable rule as invalid when sample data is supplied', () => {
            const sample = ['Resources:', '  B:', '    Type: AWS::S3::Bucket'].join('\n');

            const result = guardEngine.validateRule('hello world this is not guard', sample);

            expect(result.valid).toBe(false);
            expect(result.parseErrors).toEqual([unparsedRuleError]);
        });

        it.each([
            ['a rule whose condition does not apply', "rule a when Resources.Nope exists { Resources.*.Type == 'x' }"],
            ['a clause outside a named rule', "Resources.*.Type == 'AWS::S3::Bucket'"],
        ])('accepts %s', (_description, ruleContent) => {
            const result = guardEngine.validateRule(ruleContent);

            expect(result.valid).toBe(true);
            expect(result.parseErrors).toHaveLength(0);
        });

        it('applies the parse check to evaluateRule', () => {
            const result = guardEngine.evaluateRule({
                ruleContent: 'hello world this is not guard',
                data: '{"Resources":{}}',
                name: 'Private::Guard::Example',
            });

            expect(result).toEqual({ valid: false, parseErrors: [unparsedRuleError], violations: [] });
        });

        it('skips the parse check when the rule produced violations', () => {
            const countSpy = vi.spyOn(
                guardEngine as unknown as { countEvaluatedRules: (ruleContent: string) => number },
                'countEvaluatedRules',
            );
            const sample = ['Resources:', '  B:', '    Type: AWS::S3::Bucket'].join('\n');

            const result = guardEngine.validateRule(encryptionRule, sample);

            expect(result.valid).toBe(true);
            expect(result.violations.length).toBeGreaterThan(0);
            expect(countSpy).not.toHaveBeenCalled();
        });

        it('accepts the rule when the evaluated-rule count cannot be read', () => {
            const execute = vi
                .spyOn(guard.ValidateBuilder.prototype, 'tryBuildAndExecute')
                .mockReturnValueOnce('{"runs":[{"results":[]}]}')
                .mockReturnValueOnce('{"unexpected":true}');

            const result = guardEngine.validateRule("rule a when Resources.Nope exists { Resources.*.Type == 'x' }");
            execute.mockRestore();

            expect(result).toEqual({ valid: true, parseErrors: [], violations: [] });
        });

        it('counts the rules in a rule file once', () => {
            const execute = vi.spyOn(guard.ValidateBuilder.prototype, 'tryBuildAndExecute');
            const ruleContent = "rule a when Resources.Nope exists { Resources.*.Type == 'x' }";

            guardEngine.validateRule(ruleContent);
            guardEngine.validateRule(ruleContent);
            guardEngine.validateRule('hello world this is not guard');
            guardEngine.validateRule('hello world this is not guard');

            const calls = execute.mock.calls.length;
            execute.mockRestore();

            expect(calls).toBe(6);
        });
    });
});
