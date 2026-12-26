import type { Decorator, Meta, StoryObj } from '@storybook/vue3-vite';
import { ComponentWithProperties, ModalStackComponent, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { nextTick, onMounted, provide, ref, useTemplateRef } from 'vue';
import STButton from '../actions/STButton.vue';
import STFilterButton from '../actions/STFilterButton.vue';
import STSearchBar from '../inputs/STSearchBar.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STView from '../layout/STView.vue';
import STTitle from '../typography/STTitle.vue';
import STBottomSheet from './STBottomSheet.vue';

const members = [
    ['Jules Van den Broeck', 'Welpen · 8 jaar'],
    ['Finn De Smet', 'Welpen · 9 jaar'],
    ['Noor Maes', 'Kapoenen · 7 jaar'],
    ['Lotte Peeters', 'Jonggivers · 12 jaar'],
    ['Mats Claes', 'Givers · 15 jaar'],
    ['Emma Willems', 'Jins · 17 jaar'],
    ['Lars Jacobs', 'Kapoenen · 6 jaar'],
    ['Fien Goossens', 'Welpen · 10 jaar'],
];

const shortGroups = ['Kapoenen', 'Welpen', 'Jonggivers'];
const longGroups = ['Kapoenen', 'Welpen', 'Jonggivers', 'Givers', 'Jins', 'Leiding', 'Oudleiding', 'Vrienden', 'Ouders', 'Sympathisanten', 'Kookploeg', 'Materiaalmeesters', 'Groepsleiding', 'Kampteam'];

/** The members page behind the sheet, to judge the backdrop and the space above the sheet. */
const withPage: Decorator = story => ({
    components: { story, STView, STTitle, STSearchBar, STFilterButton, STList, STListItem },
    setup: () => ({ members }),
    template: `
        <div style="height: 100vh; display: grid;">
            <STView title="Leden" width="full" :hide-title="true">
                <template #navigation-right>
                    <button class="button icon navigation add" type="button" aria-label="Lid toevoegen" />
                    <button class="button icon navigation more" type="button" aria-label="Meer opties" />
                </template>
                <template #title>
                    <STTitle>
                        Leden
                        <template #suffix>412</template>
                    </STTitle>
                </template>
                <STSearchBar>
                    <STFilterButton />
                </STSearchBar>
                <STList>
                    <STListItem v-for="[name, description] of members" :key="name">
                        <h3 class="style-title-list">{{ name }}</h3>
                        <p class="style-description-small">{{ description }}</p>
                    </STListItem>
                </STList>
            </STView>
            <story />
        </div>`,
});

/** Content as the filter window shows it: a title and a list with checkboxes. Only for the stories. */
const FilterContent = {
    components: { STList, STListItem },
    props: {
        groups: { type: Array, required: true },
    },
    setup: () => ({ selected: ref(['Kapoenen', 'Givers']) }),
    template: `
        <div style="padding: calc(var(--st-safe-area-top, 0px) + 18px) var(--st-horizontal-padding, 20px) calc(10px + max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px)))">
            <h2 class="style-title-2">Leeftijdsgroep</h2>
            <STList>
                <STListItem v-for="group of groups" :key="group" element-name="label" :selectable="true">
                    <template #left>
                        <div class="checkbox">
                            <input v-model="selected" type="checkbox" :value="group">
                            <div>
                                <div>
                                    <svg width="10" height="9" viewBox="0 0 10 9" fill="none" xmlns="http://www.w3.org/2000/svg">
                                        <path d="M1 4L4 8L9 1" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                                    </svg>
                                </div>
                            </div>
                        </div>
                    </template>
                    <h3 class="style-title-list">{{ group }}</h3>
                </STListItem>
            </STList>
        </div>`,
};

const meta = {
    title: 'Overlays/STBottomSheet',
    component: STBottomSheet,
    tags: ['autodocs'],
    globals: {
        viewport: { value: 'phone', isRotated: false },
    },
    parameters: {
        docs: {
            // The sheet covers the whole screen, so every story gets its own frame
            story: { inline: false, height: '700px' },
            description: {
                component: [
                    'Het oppervlak van de bottom sheet op smartphone: afgeronde bovenhoeken, een sleepbalk en een donkere achtergrond, met de maten en kleuren van het platform (iOS of Android). De sleepbalk ligt over de bovenkant van de inhoud. De inhoud krijgt die hoogte als `--st-safe-area-top` en houdt er rekening mee zoals met de veilige zone van een scherm, zodat de navigatiebalk van een view onder de sleepbalk doorloopt. De sheet is zo hoog als haar inhoud en laat bovenaan 40px vrij onder de veilige zone. Langere inhoud scrolt; een view erin is zo hoog als haar inhoud.',
                    '',
                    '`offset` schuift de sheet naar beneden met enkel `transform`, en laat de achtergrond mee vervagen, voor een sheet die stilstaat zoals in deze stories. De sleeplogica geeft geen `offset` mee: die schrijft `transform` en `opacity` rechtstreeks op de elementen `surface` en `backdrop` die de component blootstelt, en animeert ze met de Web Animations API, zonder de component opnieuw te renderen. Een tik op de achtergrond stuurt `close`.',
                    '',
                    '`viewport` geeft de hoogte van het scherm en de delen boven en onder die niet zichtbaar zijn, zoals het virtuele toetsenbord. De sheet blijft op haar plaats en loopt door onder het toetsenbord. Haar inhoud krijgt het deel dat het toetsenbord bedekt als `--keyboard-height` en houdt er rekening mee zoals met de veilige zone onderaan: de inhoud kan verder scrollen, zodat alles boven het toetsenbord zichtbaar wordt. Zonder `viewport` volgt de sheet `--keyboard-height` van de app.',
                    '',
                    'Liggen er meerdere bottom sheets op elkaar, dan blijven er maximaal twee zichtbaar achter de bovenste, telkens wat smaller en donkerder. `BottomSheet.vue` verplaatst en verkleint daarvoor `stack`, en past de dekking van `shade` en `shadow` aan. De achtergrond en de grote schaduw zijn er maar één keer.',
                    '',
                    'De component sleept, animeert en sluit niet zelf. Dat doet `BottomSheet.vue` in `@stamhoofd/browser-navigation`, met `modalDisplayStyle: \'bottom-sheet\'`. Probeer het in de story Slepen in de navigatie, met aanraken (of aanraken nabootsen in de ontwikkelaarstools).',
                ].join('\n'),
            },
        },
    },
    args: {
        offset: 0,
        label: 'Leeftijdsgroep',
    },
    argTypes: {
        offset: { control: { type: 'range', min: -60, max: 600, step: 1 } },
        viewport: { control: { type: 'object' } },
    },
    decorators: [withPage],
} satisfies Meta<typeof STBottomSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ShortContent: Story = {
    name: 'Korte inhoud',
    render: args => ({
        components: { STBottomSheet, FilterContent },
        setup: () => ({ args, groups: shortGroups }),
        template: `
            <STBottomSheet v-bind="args">
                <FilterContent :groups="groups" />
            </STBottomSheet>`,
    }),
};

export const LongContent: Story = {
    name: 'Lange, scrollende inhoud',
    render: args => ({
        components: { STBottomSheet, FilterContent },
        setup: () => ({ args, groups: longGroups }),
        template: `
            <STBottomSheet v-bind="args">
                <FilterContent :groups="groups" />
            </STBottomSheet>`,
    }),
};

export const FocusedField: Story = {
    name: 'Veld in focus',
    render: args => ({
        components: { STBottomSheet, STSearchBar, FilterContent },
        setup: () => {
            const search = useTemplateRef<InstanceType<typeof STSearchBar>>('search');
            onMounted(async () => {
                await nextTick();
                search.value?.focus();
            });
            return { args, groups: longGroups.slice(0, 6), query: ref('') };
        },
        template: `
            <STBottomSheet v-bind="args">
                <div style="padding: calc(var(--st-safe-area-top, 0px) + 18px) var(--st-horizontal-padding, 20px) max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px))">
                    <STSearchBar ref="search" v-model="query" placeholder="Zoek een filter" />
                </div>
                <FilterContent :groups="groups.filter(g => g.toLowerCase().includes(query.toLowerCase()))" />
            </STBottomSheet>`,
    }),
};

export const WithKeyboard: Story = {
    name: 'Met het toetsenbord open',
    args: {
        // As BottomSheet.vue passes it when a keyboard of 300px is open on the phone viewport
        viewport: { height: 844, top: 0, bottom: 300 },
    },
    render: FocusedField.render,
};

export const Offset: Story = {
    name: 'Half weggesleept',
    args: {
        offset: 180,
    },
    render: args => ({
        components: { STBottomSheet, FilterContent },
        setup: () => ({ args, groups: longGroups.slice(0, 5) }),
        template: `
            <STBottomSheet v-bind="args">
                <FilterContent :groups="groups" />
            </STBottomSheet>`,
    }),
};

export const PulledUp: Story = {
    name: 'Voorbij de top getrokken',
    args: {
        offset: -30,
    },
    render: Offset.render,
};

const SheetDetailView = {
    components: { STView, FilterContent },
    setup: () => ({ groups: longGroups }),
    template: `
        <STView title="Alle groepen" :hide-title="true">
            <FilterContent :groups="groups" />
        </STView>`,
};

/** A view in the bottom sheet that pushes a second view, to see the sheet animate its height. */
const SheetRootView = {
    components: { STView, STButton, FilterContent },
    setup: () => {
        const show = useShow();
        return {
            groups: shortGroups,
            more: () => show({ components: [new ComponentWithProperties(SheetDetailView)] }),
        };
    },
    template: `
        <STView title="Leeftijdsgroep" :hide-title="true">
            <FilterContent :groups="groups" />
            <div style="padding: 0 var(--st-horizontal-padding, 20px) 20px">
                <STButton variant="secondary" @click="more">Alle groepen</STButton>
            </div>
        </STView>`,
};

/** The page behind the sheet, with a button that presents the sheet like the apps do. */
const PresentingView = {
    components: { STButton },
    setup: () => {
        const present = usePresent();
        return {
            open: () => present({
                components: [new ComponentWithProperties(SheetRootView)],
                modalDisplayStyle: 'bottom-sheet',
            }),
        };
    },
    template: `
        <div style="position: fixed; left: 50%; bottom: 40px; transform: translateX(-50%)">
            <STButton variant="primary" @click="open">Open de bottom sheet</STButton>
        </div>`,
};

/**
 * The real bottom sheet: `BottomSheet.vue` from `@stamhoofd/browser-navigation` with this surface.
 * Drag with touch (a phone, or touch emulation in the developer tools of the browser).
 */
export const InNavigation: Story = {
    name: 'Slepen in de navigatie',
    render: () => ({
        components: { ModalStackComponent },
        setup: () => {
            // Apps provide the surface in VueGlobalHelper.setup
            provide('navigation_bottomSheetSurface', STBottomSheet);
            return { root: new ComponentWithProperties(PresentingView) };
        },
        template: '<ModalStackComponent :root="root" />',
    }),
};
