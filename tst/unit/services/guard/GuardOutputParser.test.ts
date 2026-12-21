import { describe, expect, it } from 'vitest';
import { parseEvaluatedRuleCount } from '../../../../src/services/guard/GuardOutputParser';

describe('parseEvaluatedRuleCount', () => {
    it('counts compliant, not compliant and not applicable rules across every data file', () => {
        const output = JSON.stringify([
            { not_compliant: [{}], not_applicable: ['a', 'b'], compliant: ['c'] },
            { not_compliant: [], not_applicable: [], compliant: ['d'] },
        ]);

        expect(parseEvaluatedRuleCount(output)).toBe(5);
    });

    it('returns 0 when cfn-guard evaluated no rules', () => {
        expect(
            parseEvaluatedRuleCount(JSON.stringify([{ not_compliant: [], not_applicable: [], compliant: [] }])),
        ).toBe(0);
    });

    it('throws when the report does not have the expected shape', () => {
        expect(() => parseEvaluatedRuleCount(JSON.stringify([{ compliant: [] }]))).toThrow();
    });

    it('throws when the output is not JSON', () => {
        expect(() => parseEvaluatedRuleCount('not json')).toThrow();
    });
});
