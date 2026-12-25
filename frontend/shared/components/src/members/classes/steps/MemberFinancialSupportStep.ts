import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { getFinancialSupportSettingsOrDefault } from '@stamhoofd/structures';
import { markRaw } from 'vue';
import type { NavigationActions } from '../../../types/NavigationActions';
import EditMemberFinancialSupportBox from '../../components/edit/EditMemberFinancialSupportBox.vue';
import type { EditMemberStep, MemberStepManager } from '../MemberStepManager';
import type { MemberSharedStepOptions } from './MemberSharedStepOptions';

// Asked again less often than the other steps
const minOutdatedTime = 60 * 1000 * 60 * 24 * 365; // 1 year

export class MemberFinancialSupportStep implements EditMemberStep {
    options: MemberSharedStepOptions;

    constructor(options: MemberSharedStepOptions) {
        this.options = options;
    }

    getName(manager: MemberStepManager) {
        // todo: test
        return getFinancialSupportSettingsOrDefault(manager.member.platform, manager.member.organizations[0]).title;
    }

    isEnabled(manager: MemberStepManager) {
        const member = manager.member;
        const details = member.patchedMember.details;

        if (!member.isPropertyEnabled('financialSupport', {
            checkPermissions: manager.context.user
                ? {
                        level: PermissionLevel.Write,
                        user: manager.context.user,
                    }
                : undefined,
        })) {
            return false;
        }

        // can be skipped if uitpas number is active
        if (details.uitpasNumberDetails && details.uitpasNumberDetails.isActive) {
            return false;
        }

        if (details.requiresFinancialSupport === null) {
            return true;
        }

        if (details.requiresFinancialSupport.value && getFinancialSupportSettingsOrDefault(member.platform, member.organizations[0]).preventSelfAssignment) {
            // Assigned by an administrator: members are not allowed to confirm it themselves
            return false;
        }

        if (this.options.outdatedTime) {
            if (details.requiresFinancialSupport.isOutdated(Math.max(this.options.outdatedTime, minOutdatedTime))) {
                return true;
            }
        }

        return false;
    }

    getComponent(manager: MemberStepManager): ComponentWithProperties {
        return AsyncComponent(() => import('#members/MemberStepView.vue'), {
            title: this.getName(manager),
            member: manager.member,
            component: markRaw(EditMemberFinancialSupportBox),
            action: { type: 'next' },
            saveHandler: async (navigate: NavigationActions) => {
                await manager.saveHandler(this, navigate);
            },
        });
    }
}
