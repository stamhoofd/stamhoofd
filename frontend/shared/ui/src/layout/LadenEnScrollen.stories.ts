import './LadenEnScrollen.stories.scss';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, userEvent, within } from 'storybook/test';
import { computed, onMounted, ref, watch } from 'vue';
import STCheckbox from '#inputs/STCheckbox.vue';
import STSearchBar from '#inputs/STSearchBar.vue';
import STListItemDetail from '#typography/STListItemDetail.vue';
import STTag from '#typography/STTag.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemSkeleton from './STListItemSkeleton.vue';
import STListItemSummary from './STListItemSummary.vue';

const names = [
    'Lotte Peeters', 'Jan De Smet', 'Ella Maes', 'Noor Jacobs', 'Amir Willems', 'Sofie Goossens',
    'Lars Claes', 'Mila Hermans', 'Otis Wouters', 'Jules Dubois', 'Maya Van Damme', 'Leo Martens',
    'Finn Vermeulen', 'Emma Smits', 'Sien De Vos', 'Anna Jansen', 'Hugo Pauwels', 'Lena Vos',
];
const rows = names.map((name, index) => ({
    name,
    number: 1047 - index,
    lines: index % 3 === 0 ? '2× Spaghetti · Volwassene\n1× Spaghetti · Kind\n2× Dessertbuffet' : '1× Spaghetti · Vegetarisch',
    total: index % 3 === 0 ? '€ 46,00' : '€ 12,00',
    note: index % 3 === 0 ? 'Graag de saus apart verpakken. Mijn dochter komt de bestelling ophalen na de repetitie in de sporthal.' : '',
}));

const actions = {
    laden: 'Toon geladen bestellingen',
    begin: '',
    boven: 'Voeg een opmerking toe aan 1046 boven beeld',
    terug: 'Scrol 30 px omhoog en laad 1045',
    breedte: 'Versmal de lijst tot 390 px',
    binnen: 'Voeg een opmerking toe aan 1043',
    einde: '',
};

const meta = {
    title: 'Layout/Laden en scrollen',
    parameters: { layout: 'fullscreen' },
    argTypes: { situatie: { control: false } },
    play: async ({ canvasElement, args }) => {
        await document.fonts.ready;
        const canvas = within(canvasElement);
        const viewport = canvas.getByRole('region');
        const top = (number: number) => viewport.querySelector(`[data-number="${number}"]`)!.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
        if (args.situatie === 'begin') {
            await expect(Math.abs(top(1047))).toBeLessThan(1);
            return;
        }
        if (args.situatie === 'einde') {
            await expect(viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight).toBeLessThan(1);
            return;
        }
        const toggle = canvas.getByRole('checkbox');
        if (args.situatie === 'laden') {
            await expect(canvas.queryAllByRole('article')).toHaveLength(0);
            await userEvent.click(toggle);
            await expect(canvas.getAllByRole('article')).toHaveLength(rows.length);
        } else {
            const next = top(1042);
            const height = viewport.scrollHeight;
            await expect(Math.abs(top(1044))).toBeLessThan(1);
            await userEvent.click(toggle);
            await expect(Math.abs(top(1044) - (args.situatie === 'terug' ? 30 : 0))).toBeLessThan(1);
            if (args.situatie === 'breedte') {
                const example = canvasElement.querySelector('.st-scroll-example')!;
                await expect(example.getBoundingClientRect().width).toBe(Math.min(390, canvasElement.clientWidth));
            }
            if (args.situatie === 'boven') {
                await expect(viewport.scrollHeight).toBeGreaterThan(height);
                await expect(Math.abs(top(1042) - next)).toBeLessThan(1);
            }
            if (args.situatie === 'binnen') {
                await expect(top(1042)).toBeGreaterThan(next);
            }
        }
        await userEvent.click(toggle);
    },
    render: ({ situatie }) => ({
        components: { STSearchBar, STCheckbox, STList, STListItem, STListItemSkeleton, STListItemSummary, STListItemDetail, STTag },
        setup() {
            const viewport = ref<HTMLElement>();
            const changed = ref(false);
            const query = ref('');
            const loading = computed(() => situatie === 'laden' && !changed.value);
            const results = computed(() => rows.filter(row => row.name.toLowerCase().includes(query.value.toLowerCase()) || String(row.number).includes(query.value)));

            // Stage the two snapshots of each example without a virtual list or a data source.
            function position() {
                const list = viewport.value;
                if (!list) {
                    return;
                }
                const anchor = list.querySelector('[data-number="1044"]');
                if (query.value || situatie === 'begin' || situatie === 'laden') {
                    list.scrollTop = 0;
                } else if (situatie === 'einde') {
                    list.scrollTop = list.scrollHeight;
                } else if (anchor) {
                    const offset = situatie === 'terug' && changed.value ? 30 : 0;
                    list.scrollTop += anchor.getBoundingClientRect().top - list.getBoundingClientRect().top - offset;
                }
            }

            onMounted(async () => {
                await document.fonts.ready;
                position();
            });
            watch([changed, query], position, { flush: 'post' });

            return {
                viewport, changed, query, loading, results, situatie, action: actions[situatie],
                extra: (number: number) => changed.value && ((situatie === 'boven' && number === 1046) || (situatie === 'binnen' && number === 1043)),
            };
        },
        template: `
            <div class="st-scroll-example" :class="{ narrow: situatie === 'breedte' && changed }">
                <STCheckbox v-if="action" v-model="changed">{{ action }}</STCheckbox>
                <STSearchBar v-model="query" placeholder="Zoek op naam of nummer" />
                <section ref="viewport" class="st-scroll-example-rows" aria-label="Bestellingen" tabindex="0">
                    <STList :aria-busy="loading || (situatie === 'terug' && !changed)">
                        <template v-for="row in results" :key="row.number">
                            <STListItemSkeleton
                                v-if="loading || (situatie === 'terug' && row.number === 1045 && !changed)"
                                :details="row.note ? 2 : 1"
                            />
                            <STListItem v-else :data-number="row.number">
                                <STListItemSummary :title="row.name" :suffix="'#' + row.number" :value="row.total">
                                    <STListItemDetail :label="row.lines" />
                                    <STListItemDetail v-if="row.note" icon="feedback-line" :label="row.note" />
                                    <STListItemDetail v-if="extra(row.number)" icon="feedback-line" label="We komen met acht personen. Kunnen we aan één lange tafel zitten?" />
                                    <template #footer>
                                        <STTag icon="date-time" label="za 14 dec, 18:00 – 18:30" />
                                        <STTag icon="location" label="Afhalen in het ontmoetingscentrum" />
                                    </template>
                                </STListItemSummary>
                            </STListItem>
                        </template>
                    </STList>
                </section>
            </div>
        `,
    }),
} satisfies Meta<{ situatie: keyof typeof actions }>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Laden: Story = { args: { situatie: 'laden' } };
export const Begin: Story = { args: { situatie: 'begin' } };
export const BovenBeeld: Story = { args: { situatie: 'boven' } };
export const TerugInBeeld: Story = { args: { situatie: 'terug' } };
export const Vensterbreedte: Story = { args: { situatie: 'breedte' } };
export const InBeeld: Story = { args: { situatie: 'binnen' } };
export const Einde: Story = { args: { situatie: 'einde' } };
