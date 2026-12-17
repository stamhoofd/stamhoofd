import type { DataRetentionPlannedItem } from '@stamhoofd/models';
import { Order, Webshop } from '@stamhoofd/models';
import type {
    DataRetentionContext,
    DataRetentionTermLookup,
    DataRetentionWebshopEntry,
    RecordCategory,
} from '@stamhoofd/structures';
import {
    addDataRetentionMonths,
    buildDataRetentionContext,
    DataRetentionAction,
    DataRetentionHoldReason,
    DataRetentionKey,
    DataRetentionObjectType,
    DataRetentionOrderField,
    DataRetentionPlannedFields,
    getDataRetentionOrderFieldKey,
    getDataRetentionOrderRecordCategoryKey,
    getDataRetentionTerm,
    getDataRetentionTermName,
    getDataRetentionWebshopEntry,
    getOwnDataRetentionTerm,
} from '@stamhoofd/structures';

import type { OrderRetentionFacts } from './DataRetentionFactsLoader.js';
import { DataRetentionFactsLoader } from './DataRetentionFactsLoader.js';
import type { DeletionLogBatch, DeletionLogRef } from '../DeletionLogService.js';
import type { DataRetentionPlannerSources } from './DataRetentionPlannerSources.js';
import {
    DataRetentionOrderAnonymizer,
    getOrderAnswerIds,
    hasOrderFieldData,
} from './DataRetentionOrderAnonymizer.js';
import type { DataRetentionDecision, DataRetentionObjectPlanner } from './DataRetentionPlanner.js';
import { isDecisionDue } from './DataRetentionPlanner.js';
import { DataRetentionTerms } from './DataRetentionTerms.js';

export type OrderPlanInput = {
    lookup: DataRetentionTermLookup;
    context: DataRetentionContext;
    /**
     * The webshop of the order, or null when it is gone.
     */
    webshop: DataRetentionWebshopEntry | null;
    /**
     * Whether a question still exists anywhere (DataRetentionExistingRecords).
     */
    isExistingRecord: (recordId: string) => boolean;
    executeAt: Date;
    now: Date;
};

/**
 * Everything the terms say about one order, also what is not due yet. Orders are in the plan of their organization,
 * also within a platform: organizations set the terms of their orders.
 * Does not check whether the data is still there: see DataRetentionOrderPlanner.
 */
export function planOrder(
    facts: OrderRetentionFacts,
    input: OrderPlanInput,
): DataRetentionDecision[] {
    if (facts.anonymizedAt) {
        // Anonymizing already erased everything
        return [];
    }

    const decisions: DataRetentionDecision[] = [];
    const base = {
        objectType: DataRetentionObjectType.Order,
        objectId: facts.id,
        organizationId: facts.organizationId,
        // The order date, or the pickup moment or event when that is later
        startAt:
            facts.eventDate && facts.eventDate > facts.createdAt
                ? facts.eventDate
                : facts.createdAt,
    };

    const decide = (
        decision: Omit<
            DataRetentionDecision,
            'dueAt' | 'heldBy' | 'objectType' | 'objectId' | 'organizationId' | 'startAt'
        > & { startAt?: Date },
        getHolds: () => DataRetentionHoldReason[],
    ) => {
        const startAt = decision.startAt ?? base.startAt;
        const dueAt =
            decision.termMonths === null
                ? null
                : addDataRetentionMonths(startAt, decision.termMonths);
        const due = dueAt !== null && dueAt <= input.executeAt;
        decisions.push({ ...base, ...decision, startAt, dueAt, heldBy: due ? getHolds() : [] });
    };

    decide(
        {
            action: DataRetentionAction.Anonymize,
            key: DataRetentionKey.Orders,
            keyName: null,
            fields: null,
            termMonths: getDataRetentionTerm(DataRetentionKey.Orders, input.lookup, input.context),
        },
        () => (facts.hasOpenBalance ? [DataRetentionHoldReason.OpenBalance] : []),
    );

    // Erasing sooner is never held, just like for members
    for (const orderField of Object.values(DataRetentionOrderField)) {
        const key = getDataRetentionOrderFieldKey(orderField);
        if (getOwnDataRetentionTerm(key, input.lookup) === null) {
            continue;
        }
        decide(
            {
                action: DataRetentionAction.EraseData,
                key,
                keyName: getDataRetentionTermName(key, input.context),
                fields: DataRetentionPlannedFields.create({ orderField }),
                termMonths: getDataRetentionTerm(key, input.lookup, input.context),
            },
            () => [],
        );
    }

    // Answers to questions that were deleted are erased in the next plan, without a term
    const deletedAnswerIds = facts.answerIds.filter((id) => !input.isExistingRecord(id));
    if (deletedAnswerIds.length > 0) {
        decide(
            {
                action: DataRetentionAction.EraseDeletedAnswers,
                key: null,
                keyName: null,
                fields: DataRetentionPlannedFields.create({ recordIds: deletedAnswerIds }),
                termMonths: 0,
                // Due in every plan, also when it is checked again after the plan ran
                startAt: input.executeAt,
            },
            () => [],
        );
    }

    if (input.webshop) {
        const webshopId = input.webshop.id;
        forEachCategory(input.webshop.recordCategories, (category) => {
            const key = getDataRetentionOrderRecordCategoryKey(webshopId, category.id);
            if (getOwnDataRetentionTerm(key, input.lookup) === null) {
                return;
            }
            decide(
                {
                    action: DataRetentionAction.EraseData,
                    key,
                    keyName: getDataRetentionTermName(key, input.context),
                    fields: DataRetentionPlannedFields.create({
                        recordIds: category.getAllRecords().map((record) => record.id),
                    }),
                    termMonths: getDataRetentionTerm(key, input.lookup, input.context),
                },
                () => [],
            );
        });
    }

    return decisions;
}

