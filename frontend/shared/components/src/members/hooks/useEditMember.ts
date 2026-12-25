import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import { markRaw } from 'vue';
import EditMemberAllBox from '#members/components/edit/EditMemberAllBox.vue';

import type { DisplayOptions, NavigationActions } from '../../types/NavigationActions';
import { runDisplayOptions, useNavigationActions } from '../../types/NavigationActions';

export function useEditMember() {
    const navigate = useNavigationActions();

    return async (member: PlatformMember, options: {
        title: string;
        action?: ViewAction;
        displayOptions?: DisplayOptions;
        navigate?: NavigationActions;
        finishHandler?: (navigate: NavigationActions) => Promise<void> | void;
    }) => {
        const component = new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('#members/MemberStepView.vue'), {
                member,
                title: options.title,
                action: options.action,
                component: markRaw(EditMemberAllBox),
                categorized: true,
                saveHandler: options.finishHandler,
            }),
        });

        await runDisplayOptions(
            {
                components: [
                    component,
                ],
            },
            options.displayOptions ?? { action: 'present', modalDisplayStyle: 'popup' },
            options.navigate ?? navigate,
        );
    };
}
