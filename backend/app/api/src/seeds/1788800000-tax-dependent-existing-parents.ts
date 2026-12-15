import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { Member } from '@stamhoofd/models';
import { NationalRegisterNumberOptOut } from '@stamhoofd/structures';
import { SeedTools } from '../helpers/SeedTools.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Parents were asked for a national register number before it became tied to tax dependency.
 * Only one parent having one says unambiguously who the debtor is, which is the same parent
 * the document logic already picked. More than one is a choice the family has to make.
 */
export function markSingleTaxDependentParent(member: Member): boolean {
    const withNationalRegisterNumber = member.details.parents.filter(
        (p) =>
            p.nationalRegisterNumber && p.nationalRegisterNumber !== NationalRegisterNumberOptOut,
    );

    if (withNationalRegisterNumber.length !== 1) {
        return false;
    }

    const parent = withNationalRegisterNumber[0];

    if (parent.isMemberTaxDependent !== null) {
        return false;
    }

    parent.isMemberTaxDependent = true;
    return true;
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    let updated = 0;

    const result = await SeedTools.loop({
        query: Member.select(),
        batchSize: 100,
        action: async (member) => {
            if (!markSingleTaxDependentParent(member)) {
                return;
            }

            await member.save({
                skipMarkSaved: true,
                skipSendEvents: true,
            });
            updated++;
        },
    });

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Marked a tax dependent parent for ' + updated + ' of ' + result.total + ' members',
    });
});
