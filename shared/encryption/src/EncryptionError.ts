/**
 * - `invalid_input`: a parameter is missing, malformed or does not have the expected length.
 * - `unsupported_algorithm`: the algorithm id or ciphertext version is unknown to this version of the package.
 * - `data_too_large`: the data is larger than `MAX_DATA_LENGTH`.
 * - `decryption_failed`: wrong key, wrong associated data, or the stored value was changed. These
 *   cannot be told apart.
 */
export type EncryptionErrorCode =
    | 'invalid_input'
    | 'unsupported_algorithm'
    | 'data_too_large'
    | 'decryption_failed';

/**
 * The only error this package throws on purpose. Messages never contain key material or data.
 */
export class EncryptionError extends Error {
    readonly code: EncryptionErrorCode;

    constructor(code: EncryptionErrorCode, message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = 'EncryptionError';
        this.code = code;
    }
}
