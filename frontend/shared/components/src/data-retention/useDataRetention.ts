import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { DataRetentionContext } from '@stamhoofd/structures';
import { buildDataRetentionContext, DATA_RETENTION_INTERVAL_MONTHS, formatDataRetentionMonths, getDataRetentionPeriod, getDataRetentionWebshopEntry } from '@stamhoofd/structures';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Formatter } from '@stamhoofd/utility';
import type { ComputedRef } from 'vue';
import { computed } from 'vue';

import { ErrorBox } from '#errors/ErrorBox.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';

/**
 * The level whose terms are shown: the organization in scope, or else the platform (administration portal).
 */
export function useDataRetentionLevel(): ComputedRef<'platform' | 'organization'> {
    const organization = useOrganization();
    return computed(() => (organization.value ? 'organization' : 'platform'));
}

/**
 * Record categories of the platform and the organization, types of events and webshops. Record categories of groups are
 * set in the settings of the group. Webshop previews have no products, so categories of products are not in the screen.
 */
export function useDataRetentionContext(): ComputedRef<DataRetentionContext> {
    const platform = usePlatform();
    const organization = useOrganization();
    return computed(() =>
        buildDataRetentionContext({
            platformCategories: platform.value.config.recordsConfiguration.recordCategories,
            organizationCategories: organization.value?.meta.recordsConfiguration.recordCategories ?? [],
            groups: [],
            eventTypes: platform.value.config.eventTypes,
            webshops: (organization.value?.webshops ?? []).map(webshop => getDataRetentionWebshopEntry(webshop)),
        }),
    );
}

/**
 * Error fields match by prefix, so the error of 'members' would also show at 'members.field.phone'.
 * A terminator makes every term match only itself.
 */
export function getDataRetentionErrorField(key: string) {
    return key + '#';
}

export function getDataRetentionErrorBox(error: unknown): ErrorBox {
    const errors = isSimpleErrors(error) ? error.errors : isSimpleError(error) ? [error] : [];
    for (const e of errors) {
        if (e.field && !e.field.endsWith('#')) {
            e.field = getDataRetentionErrorField(e.field);
        }
    }
    return new ErrorBox(error);
}

/**
 * A shorter term is not added to the current plan, but to the next one, which is executed one period after it is recorded.
 */
export function showDataRetentionSavedToast(hasShorterTerms: boolean) {
    if (!hasShorterTerms) {
        Toast.success($t('De bewaartermijnen zijn opgeslagen.')).show();
        return;
    }
    const nextPlanRecordedAt = getDataRetentionPeriod(new Date()).end;
    const nextPlanExecutedAt = getDataRetentionPeriod(nextPlanRecordedAt).end;
    const announcement = DATA_RETENTION_INTERVAL_MONTHS === 1
        ? $t('Je krijgt altijd minstens een maand vooraf een e-mail met wat er gewist wordt.')
        : $t('Je krijgt altijd minstens {interval} vooraf een e-mail met wat er gewist wordt.', { interval: formatDataRetentionMonths(DATA_RETENTION_INTERVAL_MONTHS) });
    Toast.success($t('De bewaartermijnen zijn opgeslagen. Wat door de kortere termijn vervalt, wordt ten vroegste vanaf {date} gewist.', { date: Formatter.date(nextPlanExecutedAt, true) }) + ' ' + announcement).setHide(15_000).show();
}
