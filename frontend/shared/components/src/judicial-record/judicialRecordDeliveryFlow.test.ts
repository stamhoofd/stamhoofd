import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { NavigationController } from '@stamhoofd/browser-navigation';
import type { PlatformMember } from '@stamhoofd/structures';
import { JudicialRecordStatus } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import type { NavigationActions } from '../types/NavigationActions';
import { judicialRecordDeliveryFlowFirstStep } from './judicialRecordDeliveryFlow';
import type { JudicialRecordStepProps, JudicialRecordSuccessProps } from './JudicialRecordStepProps';
import JudicialRecordSuccessView from './JudicialRecordSuccessView.vue';

/** What a step was shown with: AsyncComponent wraps it in a view that loads it first. */
async function shown(show: ReturnType<typeof vi.fn>, call: number) {
    const options = show.mock.calls[call][0];
    const component = await (options.components[0] as ComponentWithProperties).properties.promise() as ComponentWithProperties;
    return { options, component };
}

test('Closes the steps beneath the outcome once the last one is done', async () => {
    const show = vi.fn().mockResolvedValue(undefined);
    const present = vi.fn().mockResolvedValue(undefined);
    const navigate = { show, present } as unknown as NavigationActions;
    const member = {} as PlatformMember;
    const dismissHandler = vi.fn().mockResolvedValue(undefined);

    const consent = judicialRecordDeliveryFlowFirstStep.props({ member, dismissHandler });
    expect(consent.stepCount).toBe(3);

    await consent.saveHandler(navigate);
    const delivery = (await shown(show, 0)).component.properties as JudicialRecordStepProps;

    await delivery.saveHandler(navigate);
    const control = (await shown(show, 1)).component.properties as JudicialRecordStepProps;
    expect(control.stepNumber).toBe(3);

    // Without an answer of the backend there is no outcome to show
    await control.saveHandler(navigate);
    expect(present).not.toHaveBeenCalled();
    expect(dismissHandler).not.toHaveBeenCalled();

    control.delivery.status = JudicialRecordStatus.UnderReview;
    await control.saveHandler(navigate);

    expect(show).toHaveBeenCalledTimes(2);
    const options = present.mock.calls[0][0];
    expect(options.modalDisplayStyle).toBe('sheet');

    const controller = options.components[0] as ComponentWithProperties;
    expect(controller.component).toBe(NavigationController);

    const outcome = await (controller.properties.root as ComponentWithProperties).properties.promise() as ComponentWithProperties;
    expect(outcome.component).toBe(JudicialRecordSuccessView);
    expect((outcome.properties as JudicialRecordSuccessProps).status).toBe(JudicialRecordStatus.UnderReview);

    expect(dismissHandler).toHaveBeenCalledExactlyOnceWith(navigate);
});
