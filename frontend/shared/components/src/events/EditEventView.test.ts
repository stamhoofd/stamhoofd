import Checkbox from '#inputs/Checkbox.vue';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import LoadingButton from '#navigation/LoadingButton.vue';
import SaveView from '#navigation/SaveView.vue';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { NetworkManager } from '@stamhoofd/networking/NetworkManager';
import { TestUtils } from '@stamhoofd/test-utils';
import { Event, EventLocation, EventMeta, Organization, OrganizationEventType, OrganizationMetaData, OrganizationPrivateMetaData, Permissions, Platform, PlatformConfig, PlatformEventType, ResourcePermissions, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { EventTypeDefaults } from '@stamhoofd/structures/attendance/EventTypeSettings.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { eventTypesFeatureFlag } from '@stamhoofd/structures/helpers/eventTypesFeature.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { inNavigation } from '../../tests/helpers/inNavigation.ts';
import EditEventView from './EditEventView.vue';

const rehearsal = OrganizationEventType.create({ name: 'Repetitie', color: '#0053ff', defaults: EventTypeDefaults.create({ attendanceEnabled: true, visible: false, location: EventLocation.create({ name: 'Zaal De Kring' }) }) });
const concert = OrganizationEventType.create({ name: 'Concert', defaults: EventTypeDefaults.create({ attendanceEnabled: true, attendanceByMembers: false }) });
const camp = PlatformEventType.create({ name: 'Kamp' });

beforeEach(() => {
    vi.restoreAllMocks();
    TestUtils.setEnvironment('userMode', 'organization');
});

function renderView(props: { event: Event; isNew: boolean; fillTypeDefaults?: boolean; callback?: () => void }, context: SessionContext, app: 'dashboard' | 'admin') {
    render(inNavigation(() => h(EditEventView, props)), {
        global: {
            components: { Checkbox, LoadingButton, SaveView, STErrorsDefault, STInputBox, STList, STListItem },
            provide: {
                $context: context,
                $organizationManager: { loadPeriods: () => new Promise(() => {}) },
                stamhoofd_app: app,
            },
            stubs: { WYSIWYGTextInput: true, DateSelection: true, TimeInput: true },
            config: { globalProperties: { $t: (globalThis as any).$t, STAMHOOFD: (globalThis as any).STAMHOOFD, $isMobile: false } as any },
            directives: { tooltip: {} },
        },
    });
}

function setup({ event: eventData = {}, props, flags = [attendanceFeatureFlag, eventTypesFeatureFlag], permissions = Permissions.create({ level: PermissionLevel.Full }), globalPermissions = null, showAttendances = true, platformTypes = [camp] }: {
    event?: Partial<Event>;
    props: { isNew: boolean; fillTypeDefaults?: boolean };
    flags?: string[];
    permissions?: Permissions;
    globalPermissions?: Permissions | null;
    /** The default of the organization */
    showAttendances?: boolean;
    platformTypes?: PlatformEventType[];
}) {
    const organization = Organization.create({
        name: 'Demokoor',
        meta: OrganizationMetaData.create({ eventTypes: [rehearsal, concert], showAttendances }),
        privateMeta: OrganizationPrivateMetaData.create({ featureFlags: flags }),
    });
    const event = Event.create({ name: TranslatedString.create('Voorjaarsconcert'), organizationId: organization.id, startDate: new Date(2027, 0, 12, 19), endDate: new Date(2027, 0, 12, 22), ...eventData });
    const context = new SessionContext(organization, Platform.create({ config: PlatformConfig.create({ eventTypes: platformTypes }) }));
    context.user = UserWithMembers.create({
        email: 'dirigent@example.com',
        permissions: UserPermissions.create({ globalPermissions, organizationPermissions: new Map([[organization.id, permissions]]) }),
    });
    const request = vi.fn().mockReturnValue(new Promise(() => {}));
    const server = { request } as unknown as SessionContext['authenticatedServer'];
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue(server);
    vi.spyOn(context, 'getAuthenticatedServerForOrganization').mockReturnValue(server);

    renderView({ event, ...props }, context, 'dashboard');

    return {
        async saved(): Promise<Event> {
            await page.getByTestId('save-button').click();
            const { body } = await vi.waitFor(() => request.mock.calls.find(([{ method }]) => method === 'PATCH')![0]);
            return props.isNew ? body.getPuts()[0].put : event.patch(body.getPatches()[0]);
        },
    };
}

function createAdminContext(flagsOf: string) {
    const flags = [attendanceFeatureFlag, eventTypesFeatureFlag];
    const organization = Organization.create({
        name: 'Demokoor',
        meta: OrganizationMetaData.create({ eventTypes: [rehearsal, concert], showAttendances: false }),
        privateMeta: OrganizationPrivateMetaData.create({ featureFlags: flagsOf === 'organization' ? flags : [] }),
    });
    const context = new SessionContext(null, Platform.create({ config: PlatformConfig.create({ featureFlags: flagsOf === 'platform' ? flags : [] }) }));
    context.user = UserWithMembers.create({ email: 'beheerder@example.com', permissions: UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) }) });
    const request = vi.fn();
    return { organization, context, request, server: { request } as unknown as SessionContext['authenticatedServer'] };
}

