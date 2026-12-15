import { logs, SeverityNumber } from '@opentelemetry/api';
import { Migration } from '@stamhoofd/node-database';
import { Organization, Platform, RegistrationPeriod } from '@stamhoofd/models';
import { Address } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (!STAMHOOFD.singleOrganization) {
        return;
    }

    if (STAMHOOFD.userMode !== 'platform') {
        throw new Error('singleOrganization should never be combined with userMode organization');
    }

    let organization = await Organization.getByID(STAMHOOFD.singleOrganization);
    if (organization) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Single organization already created.',
        });
        return;
    }

    const registrationPeriod =
        (await RegistrationPeriod.select().first(false)) ?? new RegistrationPeriod();
    if (!registrationPeriod.id) {
        const s = Formatter.luxon();
        const startDate = s.set({
            day: 1,
            month: 9,
            hour: 0,
            minute: 0,
            second: 0,
            millisecond: 0,
        });
        const endDate = s.set({
            year: startDate.year + 1,
            day: 31,
            month: 8,
            hour: 23,
            minute: 59,
            second: 59,
            millisecond: 999,
        });
        registrationPeriod.startDate = startDate.toJSDate();
        registrationPeriod.endDate = endDate.toJSDate();
    }
    await registrationPeriod.save();

    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Creating single organization...' });
    organization = new Organization();
    organization.id = STAMHOOFD.singleOrganization;
    organization.name = STAMHOOFD.platformName;
    organization.uri = Formatter.slug(STAMHOOFD.platformName);
    organization.periodId = registrationPeriod.id;
    organization.address = Address.create({
        street: 'Demo',
        number: '1',
        postalCode: '9000',
        city: 'Gent',
        country: STAMHOOFD.fixedCountry ?? Country.Belgium,
    });

    await organization.save();

    // Set as platform organization
    const platform = await Platform.getForEditing();
    platform.membershipOrganizationId = organization.id;
    await platform.save();

    // Do something here
    return Promise.resolve();
});
