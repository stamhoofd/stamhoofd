/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import {
    Requirements,
    StripeAccount as StripeAccountStruct,
    StripeBusinessProfile,
    StripeCompany,
    StripeMetaAccountDashboardSettings,
    StripeMetaAccountSettings,
    StripeMetaData,
} from '@stamhoofd/structures';
import { StripeRequirementError } from '@stamhoofd/structures/StripeRequirementError.js';
import { v4 as uuidv4 } from 'uuid';

function createRequirements(requirements: any) {
    return Requirements.create({
        ...requirements,
        errors: (requirements?.errors ?? []).map((error: any) =>
            StripeRequirementError.create(error),
        ),
    });
}

/**
 * Keeps track of how much a member/user owes or needs to be reimbursed.
 */
export class StripeAccount extends QueryableModel {
    static table = 'stripe_accounts';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string' })
    accountId: string;

    @column({ type: 'json', decoder: StripeMetaData })
    meta = StripeMetaData.create({});

    @column({ type: 'string' })
    status: 'active' | 'deleted' | 'inaccessible' = 'active';

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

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
     * When the meta was last fetched from Stripe on request.
     */
    @column({ type: 'datetime', nullable: true })
    refreshedAt: Date | null = null;

    /**
     * When an administrator was last sent to Stripe to change this account (onboarding or dashboard).
     */
    @column({ type: 'datetime', nullable: true })
    sentToStripeAt: Date | null = null;

    /**
     * The blob holds the unfiltered Stripe account, including the legal representative's personal
     * data and bank details, so it is only sent to Stamhoofd staff for support questions.
     */
    getStructure({ includeBlob = false }: { includeBlob?: boolean } = {}) {
        const meta = includeBlob ? this.meta : StripeMetaData.create({ ...this.meta, blob: null });

        return StripeAccountStruct.create({
            id: this.id,
            accountId: this.accountId,
            meta,
        });
    }

    setMetaFromStripeAccount(account: any) {
        this.meta = StripeMetaData.create({
            type: account.type ?? 'express',
            blob: account,
            business_profile: StripeBusinessProfile.create(
                !account.business_profile?.name
                    ? { ...account.business_profile, name: '' }
                    : account.business_profile,
            ),
            business_type: account.business_type ?? this.meta.business_type ?? null,
            company: account.company
                ? StripeCompany.create(account.company)
                : (this.meta.company ?? null),
            charges_enabled: account.charges_enabled,
            payouts_enabled: account.payouts_enabled,
            details_submitted: account.details_submitted,
            capabilities: new Map(
                Object.entries<'active' | 'pending' | 'inactive'>(account.capabilities ?? {}),
            ),
            requirements: createRequirements(account.requirements),
            future_requirements: createRequirements(account.future_requirements),
            settings: StripeMetaAccountSettings.create({
                dashboard: account.settings?.dashboard
                    ? StripeMetaAccountDashboardSettings.create(account.settings?.dashboard)
                    : undefined,
            }),
            bank_account_last4:
                account.external_accounts?.data[0]?.last4 ?? this.meta.bank_account_last4 ?? '',
            bank_account_bank_name:
                account.external_accounts?.data[0]?.bank_name ??
                this.meta.bank_account_bank_name ??
                '',
        });
    }
}
