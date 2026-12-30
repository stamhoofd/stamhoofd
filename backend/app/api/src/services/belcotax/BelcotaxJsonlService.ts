import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { BelcotaxJsonLine, RecordAnswer } from '@stamhoofd/structures';
import {
    BelcotaxDocument,
    BelcotaxFormat,
    FiscalOrganiser,
    FiscalOrganiserField,
    RecordAddressAnswer,
    RecordChooseOneAnswer,
    RecordTextAnswer,
} from '@stamhoofd/structures';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { createHash } from 'node:crypto';

import { BelcotaxSchemas } from './BelcotaxSchemas.js';

export type BelcotaxTemplateInput = {
    id: string;
    year: number;
    /**
     * The template-wide answers: organiser, contact person and certifier
     */
    fieldAnswers: Map<string, RecordAnswer>;
};

export type BelcotaxDocumentInput = {
    id: string;
    fieldAnswers: Map<string, RecordAnswer>;
};

export type BelcotaxIssue = {
    /**
     * Null when the issue is in the template-wide answers, which blocks every document of the template
     */
    documentId: string | null;
    /**
     * Id of the field to fix, when there is one
     */
    field: string | null;
    message: string;
    /**
     * The data passed our own checks but not the schema of FOD, so our mapping is wrong and not the data
     */
    isMappingError?: boolean;
};

/**
 * The lines of one document: its debtor, child and fiche. The hash also covers the resources every fiche refers to,
 * so a change of the organiser, contact person or certifier changes the hash of every fiche.
 */
export type BelcotaxFiche = {
    documentId: string;
    key: string;
    lines: BelcotaxJsonLine[];
    hash: string;
};

export type BelcotaxBuild = {
    /**
     * The contact person, the organiser and the certifier, in that order
     */
    resources: BelcotaxJsonLine[];
    /**
     * Only the documents without issues
     */
    fiches: BelcotaxFiche[];
    issues: BelcotaxIssue[];
};

/**
 * Schema version of fiche 281.86 per income year; FOD bumps it when the zones change.
 * 2026: the API of acceptance only knows version 3 and answers a 500 to version 2, with the same
 * zones for 281.86. FOD has not announced the version of production yet.
 */
const FICHE_86_VERSIONS = new Map<number, string>([[2026, '3']]);

const CERTIFICATION_TYPES = new Map<string, string>([
    ['exception', '0'],
    ['kind-en-gezin', '1'],
    ['authorities', '2'],
    ['foreign', '3'],
    ['schools', '4'],
]);

function getText(answers: Map<string, RecordAnswer>, id: string): string | null {
    const answer = answers.get(id);
    return answer instanceof RecordTextAnswer ? answer.value?.trim() || null : null;
}

function getAddress(answers: Map<string, RecordAnswer>, id: string) {
    const answer = answers.get(id);
    return answer instanceof RecordAddressAnswer ? answer.address : null;
}

function toIssues(check: () => void): BelcotaxIssue[] {
    try {
        check();
        return [];
    } catch (e) {
        const errors = isSimpleErrors(e) ? e.errors : isSimpleError(e) ? [e] : null;
        if (!errors) {
            throw e;
        }
        return errors.map((error) => ({
            documentId: null,
            field: error.field ?? null,
            message: error.getHuman(),
        }));
    }
}

/**
 * Builds the JSON lines of the fiscal certificates (fiche 281.86) of a template for the Belcotax API, from the answers
 * of the template and its documents only.
 */
export class BelcotaxJsonlService {
    static isSupportedYear(year: number): boolean {
        return FICHE_86_VERSIONS.has(year);
    }

    static get supportedYears(): number[] {
        return [...FICHE_86_VERSIONS.keys()];
    }

    /**
     * The problems in the template-wide answers, without building any document
     */
    static getTemplateIssues(template: BelcotaxTemplateInput): BelcotaxIssue[] {
        return this.buildResources(template).issues;
    }

