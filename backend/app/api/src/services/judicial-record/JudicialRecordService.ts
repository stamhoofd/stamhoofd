import { SimpleError } from '@stamhoofd/common-errors';
import { assertChainNotRevoked } from '@stamhoofd/certificate-revocation';
import { checkJudicialRecord } from '@stamhoofd/judicial-record-check';
import type { Member } from '@stamhoofd/models';
import { MemberResponsibilityRecord, Organization, Platform } from '@stamhoofd/models';
import type { Platform as PlatformStruct } from '@stamhoofd/structures';
import {
    hasJudicialRecordFeature,
    JudicialRecordHelper,
    JudicialRecordStatus,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { getJudicialRecordMinimumAges } from '../../helpers/judicialRecordStatus.js';

/**
 * A month, as the member is told when they request one. The member portal counts the same thirty days
 * before it offers to deliver.
 */
export const JUDICIAL_RECORD_MAX_AGE_IN_DAYS = 31;

/**
 * Accepting a delivered judicial record extract for a member.
 */
export class JudicialRecordService {
    static async deliver(member: Member, data: Uint8Array): Promise<JudicialRecordStatus> {
        await this.assertExtractRequired(member);

        const { report, certificatePath } = await checkJudicialRecord({
            data,
            firstName: member.details.firstName,
            lastName: member.details.lastName,
            birthDay: member.details.birthDay,
            maxAgeInDays: JUDICIAL_RECORD_MAX_AGE_IN_DAYS,
        });

        if (certificatePath !== null) {
            await assertChainNotRevoked(certificatePath);
        }

        return report.isPassed ? JudicialRecordStatus.Ok : JudicialRecordStatus.UnderReview;
    }

    private static async assertExtractRequired(member: Member): Promise<void> {
        const records = await MemberResponsibilityRecord.where({ memberId: member.id });
        const platform = await Platform.getSharedStruct();
        const organizations = await this.getOrganizations(records);

        this.assertFeatureEnabled(platform, organizations);

        const minimumAges = await getJudicialRecordMinimumAges();

        const { status, description } = JudicialRecordHelper.getForMember({
            firstName: member.details.firstName,
            birthDay: member.details.birthDay,
            responsibilities: records.map((record) => ({
                startDate: record.startDate,
                endDate: record.endDate,
                minimumAge: minimumAges.get(record.responsibilityId) ?? null,
            })),
        });

        if (status !== JudicialRecordStatus.Required) {
            throw new SimpleError({
                code: 'judicial_record_not_required',
                message: 'No judicial record extract is required for this member',
                human: $t(
                    'Er is geen uittreksel uit het strafregister nodig voor {name}. {reason}',
                    {
                        name: member.details.firstName,
                        reason: description,
                    },
                ),
                statusCode: 400,
            });
        }
    }

    /**
     * The flag is asked of the platform and of every organization the member holds a responsibility
     * in, because an extract is delivered from the member portal, which is in no organization at all.
     * `JudicialRecordHelper.asksForExtract` is the wrong question here: whether any responsibility
     * asks for an extract is already answered per record, against the member's own responsibilities.
     */
    private static assertFeatureEnabled(
        platform: PlatformStruct,
        organizations: Organization[],
    ): void {
        const hasFeature =
            hasJudicialRecordFeature({ platform }) ||
            organizations.some((organization) =>
                hasJudicialRecordFeature({
                    platform,
                    organization: organization.getBaseStructureWithPrivateMeta(),
                }),
            );

        if (!hasFeature) {
            throw new SimpleError({
                code: 'judicial_record_feature_disabled',
                message: 'The judicial record feature is not enabled',
                human: $t('Uittreksels uit het strafregister kunnen nog niet bezorgd worden.'),
                statusCode: 400,
            });
        }
    }

    /**
     * The organizations the member holds a responsibility in, each of which may have turned the
     * feature on for itself. Read from the records rather than from an organization in scope,
     * because an extract is delivered from the member portal, which on a platform is in no
     * organization at all.
     */
    private static async getOrganizations(
        records: MemberResponsibilityRecord[],
    ): Promise<Organization[]> {
        const organizationIds = Formatter.uniqueArray(
            records.map((record) => record.organizationId),
        );

        if (organizationIds.length === 0) {
            return [];
        }

        return await Organization.getByIDs(...organizationIds);
    }
}
