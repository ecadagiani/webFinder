import type { PipelineStage } from 'mongoose';

const DOMAIN_PENALTY_DURATION = 60 * 60 * 1000;

/** Where a field is, in the documents of the previous stage */
type FieldPath = `$${string}`;

/**
 * Last stages of a selection: the best page, by the interest of the page plus the score of its domain.
 * The failures of a domain only count for a while: its lowered score prevents the crawl that would
 * reset them, so an outage would push it away for good.
 * @param domain - path of the whole document of the domain
 * @param minScore - null for no minimum
 */
export function getRankingStages(
    {
        _id,
        fetchInterest,
        domain,
    }: Record<'_id' | 'fetchInterest' | 'domain', FieldPath>,
    minScore: number | null,
): PipelineStage[] {
    const penaltyStart = new Date(Date.now() - DOMAIN_PENALTY_DURATION);
    const domainScore = {
        $cond: [
            { $gt: [`${domain}.errorDate`, penaltyStart] },
            `${domain}.errorScore`,
            `${domain}.score`,
        ],
    };
    const score = { $add: [fetchInterest, { $ifNull: [domainScore, 0] }] };
    return [
        { $project: { _id, score } },
        ...(minScore === null
            ? []
            : [{ $match: { score: { $gte: minScore } } }]),
        { $sort: { score: -1 } },
        { $limit: 1 },
    ];
}
