import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import type { Organization, Platform } from '@stamhoofd/structures';
import { hasJudicialRecordFeature } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { AsyncComponent } from '../containers/AsyncComponent';
import { TabBarItem } from '../containers/TabBarItem';
import { buildTranslatedUrl } from '../containers/TranslatedUrl';

/**
 * The same tab in an organization's dashboard and in the administration portal. Without an organization the
 * queue and the missing members span the whole platform, which is where a platform reviewer works.
 */
export function createJudicialRecordsTab({ badge }: { badge: Ref<string> }): TabBarItem {
    return new TabBarItem({
        id: 'judicial-records',
        icon: 'privacy',
        name: $t('%aAd'),
        badge,
        url: buildTranslatedUrl({ nl: 'uittreksels-strafregister', fr: 'extraits-casier-judiciaire', en: 'judicial-records' }),
        component: new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('./JudicialRecordsView.vue'), {}),
        }),
    });
}

export function canOpenJudicialRecords({ auth, platform, organization }: { auth: ContextPermissions; platform: Platform; organization: Organization | null }): boolean {
    return hasJudicialRecordFeature({ platform, organization }) && auth.canReviewJudicialRecords();
}
