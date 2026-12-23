import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Group, GroupPrice, GroupSettings, GroupStatus, GroupType, Organization, Platform, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import GroupThumbnail from './GroupThumbnail.vue';

const organization = Organization.create({});
const periodId = organization.period.period.id;

function createGroup({ settings = {}, ...data }: { type?: GroupType; status?: GroupStatus; periodId?: string; waitingList?: Group; settings?: { registrationStartDate?: Date; prices?: GroupPrice[] } } = {}) {
    return Group.create({ periodId, ...data, settings: GroupSettings.create({ name: TranslatedString.create('Jong Givers'), ...settings }) });
}

let tooltip: unknown;

function renderThumbnail(props: { group: Group; hideBadge?: boolean }) {
    return render(GroupThumbnail, {
        props,
        global: {
            provide: { $context: new SessionContext(organization, Platform.create({})) },
            directives: { tooltip: { mounted: (_, binding) => { tooltip = binding.value; } } },
        },
    }).container;
}

test.each([
    ['an open group', createGroup(), 'dot', 'success'],
    ['a waiting list', createGroup({ type: GroupType.WaitingList }), 'clock', null],
    ['a group of another period', createGroup({ periodId: 'other' }), 'lock', null],
    ['a group that opens later', createGroup({ settings: { registrationStartDate: new Date(2099, 0, 1) } }), 'dot', 'warning'],
    ['a closed group', createGroup({ status: GroupStatus.Closed }), 'dot', 'error'],
    ['a sold out group', createGroup({ settings: { prices: [GroupPrice.create({ stock: 0 })] } }), 'dot', 'error'],
    ['a sold out group with an open waiting list', createGroup({ waitingList: createGroup({ type: GroupType.WaitingList }), settings: { prices: [GroupPrice.create({ stock: 0 })] } }), 'dot', 'success'],
])('shows the badge of %s', (_, group, icon, variant) => {
    const badge = renderThumbnail({ group }).querySelector('.badge .icon')!;

    expect(badge.classList.contains(icon)).toBe(true);
    expect(badge.getAttribute('data-variant')).toBe(variant);
});

test('explains a closed group and a group of another period in a tooltip', () => {
    renderThumbnail({ group: createGroup() });
    expect(tooltip).toBeUndefined();

    renderThumbnail({ group: createGroup({ status: GroupStatus.Closed }) });
    const closed = tooltip;
    expect(closed).toBe($t('%1Yj'));

    renderThumbnail({ group: createGroup({ status: GroupStatus.Closed, periodId: 'other' }) });
    expect(tooltip).toBe($t('%1cE'));
    expect(tooltip).not.toBe(closed);
});

test('has no badge with hideBadge', () => {
    const container = renderThumbnail({ group: createGroup(), hideBadge: true });

    expect(container.querySelector('[data-initials]')?.getAttribute('data-initials')).toBe('JG');
    expect(container.querySelector('.badge')).toBeNull();
});
