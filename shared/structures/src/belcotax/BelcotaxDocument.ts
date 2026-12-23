import { countDays, DataValidator, Formatter } from '@stamhoofd/utility';

import type { RecordAnswer } from '../members/records/RecordAnswer.js';
import {
    RecordAddressAnswer,
    RecordDateAnswer,
    RecordIntegerAnswer,
    RecordPriceAnswer,
    RecordTextAnswer,
} from '../members/records/RecordAnswer.js';
import type { BelcotaxAddressLike, BelcotaxJsonLine } from './BelcotaxFormat.js';
import { BelcotaxFormat } from './BelcotaxFormat.js';

/**
 * Something in the answers of one fiscal certificate that Belcotax would refuse
 */
export type BelcotaxDocumentIssue = {
    /**
     * Id of the field to fix, e.g. 'debtor.nationalRegisterNumber'
     */
    field: string;
    message: string;
};

export type BelcotaxDocumentLines = {
    debtor: BelcotaxJsonLine;
    child: BelcotaxJsonLine;
    /**
     * Zone 4101 of the fiche, null when the period cannot be sent
     */
    period: BelcotaxJsonLine | null;
    issues: BelcotaxDocumentIssue[];
};

/**
 * Belcotax checks this pattern on top of the check digit, so a number with an impossible month is refused as well
 */
const SSIN_PATTERN =
    /^\d{2}(?:0\d|1[0-2]|2\d|3[0-2]|4\d|5[0-2])(?:[0-2]\d|3[01])\d{3}(?:[0-8]\d|9[0-7])$/;

type Person = {
    prefix: 'debtor' | 'member';
    firstName: string | undefined;
    lastName: string | undefined;
    nationalRegisterNumber: string;
    birthDay: Date | null;
    address: BelcotaxAddressLike | null;
};

function getText(answers: Map<string, RecordAnswer>, id: string): string | null {
    const answer = answers.get(id);
    return answer instanceof RecordTextAnswer ? answer.value : null;
}

function getAddress(answers: Map<string, RecordAnswer>, id: string): BelcotaxAddressLike | null {
    const answer = answers.get(id);
    return answer instanceof RecordAddressAnswer ? answer.address : null;
}

function getDate(answers: Map<string, RecordAnswer>, id: string): Date | null {
    const answer = answers.get(id);
    return answer instanceof RecordDateAnswer ? answer.dateValue : null;
}

function getNumber(answers: Map<string, RecordAnswer>, id: string): number | null {
    const answer = answers.get(id);
    return answer instanceof RecordPriceAnswer || answer instanceof RecordIntegerAnswer
        ? answer.value
        : null;
}

function getPerson(answers: Map<string, RecordAnswer>, prefix: Person['prefix']): Person {
    return {
        prefix,
        firstName: BelcotaxFormat.clean(getText(answers, `${prefix}.firstName`), 50),
        lastName: BelcotaxFormat.clean(getText(answers, `${prefix}.lastName`), 50),
        nationalRegisterNumber: BelcotaxFormat.digits(
            getText(answers, `${prefix}.nationalRegisterNumber`),
        ),
        birthDay: getDate(answers, `${prefix}.birthDay`),
        address: getAddress(answers, `${prefix}.address`),
    };
}

/**
 * The part of fiche 281.86 that differs per fiscal certificate: its debtor, its child and the period with the amount.
 * The checks run on the answers of the document, so they can run whenever a document is built or shown, long before
 * the certificates are sent to Belcotax.
 */
export class BelcotaxDocument {
    /**
     * The key of the fiche of a document. Its debtor and child get the same key with -b and -c.
     */
    static ficheKey(year: number, documentId: string) {
        return `${BelcotaxFormat.keyPrefix}-${year}-${documentId}`;
    }

    static isValidNationalRegisterNumber(digits: string) {
        return SSIN_PATTERN.test(digits) && DataValidator.verifyBelgianNationalNumber(digits);
    }

    static getIssues(answers: Map<string, RecordAnswer>): BelcotaxDocumentIssue[] {
        return this.build('', answers).issues;
    }

    static build(ficheKey: string, answers: Map<string, RecordAnswer>): BelcotaxDocumentLines {
        const issues: BelcotaxDocumentIssue[] = [];
        const debtor = getPerson(answers, 'debtor');
        const child = getPerson(answers, 'member');

        const debtorLine = this.buildPerson(`${ficheKey}-b`, debtor, issues);
        const childLine = this.buildPerson(`${ficheKey}-c`, child, issues);

        if (
            debtor.nationalRegisterNumber &&
            debtor.nationalRegisterNumber === child.nationalRegisterNumber &&
            this.isValidNationalRegisterNumber(debtor.nationalRegisterNumber)
        ) {
            issues.push({
                field: 'member.nationalRegisterNumber',
                message: $t(
                    'Het kind en de schuldenaar hebben hetzelfde rijksregisternummer. Vul bij elk zijn eigen rijksregisternummer in.',
                ),
            });
        }

        const period = this.buildPeriod(answers, issues);
        return { debtor: debtorLine, child: childLine, period, issues };
    }

