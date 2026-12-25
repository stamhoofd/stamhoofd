import { ColorHelper } from '@stamhoofd/components/ColorHelper.ts';
import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { getOpenAmountPill } from '@stamhoofd/components/tables/openAmountPill.ts';
import type { ReceivableBalance } from '@stamhoofd/structures';
import { ReceivableBalanceType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

export const receivableBalanceListRow: ListRow<ReceivableBalance> = {
    getTitle: ({ object }) => object.name,
    thumbnail: {
        radius: 'circle',
        get({ object: { id, picture }, objectType }) {
            const image = { src: picture?.image?.getPathForSize(36, 36), initials: picture?.initials };
            return objectType === ReceivableBalanceType.organization
                ? { ...image, color: picture?.color, icon: 'group' }
                : { ...image, color: ColorHelper.getColorForId(id), icon: 'user', radius: 'circle' };
        },
    },
    isDefaultField: column => column.enabled,
    getContent({ objectType, amountOpen, amountPending }, fields) {
        const showOpen = fields.has('amountOpen');
        const open = showOpen ? amountOpen : 0;
        const pending = fields.has('amountPending') ? amountPending : 0;
        const type = fields.text('type');
        return {
            suffix: fields.text('uri'),
            // Nearly every row is a member
            facts: [objectType === ReceivableBalanceType.member ? '' : type],
            value: open > 0 || (showOpen && open === 0 && pending === 0) ? Formatter.price(open) : '',
            note: pending === 0 ? '' : $t('%gj', { price: Formatter.price(pending) }),
            pills: [open < 0 ? getOpenAmountPill(open) : undefined],
        };
    },
};
