import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { LimitedFilteredRequest } from '@stamhoofd/structures';
import PromiseView from '#containers/PromiseView.vue';
import { useMembersObjectFetcher } from '#fetchers/useMembersObjectFetcher.ts';
import { useMemberViewLoaders } from '#members/memberViewLoaders.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

export function useShowMember() {
    const memberFetcher = useMembersObjectFetcher();
    const present = usePresent();
    const memberViewLoaders = useMemberViewLoaders();

    return async (memberId: string) => {
        const component = new ComponentWithProperties(NavigationController, {
            root: new ComponentWithProperties(PromiseView, {
                promise: async () => {
                    const members = await memberFetcher.fetch(new LimitedFilteredRequest({
                        filter: {
                            id: memberId,
                        },
                        limit: 1,
                    }));
                    if (members.results.length === 0) {
                        Toast.error($t('%yX')).show();
                        throw new Error('Member not found');
                    }
                    return AsyncComponent(memberViewLoaders.member, {
                        member: members.results[0],
                    });
                },
            }),
        });

        await present({
            components: [component],
            modalDisplayStyle: 'popup',
        });
    };
}
