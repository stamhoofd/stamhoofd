import * as pkijs from 'pkijs';

import { toArrayBuffer } from './Bytes.js';

/** Identifies the X.509 subject attribute the verifier compares with the policy's organization identifier. */
export const ORGANIZATION_IDENTIFIER_OID = '2.5.4.97';

/** Identifies the X.509 extension that declares whether the certificate belongs to a certificate authority. */
export const BASIC_CONSTRAINTS_OID = '2.5.29.19';

/**
 * Converts standard Base64 to the original bytes. Strip any PEM header and
 * footer before passing the encoded body to this function.
 */
export function decodeBase64(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
}

/** Encodes bytes as standard Base64 with padding and no line breaks. */
export function encodeBase64(bytes: Uint8Array): string {
    let binary = '';

    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }

    return btoa(binary);
}

/**
 * Reads a single X.509 certificate from PEM text. It strips the armor and
 * whitespace before parsing the Base64 body.
 */
export function parsePemCertificate(pem: string): pkijs.Certificate {
    const base64 = pem.replace(/-----[^-]*-----/g, '').replace(/\s+/g, '');

    return pkijs.Certificate.fromBER(toArrayBuffer(decodeBase64(base64)));
}

/**
 * Returns the Base64-encoded SHA-256 hash of the certificate's SubjectPublicKeyInfo.
 * This is the format used for the root and intermediate pins in a PDF signature policy.
 * Certificates carrying the same encoded public key information produce the same hash.
 */
export async function getSpkiHash(certificate: pkijs.Certificate): Promise<string> {
    const spki = new Uint8Array(certificate.subjectPublicKeyInfo.toSchema().toBER(false));
    const digest = await pkijs.getCrypto(true).digest('SHA-256', toArrayBuffer(spki));

    return encodeBase64(new Uint8Array(digest));
}

/**
 * Checks the certificate's Basic Constraints for the certificate authority flag.
 * Unreadable Basic Constraints are treated as a CA so the verifier cannot accept
 * that certificate as a document signer.
 */
export function isCertificateAuthority(certificate: pkijs.Certificate): boolean {
    for (const extension of certificate.extensions ?? []) {
        if (extension.extnID !== BASIC_CONSTRAINTS_OID) {
            continue;
        }

        const parsed: unknown = extension.parsedValue;

        if (!(parsed instanceof pkijs.BasicConstraints)) {
            return true;
        }

        if ('parsingError' in parsed && typeof parsed.parsingError === 'string') {
            return true;
        }

        if (parsed.cA === true) {
            return true;
        }
    }

    return false;
}

/**
 * The one value the subject holds for this attribute, or null. A subject that names the attribute
 * twice has no single answer, so it gets none: taking the first of two would let the value this is
 * compared against sit beside another the comparison never sees.
 */
export function getSubjectAttribute(certificate: pkijs.Certificate, oid: string): string | null {
    const attributes = certificate.subject.typesAndValues.filter(entry => entry.type === oid);

    if (attributes.length !== 1) {
        return null;
    }

    const value: unknown = attributes[0].value.valueBlock.value;

    return typeof value === 'string' ? value : null;
}
