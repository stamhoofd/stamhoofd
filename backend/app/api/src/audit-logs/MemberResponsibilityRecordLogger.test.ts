import {
    AuditLog,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
} from '@stamhoofd/models';
import { AuditLogReplacementType, AuditLogType, MemberResponsibility } from '@stamhoofd/structures';
import { AuditLogService } from '../services/AuditLogService.js';
import './init.js';

describe('MemberResponsibilityRecordLogger', () => {
    beforeAll(() => {
        AuditLogService.listen();
    });

    test('logs the name of a responsibility that the organization created itself', async () => {
        const responsibility = MemberResponsibility.create({ name: 'Materiaalmeester' });
        const { organization, member } = await AuditLogService.disable(async () => {
            const organization = await new OrganizationFactory({}).create();
            organization.privateMeta.responsibilities.push(responsibility);
            await organization.save();
            return { organization, member: await new MemberFactory({ organization }).create() };
        });

        await new MemberResponsibilityRecordFactory({
            member,
            responsibility,
            organizationId: organization.id,
        }).create();

        const logs = await AuditLog.select().where('objectId', member.id).fetch();

        expect(logs).toHaveLength(1);
        expect(logs[0].type).toBe(AuditLogType.MemberResponsibilityRecordAdded);
        expect(logs[0].replacements.get('r')).toMatchObject({
            id: responsibility.id,
            value: 'Materiaalmeester',
            type: AuditLogReplacementType.MemberResponsibility,
        });
    });
});
