import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { Member } from '@stamhoofd/models';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment == 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped in tests' });
        return;
    }

    if (STAMHOOFD.userMode !== 'platform') {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped national number migration for non-platform user mode',
        });
        return;
    }

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Moving member national numbers' });
    let c = 0;
    let id: string = '';

    while (true) {
        const rawMembers = await Member.where(
            {
                id: {
                    value: id,
                    sign: '>',
                },
            },
            { limit: 500, sort: ['id'] },
        );

        if (rawMembers.length === 0) {
            break;
        }

        const promises: Promise<any>[] = [];

        for (const member of rawMembers) {
            promises.push(
                (async () => {
                    const idR = '2b7d8f1c-ce67-4612-880b-fb1fb19affbb';
                    const valR = member.details.recordAnswers.get(idR);

                    const idRS = 'd381acce-9603-4246-af62-f3ea5292eec7';
                    const valRS = member.details.recordAnswers.get(idRS);

                    let save = false;

                    if (valR && !member.details.nationalRegisterNumber) {
                        member.details.nationalRegisterNumber = valR.stringValue;
                        save = true;
                    }

                    if (
                        valRS &&
                        member.details.parents.length > 0 &&
                        !member.details.parents.find((p) => p.nationalRegisterNumber)
                    ) {
                        member.details.parents[0].nationalRegisterNumber = valRS.stringValue;
                        save = true;
                    }

                    if (save) {
                        await member.save();
                    }
                    c++;

                    if (c % 1000 === 0) {
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: `Processed ${c} members`,
                        });
                    }
                })(),
            );
        }

        await Promise.all(promises);
        id = rawMembers[rawMembers.length - 1].id;
    }

    // Do something here
    return Promise.resolve();
});
