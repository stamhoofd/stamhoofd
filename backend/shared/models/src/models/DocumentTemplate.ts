import { logs, SeverityNumber } from '@opentelemetry/api';
import { column } from '@stamhoofd/node-database';
import { SimpleError } from '@stamhoofd/common-errors';
import { QueueHandler } from '@stamhoofd/queues';
import type { MemberDetails, Parent, RecordAnswer } from '@stamhoofd/structures';
import {
    BalanceItemStatus,
    BelcotaxDocument,
    DocumentData,
    DocumentPrivateSettings,
    DocumentSettings,
    DocumentStatus,
    DocumentTemplatePrivate,
    FiscalOrganiser,
    GroupType,
    NationalRegisterNumberOptOut,
    RecordAddressAnswer,
    RecordAnswerDecoder,
    RecordCategory,
    RecordDateAnswer,
    RecordPriceAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
} from '@stamhoofd/structures';
import { countDays, FiscalDocumentYearHelper, Formatter, Sorter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import { QueryableModel } from '@stamhoofd/node-sql';
import { BalanceItem } from './BalanceItem.js';
import { Document } from './Document.js';
import { Group } from './Group.js';
import type { RegistrationWithMember } from './Member.js';
import { Member } from './Member.js';
import { Registration } from './Registration.js';
import { User } from './User.js';

const logger = logs.getLogger('@stamhoofd/models');

export interface DocumentDebtor {
    debtor: Parent;
    missingData: boolean;
}

/**
 * One of the documents of a certificate that is split between multiple debtors
 */
export interface DocumentSplit {
    debtor: DocumentDebtor;
    count: number;
    index: number;
}

type RegistrationBalance = Awaited<ReturnType<typeof BalanceItem.getForRegistration>>;

/**
 * The days a registration is certified for; `certifiedDays` is only set when that is less than the whole registration
 */
interface CertifiedPeriod {
    startDate: Date | null;
    endDate: Date | null;
    certifiedDays: number | null;
    totalDays: number | null;
}

function roundToCent(price: number): number {
    return Math.round(price / 100) * 100;
}

/**
 * The family points at the parents whose name the certificate has to carry, so once any parent is
 * marked we never fall back to a parent they did not choose - not even when that parent opted out
 * of giving a national register number. Every marked parent receives their own document.
 * Returns an empty list when the family has not answered at all.
 */
export function getTaxDependentDebtors(parents: Parent[]): DocumentDebtor[] {
    return parents
        .filter((p) => p.isMemberTaxDependent === true)
        .map((debtor) => ({
            debtor,
            missingData:
                !debtor.nationalRegisterNumber ||
                debtor.nationalRegisterNumber === NationalRegisterNumberOptOut,
        }));
}

/**
 * Splits an amount over `count` documents in whole cents (prices carry two extra decimals);
 * the remaining cents and any sub-cent rest go to the first documents so the shares add up to the total.
 */
export function splitPrice(total: number, count: number, index: number): number {
    const cent = 100;
    const cents = Math.floor(total / cent);
    const base = Math.floor(cents / count);
    const remainder = cents - base * count;
    const share = (base + (index < remainder ? 1 : 0)) * cent;
    return index === 0 ? share + (total - cents * cent) : share;
}

export class DocumentTemplate extends QueryableModel {
    static table = 'document_templates';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    /**
     * The HTML that is used to generate the PDF
     */
    @column({ type: 'string' })
    html: string;

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string' })
    status = DocumentStatus.Draft;

    @column({ type: 'boolean' })
    isLocked = false;

    @column({ type: 'boolean' })
    updatesEnabled = true;

    /**
     * Settings of the smart document. This information is public
     */
    @column({ type: 'json', decoder: DocumentSettings })
    settings: DocumentSettings;

    /**
     *
     */
    @column({ type: 'json', decoder: DocumentPrivateSettings })
    privateSettings: DocumentPrivateSettings;

    @column({ type: 'integer' })
    year: number;

    @column({ type: 'datetime' })
    createdAt: Date = new Date();

    @column({
        type: 'datetime',
        nullable: true,
        beforeSave() {
            if (this.publishedAt === null) {
                if (this.status === DocumentStatus.Published) {
                    // set published at if published
                    return new Date();
                }

                return null;
            }

            if (this.status === DocumentStatus.Draft) {
                // remove published at if draft
                return null;
            }

            return this.publishedAt;
        },
    })
    publishedAt: Date | null = null;

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;

    /**
     * Set when a published template that still updates its documents is deleted. Its documents are kept as they
     * are, but members no longer see them and nothing rebuilds them.
     */
    @column({ type: 'datetime', nullable: true })
    deletedAt: Date | null = null;

    /**
     * Incomplete certificates that are not sent to Belcotax, when the administrators were last told about them. A
     * new mail only goes out when there are more.
     */
    @column({ type: 'integer', nullable: true })
    belcotaxMailedProblemCount: number | null = null;

    /**
     * Certificates of this template that waited for a working Belcotax connection, when the administrators were last
     * asked to connect again. Added up over the templates that share a connection.
     */
    @column({ type: 'integer', nullable: true })
    belcotaxMailedConnectionProblemCount: number | null = null;

    override save(
        options?: Parameters<QueryableModel['save']>[0] & { forceSave?: boolean },
    ): Promise<boolean> {
        if (!options?.forceSave && this.isLocked) {
            throw new SimpleError({
                code: 'locked',
                message: 'Document template is locked',
                human: $t('%1Uc'),
            });
        }

        return super.save(options);
    }

    getPrivateStructure() {
        return DocumentTemplatePrivate.create(this);
    }

    /**
     * Members only see the documents of a published template that is not deleted. They see incomplete documents so they can complete
     * their data, which is pointless once the template no longer updates its documents.
     */
    isDocumentVisibleToMembers(document: Document) {
        if (this.status !== DocumentStatus.Published || this.deletedAt) {
            return false;
        }
        if (document.status === DocumentStatus.MissingData) {
            return this.updatesEnabled;
        }
        return document.status === DocumentStatus.Published;
    }

    /**
     * Still do an update when answers are locked
     */
    async updateAnswers(document: Document) {
        // Add global answers (same for each document)
        for (const answer of this.settings.fieldAnswers.values()) {
            // todo: check duplicate
            answer.reviewedAt = null;
            document.data.fieldAnswers.set(answer.settings.id, answer);
        }
    }

    hasDebtorFields() {
        return this.privateSettings.templateDefinition.documentFieldCategories
            .flatMap((c) => c.getAllRecords())
            .some((s) => s.id.startsWith('debtor.'));
    }

    /**
     * The parents the certificate has to be issued to. Empty when the template has no debtor fields,
     * multiple when the family marked more than one parent as having the member tax dependent.
     */
    async getDebtors(
        registration: RegistrationWithMember,
        balanceItems: BalanceItem[],
    ): Promise<DocumentDebtor[]> {
        if (!this.hasDebtorFields()) {
            return [];
        }

        const parents = registration.member.details.parents;
        const taxDependentDebtors = getTaxDependentDebtors(parents);
        if (taxDependentDebtors.length > 0) {
            return taxDependentDebtors;
        }

        const parentsWithNRN = parents.filter(
            (p) =>
                p.nationalRegisterNumber !== NationalRegisterNumberOptOut &&
                p.nationalRegisterNumber,
        );
        let debtor: Parent | undefined = parentsWithNRN[0] ?? parents[0];
        if (parentsWithNRN.length > 1) {
            for (const balanceItem of balanceItems) {
                if (
                    balanceItem &&
                    balanceItem.userId &&
                    balanceItem.priceOpen === 0 &&
                    balanceItem.status === BalanceItemStatus.Due
                ) {
                    const user = await User.getByID(balanceItem.userId);
                    if (user) {
                        const parent = parentsWithNRN.find((p) => p.hasEmail(user.email));

                        if (parent) {
                            debtor = parent;
                            break;
                        }

                        if (!debtor.nationalRegisterNumber) {
                            const parent = parents.find((p) => p.hasEmail(user.email));
                            if (parent) {
                                debtor = parent;
                            }
                        }
                    }
                }
            }
        }

        return debtor ? [{ debtor, missingData: false }] : [];
    }

    private getMaxAgeFor(details: MemberDetails): number | null {
        if (this.settings.maxAge === null) {
            return null;
        }
        if (this.settings.maxAgeSevereDisability && details.severeDisability?.value) {
            return this.settings.maxAgeSevereDisability;
        }
        return this.settings.maxAge;
    }

    /**
     * A certificate only covers the days the member is young enough: when the birthday that makes the member
     * too old falls inside the registration, the certified period ends the day before that birthday.
     */
    getCertifiedPeriod(
        registration: RegistrationWithMember,
        group: Group | undefined,
    ): CertifiedPeriod {
        const startDate = registration.startDate ?? group?.settings?.startDate ?? null;
        const endDate = registration.endDate ?? group?.settings?.endDate ?? null;
        const untrimmed: CertifiedPeriod = {
            startDate,
            endDate,
            certifiedDays: null,
            totalDays: null,
        };

        const maxAge = this.getMaxAgeFor(registration.member.details);
        const birthDay = registration.member.details.birthDay;
        if (maxAge === null || !birthDay || !startDate || !endDate) {
            return untrimmed;
        }

        const tooOldFrom = Formatter.luxon(birthDay)
            .plus({ years: maxAge + 1 })
            .startOf('day');
        if (
            tooOldFrom <= Formatter.luxon(startDate).startOf('day') ||
            tooOldFrom > Formatter.luxon(endDate).startOf('day')
        ) {
            return untrimmed;
        }

        const lastDay = tooOldFrom.minus({ days: 1 });
        const certifiedEndDate = Formatter.luxon(endDate)
            .set({ year: lastDay.year, month: lastDay.month, day: lastDay.day })
            .toJSDate();
        return {
            startDate,
            endDate: certifiedEndDate,
            certifiedDays: countDays(startDate, certifiedEndDate),
            totalDays: countDays(startDate, endDate),
        };
    }

    /**
     * Returns answers keyed by template field ID for a registration. Built-in defaults are looked up by
     * linked-field ID and cloned before applying template settings. With a split, prices are that debtor's share.
     */
    async buildAnswers(
        registration: RegistrationWithMember,
        options: {
            balance?: RegistrationBalance;
            debtors?: DocumentDebtor[];
            split?: DocumentSplit;
        } = {},
    ): Promise<Map<string, RecordAnswer>> {
        const fieldAnswers = new Map<string, RecordAnswer>();

        const group =
            'group' in registration
                ? (registration.group as Group)
                : await Group.getByID(registration.groupId);
        const { items: balanceItems, payments } =
            options.balance ??
            (await BalanceItem.getForRegistration(registration.id, this.organizationId));

        const paidAtDates = payments.flatMap((p) => (p.paidAt ? [p.paidAt?.getTime()] : []));
        let totalPrice = balanceItems.reduce(
            (sum, item) => sum + (item.priceOpen + item.pricePaid + item.pricePending),
            0,
        );
        let totalPricePaid = balanceItems.reduce((sum, item) => sum + item.pricePaid, 0);

        // A trimmed period keeps the daily rate, so the certified amount shrinks with the days
        const period = this.getCertifiedPeriod(registration, group);
        if (period.certifiedDays !== null && period.totalDays !== null && period.totalDays > 0) {
            totalPrice = roundToCent(totalPrice / period.totalDays) * period.certifiedDays;
            totalPricePaid = Math.min(totalPricePaid, totalPrice);
        }

        const split = options.split;
        const price = split ? splitPrice(totalPrice, split.count, split.index) : totalPrice;
        const pricePaid = split
            ? splitPrice(totalPricePaid, split.count, split.index)
            : totalPricePaid;

        // We take the minimum date here, because there is a highter change of later paymetns to be for other things than the registration itself
        const paidAt = paidAtDates.length ? new Date(Math.min(...paidAtDates)) : null;

        // Some fields are supported by default in linked fields
        const defaultData = new Map<string, RecordAnswer>([
            [
                'group.name',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({
                        id: 'group.name',
                        type: RecordType.Text,
                    }),
                    value: group?.settings?.name?.toString() ?? '',
                }),
            ],
            [
                'group.type',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({
                        id: 'group.type',
                        type: RecordType.Text,
                    }), // settings will be overwritten
                    value: group?.type ?? '',
                }),
            ],
            [
                'registration.startDate',
                RecordDateAnswer.create({
                    settings: RecordSettings.create({
                        id: 'registration.startDate',
                        type: RecordType.Date,
                    }), // settings will be overwritten
                    dateValue: period.startDate,
                }),
            ],
            [
                'registration.endDate',
                RecordDateAnswer.create({
                    settings: RecordSettings.create({
                        id: 'registration.endDate',
                        type: RecordType.Date,
                    }), // settings will be overwritten
                    dateValue: period.endDate,
                }),
            ],
            [
                'registration.price',
                RecordPriceAnswer.create({
                    settings: RecordSettings.create({
                        id: 'registration.price',
                        type: RecordType.Price,
                    }), // settings will be overwritten
                    value: price,
                }),
            ],
            // This one is duplicated in case it got disabled (we need to use it to check if document is included), so it is never split
            [
                'registration.priceOriginal',
                RecordPriceAnswer.create({
                    settings: RecordSettings.create({
                        id: 'registration.priceOriginal',
                        type: RecordType.Price,
                    }), // settings will be overwritten
                    value: totalPrice,
                }),
            ],
            // This one is duplicated in case it got disabled (we need to use it to check if document is included), so it is never split
            [
                'registration.pricePaidOriginal',
                RecordPriceAnswer.create({
                    settings: RecordSettings.create({
                        id: 'registration.pricePaidOriginal',
                        type: RecordType.Price,
                    }), // settings will be overwritten
                    value: totalPricePaid,
                }),
            ],
            [
                'registration.pricePaid',
                RecordPriceAnswer.create({
                    settings: RecordSettings.create({
                        id: 'registration.pricePaid',
                        type: RecordType.Price,
                    }), // settings will be overwritten
                    value: pricePaid,
                }),
            ],
            [
                'registration.paidAt',
                RecordDateAnswer.create({
                    settings: RecordSettings.create({
                        id: 'registration.paidAt',
                        type: RecordType.Date,
                        required: false,
                    }), // settings will be overwritten
                    dateValue: paidAt,
                }),
            ],
            [
                'member.firstName',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: registration.member.details.firstName,
                }),
            ],
            [
                'member.lastName',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: registration.member.details.lastName,
                }),
            ],
            [
                'member.nationalRegisterNumber',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value:
                        registration.member.details.nationalRegisterNumber ===
                        NationalRegisterNumberOptOut
                            ? null
                            : registration.member.details.nationalRegisterNumber,
                }),
            ],
            [
                'member.address',
                RecordAddressAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    address:
                        registration.member.details.address ??
                        registration.member.details.getAllAddresses()[0] ??
                        null,
                }),
            ],
            [
                'member.email',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value:
                        registration.member.details.getMemberEmails()[0] ??
                        registration.member.details.getParentEmails()[0],
                }),
            ],
            [
                'member.birthDay',
                RecordDateAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    dateValue: registration.member.details.birthDay,
                }),
            ],
            [
                'parents[0].firstName',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: registration.member.details.parents[0]?.firstName,
                }),
            ],
            [
                'parents[0].lastName',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: registration.member.details.parents[0]?.lastName,
                }),
            ],
            [
                'parents[0].nationalRegisterNumber',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value:
                        registration.member.details.parents[0]?.nationalRegisterNumber ===
                        NationalRegisterNumberOptOut
                            ? null
                            : registration.member.details.parents[0]?.nationalRegisterNumber,
                }),
            ],
            [
                'parents[0].address',
                RecordAddressAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    address: registration.member.details.parents[0]?.address ?? null,
                }),
            ],
            [
                'parents[0].email',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: registration.member.details.parents[0]?.email ?? null,
                }),
            ],
            [
                'parents[1].firstName',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: registration.member.details.parents[1]?.firstName,
                }),
            ],
            [
                'parents[1].lastName',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: registration.member.details.parents[1]?.lastName,
                }),
            ],
            [
                'parents[1].nationalRegisterNumber',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value:
                        registration.member.details.parents[1]?.nationalRegisterNumber ===
                        NationalRegisterNumberOptOut
                            ? null
                            : registration.member.details.parents[1]?.nationalRegisterNumber,
                }),
            ],
            [
                'parents[1].address',
                RecordAddressAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    address: registration.member.details.parents[1]?.address ?? null,
                }),
            ],
            [
                'parents[1].email',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: registration.member.details.parents[1]?.email ?? null,
                }),
            ],
        ]);

        const allRecords = this.privateSettings.templateDefinition.documentFieldCategories.flatMap(
            (c) => c.getAllRecords(),
        );

        let debtorNeedsNationalRegisterNumber = false;
        if (this.hasDebtorFields()) {
            const documentDebtor = split
                ? split.debtor
                : (options.debtors ?? (await this.getDebtors(registration, balanceItems)))[0];
            const debtor = documentDebtor?.debtor;
            debtorNeedsNationalRegisterNumber = documentDebtor?.missingData ?? false;

            defaultData.set(
                'debtor.firstName',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: debtor?.firstName ?? '',
                }),
            );
            defaultData.set(
                'debtor.lastName',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: debtor?.lastName ?? '',
                }),
            );
            defaultData.set(
                'debtor.nationalRegisterNumber',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value:
                        debtor?.nationalRegisterNumber === NationalRegisterNumberOptOut
                            ? ''
                            : debtor?.nationalRegisterNumber,
                }),
            );
            defaultData.set(
                'debtor.address',
                RecordAddressAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    address: debtor?.address ?? null,
                }),
            );
            defaultData.set(
                'debtor.email',
                RecordTextAnswer.create({
                    settings: RecordSettings.create({}), // settings will be overwritten
                    value: debtor?.email ?? null,
                }),
            );
        }

        // Add data that is different for each member
        for (const field of allRecords) {
            // Where do we need to find the answer to this linked field?
            // - Could either return an id of a recordSetting connected to member
            // - or an idea of defaultData that is supported by default
            // The result is always a recordAnswer whose type should match the type of the linkedField
            let linkedToMemberAnswerSettingsIds = this.settings.linkedFields.get(field.id) ?? [
                field.id,
            ];

            if (linkedToMemberAnswerSettingsIds.length === 0) {
                linkedToMemberAnswerSettingsIds = [field.id];
            }

            // Check if this field has been manually disabled by a global checkbox
            const enableField = this.settings.fieldAnswers.get('enable[' + field.id + ']');
            if (enableField && enableField.objectValue === false) {
                field.required = false;

                const clone = RecordAnswerDecoder.getClassForType(field.type).create({
                    settings: field,
                });
                fieldAnswers.set(field.id, clone);
                continue;
            }

            let found = false;

            if (linkedToMemberAnswerSettingsIds) {
                for (const linkedToMemberAnswerSettingsId of linkedToMemberAnswerSettingsIds) {
                    if (linkedToMemberAnswerSettingsId) {
                        const answer = registration.member.details.recordAnswers.get(
                            linkedToMemberAnswerSettingsId,
                        );
                        if (answer && !answer.isEmpty && answer.settings.type === field.type) {
                            // We need to link it with the settings in the template
                            const clone = answer.clone();
                            clone.settings = field;
                            clone.reviewedAt = null; // All linked fields are not reviewed. Unless they are manually changed by an admin later

                            found = true;
                            fieldAnswers.set(field.id, clone);
                            break;
                        }

                        // Check if supported by default
                        const defaultAnswer = defaultData.get(linkedToMemberAnswerSettingsId);
                        if (defaultAnswer && !defaultAnswer.isEmpty) {
                            if (
                                defaultAnswer instanceof
                                RecordAnswerDecoder.getClassForType(field.type)
                            ) {
                                // We need to clone here, because the same default data can be used in multiple places
                                const clone = defaultAnswer.clone();
                                clone.settings = field;

                                found = true;
                                fieldAnswers.set(field.id, clone);
                                break;
                            } else {
                                logger.emit({
                                    severityNumber: SeverityNumber.WARN,
                                    body: 'Found type mismatch for default data',
                                });
                            }
                        }
                    }
                }
            }

            if (!found) {
                // Add placeholder (so we have proper warnings)
                const clone = RecordAnswerDecoder.getClassForType(field.type).create({
                    settings: field,
                });
                fieldAnswers.set(field.id, clone);
            }
        }

        // The family chose this parent, so the certificate cannot be issued without their number, although the field
        // is optional when we pick the debtor ourselves
        if (debtorNeedsNationalRegisterNumber) {
            const answer = fieldAnswers.get('debtor.nationalRegisterNumber');
            if (answer) {
                answer.settings = answer.settings.patch({ required: true });
            }
        }

        // Add other default data
        for (const [key, answer] of defaultData) {
            if (answer.settings.id === key && !fieldAnswers.get(key)) {
                fieldAnswers.set(key, answer);
            }
        }

        // Add group based answers (same for each group)
        for (const answer of this.privateSettings.groups
            .find((g) => g.group.id === registration.groupId)
            ?.fieldAnswers?.values() ?? []) {
            // todo: check duplicate
            answer.reviewedAt = null;
            fieldAnswers.set(answer.settings.id, answer);
        }

        // Add global answers (same for each document)
        for (const answer of this.settings.fieldAnswers.values()) {
            // todo: check duplicate
            answer.reviewedAt = null;
            fieldAnswers.set(answer.settings.id, answer);
        }

        return fieldAnswers;
    }

    async updateForRegistrations(registrations: RegistrationWithMember[]): Promise<Document[]> {
        if (registrations.length === 0) {
            return [];
        }
        const existingDocuments = await Document.where({
            templateId: this.id,
            registrationId: { sign: 'IN', value: registrations.map((r) => r.id) },
        });
        const documents: Document[] = [];

        const includedRegistrations = registrations.filter((r) =>
            this.checkRegistrationIncluded(r),
        );

        // Load groups
        const groupIds = Formatter.uniqueArray(includedRegistrations.map((r) => r.groupId));
        const groups = await Group.getByIDs(...groupIds);

        for (const registration of registrations) {
            const group = groups.find((g) => g.id === registration.groupId);
            if (group) {
                registration.setRelation(Registration.group, group);
            }
            documents.push(
                ...(await this.updateForRegistration(
                    registration,
                    existingDocuments.filter((d) => d.registrationId === registration.id),
                )),
            );
        }

        return documents;
    }

    async updateForRegistration(
        registration: RegistrationWithMember,
        existingDocuments?: Document[],
    ): Promise<Document[]> {
        if (this.isLocked) {
            throw new SimpleError({
                code: 'locked',
                message: 'Document template is locked',
                human: $t('%1Uc'),
            });
        }

        if (this.deletedAt) {
            return existingDocuments ?? [];
        }

        // A deleted document stays deleted: when the registration matches again, it gets a new document
        existingDocuments = (
            existingDocuments !== undefined
                ? existingDocuments
                : await Document.where(
                      {
                          templateId: this.id,
                          registrationId: registration.id,
                          status: { sign: '!=', value: DocumentStatus.Deleted },
                      },
                      { limit: 5 },
                  )
        ).filter((d) => d.status !== DocumentStatus.Deleted);

        if (!this.checkRegistrationIncluded(registration)) {
            // Fast fail without building answers
            for (const document of existingDocuments) {
                await this.deleteDocument(document);
            }
            return [];
        }

        const balance = await BalanceItem.getForRegistration(registration.id, this.organizationId);
        const debtors = await this.getDebtors(registration, balance.items);
        const fieldAnswers = await this.buildAnswers(registration, { balance, debtors });

        if (!this.checkAnswersIncluded(registration, fieldAnswers)) {
            for (const document of existingDocuments) {
                await this.deleteDocument(document);
            }
            return [];
        }

        const group =
            'group' in registration
                ? (registration.group as Group)
                : await Group.getByID(registration.groupId);
        const description = `${registration.member.details.name}, ${group ? group.settings.name.toString() : ''}${group && group.settings.period && group.type === GroupType.Membership ? ' ' + group.settings.period?.nameShort : ''}`;

        const manualDocuments = existingDocuments.filter((d) => d.parentId === null);
        const splitDocuments = existingDocuments.filter((d) => d.parentId !== null);

        // Multiple documents without a parent were split by hand (duplicated in the dashboard): never touch those
        if (debtors.length >= 2 && manualDocuments.length < 2) {
            return await this.updateSplitDocuments(registration, {
                balance,
                debtors,
                existingDocuments,
                splitDocuments,
                manualDocuments,
                unsplitAnswers: fieldAnswers,
                description,
            });
        }

        // Merge documents that were split before, by keeping the one of the remaining debtor
        const keep =
            splitDocuments.length > 0
                ? this.pickDocumentToKeep(splitDocuments, debtors[0]?.debtor.id ?? null)
                : null;
        const documents: Document[] = [];
        for (const document of existingDocuments) {
            if (document.parentId !== null && document !== keep) {
                await this.deleteDocument(document);
                continue;
            }
            documents.push(document);
        }

        if (documents.length > 0) {
            for (const document of documents) {
                document.parentId = null;
                await this.updateDocumentWithAnswers(document, fieldAnswers);
                document.data.name = this.settings.name;
                if (documents.length === 1) {
                    document.data.description = description;
                }
                if (
                    document.status === DocumentStatus.Draft ||
                    document.status === DocumentStatus.Published
                ) {
                    document.status = this.status;
                }
                await document.save();
            }
            return documents;
        }

        return [
            await this.createDocument(registration, {
                fieldAnswers,
                description,
                parentId: null,
            }),
        ];
    }

    /**
     * One document per debtor, each with its share of the price
     */
    private async updateSplitDocuments(
        registration: RegistrationWithMember,
        {
            balance,
            debtors,
            existingDocuments,
            splitDocuments,
            manualDocuments,
            unsplitAnswers,
            description,
        }: {
            balance: RegistrationBalance;
            debtors: DocumentDebtor[];
            existingDocuments: Document[];
            splitDocuments: Document[];
            manualDocuments: Document[];
            unsplitAnswers: Map<string, RecordAnswer>;
            description: string;
        },
    ): Promise<Document[]> {
        const documents: Document[] = [];

        // The document from before the split is kept for the first debtor, so it keeps its number
        const claimable =
            splitDocuments.length === 0 && manualDocuments.length === 1 ? manualDocuments[0] : null;
        const unmatched = new Set(splitDocuments);

        for (const [index, debtor] of debtors.entries()) {
            const split: DocumentSplit = { debtor, count: debtors.length, index };
            const fieldAnswers = await this.buildAnswers(registration, { balance, split });
            const splitDescription = `${description} (${debtor.debtor.name})`;

            const document =
                splitDocuments.find((d) => d.parentId === debtor.debtor.id) ??
                (index === 0 ? claimable : null);
            if (!document) {
                documents.push(
                    await this.createDocument(registration, {
                        fieldAnswers,
                        description: splitDescription,
                        parentId: debtor.debtor.id,
                    }),
                );
                continue;
            }

            unmatched.delete(document);
            document.parentId = debtor.debtor.id;
            await this.updateDocumentWithAnswers(document, fieldAnswers);
            document.data.name = this.settings.name;
            document.data.description = splitDescription;
            if (
                document.status === DocumentStatus.Draft ||
                document.status === DocumentStatus.Published
            ) {
                document.status = this.status;
            }
            await document.save();
            documents.push(document);
        }

        for (const document of unmatched) {
            await this.deleteDocument(document);
        }

        // Documents created by hand keep the answers of an unsplit certificate, their own edits win because they are reviewed
        for (const document of existingDocuments) {
            if (documents.includes(document) || unmatched.has(document)) {
                continue;
            }
            await this.updateDocumentWithAnswers(document, unsplitAnswers);
            document.data.name = this.settings.name;
            if (
                document.status === DocumentStatus.Draft ||
                document.status === DocumentStatus.Published
            ) {
                document.status = this.status;
            }
            await document.save();
            documents.push(document);
        }

        return documents;
    }

    private pickDocumentToKeep(splitDocuments: Document[], parentId: string | null): Document {
        return (
            splitDocuments.find((d) => d.parentId === parentId) ??
            splitDocuments.find((d) => d.number !== null) ??
            [...splitDocuments].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]
        );
    }

    private async createDocument(
        registration: RegistrationWithMember,
        {
            fieldAnswers,
            description,
            parentId,
        }: {
            fieldAnswers: Map<string, RecordAnswer>;
            description: string;
            parentId: string | null;
        },
    ): Promise<Document> {
        const document = new Document();
        document.organizationId = this.organizationId;
        document.templateId = this.id;
        document.status = this.areAnswersComplete(fieldAnswers)
            ? this.status
            : DocumentStatus.MissingData;
        document.data = DocumentData.create({
            name: this.settings.name,
            description,
            fieldAnswers,
        });
        document.memberId = registration.member.id;
        document.registrationId = registration.id;
        document.parentId = parentId;
        await document.save();
        return document;
    }

    /**
     * The only way a document of this template is removed. Once the template is published, its documents
     * can have been sent or downloaded, so they are kept with status Deleted instead.
     */
    async deleteDocument(document: Document) {
        if (this.isLocked || document.isLocked) {
            return;
        }

        if (this.status === DocumentStatus.Draft) {
            await document.delete();
            return;
        }

        if (document.status === DocumentStatus.Deleted) {
            return;
        }

        document.status = DocumentStatus.Deleted;
        await document.save();
    }

    /**
     * Called when registrations are deactivated. A deleted template or one without automatic changes keeps its documents.
     */
    static async deleteForRegistrations(registrations: Registration[]) {
        if (registrations.length === 0) {
            return;
        }

        const documents = await Document.where({
            registrationId: { sign: 'IN', value: registrations.map((r) => r.id) },
        });
        if (documents.length === 0) {
            return;
        }

        const templates = await DocumentTemplate.getByIDs(
            ...new Set(documents.map((d) => d.templateId)),
        );
        for (const document of documents) {
            const template = templates.find((t) => t.id === document.templateId);
            if (!template || !template.updatesEnabled || template.deletedAt) {
                continue;
            }
            await template.deleteDocument(document);
        }
    }

    checkRegistrationIncluded(registration: Registration) {
        if (registration.organizationId !== this.organizationId) {
            return false;
        }

        if (registration.deactivatedAt) {
            return false;
        }

        if (!registration.registeredAt) {
            return false;
        }

        for (const groupDefinition of this.privateSettings.groups) {
            if (groupDefinition.group.id === registration.groupId) {
                return true;
            }
        }
        return false;
    }

    checkAnswersIncluded(
        registration: RegistrationWithMember,
        fieldAnswers: Map<string, RecordAnswer>,
    ) {
        if (this.settings.maxAge !== null) {
            const fieldId = 'registration.startDate';
            let startDate: null | Date = null;

            const answer = fieldAnswers.get(fieldId);
            if (answer && answer instanceof RecordDateAnswer) {
                if (!answer.isEmpty) {
                    startDate = answer.dateValue;
                }
            }

            if (startDate) {
                // ageOnDate reads the local calendar day, so hand it the Brussels day the registration starts on
                const startDay = Formatter.luxon(startDate);
                const age = registration.member.details.ageOnDate(
                    new Date(startDay.year, startDay.month - 1, startDay.day),
                );

                if (age === null) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Missing member age checking maxAge',
                    });
                    return false;
                }

                if (age > this.getMaxAgeFor(registration.member.details)!) {
                    return false;
                }
            } else {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Missing registration.startDate in fieldAnswers when checking maxAge',
                });
            }
        }

        if (this.settings.minPrice !== null && this.settings.minPrice > 0) {
            const priceAnswer = fieldAnswers.get('registration.priceOriginal');
            if (priceAnswer && priceAnswer instanceof RecordPriceAnswer) {
                if ((priceAnswer.value ?? 0) < this.settings.minPrice) {
                    return false;
                }
            }
        }

        if (this.settings.minPricePaid !== null && this.settings.minPricePaid > 0) {
            const pricePaidAnswer = fieldAnswers.get('registration.pricePaidOriginal');
            const priceAnswer = fieldAnswers.get('registration.priceOriginal');
            const price = (priceAnswer instanceof RecordPriceAnswer ? priceAnswer.value : 0) ?? 0;
            const pricePaid =
                (pricePaidAnswer instanceof RecordPriceAnswer ? pricePaidAnswer.value : 0) ?? 0;

            if (pricePaid < this.settings.minPricePaid && price > 0) {
                return false;
            }
        }

        return true;
    }

    async buildAll({ generateNumbers = false } = {}) {
        QueueHandler.abort({ queue: 'documents-build-all', id: this.id });
        return await QueueHandler.schedule({
            queue: 'documents-build-all',
            id: this.id,
            handler: async ({ abort }) => {
                if (this.isLocked || this.deletedAt) {
                    return await Document.where({ templateId: this.id });
                }

                if (!this.updatesEnabled) {
                    // Check status
                    const documents = await Document.where({ templateId: this.id });
                    for (const document of documents) {
                        abort.throwIfAborted();

                        if (document.isLocked) {
                            continue;
                        }

                        await this.updateAnswers(document); // Only update global data
                        if (
                            document.status === DocumentStatus.Draft ||
                            document.status === DocumentStatus.Published
                        ) {
                            document.status = this.status;
                            await document.save();
                        }
                    }

                    // Generate numbers for all documents
                    if (generateNumbers) {
                        for (const document of documents) {
                            abort.throwIfAborted();

                            if (document.isLocked) {
                                continue;
                            }

                            if (
                                document.number === null &&
                                document.status === DocumentStatus.Published
                            ) {
                                document.number = this.nextNumberForDocuments(documents);
                                await document.save();
                            }
                        }
                    }
                    return documents;
                }

                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Building all documents for template',
                });
                const documentSet: Map<string, Document> = new Map();

                for (const groupDefinition of this.privateSettings.groups) {
                    abort.throwIfAborted();

                    // Get the registrations for this group with this cycle
                    const registrations = await Member.getRegistrationWithMembersForGroup(
                        groupDefinition.group.id,
                    );
                    const documents = await this.updateForRegistrations(registrations);
                    for (const document of documents) {
                        documentSet.set(document.id, document);
                    }
                }

                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Built all documents for template',
                    attributes: { documentSetCount: documentSet.size },
                });
                abort.throwIfAborted();

                // Documents without a matching registration, also when the group or member was deleted
                const documents = await Document.where({ templateId: this.id });
                for (const document of documents) {
                    abort.throwIfAborted();

                    if (!documentSet.has(document.id)) {
                        await this.deleteDocument(document);
                    }
                }

                const allDocuments = [...documentSet.values()];

                // Generate numbers for all documents
                if (generateNumbers) {
                    for (const document of allDocuments) {
                        abort.throwIfAborted();

                        if (document.isLocked) {
                            continue;
                        }

                        if (
                            document.number === null &&
                            document.status === DocumentStatus.Published
                        ) {
                            document.number = this.nextNumberForDocuments(allDocuments);
                            await document.save();
                        }
                    }
                }

                return allDocuments;
            },
        });
    }

    private nextNumberForDocuments(documents: Document[]) {
        const sorted = documents
            .filter((d) => d.status === DocumentStatus.Published && !!d.number)
            .sort((a, b) => Sorter.byNumberValue(b.number ?? 0, a.number ?? 0));

        let lastNumber = 0;
        for (const document of sorted) {
            if (document.number === null) {
                continue;
            }

            if (document.number !== lastNumber + 1) {
                // Found a gap
                return lastNumber + 1;
            }
            lastNumber = document.number;
        }

        return lastNumber + 1;
    }

    /**
     * Checks the fields of the document and the template-wide fields against the template definition. The template
     * stores some answers with the settings of another field with the same id: the company number is optional for the
     * certificate, but required in the Belcotax export. A fiscal certificate without company number needs the full
     * address of the organiser instead.
     */
    areAnswersComplete(answers: Map<string, RecordAnswer>) {
        for (const field of this.privateSettings.templateDefinition.documentFieldCategories.flatMap(
            (c) => c.getAllRecords(),
        )) {
            const answer = answers.get(field.id);
            if (!answer) {
                return false;
            }
            // Only an answer that is stricter than its field keeps its own settings, see the debtor in buildAnswers
            answer.settings =
                answer.settings.required && !field.required
                    ? field.patch({ required: true })
                    : field;
            try {
                answer.validate();
            } catch (e) {
                // Invalid
                return false;
            }
        }

        const templateFields = RecordCategory.flattenCategories(
            this.privateSettings.templateDefinition.fieldCategories,
            this.getPrivateStructure(),
        ).flatMap((c) => c.getAllRecords());

        for (const field of templateFields) {
            const answer = answers.get(field.id);
            if (!answer) {
                if (field.required) {
                    return false;
                }
                continue;
            }
            // The same answer instances are stored in the template settings, which should keep their own settings
            const copy = answer.clone();
            copy.settings = field;
            try {
                copy.validate();
            } catch (e) {
                return false;
            }
        }

        if (this.privateSettings.templateDefinition.type === 'fiscal') {
            try {
                FiscalOrganiser.validateAddress(answers);
            } catch (e) {
                return false;
            }

            // Certificates from 2026 are sent to the Belcotax API: a certificate Belcotax would refuse has to be
            // completed now, not only when it is sent. The template-wide answers are checked when it is published.
            if (
                !new FiscalDocumentYearHelper().isXmlExportSupported(this.year) &&
                BelcotaxDocument.getIssues(answers).length > 0
            ) {
                return false;
            }
        }
        return true;
    }

    async updateDocumentWithAnswers(document: Document, fieldAnswers: Map<string, RecordAnswer>) {
        const existingAnswers = document.data.fieldAnswers;

        const newAnswers = new Map(existingAnswers);

        for (const addAnswer of fieldAnswers.values()) {
            const existing = newAnswers.get(addAnswer.settings.id); // newAnswers.findIndex(a => a.settings.id === addAnswer.settings.id)
            if (existing) {
                // We already have an answer for this field, we'll only update it if addAnswer is reviewed later
                if (!existing.isReviewedAfter(addAnswer)) {
                    newAnswers.set(addAnswer.settings.id, addAnswer);
                }
            } else {
                newAnswers.set(addAnswer.settings.id, addAnswer);
            }
        }

        document.data.fieldAnswers = newAnswers;
        const complete = this.areAnswersComplete(newAnswers);

        if (document.status !== DocumentStatus.Deleted) {
            if (!complete) {
                document.status = DocumentStatus.MissingData;
            } else {
                if (document.status === DocumentStatus.MissingData) {
                    document.status = this.status;
                }
            }
        }
    }

    async updateDocumentFor(document: Document, registration: RegistrationWithMember) {
        const balance = await BalanceItem.getForRegistration(registration.id, this.organizationId);
        const debtors = await this.getDebtors(registration, balance.items);
        const index =
            document.parentId === null
                ? -1
                : debtors.findIndex((d) => d.debtor.id === document.parentId);
        const split: DocumentSplit | undefined =
            debtors.length >= 2 && index !== -1
                ? { debtor: debtors[index], count: debtors.length, index }
                : undefined;

        const fieldAnswers = await this.buildAnswers(registration, { balance, debtors, split });
        await this.updateDocumentWithAnswers(document, fieldAnswers);
    }
}
