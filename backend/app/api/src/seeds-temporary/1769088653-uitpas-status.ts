import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { errorDiagnostics, isSimpleError } from '@stamhoofd/common-errors';
import { Member } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import { UitpasSocialTariff, UitpasSocialTariffStatus } from '@stamhoofd/structures';
import { sleep } from '@stamhoofd/utility';
import { updateMemberDetailsUitpasNumber } from '../helpers/updateMemberDetailsUitpasNumber.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Seed to update the social tariff of all uitpas numbers.
 * After the seed all uitpas numbers should have a status different than unknown, unless the number does not exist.
 */

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped in tests' });
        return;
    }

    if (STAMHOOFD.environment === 'development') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped in development' });
        return;
    }

    await migrateUitpasStatusOfAllMembers();
});

let idOfLastUpdatedMember: string | null = null;

export async function migrateUitpasStatusOfAllMembers() {
    let query = Member.select()
        // where there is an uitpas number
        .where(SQL.jsonValue(SQL.column('details'), '$.value.uitpasNumber'), '!=', null)
        .orWhere(SQL.jsonValue(SQL.column('details'), '$.value.uitpasNumberDetails'), '!=', null);

    if (idOfLastUpdatedMember !== null) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Resuming UiTPAS migration from the last processed member',
        });
        query = query.where('id', '>', idOfLastUpdatedMember);
    }
    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Updating member UiTPAS status' });

    let c = 0;

    for await (const member of query.all()) {
        await migrateMember(member);
        c++;

        if (c % 1000 === 0) {
            logger.emit({ severityNumber: SeverityNumber.INFO, body: `Updated ${c} members` });
        }

        // prevent rate limits
        await sleep(100);
    }
}

async function migrateMember(member: Member) {
    if (member.details.uitpasNumberDetails?.uitpasNumber === undefined) {
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Missing UiTPAS number during migration',
        });
        return;
    }

    try {
        await updateMemberDetailsUitpasNumber(member.details);
        member.details.cleanData();

        // remove the review if the social tariff is not active (all uitpas number were deemed active before the migration)
        if (
            member.details.uitpasNumberDetails.uitpasNumber &&
            !member.details.uitpasNumberDetails?.isActive
        ) {
            member.details.reviewTimes.removeReview('uitpasNumber');
        }

        await member.save();
        idOfLastUpdatedMember = member.id;
    } catch (error) {
        if (isSimpleError(error)) {
            // if rate limited
            if (error.statusCode === 429) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Rate limited, retrying in one minute',
                });
                // wait 1 minute and try again
                await sleep(60 * 1000);
                return await migrateMember(member);
            }

            // if the uitpas number is not known by the uitpas api
            if (
                error.hasCode('https://api.publiq.be/probs/uitpas/pass-not-found') ||
                error.hasCode('https://api.publiq.be/probs/uitpas/invalid-uitpas-number')
            ) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'UiTPAS number was not recognized by the provider',
                });

                // remove the uitpas number
                member.details.uitpasNumberDetails = null;
                member.details.cleanData();
                member.details.reviewTimes.removeReview('uitpasNumber');
                await member.save();

                // do not throw
                return;
            }

            if (error.code === 'invalid_uitpas_number') {
                // Invalid syntax
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Removing malformed UiTPAS number',
                });

                // remove the uitpas number
                member.details.uitpasNumberDetails = null;
                member.details.cleanData();

                // remove review
                member.details.reviewTimes.removeReview('uitpasNumber');
                await member.save();

                // do not throw
                return;
            }
        }

        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Failed to migrate member UiTPAS status',
            attributes: { errorType: errorDiagnostics(error).errorType },
        });

        throw error;
    }
}
