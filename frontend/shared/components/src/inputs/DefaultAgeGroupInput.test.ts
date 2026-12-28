import logoUrl from '@stamhoofd/assets/images/logo/logo-small.png?url';
import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import { DefaultAgeGroup, File, Image, PlatformMembershipType } from '@stamhoofd/structures';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';
import DefaultAgeGroupInput from './DefaultAgeGroupInput.vue';

/** A bundled image, so it loads in the browser: a thumbnail hides an image that fails to load. */
const squarePhoto = Image.create({ source: new File({ id: 'cubs-photo', server: location.origin, path: logoUrl.replace(/^\//, ''), size: 1000 }) });

const ageGroups = [
    DefaultAgeGroup.create({ id: 'cubs', names: ['Welpen'], description: 'Tweede tot vierde leerjaar', minAge: 7, maxAge: 9, defaultMembershipTypeId: 'membership', squarePhoto }),
    DefaultAgeGroup.create({ id: 'helpers', names: ['Helpers'], minAge: 18 }),
    DefaultAgeGroup.create({ id: 'toddlers', names: ['Kleuters'], minAge: 0, maxAge: 5, defaultMembershipTypeId: 'membership' }),
    DefaultAgeGroup.create({ id: 'other', names: ['Andere'], defaultMembershipTypeId: 'membership' }),
];

const membershipTypes = [
    PlatformMembershipType.create({ id: 'membership', name: 'Volledig jaar' }),
    PlatformMembershipType.create({ id: 'leaders-membership', name: 'Begeleiders' }),
];

function renderInput(initial: string | null, shown = ageGroups) {
    const value = ref(initial);
    const View = defineComponent({
        setup: () => () => h(DefaultAgeGroupInput, {
            'ageGroups': shown,
            membershipTypes,
            'modelValue': value.value,
            'onUpdate:modelValue': (newValue: string | null) => {
                value.value = newValue;
            },
        }),
    });
    const screen = render(ModalStackComponent, {
        props: { root: new ComponentWithProperties(View) },
        global: {
            provide: { navigation_bottomSheetSurface: STBottomSheet },
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
        },
    });
    return { screen, value };
}

test('shows the ages in the field and in the menu, grouped by automatic membership', async () => {
    // Without an automatic membership goes last, also when the platform lists it first
    const { screen } = renderInput('cubs', [ageGroups[1], ageGroups[0], ageGroups[2], ageGroups[3]]);
    await expect.element(screen.getByTestId('default-age-group')).toHaveTextContent(/^Welpen\s*7-9 jaar$/);

    await screen.getByTestId('default-age-group').click();
    await expect.element(screen.getByRole('option')).toHaveLength(5);
    expect(screen.getByRole('option').elements().map(option => option.querySelector('.label')?.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
        'Welpen 7-9 jaar',
        'Kleuters 0-5 jaar',
        'Andere',
        'Helpers Vanaf 18 jaar',
        'Geen aansluiting of verzekering',
    ]);
    expect(screen.getByRole('group').elements()).toHaveLength(2);
    await expect.element(screen.getByRole('group', { name: 'Automatische aansluiting', exact: true }).getByRole('option')).toHaveLength(3);
    await expect.element(screen.getByRole('group', { name: 'Geen automatische aansluiting' }).getByRole('option')).toHaveLength(2);
});

test('names the automatic membership when there are several kinds', async () => {
    const leaders = DefaultAgeGroup.create({ id: 'leaders', names: ['Leiding'], defaultMembershipTypeId: 'leaders-membership' });
    const { screen } = renderInput('cubs', [...ageGroups, leaders]);
    await screen.getByTestId('default-age-group').click();
    await expect.element(screen.getByRole('group', { name: 'Automatische aansluiting: Volledig jaar' })).toBeVisible();
    await expect.element(screen.getByRole('group', { name: 'Automatische aansluiting: Begeleiders' }).getByRole('option')).toHaveLength(1);
    expect(screen.getByRole('group').elements()).toHaveLength(3);
});

test('explains an age group behind its info button', async () => {
    const { screen, value } = renderInput(null);
    await screen.getByTestId('default-age-group').click();
    await expect.element(screen.getByRole('option')).toHaveLength(5);
    expect(screen.getByText('Tweede tot vierde leerjaar').query()).toBeNull();

    screen.getByRole('option', { name: 'Welpen' }).element().querySelector('button')!.click();
    await expect.element(page.getByText('Tweede tot vierde leerjaar')).toBeVisible();
    expect(value.value).toBe(null);
    await page.getByRole('button', { name: 'Toepassen' }).click();
    await expect.poll(() => value.value).toBe('cubs');
});

test('chooses an age group, or none', async () => {
    const { screen, value } = renderInput(null);

    await screen.getByTestId('default-age-group').click();
    await screen.getByRole('option', { name: 'Welpen' }).click();
    await expect.poll(() => value.value).toBe('cubs');
    await expect.element(screen.getByRole('option').first()).not.toBeInTheDocument();

    await screen.getByTestId('default-age-group').click();
    await screen.getByRole('option').last().click();
    await expect.poll(() => value.value).toBe(null);
});

test('shows the logo of an age group in the closed field and in the menu, and nothing for one without', async () => {
    const { screen } = renderInput('cubs');
    const field = screen.getByTestId('default-age-group');
    expect(field.element().querySelector('img')?.getAttribute('src')).toBe(squarePhoto.getPublicPath());

    await field.click();
    const cubs = screen.getByRole('option', { name: 'Welpen' });
    await expect.element(cubs).toBeVisible();
    expect(cubs.element().querySelector('img')?.getAttribute('src')).toBe(squarePhoto.getPublicPath());
    expect(screen.getByRole('option', { name: 'Helpers' }).element().querySelector('img')).toBeNull();
});
