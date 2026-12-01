import { UserFactory } from '../factories/index.js';
import { BelcotaxOidcLogin } from './BelcotaxOidcLogin.js';

describe('Model.BelcotaxOidcLogin', () => {
    async function createLogin(expiresAt: Date) {
        const user = await new UserFactory({}).create();
        const login = new BelcotaxOidcLogin();
        login.state = crypto.randomUUID();
        login.nonce = 'nonce';
        login.codeVerifier = 'verifier';
        login.companyNumber = '0662348959';
        login.userId = user.id;
        login.redirectUri = 'https://dashboard.example/';
        login.spaState = 'spa-state-1234567890';
        login.startTicket = crypto.randomUUID();
        login.expiresAt = expiresAt;
        await login.save();
        return login;
    }

    test('only one of two simultaneous callbacks gets the login', async () => {
        const login = await createLogin(new Date(Date.now() + 60 * 1000));
        const other = (await BelcotaxOidcLogin.getByState(login.state))!;

        const results = await Promise.all([login.claim(), other.claim()]);

        expect(results.sort()).toEqual([false, true]);
        expect(await other.claim()).toBe(false);
    });

    test('only one of two browsers that open the same link gets the login', async () => {
        const login = await createLogin(new Date(Date.now() + 60 * 1000));
        const other = (await BelcotaxOidcLogin.getByStartTicket(login.startTicket))!;
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

        const results = await Promise.all([
            login.start('first', expiresAt),
            other.start('second', expiresAt),
        ]);

        expect(results.sort()).toEqual([false, true]);
        expect(await other.start('third', expiresAt)).toBe(false);
    });

    test('an expired login is not handed out', async () => {
        const login = await createLogin(new Date(Date.now() - 1000));

        expect(await login.start('browser', new Date(Date.now() + 60 * 1000))).toBe(false);
        expect(await login.claim()).toBe(false);
        expect(await BelcotaxOidcLogin.getByState('')).toBeNull();
        expect(await BelcotaxOidcLogin.getByStartTicket('')).toBeNull();
    });
});