const typeDropdown = () => page.getByTestId('event-type');

async function chooseType(name: string) {
    await typeDropdown().click();
    // Without the styles of the app, the view covers the menu
    const option = page.getByRole('option', { name });
    await expect.element(option).toBeInTheDocument();
    (option.element() as HTMLElement).click();
    await expect.element(typeDropdown()).toHaveTextContent(name);
}

function valuesOf({ typeId, meta: { attendanceEnabled, attendanceByMembers, visible, location } }: Event) {
    return { typeId, attendanceEnabled, attendanceByMembers, visible, location: location?.name ?? null };
}

const newActivity = { isNew: true, fillTypeDefaults: true };

test('a new activity gets the defaults of its type, and of the type that is chosen instead', async () => {
    const { saved } = setup({ props: newActivity });
    await expect.element(typeDropdown()).toHaveTextContent('Repetitie');
    // Members can't answer for an activity that is hidden by the defaults of this type
    await expect.element(page.getByText($t('Leden kunnen vooraf laten weten of ze komen'))).toBeVisible();
    await expect.element(page.getByTestId('attendance-by-members')).not.toBeInTheDocument();

    await chooseType('Concert');
    await expect.element(page.getByTestId('attendance-by-members')).toBeVisible();
    expect(valuesOf(await saved())).toEqual({ typeId: concert.id, attendanceEnabled: true, attendanceByMembers: false, visible: true, location: null });
});

test('what was already changed stays when another type is chosen', async () => {
    const { saved } = setup({ props: newActivity });
    await page.getByText($t('Aanwezigheden bijhouden')).click();
    await expect.element(page.getByTestId('attendance-by-members')).not.toBeInTheDocument();

    await chooseType('Concert');
    expect(valuesOf(await saved())).toEqual({ typeId: concert.id, attendanceEnabled: false, attendanceByMembers: false, visible: true, location: null });
});

test('a duplicate keeps the values of the original', async () => {
    const { saved } = setup({ props: { isNew: true }, event: { typeId: rehearsal.id, meta: EventMeta.create({ attendanceEnabled: false, visible: true, minAge: 6 }) } });
    await chooseType('Concert');
    expect(valuesOf(await saved())).toEqual({ typeId: concert.id, attendanceEnabled: false, attendanceByMembers: true, visible: true, location: null });
});

test('an existing activity keeps its deleted type and its values', async () => {
    const { saved } = setup({ props: { isNew: false }, event: { typeId: 'deleted' } });
    await expect.element(typeDropdown()).toHaveTextContent($t('Verwijderd type'));

    await page.getByText($t('%7U')).click();
    expect(valuesOf(await saved())).toEqual({ typeId: 'deleted', attendanceEnabled: false, attendanceByMembers: true, visible: false, location: null });
});

test('without the feature flags nothing is filled in', async () => {
    setup({ props: newActivity, flags: [] });
    await expect.element(page.getByRole('combobox')).toHaveValue(rehearsal.id);
    expect(page.getByTestId('event-type').elements()).toHaveLength(0);
    expect(page.getByTestId('attendance-enabled').elements()).toHaveLength(0);
    expect(page.getByText($t('%8a'), { exact: true }).elements()).toHaveLength(0);
});

