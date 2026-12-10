import type { Decoder } from '@stamhoofd/common-encoding';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { DataRetentionTerm } from '@stamhoofd/structures';
import { DataRetentionPlanStatus, DataRetentionPlanSummary, DataRetentionSettings } from '@stamhoofd/structures';

/**
 * Without an organization in scope (the administration portal), these requests use the terms of the platform.
 */
export async function loadDataRetentionSettings(context: SessionContext, owner: object) {
    const response = await context.authenticatedServer.request({
        method: 'GET',
        path: '/data-retention',
        decoder: DataRetentionSettings as Decoder<DataRetentionSettings>,
        owner,
    });
    return response.data;
}

/**
 * Needs a fresh authentication when a term changes: run it with useFreshAction.
 */
export async function saveDataRetentionTerms(context: SessionContext, owner: object, terms: DataRetentionTerm[]) {
    const response = await context.authenticatedServer.request({
        method: 'PATCH',
        path: '/data-retention',
        body: terms,
        decoder: DataRetentionSettings as Decoder<DataRetentionSettings>,
        owner,
        shouldRetry: false,
    });
    return response.data;
}

export async function loadDataRetentionPlan(context: SessionContext, owner: object) {
    const response = await context.authenticatedServer.request({
        method: 'GET',
        path: '/data-retention/plan',
        decoder: DataRetentionPlanSummary as Decoder<DataRetentionPlanSummary>,
        owner,
    });
    return response.data;
}

export async function loadDataRetentionPlanStatus(context: SessionContext, owner: object) {
    const response = await context.authenticatedServer.request({
        method: 'GET',
        path: '/data-retention/plan/status',
        decoder: DataRetentionPlanStatus as Decoder<DataRetentionPlanStatus>,
        owner,
    });
    return response.data;
}

/**
 * Only checks what is in the plan again: it never adds anything. Runs in the background: poll the status until it is
 * no longer recalculating.
 */
export async function recalculateDataRetentionPlan(context: SessionContext, owner: object) {
    const response = await context.authenticatedServer.request({
        method: 'POST',
        path: '/data-retention/plan/recalculate',
        decoder: DataRetentionPlanSummary as Decoder<DataRetentionPlanSummary>,
        owner,
        shouldRetry: false,
    });
    return response.data;
}
