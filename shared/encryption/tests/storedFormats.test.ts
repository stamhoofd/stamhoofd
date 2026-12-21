import { describe, expect, test } from 'vitest';
import { decodeBase64Url, decryptItem, unlockPrivateKey } from '../src/index.js';

// Values stored in production look like these: never regenerate them to make a failing test pass.
// A failure means that everything stored before the change can no longer be opened.
const prfSecret = new Uint8Array(32).map((_, index) => index);
const key = {
    keyId: '11111111-1111-4111-8111-111111111111',
    algorithm: 1,
    publicKey:
        'BAF-8AagJ-y2tz1neXDpFrSplg3MTR52WUsqW6xcxyGkMwb5vJcKjEbtXOjhvx2J7FGGM1KCFuq-Ti7fb3IMPDDcoAGukmUfMyqPkU5dmpVTFyIuaokONuNuUlKag02ut_ECXvPJ5qj2YHECVpDLan4asf-IkS1xSRcSq--5fisClJy2FQ',
    encryptedPrivateKey:
        '41khzO9HU4H-owL82-mwJv8rzuTXXOGS_d8JrS3xmqbBxGY2LySnS23uKTg1heHhefgr7qhpCB1T_sEm4AFj8sXlesEtzupr-JL0jzW7l7H1yjfI5feAuqlH_hJWf9jljwQqp_iHoe5rlmYUJvwgYAKSpp_YOeFB4geokXStcKjLzNlPIqBYTr5toYMQwFCd1vX9zcwoM94SnnsBCZZVlWeRS6OF3S2pOFqBu5rBQxT_4JZ47s6tK0Yl__JqzAzkeh8szariQeOVx9XDTiOYumuhXcQSY9eyInmqpvL5wcQFHLtU2ZdinBtQcutWhEQRUoX3VSMwfSRQFAuR2Ve158HWZH9LPYFAcJQDg4A',
};
const dataId = '22222222-2222-4222-8222-222222222222';

describe('stored formats', () => {
    test.each([
        {
            level: 'an organisation',
            organizationId: '33333333-3333-4333-8333-333333333333',
            ciphertext:
                'ATdmwJXFghtW7SndKbvHfKCWrYgBWFbc32zz871HVT3CJZAeorXfnT8q8u9C3gZBx1RZYtQAEIYoVNASlBK1_H88mvHd7vUH',
            wrappedKey:
                'BAC_fyWPAAZH4gCs_mVsKH_O21NZM-LCNgTQCwsZk5qnQ91twSNCbY7YjLgL6B_XwXczYr78jr0EKDbeXCK2uqAoGwCMui3lzeGXyFXxVkZMllz9ecF8gbiKcLyf2_Qz8jdwxoNCCuqg69vlsAtIVSsF8zPOV9a2rK0QEnFbgS6pX-5DUez014An9Gs5eHRRjqduKBpOaonSlVOjmEFkQVb8mYMCBzHhGziGYrtwmA5y9oWQcQ',
        },
        {
            level: 'the platform',
            organizationId: null,
            ciphertext:
                'AQh5pkaYZfk_uSQy3GyK_vxY0pFV-IiCVGWCQI-FwMo60SBgk6iuDHOqfpl9DDok--JMUCjnfc6BOIJGHty9tb-TwQ-fOfBA',
            wrappedKey:
                'BAHGySTOv_ddtmbDQ9j2vHbRlMb-eVkHsbdpm2TdHdyBtlOs0SUqHEUUiLAKWjorE_QziCmJI80WfzUxHO2RS_SRTwElCUfu_ZBnvll517K0NcBpWOoQeO6OXZccKt5cAtilwhq9T5ifsWXGtfBHesZRXi-PA2YmnXN7YfZ6iAYUlMLoTAwcFR8FlmhcxVAWwHVd6RMOX6LWbrdnfpUrLBRrz9Tk8NrxFq4FgFYrtydgZ9kjuA',
        },
    ])(
        'opens data of $level that was stored earlier',
        async ({ organizationId, ciphertext, wrappedKey }) => {
            const decrypted = await decryptItem({
                ciphertext: decodeBase64Url(ciphertext, 'ciphertext'),
                organizationId,
                dataId,
                wrappedKey: { keyId: key.keyId, algorithm: key.algorithm, wrappedKey },
                privateKey: await unlockPrivateKey(key, prfSecret),
            });

            expect(new TextDecoder().decode(decrypted)).toBe('Stored data');
        },
    );
});