function forEachCategory(
    categories: RecordCategory[],
    callback: (category: RecordCategory) => void,
) {
    for (const category of categories) {
        callback(category);
        forEachCategory(category.childCategories, callback);
    }
}

/**
 * Anonymizing erases all data, so erasing sooner is left out when the order is anonymized anyway.
 * A held anonymization is kept, so administrators can see what is kept.
 */
export function selectOrderDecisionsToRecord(
    decisions: DataRetentionDecision[],
    executeAt: Date,
): DataRetentionDecision[] {
    const due = decisions.filter((decision) => isDecisionDue(decision, executeAt));
    const anonymize = due.find((decision) => decision.action === DataRetentionAction.Anonymize);
    if (anonymize && anonymize.heldBy.length === 0) {
        return [anonymize];
    }
    const erase = due.filter((decision) => decision.action !== DataRetentionAction.Anonymize);
    return anonymize ? [anonymize, ...erase] : erase;
}

/**
 * Plans orders. Create one per call of the cron or per request: it caches webshops.
 */
export class DataRetentionOrderPlanner implements DataRetentionObjectPlanner {
    readonly name = 'Order';
    readonly objectTypes = [DataRetentionObjectType.Order];

    private readonly webshops = new Map<string, DataRetentionWebshopEntry | null>();

    private constructor(
        private readonly loader: DataRetentionFactsLoader,
        private readonly sources: DataRetentionPlannerSources,
        private readonly terms: DataRetentionTerms,
        /**
         * In userMode organization, only organizations that turned data retention on. Undefined for all orders.
         */
        private readonly organizationIds: string[] | undefined,
    ) {}

    static create(sources: DataRetentionPlannerSources): DataRetentionOrderPlanner {
        return new DataRetentionOrderPlanner(
            DataRetentionFactsLoader.create({ periods: sources.periods }),
            sources,
            sources.terms,
            sources.organizationIds,
        );
    }

    async planBatch(
        cursor: string | null,
        { executeAt, now, limit }: { executeAt: Date; now: Date; limit: number },
    ) {
        const batch = await this.loader.loadOrderBatch(cursor, limit, this.organizationIds);
        if (!batch) {
            return null;
        }
        const byOrder = await this.evaluateOrders(batch.facts, executeAt, now);
        return {
            cursor: batch.lastId,
            decisions: [...byOrder.values()].flatMap((decisions) =>
                selectOrderDecisionsToRecord(decisions, executeAt),
            ),
        };
    }

