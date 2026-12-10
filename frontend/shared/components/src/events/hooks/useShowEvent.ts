import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { LimitedFilteredRequest } from '@stamhoofd/structures';
import PromiseView from '#containers/PromiseView.vue';
import { useEventsObjectFetcher } from '#fetchers/useEventsObjectFetcher.ts';
import { useEventViewLoaders } from '#events/eventViewLoaders.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

export function useShowEvent() {
    const present = usePresent();
    const eventFetcher = useEventsObjectFetcher();
    const loaders = useEventViewLoaders();

    return async (eventId: string) => {
        const component = new ComponentWithProperties(NavigationController, {
            root: new ComponentWithProperties(PromiseView, {
                promise: async () => {
                    const events = await eventFetcher.fetch(new LimitedFilteredRequest({
                        filter: {
                            id: eventId,
                        },
                        limit: 1,
                    }));
                    if (events.results.length === 0) {
                        Toast.error($t('%yY')).show();
                        throw new Error('Event not found');
                    }
                    return AsyncComponent(loaders.overview, {
                        event: events.results[0],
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
