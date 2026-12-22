import { logs, SeverityNumber } from '@opentelemetry/api';
import { column } from '@stamhoofd/node-database';
import { SimpleError } from '@stamhoofd/common-errors';
import { QueryableModel, readDynamicSQLExpression, SQL } from '@stamhoofd/node-sql';
import basex from 'base-x';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import type { User } from './User.js';

const logger = logs.getLogger('@stamhoofd/models');

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const bs58 = basex(ALPHABET);

async function randomBytes(size: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        crypto.randomBytes(size, (err: Error | null, buf: Buffer) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(buf);
        });
    });
}

async function randomInt(max: number): Promise<number> {
    return new Promise((resolve, reject) => {
        crypto.randomInt(max, (err: Error | null, n: number) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(n);
        });
    });
}

/**
 * Holds the verificationCodes for a given email (not a user, since a user can switch email addresses and might avoid verification that way)
 */
export class EmailVerificationCode extends QueryableModel {
    static table = 'email_verification_codes';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    /**
     * Null for decoy codes, which can never be redeemed
     */
    @column({ type: 'string', nullable: true })
    userId: string | null = null;

    /**
     * The e-mail that will get verified. If on verification, the user e-mail differs from this one,
     * we'll set the user email to this email address
     */
    @column({ type: 'string' })
    email: string;

    /**
     * This one is send to the sender. Allows for polling + extra length + sender authentication
     */
    @column({ type: 'string' })
    token = '';

    @column({ type: 'string' })
    code = '';

    /**
     * The amount of codes that have been generated in the current window, which ends when
     * the current code expires. Capped by MAX_GENERATED_CODES.
     */
    @column({ type: 'integer' })
    generatedCount = 0;

    /**
     * The amount of times this unique code has been tried.
     */
    @column({ type: 'integer' })
    tries = 0;

    @column({ type: 'datetime' })
    expiresAt: Date;

    /**
     * createdAt behaves more like createdAt for verificationCode. Since every save is considered to have a new verificationCode
     */
    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    static CODE_LENGTH = 6;
    static MAX_TRIES = 9; // minus 0..MAX_TRIES_VARY

    /**
     * A new code resets the try counter, so the per-code MAX_TRIES only bounds guessing if the
     * amount of codes is bounded too: whoever can trigger a code (anyone who knows the email
     * address) could otherwise keep requesting new ones and walk the whole 6-digit space.
     * MAX_GENERATED_CODES * MAX_TRIES guesses are allowed before the current code expires.
     */
    static MAX_GENERATED_CODES = 5;

    async generateCode() {
        this.code = (
            (await randomInt(Math.pow(10, EmailVerificationCode.CODE_LENGTH))) + ''
        ).padStart(EmailVerificationCode.CODE_LENGTH, '0');
        this.token = bs58.encode(await randomBytes(100)).toLowerCase();
        this.generatedCount++;

        // Reset the real tries
        this.tries = 0;

        // Expire in 12 hours
        this.expiresAt = new Date(new Date().getTime() + 1000 * 60 * 60 * 12);
    }

    /**
     * Redeeming a code hands out a session, so an outstanding one survives the removal of
     * the credentials of an account.
     */
    static async clearFor(userId: string): Promise<void> {
        await this.delete().where('userId', userId).delete();
    }

