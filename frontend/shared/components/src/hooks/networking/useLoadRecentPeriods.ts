import { reportException } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Sorter } from '@stamhoofd/utility';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { useFetchOrganizationRegistrationPeriods } from './useFetchOrganizationRegistrationPeriods';
import type { OrganizationRegistrationPeriod } from '@stamhoofd/structures';
import { logger } from '../../logger';

export function useLoadRecentPeriods() {
    const organizationManager = useOrganizationManager();
    const fetch = useFetchOrganizationRegistrationPeriods();

    const getPeriods = async (period?: OrganizationRegistrationPeriod) => {
        try {
            const data = await fetch({ shouldRetry: false, force: false });

            const periods = data.organizationPeriods;
            if (periods === undefined) {
                return [period ?? organizationManager.value.organization.period];
            }

            const periodsCopy = [...periods];

            periodsCopy.sort((a, b) => Sorter.byDateValue(a.period.startDate, b.period.startDate));

            return periodsCopy;
        } catch (e) {
            void reportException({ error: e, boundary: 'browser.organization.load_recent_periods', logger });
            console.error(e);
            Toast.fromError(e).show();
            return [];
        }
    };

    return getPeriods;
}
