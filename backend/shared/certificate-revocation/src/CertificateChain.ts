import * as pkijs from 'pkijs';
import { getSubjectAttribute } from './Certificates.js';
import type { CertificateAndIssuer } from './Revocation.js';

const COMMON_NAME_OID = '2.5.4.3';

/**
 * The anchor is left out: it is pinned by the hash of its public key rather than looked up.
 *
 * The path has to be the one the signature was validated against. The certificate set of a signature
 * container is not covered by that signature, so reading a chain back out of it by subject name
 * would pick whichever certificate carries the right name rather than the one that signed.
 */
export function toCertificateChain(certificatePathRaw: Uint8Array[]): CertificateAndIssuer[] {
    const certificatePath = certificatePathRaw.map((der) =>
        pkijs.Certificate.fromBER(new Uint8Array(der)),
    );
    const chain: CertificateAndIssuer[] = [];

    for (let index = 0; index + 1 < certificatePath.length; index++) {
        const certificate = certificatePath[index];

        chain.push({
            certificate,
            issuer: certificatePath[index + 1],
            name: getSubjectAttribute(certificate, COMMON_NAME_OID) ?? 'unnamed certificate',
        });
    }

    return chain;
}
