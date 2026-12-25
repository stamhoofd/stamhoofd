import { Database } from '@stamhoofd/node-database';
import { onTestFinished } from 'vitest';
import { RegistrationPeriodFactory } from '../factories/RegistrationPeriodFactory.js';
import { TenantFactory } from '../factories/TenantFactory.js';
import { Platform } from './Platform.js';

async function createTenant() {
    const period = await new RegistrationPeriodFactory({}).create();
    const tenant = await new TenantFactory({ period }).create();
    onTestFinished(async () => {
        await Platform.clearCacheForTenantWithoutRefresh(tenant.id);
        await tenant.delete();
        await period.delete();
    });
    return tenant;
}

test('a transaction sees its edits but only commits refresh the request cache', async () => {
    const tenant = await createTenant();
    const read = () => Platform.getForTenant(tenant.id);
    const change = async () => {
        const editable = await Platform.getForEditing(tenant.id);
        editable.privateConfig.requireTwoFactor = true;
        await editable.save();
    };
    await Platform.withRequestCache(async () => {
        const original = await read();
        expect(original.privateConfig.requireTwoFactor).toBe(false);
        await expect(
            Database.beginTransaction(async () => {
                await change();
                expect((await read()).privateConfig.requireTwoFactor).toBe(true);
                expect(await Database.instance.outsideTransaction(read)).toBe(original);
                throw new Error('roll back');
            }),
        ).rejects.toThrow('roll back');
        expect(await read()).toBe(original);

        await Database.beginTransaction(change);
        expect((await read()).privateConfig.requireTwoFactor).toBe(true);
    });
});

test('a detached task reads fresh settings after its request ends', async () => {
    const tenant = await createTenant();
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => {
        resume = resolve;
    });
    const read = () => Platform.getForTenant(tenant.id);
    const { task } = await Platform.withRequestCache(async () => {
        expect((await read()).privateConfig.requireTwoFactor).toBe(false);
        return { task: paused.then(read) };
    });

    tenant.privateConfig.requireTwoFactor = true;
    await tenant.save();
    resume();
    expect((await task).privateConfig.requireTwoFactor).toBe(true);
});