    /**
     * Return true if this token is still valid (used for automatic polling in code view)
     */
    static async poll(organizationId: string | null, token: string): Promise<boolean> {
        const verificationCodes = await this.where(
            {
                token,
                organizationId: {
                    sign: 'IN',
                    value: [organizationId, null],
                },
            },
            { limit: 1 },
        );

        if (verificationCodes.length == 0) {
            return false; // = expired or invalid
        }

        const verificationCode = verificationCodes[0];

        if (verificationCode.token !== token) {
            // Safety check, is not possible
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Security check failed for verify: check MySQL optimization',
            });
            return false;
        }

        if (verificationCode.expiresAt < new Date()) {
            // Expired.
            // Can't expose this because that would expose a user enumeration attack
            // -> we'll include this expiry date in e-mails
            return false;
        }

        if (verificationCode.tries >= EmailVerificationCode.MAX_TRIES) {
            return false;
        }

        return true;
    }

    /**
     * We don't throw errors here, because we don't want to expose any information about the existance of the code.
     * We just expose if it is valid or not, nothing else
     * False = expired or invalid
     * Error => token okay, but too many attempts checking the code
     *
     */
    static async verify(
        organizationId: string | null,
        token: string,
        code: string,
    ): Promise<EmailVerificationCode | undefined> {
        if (code.length !== EmailVerificationCode.CODE_LENGTH) {
            return;
        }

        const verificationCodes = await this.where(
            {
                token,
                organizationId: {
                    sign: 'IN',
                    value: [organizationId, null],
                },
            },
            { limit: 1 },
        );

        if (verificationCodes.length == 0) {
            return; // = expired or invalid
        }

        const verificationCode = verificationCodes[0];

        if (verificationCode.token !== token) {
            // Safety check, is not possible
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Security check failed for verify: check MySQL optimization',
            });
            return;
        }

        if (verificationCode.expiresAt < new Date()) {
            // Expired.
            // Can't expose this because that would expose a user enumeration attack
            // -> we'll include this expiry date in e-mails
            return;
        }

        if (verificationCode.tries >= EmailVerificationCode.MAX_TRIES) {
            // We can saferly inform the user, because he is authenticated with the token
            throw new SimpleError({
                code: 'too_many_attempts',
                message: 'Too many attempts',
                human: $t('%GL'),
                statusCode: 429,
            });
        }

        // Claim the try atomically before comparing, so parallel guesses can't exceed MAX_TRIES
        const { changedRows } = await EmailVerificationCode.update()
            .where('id', verificationCode.id)
            .where('tries', '<', EmailVerificationCode.MAX_TRIES)
            .set('tries', SQL.calculation(SQL.column('tries')).add(readDynamicSQLExpression(1)))
            .update();

        if (changedRows === 0) {
            throw new SimpleError({
                code: 'too_many_attempts',
                message: 'Too many attempts',
                human: $t('%GL'),
                statusCode: 429,
            });
        }
        verificationCode.tries++;

        if (
            verificationCode.code === code ||
            (code === '111111' &&
                (STAMHOOFD.environment === 'development' || STAMHOOFD.environment === 'test'))
        ) {
            // Delete all remaining information!
            // To avoid leaving information about the existince of this user (tries)
            await verificationCode.delete();

            return verificationCode;
        }

        if (verificationCode.tries >= EmailVerificationCode.MAX_TRIES) {
            // We can saferly inform the user, because he is authenticated with the token
            throw new SimpleError({
                code: 'too_many_attempts',
                message: 'Too many attempts',
                human: $t('%GL'),
                statusCode: 429,
            });
        }
    }

    /**
     * Behaves like a real code for the requester (including reuse on repeated requests), but is not linked to a user, so it can never be redeemed.
     */
    static async createDecoy(
        organizationId: string | null,
        email: string,
    ): Promise<EmailVerificationCode> {
        const verificationCodes = await this.where(
            { userId: null, organizationId, email },
            { limit: 1 },
        );
        return await this.createOrReuse(verificationCodes[0], organizationId, null, email);
    }

    /**
     * Create or reuse a verification code for a given email address
     * If needed, it will update the code.
     * Use this method for sending only, not for verification!
     */
    static async createFor(user: User, email: string): Promise<EmailVerificationCode> {
        // TODO: make this constant time to avoid complex timing attacks (especially when under load)
        // Do we already have a verificationCode for this email?

        // Only user <-> organization binding is unique
        // Since, when changing email, we don't throw an error if it is use (user enumeration)
        // So multiple users should be able to request changing to a password, but only on validation should they fail
        // (or this should be noted in the verification email and accounts could be merged)
        const verificationCodes = await this.where({ userId: user.id }, { limit: 1 });
        return await this.createOrReuse(verificationCodes[0], user.organizationId, user.id, email);
    }

    private static async createOrReuse(
        existing: EmailVerificationCode | undefined,
        organizationId: string | null,
        userId: string | null,
        email: string,
    ): Promise<EmailVerificationCode> {
        let verificationCode: EmailVerificationCode;
        if (!existing) {
            verificationCode = new EmailVerificationCode();
            verificationCode.organizationId = organizationId;
            await verificationCode.generateCode();

            // Reset the real tries
            verificationCode.tries = 0;

            // Expire in 3 hours
            verificationCode.expiresAt = new Date(new Date().getTime() + 1000 * 60 * 60 * 3);
        } else {
            verificationCode = existing;
            const isExpired =
                verificationCode.expiresAt < new Date(new Date().getTime() - 15 * 60 * 1000);

            if (isExpired) {
                // The previous code can no longer be guessed, so a new window starts
                verificationCode.generatedCount = 0;
                await verificationCode.generateCode();
            } else if (
                verificationCode.email !== email ||
                verificationCode.tries >= EmailVerificationCode.MAX_TRIES
            ) {
                if (verificationCode.generatedCount >= EmailVerificationCode.MAX_GENERATED_CODES) {
                    // Both the real and the decoy flow run into this, so it doesn't expose
                    // whether the email address belongs to an account
                    throw new SimpleError({
                        code: 'too_many_attempts',
                        message: 'Too many codes requested for this email address',
                        human: $t('%GL'),
                        statusCode: 429,
                    });
                }

                await verificationCode.generateCode();
            }
        }

        verificationCode.email = email;
        verificationCode.userId = userId;

        // Always save email, code and token together. Otherwise two requests at the same time can
        // mix them up. Not tries: verify() updates those separately.
        verificationCode.forceSaveProperty('email');
        verificationCode.forceSaveProperty('code');
        verificationCode.forceSaveProperty('token');

        await verificationCode.save();
        return verificationCode;
    }
}
