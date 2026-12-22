import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import type { Organization, Platform } from '@stamhoofd/structures';
import { hasJudicialRecordFeature } from '@stamhoofd/structures';
import { AsyncComponent } from '../containers/AsyncComponent';
import { TabBarItem } from '../containers/TabBarItem';
import { buildTranslatedUrl, extendTranslatedUrl, getUrls } from '../containers/TranslatedUrl';

function getJudicialRecordsUrl() {
    return buildTranslatedUrl({ nl: 'uittreksels-strafregister', fr: 'extraits-casier-judiciaire', en: 'judicial-records' });
}

/** The table with the extracts to review, inside the tab. */
export function getJudicialRecordsTableUrl() {
    return buildTranslatedUrl({ nl: 'nakijken', fr: 'verifier', en: 'review' });
}

/** The same table, from the root of the dashboard or the administration portal. */
export function getJudicialRecordsReviewPath(): string {
    return getUrls(extendTranslatedUrl(getJudicialRecordsUrl(), getJudicialRecordsTableUrl())).url;
}

/**
 * The same tab in an organization's dashboard and in the administration portal. Without an organization the
 * queue and the missing members span the whole platform, which is where a platform reviewer works.
 */
export function createJudicialRecordsTab(): TabBarItem {
    return new TabBarItem({
        id: 'judicial-records',
        icon: 'privacy',
        name: $t('%aAd'),
        url: getJudicialRecordsUrl(),
        component: new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('./JudicialRecordsView.vue'), {}),
        }),
    });
}

export function canOpenJudicialRecords({ auth, platform, organization }: { auth: ContextPermissions; platform: Platform; organization: Organization | null }): boolean {
    return hasJudicialRecordFeature({ platform, organization }) && auth.canReviewJudicialRecords();
}
