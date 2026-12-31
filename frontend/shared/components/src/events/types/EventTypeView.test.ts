import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { TestUtils } from '@stamhoofd/test-utils';
import { Organization, OrganizationEventType, OrganizationMetaData, Platform, PlatformConfig } from '@stamhoofd/structures';
import { EventTypeDefaults, PlatformEventTypeSettings } from '@stamhoofd/structures/attendance/EventTypeSettings.js';
import { CustomIcon } from '@stamhoofd/structures/files/CustomIcon.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import EventTypeView from './EventTypeView.vue';

const rehearsal = OrganizationEventType.create({ name: 'Repetitie' });
const concert = OrganizationEventType.create({ name: 'Concert' });

beforeEach(() => {
    TestUtils.setEnvironment('userMode', 'organization');
});

afterEach(() => {
    vi.restoreAllMocks();
});

function setup(props: { type: OrganizationEventType; isNew?: boolean; isBuiltIn?: boolean }, meta: Partial<OrganizationMetaData> = {}, featureFlags = [attendanceFeatureFlag]) {
    const organization = Organization.create({ name: 'Demokoor', meta: OrganizationMetaData.create({ eventTypes: [rehearsal, concert], ...meta }) });
    const request = vi.fn(({ body }: { body: Organization }) => Promise.resolve({ data: organization.patch(body) }));
    const pop = vi.fn().mockResolvedValue(undefined);
    const present = vi.fn().mockResolvedValue(undefined);
    const fetchOrganization = vi.fn().mockResolvedValue(undefined);

    render(EventTypeView, {
        props: { isNew: false, isBuiltIn: false, ...props },
        global: {
            provide: {
                $context: { organization, platform: Platform.create({ config: PlatformConfig.create({ featureFlags }) }), authenticatedServer: { request }, updateOrganization: vi.fn(), fetchOrganization },
                reactive_navigation_pop: pop,
                reactive_navigation_dismiss: vi.fn(),
                reactive_navigation_present: present,
                reactive_navigation_can_dismiss: true,
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
            directives: { tooltip: {} },
        },
    });

    return {
        organization,
        fetchOrganization,
        request,
        pop,
        present,
        saved: async () => {
            await vi.waitFor(() => expect(pop).toHaveBeenCalled());
            return organization.patch(request.mock.calls[0][0].body).meta;
        },
        save: () => page.getByTestId('save-button').click(),
    };
}

test('a new type is saved with everything that was filled in', async () => {
    const type = OrganizationEventType.create({});
    const { save, saved } = setup({ type, isNew: true });
    // Roles can only refer to a type that exists
    await expect.element(page.getByTestId('event-type-access')).not.toBeInTheDocument();

    await userEvent.fill(page.getByTestId('name-input'), 'Kamp');
    await userEvent.fill(page.getByTestId('event-type-description'), 'Een week weg');
    await expect.element(page.getByTestId('attendance-by-members')).not.toBeInTheDocument();
    await page.getByText($t('Aanwezigheden bijhouden')).click();
    await page.getByText($t('Leden kunnen vooraf laten weten of ze komen')).click();
    await page.getByTestId('add-location').click();
    await userEvent.fill(page.getByTestId('location-name'), 'Scoutslokaal');
    await save();

    const { eventTypes } = await saved();
    expect(eventTypes.map(t => t.name)).toEqual(['Repetitie', 'Concert', 'Kamp']);
    expect(eventTypes[2]).toMatchObject({
        id: type.id,
        description: 'Een week weg',
        defaults: { attendanceEnabled: true, attendanceByMembers: false, visible: true, location: { name: 'Scoutslokaal', address: null } },
    });
});

test('a type needs a name', async () => {
    const { save, request } = setup({ type: rehearsal });
    await userEvent.fill(page.getByTestId('name-input'), ' ');
    await save();

    await expect.element(page.getByText($t('Vul een naam in voor dit type'))).toBeVisible();
    expect(request).not.toHaveBeenCalled();
});

test('an empty location is not saved', async () => {
    const { save, saved } = setup({ type: rehearsal });
    await page.getByTestId('add-location').click();
    await page.getByText($t('%7U')).click();
    await save();

    expect((await saved()).eventTypes[0].defaults).toMatchObject({ visible: false, location: null });
});

test.each([
    ['the first time', []],
    ['again', [PlatformEventTypeSettings.create({ id: 'camp', color: '#ff0000' })]],
])('only the defaults of a built-in type change, %s', async (_, platformEventTypes) => {
    const { save, saved } = setup({ type: OrganizationEventType.create({ id: 'camp', name: 'Kamp', description: 'Minstens drie nachten' }), isBuiltIn: true }, { platformEventTypes });
    await expect.element(page.getByText('Minstens drie nachten')).toBeVisible();
    await expect.element(page.getByTestId('name-input')).not.toBeInTheDocument();
    await expect.element(page.getByTestId('event-type-access')).toBeVisible();
    expect(document.querySelector('.button.icon.trash')).toBeNull();

    await page.getByText($t('Aanwezigheden bijhouden')).click();
    await save();

    const meta = await saved();
    expect(meta.eventTypes).toHaveLength(2);
    expect(meta.platformEventTypes).toEqual([
        PlatformEventTypeSettings.create({ id: 'camp', color: platformEventTypes[0]?.color ?? null, defaults: EventTypeDefaults.create({ attendanceEnabled: true }) }),
    ]);
});

test('a type is only deleted after a confirmation', async () => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
    const { request, saved } = setup({ type: rehearsal });
    document.querySelector<HTMLElement>('.button.icon.trash')!.click();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(request).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    document.querySelector<HTMLElement>('.button.icon.trash')!.click();
    expect((await saved()).eventTypes.map(t => t.name)).toEqual(['Concert']);
});

