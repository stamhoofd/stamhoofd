import {
    AuditLog,
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    RegistrationPeriodFactory,
} from '@stamhoofd/models';
import { AuditLogReplacementType, AuditLogType, GroupCategory } from '@stamhoofd/structures';
import { AuditLogService } from '../services/AuditLogService.js';
import './init.js';

describe('OrganizationRegistrationPeriodLogger', () => {
    beforeAll(() => {
        AuditLogService.listen();
    });

    test('logs a change with the organization that the audit log type requires', async () => {
        const { organization, organizationPeriod } = await AuditLogService.disable(async () => {
            const organization = await new OrganizationFactory({}).create();
            const period = await new RegistrationPeriodFactory({ organization }).create();
            const organizationPeriod = await new OrganizationRegistrationPeriodFactory({
                organization,
                period,
            }).create();
            return { organization, organizationPeriod };
        });

        // Not in the root category, so it is removed and the period is saved
        organizationPeriod.settings.categories.push(GroupCategory.create({}));
        await AuditLogService.disable(async () => await organizationPeriod.save());
        await organizationPeriod.cleanCategories([]);

        const logs = await AuditLog.select().where('objectId', organizationPeriod.id).fetch();

        expect(logs).toHaveLength(1);
        expect(logs[0].type).toBe(AuditLogType.OrganizationEdited);
        expect(() => logs[0].validate()).not.toThrow();
        expect(logs[0].replacements.get('org')).toMatchObject({
            id: organization.id,
            value: organization.name,
            type: AuditLogReplacementType.Organization,
        });
    });
});
