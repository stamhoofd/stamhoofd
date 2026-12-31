import { logs } from '@opentelemetry/api';
import type { Decoder } from '@stamhoofd/common-encoding';
import {
    AutoEncoder,
    field,
    ObjectData,
    VersionBox,
    VersionBoxDecoder,
} from '@stamhoofd/common-encoding';
import { reportException } from '@stamhoofd/common-errors';
import { NamedObject } from '../NamedObject.js';
import { Version } from '../Version.js';

const logger = logs.getLogger('@stamhoofd/structures');

/**
 * Stored in a VersionBox because notifications are kept in the database
 */
export class RegistrationCreatedNotificationPayload extends AutoEncoder {
    @field({ decoder: NamedObject })
    group: NamedObject;

    encodeBoxed(): unknown {
        return new VersionBox(this).encode({ version: Version });
    }

    static decodeBoxed(payload: unknown): RegistrationCreatedNotificationPayload | null {
        try {
            return new ObjectData(payload, { version: 0 }).decode(
                new VersionBoxDecoder(
                    RegistrationCreatedNotificationPayload as Decoder<RegistrationCreatedNotificationPayload>,
                ),
            ).data;
        } catch (error) {
            void reportException({
                error,
                boundary: 'shared.notification.decode',
                logger,
                body: 'Failed to decode notification payload',
            });
            return null;
        }
    }
}
