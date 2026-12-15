import { logs, SeverityNumber } from '@opentelemetry/api';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import {
    isSimpleError,
    reportException,
    shouldReportError,
    SimpleError,
} from '@stamhoofd/common-errors';
import { Member } from '@stamhoofd/models';
import type { MemberDetails, ReviewTimes } from '@stamhoofd/structures';
import { UitpasSocialTariff, UitpasSocialTariffStatus } from '@stamhoofd/structures';
import type { GetPassResponse } from '../services/uitpas/PassholderEndpoints.js';
import { UitpasService } from '../services/uitpas/UitpasService.js';
import { throwIfInvalidUitpasNumber } from '../services/uitpas/checkUitpasNumbers.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Updates the social tariff if an uitpas number is set.
 * @param details
 * @returns whether the social tariff was updated
 */
export async function updateMemberDetailsUitpasNumber(details: MemberDetails): Promise<boolean> {
    if (!details.uitpasNumberDetails) {
        return false;
    }

    const uitpasNumber = details.uitpasNumberDetails.uitpasNumber;
    throwIfInvalidUitpasNumber(uitpasNumber);
    const result = await UitpasService.getPassByUitpasNumber(uitpasNumber);
    const socialTariff = uitpasApiResponseToSocialTariff(result);
    details.uitpasNumberDetails.socialTariff = socialTariff;
    return true;
}

/**
 * Updates the social tariff if an uitpas number is set.
 * Removes uitpas number reviewed on error.
 * @param details
 * @returns whether the social tariff was updated
 */
export async function updateMemberDetailsUitpasNumberForPatch(
    memberId: string,
    details: MemberDetails,
    previousUitpasNumber: string | null,
): Promise<boolean> {
    if (!details.uitpasNumberDetails) {
        return false;
    }

    const wasActive = details.uitpasNumberDetails.isActive;

    let isUpdated = false;

    try {
        isUpdated = await updateMemberDetailsUitpasNumber(details);
    } catch (error: any) {
        const isUitpasEqual =
            previousUitpasNumber !== null &&
            previousUitpasNumber === details.uitpasNumberDetails.uitpasNumber;

        if (isSimpleError(error)) {
            if (
                error.hasCode('https://api.publiq.be/probs/uitpas/pass-not-found') ||
                error.hasCode('https://api.publiq.be/probs/uitpas/invalid-uitpas-number')
            ) {
                if (isUitpasEqual) {
                    // set the status of the social tariff to unknown if the uitpas number did not change and the number is unknown
                    const member = await Member.getByID(memberId);
                    if (member && member.details.uitpasNumberDetails) {
                        member.details.uitpasNumberDetails.socialTariff = UitpasSocialTariff.create(
                            {
                                status: UitpasSocialTariffStatus.Unknown,
                            },
                        );
                        member.details.reviewTimes.removeReview('uitpasNumber');

                        await member.save();
                    }
                }

                // always throw an error if the number is unknown by the uitpas api
                throw error;
            }
        }

        // do not throw if the number did not change
        if (isUitpasEqual) {
            const body =
                'Catched error while updating social tariff for member (uitpas number did not change)';
            if (shouldReportError(error)) {
                void reportException({
                    error,
                    boundary: 'backend.uitpas.refresh_member_social_tariff',
                    logger,
                    body,
                });
            } else {
                logger.emit({ severityNumber: SeverityNumber.WARN, body });
            }
            return false;
        }

        throw error;
    }

    // force a review if the social tariff changed from active to not active (and the number did not change)
    if (
        isUpdated &&
        // is uitpas equal
        previousUitpasNumber !== null &&
        previousUitpasNumber === details.uitpasNumberDetails.uitpasNumber &&
        // did change from active to not active
        wasActive &&
        !details.uitpasNumberDetails.isActive
    ) {
        // force a review
        details.reviewTimes.removeReview('uitpasNumber');
    }

    return isUpdated;
}

export function uitpasApiResponseToSocialTariff(response: GetPassResponse): UitpasSocialTariff {
    let endDate: Date | null = null;

    if (response.socialTariff.endDate) {
        try {
            endDate = new Date(response.socialTariff.endDate);
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.uitpas.parse_social_tariff_end_date',
                logger,
                body: 'Failed to parse UiTPAS social tariff end date',
            });

            // prevent unreadable error message if invalid end date
            throw new SimpleError({
                code: 'invalid_data',
                message: 'Invalid social tariff end date',
                human: $t('%1Iv'),
            });
        }
    }

    const status = uitpasSocialTariffStatusToEnum(response.socialTariff.status);

    return UitpasSocialTariff.create({
        status,
        endDate,
        updatedAt: new Date(),
    });
}

export function didUitpasReviewChange(
    reviewTimesPatch: ReviewTimes | AutoEncoderPatchType<ReviewTimes> | undefined,
    originalReviewTimes: ReviewTimes,
): boolean {
    const newReview = reviewTimesPatch?.times.find((t) => t.name === 'uitpasNumber');
    if (!newReview) {
        return false;
    }

    const lastReviewTime = originalReviewTimes.getLastReview('uitpasNumber');
    if (!lastReviewTime) {
        return true;
    }

    return newReview.reviewedAt.getTime() !== lastReviewTime.getTime();
}

/**
 * Prevent bad input from uitpas api
 * @param status
 * @returns
 */
function uitpasSocialTariffStatusToEnum(
    status: 'ACTIVE' | 'EXPIRED' | 'NONE' | 'UNKNOWN',
): UitpasSocialTariffStatus {
    switch (status) {
        case 'ACTIVE':
            return UitpasSocialTariffStatus.Active;
        case 'EXPIRED':
            return UitpasSocialTariffStatus.Expired;
        case 'NONE':
            return UitpasSocialTariffStatus.None;
        default:
            return UitpasSocialTariffStatus.Unknown;
    }
}
