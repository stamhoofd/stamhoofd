import { Request } from '@stamhoofd/node-endpoints';
import type { Member } from '@stamhoofd/models';
import { AuditLog, MemberFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { ContextInstance } from '../helpers/Context.js';
import { AuditLogService } from '../services/AuditLogService.js';
import './init.js';

function requestFrom(forwardedFor: string) {
    const request = Request.buildJson('PATCH', '/members');
    request.headers['x-forwarded-for'] = forwardedFor;
    // The forwarded header is only trusted when the connection comes from our own proxy.
    request.request = { socket: { remoteAddress: '127.0.0.1' } } as any;
    return request;
}

async function editMember() {
    const member = await AuditLogService.disable(async () => await new MemberFactory({}).create());
    member.details.firstName = 'Changed';
    return member;
}

async function getLog(member: Member) {
    return await AuditLog.select().where('objectId', member.id).first(true);
}

describe('AuditLog.ip', () => {
    beforeAll(() => {
        AuditLogService.listen();
    });

    test('stores the IPv4 address of the request on the audit log', async () => {
        const member = await editMember();

        await ContextInstance.start(requestFrom('203.0.113.7'), async () => {
            await member.save();
        });

        expect((await getLog(member)).ip).toBe('203.0.113.7');
    });

    test('stores the IPv6 address of the request on the audit log', async () => {
        const member = await editMember();

        await ContextInstance.start(requestFrom('2001:db8::7'), async () => {
            await member.save();
        });

        expect((await getLog(member)).ip).toBe('2001:db8::7');
    });

    test('stores no IP address when the forwarded value is not an IP address', async () => {
        const member = await editMember();

        await ContextInstance.start(requestFrom('unknown'), async () => {
            await member.save();
        });

        expect((await getLog(member)).ip).toBeNull();
    });

    test('stores no IP address when the forwarded value is an IP address that is too long to store', async () => {
        const member = await editMember();

        // An IPv6 zone id can have any length
        await ContextInstance.start(requestFrom('fe80::1%' + 'a'.repeat(200)), async () => {
            await member.save();
        });

        const logs = await AuditLog.select().where('objectId', member.id).fetch();
        expect(logs).toHaveLength(1);
        expect(logs[0].ip).toBeNull();
    });

    test('stores an IPv4-mapped IPv6 address as its IPv4 address', async () => {
        const member = await editMember();

        await ContextInstance.start(requestFrom('::FFFF:203.0.113.7'), async () => {
            await member.save();
        });

        expect((await getLog(member)).ip).toBe('203.0.113.7');
    });

    test('does not add the IP address of a later request to an existing audit log', async () => {
        const member = await editMember();
        await member.save();

        const log = await getLog(member);
        log.description = 'Changed';
        await ContextInstance.start(requestFrom('2001:db8::8'), async () => {
            await log.save();
        });

        const saved = await getLog(member);
        expect(saved.description).toBe('Changed');
        expect(saved.ip).toBeNull();
    });

    test('stores no IP address outside a request', async () => {
        const member = await editMember();
        await member.save();

        expect((await getLog(member)).ip).toBeNull();
    });

    test('stores no IP address in a context that was not started by a request', async () => {
        const member = await editMember();
        const organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();

        await ContextInstance.startForUser(user, organization, async () => {
            await member.save();
        });

        expect((await getLog(member)).ip).toBeNull();
    });
});
