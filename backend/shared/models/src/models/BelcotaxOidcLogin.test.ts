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
        login.expiresAt = expiresAt;
        await login.save();
        return login;
    }

    test('only one of two simultaneous callbacks gets the login', async () => {
        const login = await createLogin(new Date(Date.now() + 60 * 1000));

        const results = await Promise.all([
            BelcotaxOidcLogin.consume(login.state),
            BelcotaxOidcLogin.consume(login.state),
        ]);

        expect(results.filter((r) => r !== null).map((r) => r!.id)).toEqual([login.id]);
        expect(await BelcotaxOidcLogin.consume(login.state)).toBeNull();
        expect(await BelcotaxOidcLogin.getByID(login.id)).toBeUndefined();
    });

    test('an expired login is not handed out', async () => {
        const login = await createLogin(new Date(Date.now() - 1000));

        expect(await BelcotaxOidcLogin.consume(login.state)).toBeNull();
        expect(await BelcotaxOidcLogin.consume('')).toBeNull();
    });
});
