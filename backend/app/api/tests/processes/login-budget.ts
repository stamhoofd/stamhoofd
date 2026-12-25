import { User } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { mock } from 'node:test';
import {
    CreateTokenEndpoint,
    passwordLoginIPLimiter,
    passwordLoginUsernameLimiter,
} from '../../src/endpoints/auth/CreateTokenEndpoint.js';
import { ContextInstance } from '../../src/helpers/Context.js';
import { TwoFactorHelper } from '../../src/helpers/TwoFactorHelper.js';
import type { Scenario } from './pair.js';

/** Hold checks open across window boundaries and process exits to exercise quota release. */
export function setup({ side, pause }: Scenario) {
    const start = Date.UTC(2035, 0, 1);
    const nextWindow = start + 1000;
    TestUtils.setEnvironment('userMode', 'organization');
    ContextInstance.prototype.setOptionalOrganizationScope = async () => null;
    const verified = new Error('Stop before session creation');
    const verifierError = new Error('Synthetic verification error');
    TwoFactorHelper.assertSecondFactorOrThrow = async () => {
        throw verified;
    };
    let checks = 0;
    User.login = async (_, key) => {
        checks++;
        if (side === 'b') {
            return undefined;
        }
        if (key === 'exception@quota.invalid') {
            throw verifierError;
        }
        await pause(key, Date.now() - start);
        if (key === 'rollover@quota.invalid') {
            mock.timers.setTime(nextWindow);
        }
        if (key === 'failure@quota.invalid') {
            return undefined;
        }
        const user = new User();
        user.verified = true;
        return user;
    };

    const endpoint = new CreateTokenEndpoint();
    async function check(key: string) {
        const request = new Request({ method: 'POST', url: '/', host: '', version: Version });
        request.getIP = () => '192.0.2.1';
        // Exercise only the accounting around the stub. No credentials or HTTP dispatch.
        const input = {
            request,
            body: { grantType: 'password', username: `${key}@quota.invalid` },
        } as Parameters<CreateTokenEndpoint['handle']>[0];
        try {
            await ContextInstance.start(request, () => endpoint.handle(input));
            throw new Error('Unexpected session creation');
        } catch (error) {
            if (error === verified) {
                return 'verified';
            }
            if (error === verifierError) {
                return 'exception';
            }
            if (error.code === 'invalid_username_or_password') {
                return 'failed';
            }
            if (error.code === 'rate_limit') {
                return error.meta.retryAfter;
            }
            throw error;
        }
    }

    void pause('start').then(async () => {
        mock.timers.enable({ apis: ['Date'], now: start });
        const [short, long] = passwordLoginUsernameLimiter.windows;
        short.duration = 1000;
        short.limit.set('', 1);
        long.duration = 4000;
        long.limit.set('', 2);

        if (side === 'a') {
            const success = await check('SUCCESS');
            const failure = await check('failure');
            const exception = await check('exception');
            await pause('completed', {
                success,
                failure,
                exception,
                ip: passwordLoginIPLimiter.windows[0].windows.get('192.0.2.1'),
            });
            await pause('released', await check('rollover'));
            await check('interrupted');
            return;
        }

        await pause('pending', { result: await check('success'), checks });
        await pause('settled', [
            await check('success'),
            await check('failure'),
            await check('exception'),
        ]);
        mock.timers.setTime(nextWindow);
        await pause('new window', await check('rollover'));
        await pause('after release', {
            result: await check('rollover'),
            elapsed: Date.now() - start,
        });
        await pause('after crash', await check('interrupted'));
        mock.timers.tick(1000);
        await pause('second failure', [await check('rollover'), await check('interrupted')]);
        mock.timers.tick(1000);
        await pause('long window', [await check('rollover'), await check('interrupted')]);
        mock.timers.tick(1000);
        await pause('expired', await check('interrupted'));
    });
}