    static build(
        template: BelcotaxTemplateInput,
        documents: BelcotaxDocumentInput[],
    ): BelcotaxBuild {
        const context = this.buildContext(template);
        const { resources, issues } = context;

        const fiches: BelcotaxFiche[] = [];
        for (const document of documents) {
            const fiche = this.buildFiche(template, context, document);

            if (fiche.issues.length > 0) {
                for (const issue of fiche.issues) {
                    issues.push({
                        documentId: document.id,
                        field: issue.field,
                        message: issue.message,
                    });
                }
                continue;
            }

            const [debtor, child, ficheLine] = fiche.lines;
            if (
                !BelcotaxSchemas.isValid('fiche86', ficheLine) ||
                !BelcotaxSchemas.isValid('person', debtor) ||
                !BelcotaxSchemas.isValid('person', child)
            ) {
                issues.push({
                    documentId: document.id,
                    field: null,
                    message: $t(
                        'Dit attest kan niet naar Belcotax verstuurd worden door een fout in Stamhoofd. Neem contact op met de helpdesk.',
                    ),
                    isMappingError: true,
                });
                continue;
            }

            fiches.push({
                documentId: document.id,
                key: fiche.key,
                lines: fiche.lines,
                hash: fiche.hash,
            });
        }

        return { resources, fiches, issues };
    }

    /**
     * Hashes the fiche of a document of this template, also of a document with issues: its hash usually differs from
     * the one of every fiche Belcotax could have accepted. An issue that leaves the lines unchanged (an invalid national
     * register number of a person identified by name and address) keeps it up to date, which is right because
     * Belcotax has those lines. Equal to the hash in `build`. What every fiche of the template shares is built once,
     * not for every document.
     */
    static hasher(template: BelcotaxTemplateInput): (document: BelcotaxDocumentInput) => string {
        const context = this.buildContext(template);
        return (document) => this.buildFiche(template, context, document).hash;
    }

    /**
     * The line that cancels the fiche with this key in Belcotax
     */
    static buildCancellation(ficheKey: string): BelcotaxJsonLine {
        const line = { $s: 'urn:f:x:1', k: ficheKey };
        if (!BelcotaxSchemas.isValid('deleteFiche', line)) {
            throw new Error('Invalid key for a Belcotax cancellation');
        }
        return line;
    }

    /**
     * The resources first: a fiche can only refer to a resource on an earlier line
     */
    static toJsonl(
        resources: BelcotaxJsonLine[],
        fiches: BelcotaxFiche[],
        cancellations: BelcotaxJsonLine[] = [],
    ): string {
        const lines = [...resources, ...fiches.flatMap((fiche) => fiche.lines), ...cancellations];
        return lines.map((line) => JSON.stringify(line)).join('\n') + '\n';
    }

    private static buildContext(template: BelcotaxTemplateInput) {
        const version = FICHE_86_VERSIONS.get(template.year);
        if (version === undefined) {
            throw new Error(`Belcotax is not supported for income year ${template.year}`);
        }
        return { version, ...this.buildResources(template) };
    }

    private static buildFiche(
        template: BelcotaxTemplateInput,
        context: ReturnType<typeof BelcotaxJsonlService.buildContext>,
        document: BelcotaxDocumentInput,
    ) {
        const { version, organiser, contact, certification, resources } = context;
        const key = BelcotaxDocument.ficheKey(template.year, document.id);
        const built = BelcotaxDocument.build(key, document.fieldAnswers);

        const fiche: BelcotaxJsonLine = {
            $s: `urn:f:d:${template.year}:86:${version}:nl`,
            k: key,
            d: organiser['k'],
            b: built.debtor['k'],
            childRef: built.child['k'],
            c: contact['k'],
            4101: built.period ? [built.period] : [],
            ...(certification.code !== null ? { 2031: certification.code } : {}),
            ...(certification.line ? { certRef: certification.line['k'] } : {}),
        };
        const lines = [built.debtor, built.child, fiche];
        return { key, lines, issues: built.issues, hash: this.hash([...resources, ...lines]) };
    }

    /**
     * The contact person, organiser and certifier do not depend on the schema version of the fiche
     */
    private static buildResources(template: BelcotaxTemplateInput) {
        const answers = template.fieldAnswers;
        const issues: BelcotaxIssue[] = [];
        const contact = this.buildContact(template.id, answers, issues);
        const organiser = this.buildOrganiser(template.id, answers, issues);
        const certification = this.buildCertification(template.id, answers, issues);
        const resources = [contact, organiser, ...(certification.line ? [certification.line] : [])];
        return { contact, organiser, certification, resources, issues };
    }

