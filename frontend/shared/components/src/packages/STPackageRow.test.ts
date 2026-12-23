import { STPackage, STPackageMeta, STPackageType } from '@stamhoofd/structures';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STPackageRow from './STPackageRow.vue';

function renderThumbnail(type: STPackageType, active: boolean) {
    const startDate = new Date(2020, 0, 1);
    const { container } = render(STPackageRow, {
        props: {
            pack: STPackage.create({
                meta: STPackageMeta.create({ type, startDate }),
                validAt: startDate,
                validUntil: active ? null : new Date(2021, 0, 1),
            }),
        },
        global: {
            components: { STListItem },
            directives: { tooltip: {} },
            mocks: {
                $t: (value: string) => value,
                $app: 'dashboard',
                formatEndDate: Formatter.endDate.bind(Formatter),
                formatDateRange: Formatter.dateRange.bind(Formatter),
                capitalizeFirstLetter: Formatter.capitalizeFirstLetter.bind(Formatter),
            },
        },
    });
    return container.querySelector<HTMLElement>('.st-thumbnail')!;
}

test.each([
    { name: 'an active package', type: STPackageType.Members, active: true, variant: 'primary', badge: 'success', badgeVariant: 'primary' },
    { name: 'an active trial', type: STPackageType.TrialMembers, active: true, variant: 'secondary', badge: 'trial', badgeVariant: 'secondary' },
    { name: 'an ended trial', type: STPackageType.TrialMembers, active: false, variant: 'gray', badge: 'trial', badgeVariant: null },
])('$name has a $variant thumbnail with the badge $badge', ({ type, active, variant, badge, badgeVariant }) => {
    const thumbnail = renderThumbnail(type, active);
    const icon = thumbnail.querySelector('.badge .icon')!;

    expect(thumbnail.dataset.variant).toBe(variant);
    expect(icon.classList).toContain(badge);
    expect(icon.getAttribute('data-variant')).toBe(badgeVariant);
});

test('an ended package is gray without a badge', () => {
    const thumbnail = renderThumbnail(STPackageType.Members, false);

    expect(thumbnail.dataset.variant).toBe('gray');
    expect(thumbnail.querySelector('.badge')).toBeNull();
});
