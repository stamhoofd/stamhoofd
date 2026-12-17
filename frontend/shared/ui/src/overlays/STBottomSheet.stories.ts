import type { Decorator, Meta, StoryObj } from '@storybook/vue3-vite';
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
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
        <div style="padding: 18px var(--st-horizontal-padding, 20px) 10px">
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
                    'Het oppervlak van de bottom sheet op smartphone: afgeronde bovenhoeken, een schaduw, een sleepbalk en een donkere achtergrond. De sheet is zo hoog als haar inhoud en laat bovenaan een kwart van het scherm vrij. Langere inhoud scrolt.',
                    '',
                    '`offset` schuift de sheet naar beneden met enkel `transform`, en laat de achtergrond mee vervagen. Zo kan de sleeplogica die waarde elk frame aanpassen zonder layout-werk. Een tik op de achtergrond stuurt `close`.',
                    '',
                    'De component sleept, animeert en sluit niet zelf. Dat doet `BottomSheet.vue` in `@stamhoofd/browser-navigation`. De story Slepen gebruikt een tijdelijke, eenvoudige sleeplogica om het oppervlak te beoordelen.',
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
                <div style="padding: 18px var(--st-horizontal-padding, 20px) 0">
                    <STSearchBar ref="search" v-model="query" placeholder="Zoek een filter" />
                </div>
                <FilterContent :groups="groups.filter(g => g.toLowerCase().includes(query.toLowerCase()))" />
            </STBottomSheet>`,
    }),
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

/**
 * A temporary, simple drag logic to try the surface with a mouse or on a phone.
 * The real drag logic (scroll before drag, thresholds, velocity) is built separately.
 */
export const Interactive: Story = {
    name: 'Slepen',
    render: () => ({
        components: { STBottomSheet, FilterContent },
        setup: () => {
            const offset = ref(0);
            const open = ref(true);
            let start: { y: number; offset: number; height: number; dragging: boolean } | null = null;
            let last = { y: 0, time: 0, velocity: 0 };
            let frame = 0;

            function animate(step: (dt: number) => boolean) {
                cancelAnimationFrame(frame);
                let previous = performance.now();
                const tick = (now: number) => {
                    const dt = Math.min(0.032, (now - previous) / 1000);
                    previous = now;
                    if (step(dt)) {
                        frame = requestAnimationFrame(tick);
                    }
                };
                frame = requestAnimationFrame(tick);
            }

            /** Damped spring back to 0, starting with the speed of the finger, so it overshoots a little. */
            function springBack(velocity: number) {
                let v = velocity;
                animate((dt) => {
                    v += (-400 * offset.value - 26 * v) * dt;
                    offset.value += v * dt;
                    if (Math.abs(offset.value) < 0.5 && Math.abs(v) < 10) {
                        offset.value = 0;
                        return false;
                    }
                    return true;
                });
            }

            function slideTo(target: number, done?: () => void) {
                const from = offset.value;
                let t = 0;
                animate((dt) => {
                    t = Math.min(1, t + dt / 0.25);
                    const eased = 1 - Math.pow(1 - t, 3);
                    offset.value = from + (target - from) * eased;
                    if (t >= 1) {
                        done?.();
                        return false;
                    }
                    return true;
                });
            }

            function close() {
                slideTo(start?.height ?? window.innerHeight, () => {
                    open.value = false;
                });
            }

            function reopen() {
                offset.value = window.innerHeight;
                open.value = true;
                slideTo(0);
            }

            function pointerdown(event: PointerEvent) {
                cancelAnimationFrame(frame);
                // Measure once at the start of the drag
                start = { y: event.clientY, offset: offset.value, height: (event.currentTarget as HTMLElement).closest('[role=dialog]')!.getBoundingClientRect().height, dragging: false };
                last = { y: event.clientY, time: event.timeStamp, velocity: 0 };
            }

            function pointermove(event: PointerEvent) {
                if (!start) {
                    return;
                }
                if (!start.dragging) {
                    // Small movements stay a click, so the checkboxes keep working
                    if (Math.abs(event.clientY - start.y) < 5) {
                        return;
                    }
                    start.dragging = true;
                    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
                }
                const delta = start.offset + event.clientY - start.y;
                // Resistance when pulled up past the top
                offset.value = delta >= 0 ? delta : -12 * Math.sqrt(-delta);
                const dt = event.timeStamp - last.time;
                if (dt > 0) {
                    last = { y: event.clientY, time: event.timeStamp, velocity: (event.clientY - last.y) / dt * 1000 };
                }
            }

            function pointerup(event: PointerEvent) {
                if (!start?.dragging) {
                    start = null;
                    return;
                }
                if (event.timeStamp - last.time > 100) {
                    // The finger stood still before it let go
                    last.velocity = 0;
                }
                if (offset.value > start.height / 3 || last.velocity > 800) {
                    close();
                } else {
                    springBack(last.velocity);
                }
                start = null;
            }

            onBeforeUnmount(() => cancelAnimationFrame(frame));

            return { offset, open, groups: shortGroups, close, reopen, pointerdown, pointermove, pointerup };
        },
        template: `
            <STBottomSheet v-if="open" :offset="offset" label="Leeftijdsgroep" @close="close">
                <div style="touch-action: none; user-select: none; cursor: grab" @pointerdown="pointerdown" @pointermove="pointermove" @pointerup="pointerup" @pointercancel="pointerup">
                    <FilterContent :groups="groups" />
                </div>
            </STBottomSheet>
            <button v-else class="button primary" type="button" style="position: fixed; left: 50%; bottom: 40px; transform: translateX(-50%)" @click="reopen">
                Open de sheet opnieuw
            </button>`,
    }),
};