test('only inside a platform the last type can be deleted', () => {
    setup({ type: rehearsal }, { eventTypes: [rehearsal] });
    expect(document.querySelector('.button.icon.trash')).toBeNull();
});

test('inside a platform an organization can delete its last own type', () => {
    TestUtils.setEnvironment('userMode', 'platform');
    setup({ type: rehearsal }, { eventTypes: [rehearsal] });
    expect(document.querySelector('.button.icon.trash')).not.toBeNull();
});

test.each([false, true])('the chosen icon and color are saved, built-in: %s', async (isBuiltIn) => {
    const type = isBuiltIn ? OrganizationEventType.create({ id: 'camp', name: 'Kamp' }) : rehearsal;
    const { save, saved, present } = setup({ type, isBuiltIn });
    await page.getByTestId('icon-picker').click();
    await vi.waitFor(() => expect(present).toHaveBeenCalled());
    const { getIcon, getColor, placeholder, placeholderColor, chooseHandler, colorHandler } = present.mock.calls[0][0].components[0].properties.root.properties;
    expect([getIcon(), getColor()]).toEqual([null, null]);
    // What the list shows for a type without an icon
    expect([placeholder, placeholderColor]).toEqual([{ icon: 'calendar' }, '#6b6b6b']);
    chooseHandler({ svg: '<svg></svg>' });
    chooseHandler({ icon: 'music' });
    colorHandler('#7c4dff');
    await save();

    const meta = await saved();
    expect(isBuiltIn ? meta.platformEventTypes[0] : meta.eventTypes[0]).toMatchObject({ id: type.id, icon: { name: 'music', svg: null, image: null }, color: '#7c4dff' });
});

test('keeps what another administrator changed on a built-in type in the meantime', async () => {
    const { organization, fetchOrganization, save, saved } = setup({ type: concert, isBuiltIn: true });
    fetchOrganization.mockImplementation(() => {
        organization.meta.platformEventTypes = [PlatformEventTypeSettings.create({ id: concert.id, color: '#ff0000' })];
        return Promise.resolve(organization);
    });
    await page.getByText($t('Aanwezigheden bijhouden')).click();
    await save();

    const { platformEventTypes } = await saved();
    expect(platformEventTypes).toHaveLength(1);
    expect(platformEventTypes[0]).toMatchObject({ color: '#ff0000', defaults: { attendanceEnabled: true } });
});

test('without attendance a type has no defaults for it, but keeps the ones that were saved', async () => {
    const type = OrganizationEventType.create({ name: 'Kamp', defaults: EventTypeDefaults.create({ attendanceEnabled: true }) });
    const { save, saved } = setup({ type }, { eventTypes: [type] }, []);
    expect(page.getByTestId('attendance-enabled').elements()).toHaveLength(0);
    await page.getByTestId('visible').click();
    await save();
    expect((await saved()).eventTypes[0].defaults).toMatchObject({ visible: false, attendanceEnabled: true });
});
