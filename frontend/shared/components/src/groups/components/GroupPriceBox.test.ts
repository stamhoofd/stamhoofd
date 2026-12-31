import { Group, GroupPrice, GroupSettings, GroupType, NamedObject, OrganizationRegistrationPeriod, RegistrationPeriod } from '@stamhoofd/structures';
import { shallowMount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { Validator } from '../../errors/Validator';
import GroupsInput from '#inputs/GroupsInput.vue';
import GroupPriceBox from './GroupPriceBox.vue';

function createGroup(type: GroupType, options: { priceCount?: number; groups?: NamedObject[] | null } = {}) {
    const price = GroupPrice.create({ groups: options.groups ?? null });

    return {
        price,
        group: Group.create({
            type,
            settings: GroupSettings.create({
                prices: [
                    price,
                    ...Array.from({ length: (options.priceCount ?? 2) - 1 }, () => GroupPrice.create({})),
                ],
            }),
        }),
    };
}

function mountPriceBox(type: GroupType, options: { priceCount?: number; groups?: NamedObject[] | null } = {}) {
    const { group, price } = createGroup(type, options);
    const validator = new Validator();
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

    return { wrapper, group, price };
}

function restrictionRow(wrapper: ReturnType<typeof shallowMount>) {
    return wrapper.findAll('.list-item').find(row => row.text().includes('Beperk tot bepaalde groepen'));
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

    expect(wrapper.findComponent(GroupsInput).exists()).toBe(false);

    await row.find('input[type="checkbox"]').setValue(true);
    const patch = wrapper.emitted('patch:price')?.at(-1)?.[0];
    await wrapper.setProps({ price: wrapper.props('price').patch(patch) });
    expect(wrapper.findComponent(GroupsInput).exists()).toBe(true);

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
    wrapper.findComponent(GroupsInput).vm.$emit('update:modelValue', [selectedGroup]);

    const selectionPatch = wrapper.emitted('patch:price')?.at(-1)?.[0];
    expect(price.patch(selectionPatch).groups).toEqual([selectedGroup]);

    wrapper.unmount();
});

test('keeps an enabled restriction visible when no groups are currently selected', () => {
    const { wrapper } = mountPriceBox(GroupType.EventRegistration, { groups: [] });

    expect(restrictionRow(wrapper)).toBeDefined();
    expect(wrapper.findComponent(GroupsInput).exists()).toBe(true);

    wrapper.unmount();
});