    /**
     * Belcotax identifies a person by the national register number, or else by the name and the full address (and
     * the birth day for the child).
     */
    private static buildPerson(
        key: string,
        person: Person,
        issues: BelcotaxDocumentIssue[],
    ): BelcotaxJsonLine {
        const isChild = person.prefix === 'member';
        const line: BelcotaxJsonLine = { $s: 'urn:r:d:p:1:nl', k: key };

        const hasNationalRegisterNumber = this.isValidNationalRegisterNumber(
            person.nationalRegisterNumber,
        );
        if (hasNationalRegisterNumber) {
            line['i'] = { ssin: person.nationalRegisterNumber };
        } else if (person.nationalRegisterNumber) {
            issues.push({
                field: `${person.prefix}.nationalRegisterNumber`,
                message: isChild
                    ? $t(
                          'Het rijksregisternummer van het kind klopt niet. Kijk het na of maak het veld leeg.',
                      )
                    : $t(
                          'Het rijksregisternummer van de schuldenaar klopt niet. Kijk het na of maak het veld leeg.',
                      ),
            });
        }

        if (person.firstName) {
            line['fn'] = [person.firstName];
        }
        if (person.lastName) {
            line['ln'] = [person.lastName];
        }
        if (isChild && person.birthDay) {
            line['bd'] = Formatter.dateIso(person.birthDay);
        }
        const address = BelcotaxFormat.buildAddress(person.address);
        if (address) {
            line['a'] = address;
        }

        if (hasNationalRegisterNumber || person.nationalRegisterNumber) {
            return line;
        }

        if (!person.firstName || !person.lastName) {
            issues.push({
                field: `${person.prefix}.${person.firstName ? 'lastName' : 'firstName'}`,
                message: isChild
                    ? $t(
                          'Vul de voornaam en achternaam van het kind in, of zijn rijksregisternummer.',
                      )
                    : $t(
                          'Vul de voornaam en achternaam van de schuldenaar in, of zijn rijksregisternummer.',
                      ),
            });
        }
        if (isChild && !person.birthDay) {
            issues.push({
                field: 'member.birthDay',
                message: $t('Vul de geboortedatum van het kind in, of zijn rijksregisternummer.'),
            });
        }
        if (person.address && !BelcotaxFormat.hasNisCountryCode(person.address.country)) {
            issues.push({
                field: `${person.prefix}.address`,
                message: isChild
                    ? $t(
                          'Belcotax kent het land van het adres van het kind niet. Vul daarom zijn rijksregisternummer in.',
                      )
                    : $t(
                          'Belcotax kent het land van het adres van de schuldenaar niet. Vul daarom zijn rijksregisternummer in.',
                      ),
            });
        } else if (!BelcotaxFormat.isCompleteAddress(address)) {
            issues.push({
                field: `${person.prefix}.address`,
                message: isChild
                    ? $t(
                          'Vul het volledige adres van het kind in (straat, postcode en gemeente), of zijn rijksregisternummer.',
                      )
                    : $t(
                          'Vul het volledige adres van de schuldenaar in (straat, postcode en gemeente), of zijn rijksregisternummer.',
                      ),
            });
        }
        return line;
    }

    private static buildPeriod(
        answers: Map<string, RecordAnswer>,
        issues: BelcotaxDocumentIssue[],
    ): BelcotaxJsonLine | null {
        const startDate = getDate(answers, 'registration.startDate');
        const endDate = getDate(answers, 'registration.endDate');
        if (!startDate || !endDate) {
            issues.push({
                field: startDate ? 'registration.endDate' : 'registration.startDate',
                message: $t(
                    'De begin- of einddatum van de opvang ontbreekt. Vul die in bij de inschrijving of de groep.',
                ),
            });
            return null;
        }
        if (startDate.getTime() > endDate.getTime()) {
            issues.push({
                field: 'registration.endDate',
                message: $t('De einddatum van de opvang ligt voor de begindatum.'),
            });
            return null;
        }
        const maximumDays = countDays(startDate, endDate);
        const days = getNumber(answers, 'registration.days') ?? maximumDays;
        if (!Number.isInteger(days) || days < 1 || days > maximumDays) {
            issues.push({
                field: 'registration.days',
                message: $t(
                    'Het aantal opvangdagen moet minstens 1 zijn en mag niet groter zijn dan het aantal dagen tussen de begin- en einddatum.',
                ),
            });
            return null;
        }
        const amount = BelcotaxFormat.euros(getNumber(answers, 'registration.price') ?? 0);
        if (amount <= 0) {
            issues.push({
                field: 'registration.price',
                message: $t('Het bedrag op het attest moet hoger zijn dan 0 euro.'),
            });
            return null;
        }
        // The daily rate (2111) is optional and rounded on its own, so days x rate would not add up to the total
        return {
            2055: Formatter.dateIso(startDate),
            2056: Formatter.dateIso(endDate),
            2110: days,
            2060: amount,
        };
    }
}
