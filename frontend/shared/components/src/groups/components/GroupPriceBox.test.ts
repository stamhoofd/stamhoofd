import { Group, GroupPrice, GroupSettings, GroupType, NamedObject, Organization, OrganizationRegistrationPeriod, RegistrationPeriod } from '@stamhoofd/structures';
import { shallowMount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { Validator } from '../../errors/Validator';
import GroupsPillInput from '#inputs/GroupsPillInput.vue';
import GroupPriceBox from './GroupPriceBox.vue';

type Options = {
    priceCount?: number;
    groups?: NamedObject[] | null;
    // The organization that is signed in, null in the administration portal
    signedInOrganizationId?: string | null;
};

const organizationId = 'organizer';

function createGroup(type: GroupType, options: Options = {}) {
    const price = GroupPrice.create({ groups: options.groups ?? null });

    return {
        price,
        group: Group.create({
            type,
            organizationId,
            settings: GroupSettings.create({
                prices: [
                    price,
                    ...Array.from({ length: (options.priceCount ?? 2) - 1 }, () => GroupPrice.create({})),
                ],
            }),
        }),
    };
}

function mountPriceBox(type: GroupType, options: Options = {}) {
    const { group, price } = createGroup(type, options);
    const validator = new Validator();
    const signedInOrganizationId = options.signedInOrganizationId === undefined ? organizationId : options.signedInOrganizationId;
    const wrapper = shallowMount(GroupPriceBox, {
        props: {
            price,
            group,
            period: OrganizationRegistrationPeriod.create({ period: RegistrationPeriod.create({}) }),
            errors: {
                errorBox: null,
                validator,
                handle: vi.fn(),
                clear: vi.fn(),
            },
            validator,
        },
        global: {
            mocks: {
                $t: (key: string) => key,
            },
            provide: {
                $context: {
                    organization: signedInOrganizationId ? Organization.create({ id: signedInOrganizationId }) : null,
                },
                reactive_navigation_present: ref(vi.fn()),
            },
            directives: {
                tooltip: {},
            },
            stubs: {
                Checkbox: defineComponent({
                    props: {
                        modelValue: Boolean,
                    },
                    emits: ['update:modelValue'],
                    setup(props, { emit }) {
                        return () => h('input', {
                            type: 'checkbox',
                            checked: props.modelValue,
                            onChange: (event: Event) => emit('update:modelValue', (event.currentTarget as HTMLInputElement).checked),
                        });
                    },
                }),
                STCheckboxListItem: defineComponent({
                    props: {
                        modelValue: Boolean,
                        disabled: Boolean,
                    },
                    emits: ['update:modelValue'],
                    setup(props, { emit, slots }) {
                        return () => h('div', { class: 'checkbox-list-item' }, [
                            h('input', {
                                type: 'checkbox',
                                checked: props.modelValue,
                                disabled: props.disabled,
                                onChange: (event: Event) => emit('update:modelValue', (event.currentTarget as HTMLInputElement).checked),
                            }),
                            ...(props.modelValue ? (slots.default?.() ?? []) : []),
                        ]);
                    },
                }),
                STErrorsDefault: true,
                TInput: true,
                ReduceablePriceInput: true,
                STInputBox: true,
                TimeInput: true,
                DateSelection: true,
                NumberInputBox: true,
                GroupPriceDiscountsInput: true,
                STList: defineComponent({
                    setup(_, { slots }) {
                        return () => h('div', slots.default?.());
                    },
                }),
                STListItem: defineComponent({
                    setup(_, { slots }) {
                        return () => h('div', { class: 'list-item' }, [
                            ...(slots.left?.() ?? []),
                            ...(slots.default?.() ?? []),
                            ...(slots.right?.() ?? []),
                        ]);
                    },
                }),
            },
        },
    });

    return { wrapper, group, price, validator };
}

function restrictionRow(wrapper: ReturnType<typeof shallowMount>) {
    const row = wrapper.find('.checkbox-list-item');
    return row.exists() ? row : undefined;
}

test('only displays the group restriction option for EventRegistration groups', () => {
    for (const type of [GroupType.Membership, GroupType.WaitingList]) {
        const { wrapper } = mountPriceBox(type);

        expect(restrictionRow(wrapper)).toBeUndefined();
        wrapper.unmount();
    }

    const { wrapper } = mountPriceBox(GroupType.EventRegistration);
    expect(restrictionRow(wrapper)).toBeDefined();
    wrapper.unmount();
});

test('hides the group picker until the EventRegistration price restriction is enabled', async () => {
    const { wrapper } = mountPriceBox(GroupType.EventRegistration);
    const row = restrictionRow(wrapper)!;

    expect(wrapper.findComponent(GroupsPillInput).exists()).toBe(false);

    await row.find('input[type="checkbox"]').setValue(true);
    const patch = wrapper.emitted('patch:price')?.at(-1)?.[0];
    await wrapper.setProps({ price: wrapper.props('price').patch(patch) });
    expect(wrapper.findComponent(GroupsPillInput).exists()).toBe(true);

    wrapper.unmount();
});

test('emits selected groups when enabling and editing the restriction, and null when disabling it', async () => {
    const selectedGroup = NamedObject.create({ id: 'required-group', name: 'Required group' });
    const { wrapper, price } = mountPriceBox(GroupType.EventRegistration, { groups: [selectedGroup] });

    const row = restrictionRow(wrapper)!;
    await row.find('input[type="checkbox"]').setValue(false);

    const disablePatch = wrapper.emitted('patch:price')?.at(-1)?.[0];
    expect(price.patch(disablePatch).groups).toBeNull();

    await wrapper.setProps({ price: price.patch(disablePatch) });
    await restrictionRow(wrapper)!.find('input[type="checkbox"]').setValue(true);

    const enablePatch = wrapper.emitted('patch:price')?.at(-1)?.[0];
    expect(price.patch(enablePatch).groups).toEqual([]);

    await wrapper.setProps({ price: price.patch(enablePatch) });
    wrapper.findComponent(GroupsPillInput).vm.$emit('update:modelValue', [selectedGroup]);

    const selectionPatch = wrapper.emitted('patch:price')?.at(-1)?.[0];
    expect(price.patch(selectionPatch).groups).toEqual([selectedGroup]);

    wrapper.unmount();
});

test('keeps an enabled restriction visible when no groups are currently selected', () => {
    const { wrapper } = mountPriceBox(GroupType.EventRegistration, { groups: [] });

    expect(restrictionRow(wrapper)).toBeDefined();
    expect(wrapper.findComponent(GroupsPillInput).exists()).toBe(true);

    wrapper.unmount();
});

test('keeps an enabled restriction visible when only one price remains', () => {
    const groups = [NamedObject.create({ id: 'required-group', name: 'Required group' })];
    const { wrapper } = mountPriceBox(GroupType.EventRegistration, { priceCount: 1, groups });
    expect(restrictionRow(wrapper)).toBeDefined();
    wrapper.unmount();

    const { wrapper: unrestricted } = mountPriceBox(GroupType.EventRegistration, { priceCount: 1 });
    expect(restrictionRow(unrestricted)).toBeUndefined();
    unrestricted.unmount();
});

test('requires at least one group when the restriction is enabled', async () => {
    const { wrapper, price, validator } = mountPriceBox(GroupType.EventRegistration, { groups: [] });
    expect(await validator.validate()).toBe(false);

    await wrapper.setProps({ price: price.patch({ groups: [NamedObject.create({ id: 'required-group' })] as any }) });
    expect(await validator.validate()).toBe(true);
    wrapper.unmount();
});

test.each([
    ['another organization', 'other-organization'],
    ['no organization', null],
])('only shows the names of the groups when signed in to %s', (_label, signedInOrganizationId) => {
    const groups = [NamedObject.create({ id: 'required-group', name: 'Required group' })];
    const { wrapper } = mountPriceBox(GroupType.EventRegistration, { groups, signedInOrganizationId });
    expect(restrictionRow(wrapper)!.text()).toContain('Required group');
    expect(restrictionRow(wrapper)!.find('input').element.disabled).toBe(true);
    expect(wrapper.findComponent(GroupsPillInput).exists()).toBe(false);
    wrapper.unmount();

    const { wrapper: unrestricted } = mountPriceBox(GroupType.EventRegistration, { signedInOrganizationId });
    expect(restrictionRow(unrestricted)).toBeUndefined();
    unrestricted.unmount();
});
