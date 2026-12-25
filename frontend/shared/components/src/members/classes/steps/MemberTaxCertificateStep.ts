import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { markRaw } from 'vue';
import type { NavigationActions } from '../../../types/NavigationActions';
import EditMemberUitpasBox from '../../components/edit/EditMemberUitpasBox.vue';
import type { EditMemberStep, MemberStepManager } from '../MemberStepManager';
import type { MemberSharedStepOptions } from './MemberSharedStepOptions';
import EditMemberTaxCertificateBox from '#members/components/edit/EditMemberTaxCertificateBox.vue';

export class MemberTaxCertificateStep implements EditMemberStep {
    options: MemberSharedStepOptions;

    constructor(options: MemberSharedStepOptions) {
        this.options = options;
    }

    getName(_manager: MemberStepManager) {
        return $t('%ZqD');
    }

    isEnabled(manager: MemberStepManager) {
        const member = manager.member;
        const details = member.patchedMember.details;

        if (!member.patchedMember.details.parents.length) {
            return false;
        }

        if (!member.isPropertyEnabled('taxCertificates', {
            checkPermissions: manager.context.user
                ? {
                        level: PermissionLevel.Write,
                        user: manager.context.user,
                    }
                : undefined,
        })) {
            return false;
        }

        if (this.options.outdatedTime) {
            if (details.reviewTimes.isOutdated('taxCertificates', this.options.outdatedTime)) {
                return true;
            }
        }

        if (!member.hasRequiredParentNationalRegisterNumbers || !member.patchedMember.details.nationalRegisterNumber) {
            return true;
        }

        return false;
    }

    getComponent(manager: MemberStepManager): ComponentWithProperties {
        return AsyncComponent(() => import('#members/MemberStepView.vue'), {
            title: $t('%ZqD'),
            member: manager.member,
            component: markRaw(EditMemberTaxCertificateBox),
            action: { type: 'next' },
            markReviewed: ['taxCertificates'],
            saveHandler: async (navigate: NavigationActions) => {
                await manager.saveHandler(this, navigate);
            },
        });
    }
}
