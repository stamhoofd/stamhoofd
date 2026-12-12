import { UserFactory } from '../factories/UserFactory.js';
import type { User } from './User.js';
import type { WebauthnChallengePurpose } from './WebauthnChallenge.js';
import { WebauthnChallenge } from './WebauthnChallenge.js';

async function consume(userId: string, purpose: WebauthnChallengePurpose = 'passkey-registration') {
    return (await WebauthnChallenge.consume(userId, purpose))?.challenge;
}

describe('Model.WebauthnChallenge', () => {
    let user: User;

    beforeEach(async () => {
        user = await new UserFactory({}).create();
    });

    test('a challenge can only be consumed once, also by requests at the same time', async () => {
        const users = await Promise.all(
            Array.from({ length: 10 }, () => new UserFactory({}).create()),
        );
        for (const user of users) {
            await WebauthnChallenge.createFor(
                user.id,
                'passkey-registration',
                'challenge-' + user.id,
            );
        }

        const results = await Promise.all(
            users.flatMap((user) => [consume(user.id), consume(user.id), consume(user.id)]),
        );

        expect(results.filter((result) => result !== undefined)).toHaveLength(users.length);
    });

    test('a new challenge replaces the pending one of the same purpose', async () => {
        await WebauthnChallenge.createFor(user.id, 'passkey-registration', 'first');
        await WebauthnChallenge.createFor(user.id, 'passkey-registration', 'second');

        expect(await consume(user.id)).toBe('second');
        expect(await consume(user.id)).toBeUndefined();
    });

    test('a challenge does not replace a pending challenge of another purpose', async () => {
        await WebauthnChallenge.createFor(user.id, 'passkey-registration', 'registration');
        await WebauthnChallenge.createFor(user.id, 'encryption-key-proof', 'proof');

        expect(await consume(user.id)).toBe('registration');
        const proof = await WebauthnChallenge.consume(user.id, 'encryption-key-proof');
        expect(proof?.challenge).toBe('proof');
        expect(proof?.purpose).toBe('encryption-key-proof');
    });

    test('consuming one purpose leaves the challenge of another purpose', async () => {
        await WebauthnChallenge.createFor(user.id, 'encryption-key-proof', 'proof');

        expect(await consume(user.id)).toBeUndefined();
        expect(await consume(user.id, 'encryption-key-proof')).toBe('proof');
    });

    test('an expired challenge is not returned, and is deleted', async () => {
        const challenge = await WebauthnChallenge.createFor(
            user.id,
            'passkey-registration',
            'expired',
        );
        challenge.expiresAt = new Date(Date.now() - 1000);
        await challenge.save();

        expect(await consume(user.id)).toBeUndefined();
        expect(await WebauthnChallenge.getByID(challenge.id)).toBeUndefined();
    });

    test('deleteForUser removes the challenges of every purpose', async () => {
        const registration = await WebauthnChallenge.createFor(
            user.id,
            'passkey-registration',
            'registration',
        );
        const proof = await WebauthnChallenge.createFor(user.id, 'encryption-key-proof', 'proof');

        await WebauthnChallenge.deleteForUser(user.id);

        expect(await WebauthnChallenge.getByID(registration.id)).toBeUndefined();
        expect(await WebauthnChallenge.getByID(proof.id)).toBeUndefined();
    });

    test('deleteForUserAndPurpose only removes the challenges of that purpose', async () => {
        const registration = await WebauthnChallenge.createFor(
            user.id,
            'passkey-registration',
            'registration',
        );
        const proof = await WebauthnChallenge.createFor(user.id, 'encryption-key-proof', 'proof');

        await WebauthnChallenge.deleteForUserAndPurpose(user.id, 'encryption-key-proof');

        expect(await WebauthnChallenge.getByID(registration.id)).toBeDefined();
        expect(await WebauthnChallenge.getByID(proof.id)).toBeUndefined();
    });
});
