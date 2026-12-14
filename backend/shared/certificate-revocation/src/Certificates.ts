import * as pkijs from 'pkijs';

const BASIC_CONSTRAINTS_OID = '2.5.29.19';

/**
 * Whether the certificate says it is a certificate authority: one that may issue other certificates,
 * as opposed to one that signs documents. A certificate whose answer cannot be read counts as one.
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
 * The one value the subject of the certificate holds for this attribute, or null when it holds none
 * or several.
 */
export function getSubjectAttribute(certificate: pkijs.Certificate, oid: string): string | null {
    const attributes = certificate.subject.typesAndValues.filter((entry) => entry.type === oid);

    if (attributes.length !== 1) {
        return null;
    }

    const value: unknown = attributes[0].value.valueBlock.value;

    return typeof value === 'string' ? value : null;
}
