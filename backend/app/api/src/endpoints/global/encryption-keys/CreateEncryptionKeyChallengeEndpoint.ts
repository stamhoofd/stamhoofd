import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import {
    EncryptionKey,
    Platform,
    WebauthnChallenge,
    WebauthnChallengePurpose,
} from '@stamhoofd/models';
import {
    EncryptionKeyChallengePurpose,
    EncryptionKeyChallengeRequest,
    EncryptionKeyChallengeResponse,
} from '@stamhoofd/structures';
import crypto from 'crypto';

import { WebauthnHelper } from '../../../helpers/WebauthnHelper.js';
import { EncryptionKeyService } from '../../../services/EncryptionKeyService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = EncryptionKeyChallengeRequest;
type ResponseBody = EncryptionKeyChallengeResponse;

/**
 * Generate a single-use WebAuthn challenge, to register a new security key or to prove access
 * to an active one. A challenge is only accepted for the purpose it was requested for.
 */
export class CreateEncryptionKeyChallengeEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    bodyDecoder = EncryptionKeyChallengeRequest as Decoder<EncryptionKeyChallengeRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/encryption-keys/challenge', {});
        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const { user, organization } = await EncryptionKeyService.authenticate({
            sensitive: true,
        });
        const organizationId = organization?.id ?? null;

        if (request.body.purpose === EncryptionKeyChallengePurpose.Approval) {
            const challenge = crypto.randomBytes(32).toString('base64url');
            await WebauthnChallenge.createFor(
                user.id,
                challenge,
                WebauthnChallengePurpose.EncryptionKeyApproval,
            );
            return new Response(EncryptionKeyChallengeResponse.create({ challenge }));
        }

        // Refuse before the user touches a key that cannot be added anyway
        await EncryptionKeyService.assertCanAddKey(organizationId);

        const levelName = organization?.name ?? (await Platform.getSharedStruct()).config.name;

        // An authenticator only holds one key per level
        const existing = await EncryptionKey.getForLevel(organizationId);

        const registrationOptions = await WebauthnHelper.generateEncryptionKeyRegistration(
            // This is how the authenticator or password manager labels the credential
            $t('Beveiligingssleutel {name}', { name: levelName }),
            existing,
        );
        await WebauthnChallenge.createFor(
            user.id,
            registrationOptions.challenge,
            WebauthnChallengePurpose.EncryptionKey,
        );

        return new Response(EncryptionKeyChallengeResponse.create({ registrationOptions }));
    }
}
