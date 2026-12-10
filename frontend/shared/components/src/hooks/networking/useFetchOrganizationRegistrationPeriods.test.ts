import { PatchableArray } from '@stamhoofd/common-encoding';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { RequestResult } from '@stamhoofd/common-networking';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Organization, OrganizationRegistrationPeriod, Platform, RegistrationPeriod, RegistrationPeriodList } from '@stamhoofd/structures';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { defineComponent, h, toRaw } from 'vue';
import { usePatchOrganization } from '#organizations/usePatchOrganization';
import { useOrganizationRegistrationPeriods } from './useFetchOrganizationRegistrationPeriods';
import { usePatchOrganizationPeriods } from './usePatchOrganizationPeriods';

test('reloads cached periods after switching the current organization period', async () => {
    const period = RegistrationPeriod.create({ customName: 'Original' });
    const original = OrganizationRegistrationPeriod.create({ period });
    const next = OrganizationRegistrationPeriod.create({
        period: RegistrationPeriod.create({ customName: 'Next' }),
    });
    const context = new SessionContext(Organization.create({ period: original.clone() }), Platform.create({}));
    const organization = context.organization!;
    const initial = RegistrationPeriodList.create({ periods: [period], organizationPeriods: [original] });
    organization.periods = initial;

    const server = context.server;
    const request = vi.spyOn(server, 'request')
        .mockResolvedValueOnce(new RequestResult(Organization.create({ id: organization.id, period: next.clone() })))
        .mockResolvedValueOnce(new RequestResult({ results: [next.period] }))
        .mockResolvedValueOnce(new RequestResult({ results: [next] }));
    const authenticatedServer = vi.spyOn(toRaw(context), 'authenticatedServer', 'get').mockReturnValue(server);
    const getAuthenticatedServerForOrganization = vi.spyOn(toRaw(context), 'getAuthenticatedServerForOrganization');
    const sessionChanged = vi.fn();
    const organizationUpdated = vi.fn();
    const periodsInvalidated = vi.fn();
    const listenerOwner = {};
    context.addListener(listenerOwner, sessionChanged);
    GlobalEventBus.addListener(listenerOwner, 'organization-updated', organizationUpdated);
    GlobalEventBus.addListener(listenerOwner, 'organization-periods-invalidated', periodsInvalidated);

    let patchOrganization!: ReturnType<typeof usePatchOrganization>;
    const wrapper = mount(defineComponent({
        setup() {
            patchOrganization = usePatchOrganization();
            const list = useOrganizationRegistrationPeriods({ shouldRetry: false });
            return () => h('div', list.value?.organizationPeriods[0]?.period.customName ?? 'Loading');
        },
    }), { global: { provide: { $context: context } } });

    try {
        expect(wrapper.text()).toBe('Original');
        expect(toRaw(organization.periods)).toBe(initial);
        expect(request).not.toHaveBeenCalled();

        const patch = Organization.patch({ period: OrganizationRegistrationPeriod.patch({ id: next.id }) });
        await patchOrganization(patch, { cancelOnUnmount: false });
        await flushPromises();
        expect(wrapper.text()).toBe('Next');
        expect(context.organization).toBe(organization);
        expect(organization.period.id).toBe(next.id);
        expect(organization.periods?.organizationPeriods[0].id).toBe(next.id);
        expect(sessionChanged).toHaveBeenCalledExactlyOnceWith('organization');
        expect(organizationUpdated).toHaveBeenCalledExactlyOnceWith(organization, 'organization-updated');
        expect(periodsInvalidated).toHaveBeenCalledExactlyOnceWith(organization.id, 'organization-periods-invalidated');
        expect(getAuthenticatedServerForOrganization).not.toHaveBeenCalled();
        expect(request).toHaveBeenNthCalledWith(1, expect.objectContaining({
            body: expect.objectContaining({ id: organization.id }),
            owner: undefined,
        }));
        expect(request.mock.calls.map(([options]) => [options.method, options.path, options.shouldRetry])).toEqual([
            ['PATCH', '/organization', false],
            ['GET', '/registration-periods', false],
            ['GET', '/organization/registration-periods', false],
        ]);
    } finally {
        wrapper.unmount();
        GlobalEventBus.removeListener(listenerOwner);
        context.removeListener(listenerOwner);
        authenticatedServer.mockRestore();
        getAuthenticatedServerForOrganization.mockRestore();
        request.mockRestore();
    }
});

test('a mounted reader reloads after a period patch and ignores the pre-patch response', async () => {
    const original = OrganizationRegistrationPeriod.create({
        period: RegistrationPeriod.create({}),
    });
    original.settings.categories[0].settings.name = 'Original';
    const edited = original.clone();
    edited.settings.categories[0].settings.name = 'Edited';
    const organization = Organization.create({ period: original.clone() });

    let resolveOldResponse!: (response: { data: { results: OrganizationRegistrationPeriod[] } }) => void;
    const oldResponse = new Promise<{ data: { results: OrganizationRegistrationPeriod[] } }>((resolve) => {
        resolveOldResponse = resolve;
    });
    const request = vi.fn()
        .mockResolvedValueOnce({ data: { results: [original.period.clone()] } })
        .mockReturnValueOnce(oldResponse)
        .mockResolvedValueOnce({ data: [edited.clone()] })
        .mockResolvedValueOnce({ data: { results: [edited.period.clone()] } })
        .mockResolvedValueOnce({ data: { results: [edited.clone()] } });

    let patchPeriods!: ReturnType<typeof usePatchOrganizationPeriods>;
    const wrapper = mount(defineComponent({
        setup() {
            patchPeriods = usePatchOrganizationPeriods();
            const list = useOrganizationRegistrationPeriods({ shouldRetry: true });
            return () => h('div', list.value?.organizationPeriods[0]?.settings.categories[0]?.settings.name ?? 'Loading');
        },
    }), { global: { provide: { $context: { organization, authenticatedServer: { request } } } } });

    try {
        await flushPromises();
        expect(request).toHaveBeenCalledTimes(2);
        expect(request).toHaveBeenNthCalledWith(1, expect.objectContaining({ shouldRetry: true }));
        expect(request).toHaveBeenNthCalledWith(2, expect.objectContaining({ shouldRetry: true }));
        expect(wrapper.text()).toBe('Loading');

        const patch = new PatchableArray() as PatchableArrayAutoEncoder<OrganizationRegistrationPeriod>;
        patch.addPatch(OrganizationRegistrationPeriod.patch({ id: edited.id, settings: edited.settings }));
        await patchPeriods(patch);
        await flushPromises();
        expect(wrapper.text()).toBe('Edited');

        resolveOldResponse({ data: { results: [original] } });
        await flushPromises();
        expect(wrapper.text()).toBe('Edited');
        expect(organization.period.settings.categories[0].settings.name).toBe('Edited');
        expect(request).toHaveBeenCalledTimes(5);
    } finally {
        wrapper.unmount();
    }
});
