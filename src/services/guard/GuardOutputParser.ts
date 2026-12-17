import { z } from 'zod';

const EvaluationReportSchema = z.array(
    z.object({
        not_compliant: z.array(z.unknown()),
        not_applicable: z.array(z.unknown()),
        compliant: z.array(z.unknown()),
    }),
);

export function parseEvaluatedRuleCount(output: string): number {
    return EvaluationReportSchema.parse(JSON.parse(output)).reduce(
        (total, report) => total + report.not_compliant.length + report.not_applicable.length + report.compliant.length,
        0,
    );
}
