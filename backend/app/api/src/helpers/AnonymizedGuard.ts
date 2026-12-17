import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { isEmptyPatch } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { MemberWithRegistrationsBlob, PrivateOrder } from '@stamhoofd/structures';

/**
 * Anonymized members and orders cannot get personal data again: after a restored backup the deletion log anonymizes them
 * again, which would erase that new data. Removing data (deleting the member, a responsibility or an account link) stays
 * allowed. The registrations of an anonymized member cannot be cancelled or moved: they are kept for statistics.
 */
export class AnonymizedGuard {
    static throwIfMemberAnonymized(member: { anonymizedAt: Date | null }) {
        if (member.anonymizedAt) {
            throw new SimpleError({
                code: 'member_anonymized',
                message: 'This member was anonymized and can no longer be changed',
                human: $t('Dit lid werd geanonimiseerd en kan niet meer gewijzigd worden.'),
                statusCode: 400,
            });
        }
    }

    static throwIfAnonymizedMemberPatch(
        member: { anonymizedAt: Date | null },
        patch: AutoEncoderPatchType<MemberWithRegistrationsBlob>,
    ) {
        if (!member.anonymizedAt) {
            return;
        }
        const addsData =
            !isEmptyPatch(patch.details) ||
            patch.responsibilities.getPuts().length > 0 ||
            patch.responsibilities.getPatches().length > 0 ||
            patch.users.getPuts().length > 0 ||
            patch.platformMemberships.getPuts().length > 0 ||
            patch.platformMemberships.getPatches().length > 0;
        if (addsData) {
            this.throwIfMemberAnonymized(member);
        }
    }

    /**
     * The status and the payment of an anonymized order can still change: they hold no personal data.
     */
    static throwIfAnonymizedOrderPatch(
        order: { anonymizedAt: Date | null },
        patch: AutoEncoderPatchType<PrivateOrder>,
    ) {
        if (order.anonymizedAt && !isEmptyPatch(patch.data)) {
            throw new SimpleError({
                code: 'order_anonymized',
                message:
                    'The customer data of this order was anonymized and can no longer be changed',
                human: $t(
                    'Deze bestelling werd geanonimiseerd: de gegevens van de klant en de antwoorden kunnen niet meer gewijzigd worden.',
                ),
                field: 'data',
                statusCode: 400,
            });
        }
    }
}
