import type { BalanceItem, Organization } from '@stamhoofd/models';
import { VATExcemptReason } from '@stamhoofd/structures';
import { CreditType } from '@stamhoofd/structures/billing/CreditBalance.js';
import { Formatter } from '@stamhoofd/utility';
import { VATService } from './VATService.js';

/**
 * Decides which credits can pay a balance item. The only place to change for a new type of credits.
 */
export class CreditTypeService {
    /** The credits that can pay this item, or that are bought with it. Null when credits can't pay it. */
    static getForItem(item: Pick<BalanceItem, 'VATExcempt' | 'VATPercentage'>): CreditType | null {
        if (item.VATExcempt === VATExcemptReason.IntraCommunityServices) {
            return CreditType.VATReversed;
        }
        if (item.VATExcempt === null && item.VATPercentage === 21) {
            return CreditType.VAT21;
        }
        return null;
    }

    /** The credits that can pay all these items, or null when there are none */
    static getForItems(items: BalanceItem[]): CreditType | null {
        const types = Formatter.uniqueArray(items.map((item) => this.getForItem(item)));
        return types.length === 1 ? types[0] : null;
    }

    /** The credits that can pay new charges */
    static getForOrganization(
        sellingOrganization: Organization,
        payingOrganization: Organization,
    ): CreditType {
        return VATService.isVATExcempt({
            company: payingOrganization.defaultCompanies[0],
            sellingOrganization,
        })
            ? CreditType.VATReversed
            : CreditType.VAT21;
    }
}