    async evaluate(
        items: DataRetentionPlannedItem[],
        { executeAt, now }: { executeAt: Date; now: Date },
    ) {
        const facts = await this.loader.loadOrdersByIds([
            ...new Set(items.map((item) => item.objectId)),
        ]);
        return [...(await this.evaluateOrders(facts, executeAt, now)).values()].flat();
    }

    getDeletionLogEntries(item: DataRetentionPlannedItem): DeletionLogRef[] {
        return item.action === DataRetentionAction.Anonymize
            ? [{ type: 'anonymized-order', id: item.objectId }]
            : [];
    }

    async execute(
        item: DataRetentionPlannedItem,
        fields: DataRetentionPlannedFields | null,
        { log }: { log: DeletionLogBatch },
    ) {
        if (item.action === DataRetentionAction.Anonymize) {
            await DataRetentionOrderAnonymizer.anonymize(item.objectId, { log });
            return;
        }
        await DataRetentionOrderAnonymizer.eraseData(item.objectId, {
            orderField: fields?.orderField ?? null,
            recordIds: fields?.recordIds ?? [],
        });
    }

    private async evaluateOrders(
        factsList: OrderRetentionFacts[],
        executeAt: Date,
        now: Date,
    ): Promise<Map<string, DataRetentionDecision[]>> {
        await this.loadWebshops(factsList.map((facts) => facts.webshopId));
        const existingRecords = await this.sources.getExistingRecords();

        const byOrder = new Map<string, DataRetentionDecision[]>();
        for (const facts of factsList) {
            const webshop = this.webshops.get(facts.webshopId) ?? null;
            byOrder.set(
                facts.id,
                planOrder(facts, {
                    lookup: this.terms.getOrganizationLookup(facts.organizationId),
                    context: buildDataRetentionContext({
                        platformCategories: [],
                        organizationCategories: [],
                        groups: [],
                        webshops: webshop ? [webshop] : [],
                    }),
                    webshop,
                    isExistingRecord: (id) => existingRecords.has(id),
                    executeAt,
                    now,
                }),
            );
        }
        await this.removeMissingData(byOrder, executeAt);
        return byOrder;
    }

    private async loadWebshops(webshopIds: string[]) {
        const missing = [...new Set(webshopIds)].filter((id) => !this.webshops.has(id));
        if (missing.length === 0) {
            return;
        }
        const webshops = await Webshop.select('id', 'meta', 'products')
            .where('id', missing)
            .fetch();
        for (const id of missing) {
            const webshop = webshops.find((w) => w.id === id);
            this.webshops.set(id, webshop ? getDataRetentionWebshopEntry(webshop) : null);
        }
    }

    /**
     * Leaves out due erasing of data that is not there (anymore), so the plan only counts orders that have the data.
     */
    private async removeMissingData(
        byOrder: Map<string, DataRetentionDecision[]>,
        executeAt: Date,
    ) {
        const toCheck = [...byOrder.values()]
            .flat()
            .filter(
                (decision) =>
                    decision.action !== DataRetentionAction.Anonymize &&
                    isDecisionDue(decision, executeAt),
            );
        if (toCheck.length === 0) {
            return;
        }

        const orders = new Map(
            (
                await Order.select('id', 'data')
                    .where('id', [...new Set(toCheck.map((decision) => decision.objectId))])
                    .fetch()
            ).map((order) => [order.id, order.data]),
        );

        const missing = new Set<DataRetentionDecision>();
        for (const decision of toCheck) {
            const fields = decision.fields!;
            const data = orders.get(decision.objectId);
            if (fields.orderField && (!data || !hasOrderFieldData(data, fields.orderField))) {
                fields.orderField = null;
            }
            const answerIds = data ? getOrderAnswerIds(data) : new Set<string>();
            fields.recordIds = fields.recordIds.filter((id) => answerIds.has(id));
            if (fields.orderField === null && fields.recordIds.length === 0) {
                missing.add(decision);
            }
        }

        for (const [orderId, decisions] of byOrder) {
            byOrder.set(
                orderId,
                decisions.filter((decision) => !missing.has(decision)),
            );
        }
    }
}