    private static hash(lines: BelcotaxJsonLine[]): string {
        return createHash('sha256').update(JSON.stringify(lines)).digest('hex');
    }

    private static buildOrganiser(
        templateId: string,
        answers: Map<string, RecordAnswer>,
        issues: BelcotaxIssue[],
    ): BelcotaxJsonLine {
        const name = BelcotaxFormat.clean(getText(answers, FiscalOrganiserField.CompanyName), 255);
        const line: BelcotaxJsonLine = {
            $s: 'urn:r:d:o:1:nl',
            k: `${BelcotaxFormat.keyPrefix}-org-${templateId}`,
            n: { nl: name },
        };
        const templateIssues: BelcotaxIssue[] = [];
        if (!name) {
            templateIssues.push({
                documentId: null,
                field: FiscalOrganiserField.CompanyName,
                message: $t(
                    'Vul de naam van de organisator in bij de instellingen van de fiscale attesten.',
                ),
            });
        }

        const givenCompanyNumber = FiscalOrganiser.getCompanyNumber(answers);
        const companyNumber = BelcotaxFormat.normalizeCompanyNumber(givenCompanyNumber);
        if (companyNumber) {
            line['i'] = { cbein: companyNumber };
        } else if (givenCompanyNumber) {
            templateIssues.push({
                documentId: null,
                field: FiscalOrganiserField.CompanyNumber,
                message: $t(
                    'Het ondernemingsnummer van de organisator klopt niet. Een ondernemingsnummer heeft 10 cijfers, bijvoorbeeld 0123.456.789.',
                ),
            });
        }

        const address = getAddress(answers, FiscalOrganiserField.CompanyAddress);
        const addressLine = BelcotaxFormat.buildAddress(address);
        if (addressLine) {
            line['a'] = addressLine;
        }
        if (!givenCompanyNumber) {
            templateIssues.push(...toIssues(() => FiscalOrganiser.validateAddress(answers)));
            if (address && !BelcotaxFormat.hasNisCountryCode(address.country)) {
                templateIssues.push({
                    documentId: null,
                    field: FiscalOrganiserField.CompanyAddress,
                    message: $t(
                        'Belcotax kent het land van het adres van de organisator niet. Zonder ondernemingsnummer kan je de attesten dan niet naar Belcotax versturen.',
                    ),
                });
            }
        }

        if (templateIssues.length === 0 && !BelcotaxSchemas.isValid('organisation', line)) {
            templateIssues.push({
                documentId: null,
                field: null,
                message: $t(
                    'De gegevens van de organisator kunnen niet naar Belcotax verstuurd worden door een fout in Stamhoofd. Neem contact op met de helpdesk.',
                ),
                isMappingError: true,
            });
        }
        issues.push(...templateIssues);
        return line;
    }

    private static buildContact(
        templateId: string,
        answers: Map<string, RecordAnswer>,
        issues: BelcotaxIssue[],
    ): BelcotaxJsonLine {
        const line: BelcotaxJsonLine = {
            $s: 'urn:r:d:c:1:nl',
            k: `${BelcotaxFormat.keyPrefix}-contact-${templateId}`,
            e: getText(answers, FiscalOrganiserField.Email) ?? '',
            l: 'nl',
        };
        const firstName = BelcotaxFormat.clean(
            getText(answers, FiscalOrganiserField.ContactFirstName),
            50,
        );
        const lastName = BelcotaxFormat.clean(
            getText(answers, FiscalOrganiserField.ContactLastName),
            50,
        );
        if (firstName) {
            line['fn'] = [firstName];
        }
        if (lastName) {
            line['ln'] = [lastName];
        }
        const phoneText = getText(answers, FiscalOrganiserField.Phone);
        const phone = phoneText ? parsePhoneNumberFromString(phoneText, 'BE') : undefined;
        if (phone?.isValid()) {
            // Mobile numbers have 9 digits. The first digit does not tell: landlines in Liege also start with a 4
            const isBelgianLandline =
                phone.countryCallingCode === '32' && phone.nationalNumber.length === 8;
            line['p'] = isBelgianLandline ? { l: phone.number } : { m: phone.number };
        }

        const contactIssues = toIssues(() => FiscalOrganiser.validateContact(answers));
        if (contactIssues.length === 0 && !BelcotaxSchemas.isValid('contact', line)) {
            // The schema only adds a pattern for the e-mail address to what we check ourselves
            contactIssues.push({
                documentId: null,
                field: FiscalOrganiserField.Email,
                message: $t(
                    'Belcotax aanvaardt het e-mailadres van de contactpersoon niet. Kijk het na bij de instellingen van de fiscale attesten.',
                ),
            });
        }
        issues.push(...contactIssues);
        return line;
    }