test('with only types of activities, the other defaults of a type are filled in without attendance', async () => {
    const { saved } = setup({ props: newActivity, flags: [eventTypesFeatureFlag] });
    await expect.element(typeDropdown()).toHaveTextContent('Repetitie');
    expect(page.getByTestId('attendance-enabled').elements()).toHaveLength(0);
    expect(valuesOf(await saved())).toEqual({ typeId: rehearsal.id, attendanceEnabled: false, attendanceByMembers: true, visible: false, location: 'Zaal De Kring' });
});

test('with only attendance, the defaults of a type are not filled in', async () => {
    const { saved } = setup({ props: newActivity, flags: [attendanceFeatureFlag] });
    await expect.element(page.getByRole('combobox')).toHaveValue(rehearsal.id);
    expect(typeDropdown().elements()).toHaveLength(0);
    await page.getByText($t('Aanwezigheden bijhouden')).click();
    expect(valuesOf(await saved())).toEqual({ typeId: rehearsal.id, attendanceEnabled: true, attendanceByMembers: true, visible: true, location: null });
});

test.each([
    { isNew: true, showAttendances: true },
    { isNew: true, showAttendances: false },
    { isNew: false, showAttendances: true },
    { isNew: false, showAttendances: false },
])('turning attendance on again keeps the choice who sees who is coming (new: $isNew, default: $showAttendances)', async ({ isNew, showAttendances }) => {
    const { saved } = setup({ props: { isNew, fillTypeDefaults: isNew }, flags: [attendanceFeatureFlag], event: { typeId: rehearsal.id }, showAttendances });
    const toggleAttendance = async () => await page.getByText($t('Aanwezigheden bijhouden')).click();
    const checkbox = page.getByTestId('show-attendances').getByRole('checkbox');
    await toggleAttendance();
    await expect.element(checkbox).toHaveProperty('checked', showAttendances);

    await page.getByTestId('show-attendances').click();
    await toggleAttendance();
    await expect.element(checkbox).not.toBeInTheDocument();
    await toggleAttendance();
    await expect.element(checkbox).toHaveProperty('checked', !showAttendances);
    expect((await saved()).meta.showAttendances).toBe(!showAttendances);
});

test('an activity that hides who is coming still does when attendance is turned on again', async () => {
    const { saved } = setup({ props: { isNew: false }, event: { meta: EventMeta.create({ showAttendances: false }) } });
    await page.getByText($t('Aanwezigheden bijhouden')).click();
    const { attendanceEnabled, showAttendances } = (await saved()).meta;
    expect({ attendanceEnabled, showAttendances }).toEqual({ attendanceEnabled: true, showAttendances: false });
});

test.each(['platform', 'organization'])('the admin app waits for the organization of an activity, and closes the form once it is saved (flags of the %s)', async (flagsOf) => {
    TestUtils.setEnvironment('userMode', 'platform');
    const { organization, context, server, request } = createAdminContext(flagsOf);
    let respondOrganization = (_: unknown) => {};
    request.mockImplementation(({ path, body }: { path: string; body: any }) => {
        if (path === '/organization') {
            return new Promise(resolve => respondOrganization = resolve);
        }
        return Promise.resolve({ data: body.getPuts().map(({ put }: { put: Event }) => put) });
    });
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue(server);
    vi.spyOn(context, 'getOptionalAuthenticatedServerForOrganization').mockReturnValue(server);
    const callback = vi.fn();
    const event = Event.create({ name: TranslatedString.create('Voorjaarsconcert'), organizationId: organization.id, typeId: concert.id, startDate: new Date(2027, 0, 12, 19), endDate: new Date(2027, 0, 12, 22) });
    renderView({ event, isNew: true, fillTypeDefaults: true, callback }, context, 'admin');

    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(page.getByTestId('attendance-enabled').elements()).toHaveLength(0);
    respondOrganization({ data: organization });
    // The defaults of the type and the organization
    await expect.element(page.getByTestId('attendance-enabled').getByRole('checkbox')).toHaveProperty('checked', true);
    await expect.element(page.getByTestId('attendance-by-members').getByRole('checkbox')).toHaveProperty('checked', false);
    await page.getByTestId('attendance-by-members').click();
    await expect.element(page.getByTestId('show-attendances').getByRole('checkbox')).toHaveProperty('checked', false);

    await page.getByTestId('save-button').click();
    await vi.waitFor(() => expect(callback).toHaveBeenCalledOnce());
});

