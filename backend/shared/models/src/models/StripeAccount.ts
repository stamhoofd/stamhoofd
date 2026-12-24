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
import { StripeCapabilityProblem } from '@stamhoofd/structures/StripeCapabilityProblem.js';
import { StripeRequirementError } from '@stamhoofd/structures/StripeRequirementError.js';
import { v4 as uuidv4 } from 'uuid';

function createRequirementErrors(requirements: any): StripeRequirementError[] {
    return (requirements?.errors ?? []).map((error: any) => StripeRequirementError.create(error));
}

function createRequirements(requirements: any) {
    return Requirements.create({ ...requirements, errors: createRequirementErrors(requirements) });
}

/** We tell administrators that only Stripe gets the data of the persons that they fill in. */
function withoutPersonalData({ individual: _, ...account }: any) {
    if (account.company) {
        // The phone number of the representative
        account.company = { ...account.company, phone: undefined };
    }
    if (account.external_accounts?.data) {
        account.external_accounts = {
            ...account.external_accounts,
            data: account.external_accounts.data.map((bankAccount: any) => ({
                ...bankAccount,
                account_holder_name: undefined,
            })),
        };
    }
    return account;
}

/**
 * An account of an organization at Stripe, with the last data we loaded from it.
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
     * The blob holds almost everything of the Stripe account, including bank details, so it is only sent to Stamhoofd
     * staff for support questions.
     *
     * The refusals explain what is wrong with the documents and personal data of representatives, so they are only for
     * administrators who can manage the payment accounts.
     */
    getStructure({
        includeBlob = false,
        includeRefusals = false,
    }: { includeBlob?: boolean; includeRefusals?: boolean } = {}) {
        const meta = StripeMetaData.create({
            ...this.meta,
            blob: includeBlob ? this.meta.blob : null,
        });

        if (!includeRefusals) {
            meta.requirements = Requirements.create({ ...meta.requirements, errors: [] });
            meta.future_requirements = Requirements.create({
                ...meta.future_requirements,
                errors: [],
            });
            meta.capability_problems = new Map(
                [...meta.capability_problems].map(([id, problem]) => [
                    id,
                    StripeCapabilityProblem.create({ ...problem, errors: [] }),
                ]),
            );
        }

        return StripeAccountStruct.create({
            id: this.id,
            accountId: this.accountId,
            meta,
        });
    }

    setMetaFromStripeAccount(account: any) {
        this.meta = StripeMetaData.create({
            type: account.type ?? 'express',
            pendingDisplayName: this.meta.pendingDisplayName,
            blob: withoutPersonalData(account),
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
            hadChargesEnabled:
                this.meta.hadChargesEnabled ||
                this.meta.charges_enabled ||
                !!account.charges_enabled,
            hadPayoutsEnabled:
                this.meta.hadPayoutsEnabled ||
                this.meta.payouts_enabled ||
                !!account.payouts_enabled,
            details_submitted: account.details_submitted,
            capabilities: new Map(
                Object.entries<'active' | 'pending' | 'inactive'>(account.capabilities ?? {}),
            ),
            // The account doesn't contain the reasons, so keep the known ones as long as the status is the same
            capability_problems: new Map(
                [...this.meta.capability_problems].filter(
                    ([id]) => account.capabilities?.[id] === this.meta.capabilities.get(id),
                ),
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

    /**
     * Stores that the account has this name in Stripe.
     */
    setDisplayName(displayName: string) {
        this.meta.pendingDisplayName = null;
        this.meta.settings.dashboard.display_name = displayName;
    }

    /**
     * Stores why capabilities are not active, from the list of capabilities of the Stripe account.
     */
    setCapabilityProblems(capabilities: { id: string; status: string; requirements?: any }[]) {
        this.meta.capability_problems = new Map(
            capabilities
                .filter(({ status }) => status !== 'active' && status !== 'unrequested')
                .map(({ id, requirements }) => [
                    id,
                    StripeCapabilityProblem.create({
                        disabled_reason: requirements?.disabled_reason ?? null,
                        errors: createRequirementErrors(requirements),
                    }),
                ]),
        );
    }
}
