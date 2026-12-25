import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { RecordCategory, RegisterItem } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { markRaw } from 'vue';
import { provideFilledStep } from '../../../navigation/useStepButton';
import type { NavigationActions } from '../../../types/NavigationActions';
import EditMemberRecordCategoryBox from '../../components/edit/EditMemberRecordCategoryBox.vue';
import type { EditMemberStep, MemberStepManager } from '../MemberStepManager';
import type { MemberSharedStepOptions } from './MemberSharedStepOptions';

export class MemberRecordCategoryStep implements EditMemberStep {
    recordCategory: RecordCategory;
    item: RegisterItem | null;
    options: MemberSharedStepOptions;

    constructor(recordCategory: RecordCategory, item: RegisterItem | null, options: MemberSharedStepOptions) {
        this.recordCategory = recordCategory;
        this.item = item;
        this.options = options;
    }

    getName(manager: MemberStepManager) {
        return this.recordCategory.name.toString();
    }

    isEnabled(manager: MemberStepManager) {
        const member = manager.member;
        const { categories: enabledCategories } = member.getEnabledRecordCategories({
            scopeOrganization: this.item?.organization,
            scopeGroup: this.item?.group,
        });

        const enabled = !!enabledCategories.find(c => c.id === this.recordCategory.id);

        if (!enabled) {
            return false;
        }

        // check if everything has been answered already + check out of date
        return !this.recordCategory.isComplete(member, this.options.outdatedTime, {
            level: PermissionLevel.Write, // Only show records where user managers have write access to
        });
    }

    getComponent(manager: MemberStepManager): ComponentWithProperties {
        // The record category filters can get adjusted due to inheritance. That is why we need to proplery load them
        const member = manager.member;
        const { categories: enabledCategories } = member.getEnabledRecordCategories({
            scopeOrganization: this.item?.organization,
            scopeGroup: this.item?.group,
        });

        const recordCategory = enabledCategories.find(c => c.id === this.recordCategory.id) ?? this.recordCategory;

        const component = AsyncComponent(() => import('#members/MemberStepView.vue'), {
            title: recordCategory.name,
            member: manager.member,
            component: markRaw(EditMemberRecordCategoryBox),
            action: { type: 'next' },
            category: recordCategory,
            saveHandler: async (navigate: NavigationActions) => {
                await manager.saveHandler(this, navigate);
            },
        });
        // Opened to check answers that were given before
        provideFilledStep(recordCategory.isComplete(member, null, { level: PermissionLevel.Write }), component);
        return component;
    }
}
