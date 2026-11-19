import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { PlatformMember } from '@stamhoofd/structures';
import { AsyncComponent } from '../containers/AsyncComponent';
import type { NavigationActions } from '../types/NavigationActions';
import type { JudicialRecordDelivery, JudicialRecordStepProps, JudicialRecordSuccessProps } from './JudicialRecordStepProps';

/**
 * The only place that knows the order, following useMemberAdministrationOnboarding: each step gets
 * its number and a handler to reach the next one, so a step can be reordered here without touching
 * the views.
 */
const STEPS = [
    () => import('./JudicialRecordConsentView.vue'),
    () => import('./JudicialRecordDeliveryView.vue'),
    () => import('./JudicialRecordControlView.vue'),
];

const SUCCESS = () => import('./JudicialRecordSuccessView.vue');

type FlowOptions = {
    member: PlatformMember;
    onBehalfOfMember: boolean;
    delivery: JudicialRecordDelivery;
    /**
     * Leaving the flow is leaving all of its steps at once, so the last step cannot simply pop: how
     * far back that is depends on how the flow was opened, which only the caller knows.
     */
    dismissHandler: (navigate: NavigationActions) => Promise<void>;
};

function buildStepProps(index: number, options: FlowOptions): JudicialRecordStepProps {
    return {
        member: options.member,
        onBehalfOfMember: options.onBehalfOfMember,
        delivery: options.delivery,
        stepNumber: index + 1,
        stepCount: STEPS.length,
        dismissHandler: options.dismissHandler,
        saveHandler: async (navigate: NavigationActions) => {
            if (index + 1 < STEPS.length) {
                await navigate.show({ components: [buildStep(index + 1, options)] });
                return;
            }

            if (options.delivery.status === null) {
                return;
            }

            const props: JudicialRecordSuccessProps = {
                member: options.member,
                onBehalfOfMember: options.onBehalfOfMember,
                status: options.delivery.status,
            };

            // The backend has the extract, so no step is left to go back to: the flow closes beneath its outcome
            await navigate.present({
                components: [new ComponentWithProperties(NavigationController, { root: AsyncComponent(SUCCESS, props) })],
                modalDisplayStyle: 'sheet',
            });
            await options.dismissHandler(navigate);
        },
    };
}

function buildStep(index: number, options: FlowOptions): ComponentWithProperties {
    return AsyncComponent(STEPS[index], buildStepProps(index, options));
}

/**
 * The first step of the flow, for a route that opens it from a url. The flow is a page the member
 * navigates to and can leave with the back button, not a dialog on top of the portal, so every step
 * is pushed onto the stack the route was shown on.
 */
export const judicialRecordDeliveryFlowFirstStep = {
    component: () => STEPS[0](),

    props: (options: {
        member: PlatformMember;
        onBehalfOfMember?: boolean;
        dismissHandler: (navigate: NavigationActions) => Promise<void>;
    }): JudicialRecordStepProps => buildStepProps(0, {
        member: options.member,
        onBehalfOfMember: options.onBehalfOfMember ?? false,
        delivery: { file: null, url: null, report: null, status: null },
        dismissHandler: options.dismissHandler,
    }),
};
