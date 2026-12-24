import { reportCaughtException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type {
    SetupStep,
    SetupStepType } from '@stamhoofd/structures';
import {
    OrganizationRegistrationPeriod,
} from '@stamhoofd/structures';
import type { ComputedRef, Ref } from 'vue';
import { computed, readonly, ref } from 'vue';

export type ReviewCheckboxData = {
    step: SetupStep | undefined;
    checkboxValue: boolean;
    setValue: (value: boolean) => void;
    type: SetupStepType;
    isDone: boolean;
};

export type UseReview = {
    readonly step: ComputedRef<SetupStep | undefined>;
    /** Asks for confirmation and saves the review. */
    readonly save: () => Promise<boolean>;
    /** Only asks for confirmation. Use this with `saveConfirmed` to save other changes in between. */
    readonly confirm: () => Promise<boolean>;
    /** Saves the value of the checkbox at the time of the last `confirm`. */
    readonly saveConfirmed: () => Promise<boolean>;
    readonly forceUpdate: () => Promise<void>;
    readonly isSaving: Ref<boolean>;
    readonly hasChanges: ComputedRef<boolean>;
    readonly overrideIsDone: Ref<boolean | null>;
    readonly reviewCheckboxData: ComputedRef<ReviewCheckboxData>;
};

export function useReview(type: SetupStepType): UseReview {
    const organizationManager = useOrganizationManager();
    const owner = useRequestOwner();

    const $organization = useOrganization();
    const $context = useContext();
    const $step = computed(() => $organization.value?.period.setupSteps.get(type));
    const $originalCheckboxValue = ref(!!$step.value?.isReviewed);
    const $checkboxValue = ref($originalCheckboxValue.value);
    let confirmedCheckboxValue = $checkboxValue.value;
    const isSaving = ref(false);
    const hasChanges = computed(() => $originalCheckboxValue.value !== $checkboxValue.value);
    const overrideIsDone = ref<boolean | null>(null);
    const $isDone = computed(() => overrideIsDone.value !== null ? overrideIsDone.value : !!$step.value?.isDone);

    const updateReviewedAt = async (isReviewed: boolean): Promise<boolean> => {
        if (isReviewed === $originalCheckboxValue.value) return true;

        const periodId = $organization.value?.period.id;
        if (!periodId) {
            return false;
        }

        try {
            isSaving.value = true;
            const updatedPeriod
                = await $context.value.authenticatedServer.request({
                    method: 'POST',
                    path: `/organization/registration-period/${periodId}/setup-steps/review`,
                    body: { type, isReviewed },
                    shouldRetry: false,
                    owner,
                    decoder:
                        OrganizationRegistrationPeriod as Decoder<OrganizationRegistrationPeriod>,
                });

            $organization.value?.updatePeriods([updatedPeriod.data]);
        } catch (error) {
            Toast.fromError(error).show();
            isSaving.value = false;
            return false;
        }

        isSaving.value = false;
        return true;
    };

    const confirm = async () => {
        confirmedCheckboxValue = $checkboxValue.value;
        if (!hasChanges.value) return true;

        return $checkboxValue.value
            ? await CenteredMessage.confirm({
                    title: $t('%jh'),
                    confirmText: $t('%jC'),
                })
            : await CenteredMessage.confirm({
                    title: $t('%ji'),
                    confirmText: $t('%wo'),
                });
    };

    const saveConfirmed = async () => {
        const isReviewed = confirmedCheckboxValue;
        const isSuccess = await updateReviewedAt(isReviewed);
        if (isSuccess) {
            $originalCheckboxValue.value = isReviewed;
        }
        return isSuccess;
    };

    const save = async () => {
        if (!await confirm()) return false;

        return await saveConfirmed();
    };

    const setValue = (value: boolean) => {
        $checkboxValue.value = value;
    };

    const forceUpdate = () => organizationManager.value.forceUpdate().catch(reportCaughtException('browser.components.use_review'));

    const reviewCheckboxData = computed<ReviewCheckboxData>(() => {
        return {
            step: $step.value,
            checkboxValue: $checkboxValue.value,
            setValue,
            type,
            isDone: $isDone.value,
        };
    });

    return {
        step: $step,
        save,
        confirm,
        saveConfirmed,
        forceUpdate,
        isSaving: readonly(isSaving),
        hasChanges: hasChanges,
        overrideIsDone: overrideIsDone,
        reviewCheckboxData,
    };
}