    /**
     * The instance that certifies the childcare (zone 2031) is the same for every document of the template
     */
    private static buildCertification(
        templateId: string,
        answers: Map<string, RecordAnswer>,
        issues: BelcotaxIssue[],
    ): { code: string | null; line: BelcotaxJsonLine | null } {
        const answer = answers.get('certification.type');
        const type =
            answer instanceof RecordChooseOneAnswer ? answer.selectedChoice?.id : undefined;
        const code = type !== undefined ? (CERTIFICATION_TYPES.get(type) ?? null) : null;
        if (code === null) {
            issues.push({
                documentId: null,
                field: 'certification.type',
                message: $t(
                    'Kies bij de instellingen van de fiscale attesten door wie de opvang erkend of gecontroleerd wordt.',
                ),
            });
            return { code: null, line: null };
        }
        if (code === '0') {
            return { code, line: null };
        }

        const certificationIssues: BelcotaxIssue[] = [];
        const name = BelcotaxFormat.clean(getText(answers, 'certification.name'), 255);
        if (!name) {
            certificationIssues.push({
                documentId: null,
                field: 'certification.name',
                message: $t('Vul de naam in van de instantie die de opvang erkent of controleert.'),
            });
        }
        const line: BelcotaxJsonLine = {
            $s: 'urn:r:d:o:1:nl',
            k: `${BelcotaxFormat.keyPrefix}-cert-${templateId}`,
            n: { nl: name },
        };
        const givenCompanyNumber = getText(answers, 'certification.companyNumber');
        const companyNumber = BelcotaxFormat.normalizeCompanyNumber(givenCompanyNumber);
        if (companyNumber) {
            line['i'] = { cbein: companyNumber };
        } else if (givenCompanyNumber) {
            certificationIssues.push({
                documentId: null,
                field: 'certification.companyNumber',
                message: $t(
                    'Het ondernemingsnummer van de instantie die de opvang erkent of controleert klopt niet. Een ondernemingsnummer heeft 10 cijfers, bijvoorbeeld 0123.456.789.',
                ),
            });
        }
        const givenAddress = getAddress(answers, 'certification.address');
        const address = BelcotaxFormat.buildAddress(givenAddress);
        if (address) {
            line['a'] = address;
        }
        // The same rule as for the organiser (zone 2.032 in our copy of the schema): an organisation without company
        // number needs a full address
        if (
            !givenCompanyNumber &&
            givenAddress &&
            !BelcotaxFormat.hasNisCountryCode(givenAddress.country)
        ) {
            certificationIssues.push({
                documentId: null,
                field: 'certification.address',
                message: $t(
                    'Belcotax kent het land van het adres van de instantie die de opvang erkent of controleert niet. Zonder ondernemingsnummer kan je de attesten dan niet naar Belcotax versturen.',
                ),
            });
        } else if (!givenCompanyNumber && !BelcotaxFormat.isCompleteAddress(address)) {
            certificationIssues.push({
                documentId: null,
                field: 'certification.address',
                message: $t(
                    'Vul het volledige adres in van de instantie die de opvang erkent of controleert (straat, postcode, gemeente en land), of haar ondernemingsnummer.',
                ),
            });
        }

        if (certificationIssues.length === 0 && !BelcotaxSchemas.isValid('organisation', line)) {
            certificationIssues.push({
                documentId: null,
                field: null,
                message: $t(
                    'De gegevens van de instantie die de opvang erkent of controleert kunnen niet naar Belcotax verstuurd worden door een fout in Stamhoofd. Neem contact op met de helpdesk.',
                ),
                isMappingError: true,
            });
        }
        issues.push(...certificationIssues);
        return { code, line };
    }
}
