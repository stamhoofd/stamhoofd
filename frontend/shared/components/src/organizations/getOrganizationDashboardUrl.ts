import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import type { Organization } from '@stamhoofd/structures';
import { appToUri } from '@stamhoofd/structures';

/**
 * The dashboard of any organization. On the domain of an organization, a relative link would open the dashboard of that
 * organization instead.
 */
export function getOrganizationDashboardUrl(organization: Organization) {
    if (STAMHOOFD.singleOrganization) {
        // The url of the dashboard has no organization
        return '/' + appToUri('dashboard');
    }
    if (AppManager.shared.isOnDashboardDomain) {
        return '/' + appToUri('dashboard') + '/' + organization.uri;
    }
    return organization.dashboardUrl;
}