test('the admin app fills in the defaults of an organization that was just chosen, with its own feature flags', async () => {
    TestUtils.setEnvironment('userMode', 'platform');
    const { organization, context, server, request } = createAdminContext('organization');
    // Without a login, the results have no private settings
    const result = organization.clone();
    result.privateMeta = null;
    vi.spyOn(NetworkManager, 'server', 'get').mockReturnValue({ request: vi.fn().mockResolvedValue({ data: [result] }) } as any);
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue(server);
    vi.spyOn(context, 'getOptionalAuthenticatedServerForOrganization').mockReturnValue(server);
    request.mockResolvedValue({ data: organization });
    const event = Event.create({ name: TranslatedString.create('Voorjaarsconcert'), organizationId: null, typeId: concert.id });
    renderView({ event, isNew: true, fillTypeDefaults: true }, context, 'admin');

    await page.getByText($t('%7T'), { exact: true }).click();
    await page.getByTestId('organization-search-input').fill('Demo');
    await expect.element(page.getByTestId('organization-button')).toBeInTheDocument();
    (page.getByTestId('organization-button').element() as HTMLElement).click();

    await expect.element(typeDropdown()).toBeVisible();
    await chooseType('Concert');
    await expect.element(page.getByTestId('attendance-enabled').getByRole('checkbox')).toHaveProperty('checked', true);
    await expect.element(page.getByTestId('attendance-by-members').getByRole('checkbox')).toHaveProperty('checked', false);
});

test('an activity that is no longer national after all keeps its own type and dates', async () => {
    TestUtils.setEnvironment('userMode', 'platform');
    const platformType = PlatformEventType.create({ name: 'Weekend', minimumDays: 2 });
    const { saved } = setup({ props: { isNew: false }, event: { typeId: rehearsal.id }, platformTypes: [platformType], globalPermissions: Permissions.create({ level: PermissionLevel.Full }) });
    const national = page.getByText($t('%7T'), { exact: true });
    await expect.element(typeDropdown()).toHaveTextContent('Repetitie');
    await national.click();
    await expect.element(typeDropdown()).not.toBeInTheDocument();
    await national.click();
    await expect.element(typeDropdown()).toHaveTextContent('Repetitie');

    await page.getByText($t('%7U')).click();
    const event = await saved();
    expect(event.typeId).toBe(rehearsal.id);
    expect(event.endDate).toEqual(new Date(2027, 0, 12, 22));
});

test('a national activity only has the types of the platform, and no attendance', async () => {
    TestUtils.setEnvironment('userMode', 'platform');
    const { saved } = setup({ props: newActivity, event: { organizationId: null, typeId: rehearsal.id }, globalPermissions: Permissions.create({ level: PermissionLevel.Full }) });
    expect(page.getByTestId('attendance-enabled').elements()).toHaveLength(0);
    // The only type is not a choice
    expect(typeDropdown().elements()).toHaveLength(0);

    expect(valuesOf(await saved())).toEqual({ typeId: camp.id, attendanceEnabled: false, attendanceByMembers: true, visible: true, location: null });
});

test('someone who can only create one type gets that type, for the whole organization', async () => {
    const { saved } = setup({
        props: newActivity,
        permissions: Permissions.create({
            resources: new Map([[PermissionsResourceType.EventTypes, new Map([
                [concert.id, ResourcePermissions.create({ accessRights: [AccessRight.EventWrite] })],
                [rehearsal.id, ResourcePermissions.create({ level: PermissionLevel.Write })],
            ])]]),
        }),
    });
    expect(typeDropdown().elements()).toHaveLength(0);

    const event = await saved();
    expect(event.typeId).toBe(concert.id);
    expect(event.meta.groups).toBeNull();
});

test('someone who organizes activities for a group has to choose a group, except for a type they can create', async () => {
    setup({
        props: newActivity,
        permissions: Permissions.create({
            resources: new Map([
                [PermissionsResourceType.Groups, new Map([['group', ResourcePermissions.create({ accessRights: [AccessRight.EventWrite] })]])],
                [PermissionsResourceType.EventTypes, new Map([[concert.id, ResourcePermissions.create({ accessRights: [AccessRight.EventWrite] })]])],
            ]),
        }),
    });
    await expect.element(page.getByText($t('%P4'), { exact: true })).toBeVisible();

    await chooseType('Concert');
    await expect.element(page.getByText($t('%P4'), { exact: true })).not.toBeInTheDocument();
});
