import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { BalanceItem, Organization, Platform, STPackage } from '@stamhoofd/models';
import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import { SQL } from '@stamhoofd/node-sql';
import type { Company } from '@stamhoofd/structures';
import {
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    EmailTemplateType,
    getPricingTypeName,
    Recipient,
    Replacement,
    STPackageStatus,
    STPackageType,
    STPackageTypeHelper,
    STPricingType,
    TranslatedString,
} from '@stamhoofd/structures';
import { Formatter, STMath } from '@stamhoofd/utility';
import { VATService } from './VATService.js';
import { OrganizationAdminService } from './OrganizationAdminService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class STPackageService {
    static async getActivePackages(organizationId: string) {
        return await STPackage.select()
            .where('organizationId', organizationId)
            .andWhere('validAt', '!=', null)
            .andWhere(SQL.where('removeAt', null).or('removeAt', '>', new Date()))
            .orderBy('validAt', 'DESC')
            .fetch();
    }

    static async getValidPackagesWithExpired(organizationId: string) {
        return await STPackage.select()
            .where('organizationId', organizationId)
            .andWhere('validAt', '!=', null)
            .orderBy('validAt', 'DESC')
            .fetch();
    }

    /**
     * Returns an up to date amount that should be charged for this package.
     * Note that this value could be smaller than the already charged amount.
     */
    static async getChargeableQuantity(pack: STPackage) {
        // If type is
        let amount = 1;

        if (pack.meta.pricingType === STPricingType.PerMember) {
            amount = await Organization.getActiveMembers(pack.organizationId);
        }

        if (amount < (pack.meta.minimumAmount || 1)) {
            amount = pack.meta.minimumAmount || 1;
        }

        return amount;
    }

    static async markValid(packageId: string) {
        const pack = await STPackage.getByID(packageId);
        if (!pack) {
            void reportException(
                'backend.package.missing_on_activation',
                new Error('Package missing while activating it'),
            );
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Missing STPackage when marking STPackage as valid',
            });
            return;
        }
        if (pack.validAt) {
            // Already valid
            return;
        }

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Marking STPackage as valid' });
        pack.validAt = new Date();
        await pack.save();

        if (pack.meta.didRenewId) {
            const didRenewPackage = await STPackage.getByID(pack.meta.didRenewId);
            if (didRenewPackage && didRenewPackage.organizationId === pack.organizationId) {
                await this.didRenew(didRenewPackage, pack);
            }
        }

        // Stop trials
        const trialType = STPackageTypeHelper.getTrial(pack.meta.type);
        if (trialType) {
            const activePackages = await this.getActivePackages(pack.organizationId);
            for (const p of activePackages) {
                if (p.meta.type === trialType) {
                    await this.deactivatePackage(p);
                }
            }
        }

        await this.updateOrganizationPackages(pack.organizationId);
    }

    static async didRenew(old: STPackage, renewedBy: STPackage) {
        old.removeAt = renewedBy.meta.startDate ?? renewedBy.validAt ?? new Date();
        old.meta.allowRenew = false;
        await old.save();
    }

    static async deactivatePackage(pack: STPackage) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Deactivating package' });
        // Deactivate
        pack.removeAt = new Date();
        pack.removeAt.setTime(pack.removeAt.getTime() - 5_000);
        await pack.save();
    }

    static async getPaidOrPendingQuantity(pack: STPackage) {
        if (!pack.existsInDatabase || pack.createdAt.getTime() > Date.now() - 1_000) {
            return 0;
        }

        return await BalanceItem.select()
            .where('packageId', pack.id)
            .where('status', BalanceItemStatus.Due)
            .sum(SQL.column('amount'));
    }

    /**
     * Create a balance item to charge an increase in amount of a given package.
     *
     * Convertable into STInvoiceItem (or the diffence if amount is increased)
     * Use this to calculate prices or create an invoice
     * This will calculate the price to expand the package to the given amount
     * If you want to renew a package, you need to create a new package first
     */
    static async chargePackage(
        pack: STPackage,
        sellingOrganization: Organization,
        company: Company | null | undefined,
        date?: Date,
    ): Promise<BalanceItem | null> {
        let unitPrice = Math.round(pack.meta.unitPrice);

        let amount = await this.getChargeableQuantity(pack);
        const paid = await this.getPaidOrPendingQuantity(pack);
        amount -= paid;

        if (amount <= 0) {
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Not charging package' });
            return null;
        }

        /// When pricing type is memebrs, the price is calculated per year.
        /// If a shorter period is remaining, we give a discount in order
        /// to no need to handle it more complicated
        let now = date ?? Formatter.luxon().startOf('day').toJSDate();
        if (now < pack.meta.startDate) {
            // When creating a new package, we sometimes buy it for the future, so use that date instead of now
            now = pack.meta.startDate;
        }

        if (pack.endDate && pack.meta.pricingType !== STPricingType.Fixed) {
            const totalDays = Math.round(
                (pack.endDate.getTime() - pack.meta.startDate.getTime()) / (1000 * 60 * 60 * 24),
            );
            let remainingDays = Math.round(
                (pack.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
            );

            /// First 3 months are full price
            const paidDays = 30 * 3;

            if (remainingDays > totalDays) {
                remainingDays = totalDays;
            }

            if (totalDays > 366) {
                // Increase unit price
                unitPrice = unitPrice * (totalDays / 365);
            }

            if (pack.meta.pricingType === STPricingType.PerMember) {
                unitPrice = Math.round(
                    Math.min(
                        unitPrice,
                        (unitPrice * remainingDays) / (Math.max(365, totalDays) - paidDays),
                    ),
                );
            } else {
                unitPrice = Math.round(unitPrice);
            }
        }

        const item = new BalanceItem();
        item.type = BalanceItemType.STPackage;
        item.name =
            pack.meta.name +
            ' ' +
            (pack.endDate
                ? $t('%1LM', {
                      startDate: Formatter.startDate(now, false, true),
                      endDate: Formatter.endDate(pack.endDate, false, true),
                  })
                : $t('%1LN', { startDate: Formatter.startDate(pack.meta.startDate, false, true) }));
        item.relations.set(
            BalanceItemRelationType.STPackage,
            BalanceItemRelation.create({
                id: pack.id,
                name: TranslatedString.create(pack.meta.name),
            }),
        );
        item.relations.set(
            BalanceItemRelationType.STPricingType,
            BalanceItemRelation.create({
                id: pack.meta.pricingType,
                name: TranslatedString.create(getPricingTypeName(pack.meta.pricingType)),
            }),
        );

        item.packageId = pack.id;
        item.startDate = now;

        if (pack.endDate) {
            item.endDate = pack.endDate;
        }

        item.payingOrganizationId = pack.organizationId;
        item.organizationId = sellingOrganization.id;
        item.VATPercentage = 21;
        item.VATIncluded = false;
        item.VATExcempt = VATService.getVATExcempt({
            company,
            sellingOrganization,
            type: 'services',
        });
        item.quantity = amount;
        item.unitPrice = STMath.round(unitPrice / 100) * 100;
        item.createdAt = new Date();
        item.status = BalanceItemStatus.Hidden;

        return item;
    }

    private static async getForOrganizationIncludingExpired(organizationId: string) {
        const packages = await STPackage.select()
            .where('organizationId', organizationId)
            .where('validAt', '!=', null)
            .orderBy('validAt', 'DESC')
            .fetch();

        return packages;
    }

    private static async getOrganizationPackagesMap(
        organizationId: string,
    ): Promise<Map<STPackageType, STPackageStatus>> {
        const map = new Map<STPackageType, STPackageStatus>();

        if (
            STAMHOOFD.userMode === 'platform' ||
            organizationId === (await Platform.getShared()).membershipOrganizationId
        ) {
            map.set(
                STPackageType.Webshops,
                STPackageStatus.create({
                    startDate: new Date(0),
                }),
            );

            map.set(
                STPackageType.Members,
                STPackageStatus.create({
                    startDate: new Date(0),
                }),
            );
            return map;
        }

        const packages = await this.getForOrganizationIncludingExpired(organizationId);

        for (const pack of packages) {
            const exist = map.get(pack.meta.type);
            if (exist) {
                exist.merge(pack.createStatus());
            } else {
                map.set(pack.meta.type, pack.createStatus());
            }
        }

        return map;
    }

    static async updateOrganizationPackages(organizationId: string) {
        logger.emit({
            severityNumber: SeverityNumber.DEBUG,
            body: 'Updating packages for organization',
        });
        const map = await this.getOrganizationPackagesMap(organizationId);

        const organization = await Organization.getByID(organizationId);
        if (organization) {
            organization.meta.packages.packages = map;
            await organization.save();
        } else {
            void reportException(
                'backend.package.missing_organization',
                new Error('Organization missing while updating packages'),
            );
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: "Couldn't find organization when updating packages",
            });
        }
    }

    static async markFailedPayment(organizationId: string) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Marking packages with failed payment',
        });

        // Mark all active packages as failed
        const activePackages = await this.getActivePackages(organizationId);
        for (const pack of activePackages) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Marking package with failed payment',
            });
            pack.meta.firstFailedPayment = pack.meta.firstFailedPayment ?? new Date();
            pack.meta.paymentFailedCount++;
            await pack.save();
        }
        await this.updateOrganizationPackages(organizationId);
    }

    /**
     * Send the expiration reminder of a package if one is due, and record on the package that it was
     * sent (also when nothing was sent, so a package is only ever considered once).
     */
    static async sendExpiryEmail(pack: STPackage) {
        if (pack.validAt === null) {
            // never activated
            return;
        }

        if (pack.removeAt && pack.removeAt <= new Date()) {
            pack.emailCount += 1;
            await pack.save();
            return;
        }

        let allowDays = 0;
        let type: EmailTemplateType | null = null;

        if (pack.meta.type === STPackageType.Members) {
            type = EmailTemplateType.MembersExpirationReminder;
            allowDays = 32;
        } else if (pack.meta.type === STPackageType.Webshops) {
            type = EmailTemplateType.WebshopsExpirationReminder;
            allowDays = 32;
        } else if (pack.meta.type === STPackageType.SingleWebshop) {
            type = EmailTemplateType.SingleWebshopExpirationReminder;
            allowDays = 7;
        } else if (pack.meta.type === STPackageType.TrialMembers) {
            type = EmailTemplateType.TrialMembersExpirationReminder;
            allowDays = 3;
        } else if (pack.meta.type === STPackageType.TrialWebshops) {
            type = EmailTemplateType.TrialWebshopsExpirationReminder;
            allowDays = 3;
        }

        const allowFrom = new Date(Date.now() + 1000 * 60 * 60 * 24 * allowDays);
        if (
            type &&
            (pack.validUntil === null ||
                pack.validUntil < new Date() ||
                pack.validUntil > allowFrom)
        ) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Skipping duplicate package expiration email',
            });
            return;
        }

        if (type) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Sending package expiration email',
            });
            if (STAMHOOFD.environment === 'production') {
                await this.sendEmailTemplate(pack, {
                    type,
                });
            }
            pack.lastEmailAt = new Date();
        } else {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Skipping package expiration email: no template type',
            });
        }

        pack.emailCount += 1;
        await pack.save();
    }

    /**
     * Send an email template about a package to the full administrators of its organization.
     */
    static async sendEmailTemplate(
        pack: STPackage,
        data: {
            type: EmailTemplateType;
        },
    ) {
        const organization = await Organization.getByID(pack.organizationId);

        if (!organization) {
            void reportException(
                'backend.package.missing_organization',
                new Error('Organization missing while updating packages'),
            );
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Could not find package organization',
            });
            return;
        }

        const admins = await OrganizationAdminService.getFullAdmins(organization);

        const recipients = admins.map((admin) =>
            Recipient.create({
                firstName: admin.firstName,
                lastName: admin.lastName,
                email: admin.email,
                language: admin.language,
                replacements: [
                    Replacement.create({
                        token: 'organizationName',
                        value: organization.name,
                    }),
                    Replacement.create({
                        token: 'packageName',
                        value: pack.meta.name ?? '',
                    }),
                    Replacement.create({
                        token: 'validUntil',
                        value: pack.validUntil ? Formatter.dateTime(pack.validUntil) : 'nooit',
                    }),
                    Replacement.create({
                        token: 'validUntilDate',
                        value: pack.validUntil ? Formatter.date(pack.validUntil) : 'nooit',
                    }),
                    Replacement.create({
                        token: 'renewUrl',
                        value: `https://${STAMHOOFD.domains.dashboard ?? 'stamhoofd.app'}/${organization.i18n.locale}/beheerders/${organization.uri}/instellingen/functionaliteiten`,
                    }),
                ],
            }),
        );

        // Create e-mail builder
        await sendEmailTemplate(null, {
            template: {
                type: data.type,
            },
            recipients,
        });
    }

    static async markBalanceRestored(organizationId: string) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Marking organization packages as restored',
        });

        // Mark all active packages as failed
        const activePackages = await this.getActivePackages(organizationId);
        for (const pack of activePackages) {
            if (pack.meta.firstFailedPayment || pack.meta.paymentFailedCount) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Marking package restored',
                });
                pack.meta.paymentFailedCount = 0;
                pack.meta.firstFailedPayment = null;
                await pack.save();
            }
        }
        await this.updateOrganizationPackages(organizationId);
    }
}
