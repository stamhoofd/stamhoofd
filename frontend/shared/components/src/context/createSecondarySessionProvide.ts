import { MemberManager } from '@stamhoofd/frontend-application/MemberManager';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { SessionManager } from '@stamhoofd/frontend-application/SessionManager';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { AppType } from '@stamhoofd/structures';

/**
 * Prepares a session for some views that need a different scope than the rest of the app, such as the views of one
 * organization in the administration portal. Pass the result as `provide` of a `ComponentWithProperties`: views that
 * are presented from that component inherit it.
 */
export async function createSecondarySessionProvide(session: SessionContext, app: AppType) {
    await SessionManager.prepareSessionForUsage(session, false, { isSecondary: true });

    return {
        $context: session,
        $memberManager: new MemberManager(session, session.platform),
        $organizationManager: new OrganizationManager(session),
        stamhoofd_app: app,
    };
}
