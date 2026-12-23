import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { RegisterItem } from '@stamhoofd/structures';
import { RecordCategory } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { EditMemberStep } from '../classes/MemberStepManager';
import { MemberStepManager } from '../classes/MemberStepManager';
import { getAllMemberSteps } from '../classes/steps/getAllMemberSteps';

/**
 * Member data steps that still need input before the member can be registered for this item.
 *
 * Admins that register members of their own organization skip these steps. Everyone else (members, and admins that
 * register their members for an activity of another organization) has to fill in the same data as a member would.
 *
 * The item needs to be in the cart or in `pendingRegisterItems`, so the records configuration of its group is taken into account.
 */
function getMissingMemberDataSteps(item: RegisterItem, manager: MemberStepManager): EditMemberStep[] {
    if (item.member.family.checkout.isAdminFromSameOrganization) {
        return [];
    }
    return getAllMemberSteps(item.member, item, { outdatedTime: null }).filter(step => step.isEnabled(manager));
}

/**
 * Names of the required member data that is still missing for this item, for the same members as getMissingMemberDataSteps.
 * Only data that the member steps require from an admin counts: admins can save optional steps (such as UiTPAS, financial support
 * or the tax certificate) without an answer, and those should never block the cart.
 * Missing answers to the questionnaires of the group itself are already reported by the validation of the cart.
 * The item needs to be in the cart or in `pendingRegisterItems`.
 */
export function getRegisterItemMissingData(item: RegisterItem, context: SessionContext): string[] {
    if (item.member.family.checkout.isAdminFromSameOrganization) {
        return [];
    }
    const member = item.member;
    const checkPermissions = context.user ? { user: context.user, level: PermissionLevel.Write } : undefined;
    const scope = {
        scopeGroups: [item.group],
        // Only a national register number that the current user is allowed to fill in for the organizations of the items in the cart
        checkPermissions,
    };

    // With tax certificates, the national register numbers are asked in the tax certificate step, which admins can save without them.
    // Not scoped to the activity and with the same permission check as EditMemberGeneralBox, which hides the national register number input then.
    const taxCertificates = member.isPropertyEnabled('taxCertificates', { checkPermissions });
    const missing = member.getMissingRequiredProperties(scope)
        .filter(p => !(taxCertificates && (p.property === 'nationalRegisterNumber' || p.property === 'parents.nationalRegisterNumber')))
        .map(p => p.name);

    // Same questionnaires and records as MemberRecordCategoryStep: the ones a user manager can fill in
    const { categories } = member.getEnabledRecordCategories({ scopeOrganization: item.organization, scopeGroup: item.group });
    for (const category of categories) {
        if (!category.checkPermissionForUserManager(PermissionLevel.Write)) {
            continue;
        }
        try {
            category.validate(member, { level: PermissionLevel.Write });
        } catch {
            missing.push(category.name.toString());
        }
    }
    return missing;
}

/**
 * Whether the register item view needs to be shown before the item can be added to the cart:
 * to fix a validation error, to answer the questionnaires of the group, or to fill in missing member data.
 * The item needs to be in the cart or in `pendingRegisterItems`.
 */
export function registerItemNeedsInput(item: RegisterItem, context: SessionContext): boolean {
    if (item.validationError) {
        return true;
    }

    // The questionnaires of a group are always shown when registering
    if (RecordCategory.filterCategories(item.group.settings.recordCategories, item).length > 0) {
        return true;
    }

    const manager = new MemberStepManager(context, item.member, [], () => {});
    return getMissingMemberDataSteps(item, manager).length > 0;
}
