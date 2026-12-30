import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { ref } from 'vue';
import type { DateRange } from './webshopStatistics';
import { StatisticsInterval, StatisticsMetric, StatisticsPeriod } from './webshopStatistics';

/** What the user chose. Everything else keeps its default. */
export interface StatisticsPreferences {
    metric?: StatisticsMetric;
    period?: StatisticsPeriod;
    /** The dates of the custom period. */
    range?: DateRange;
    display?: 'total' | StatisticsInterval;
    /** The display of the scanned tickets, which fill up the event instead of following the sale. */
    scanDisplay?: 'total' | StatisticsInterval;
    /** Whether the line that is compared with continues after today. */
    future?: boolean;
    /** `none`, `previous`, `year` or `webshop:` with the id of the other webshop. */
    comparison?: string;
}

const generalKey = 'webshop-statistics';

/** A saved value, unless it no longer exists. */
function getValid<T extends string>(value: unknown, values: T[]): T | undefined {
    return values.find(v => v === value);
}

/** The saved choices, or null when they cannot be read. */
function parse(json: string | null): Record<string, unknown> | null {
    try {
        return json ? JSON.parse(json) as Record<string, unknown> | null : null;
    } catch (error) {
        console.error(error);
        return null;
    }
}

function parseRange(json: string | null): DateRange | undefined {
    const saved = parse(json) as { start: string; end: string } | null;
    const start = new Date(saved?.start ?? NaN);
    const end = new Date(saved?.end ?? NaN);
    return start <= end ? { start, end } : undefined;
}

/**
 * Remembers the choices on this device for the next visit. The comparison and the own dates are remembered per webshop,
 * because another webshop is for another event. The other choices are the same for all webshops.
 */
export function useStatisticsPreferences(webshopId: string) {
    const comparisonKey = 'webshop-statistics-comparison-' + webshopId;
    const rangeKey = 'webshop-statistics-range-' + webshopId;
    const preferences = ref<StatisticsPreferences>({});
    const report = reportCaughtException('browser.dashboard.webshop_statistics_view');
    let finishLoading!: () => void;
    const isLoaded = new Promise<void>(resolve => finishLoading = resolve);

    async function loadPreferences() {
        try {
            const [json, comparison, range] = await Promise.all([generalKey, comparisonKey, rangeKey].map(key => Storage.keyValue.getItem(key)));
            const saved = parse(json);
            preferences.value = {
                metric: getValid(saved?.metric, Object.values(StatisticsMetric)),
                period: getValid(saved?.period, Object.values(StatisticsPeriod)),
                range: parseRange(range),
                display: getValid(saved?.display, ['total' as const, ...Object.values(StatisticsInterval)]),
                scanDisplay: getValid(saved?.scanDisplay, ['total' as const, ...Object.values(StatisticsInterval)]),
                future: typeof saved?.future === 'boolean' ? saved.future : undefined,
                comparison: comparison ?? undefined,
                // Chosen while loading
                ...preferences.value,
            };
        } catch (error) {
            report(error);
        } finally {
            finishLoading();
        }
    }

    function savePreferences(changes: StatisticsPreferences) {
        preferences.value = { ...preferences.value, ...changes };
        store(changes).catch(report);
    }

    async function store(changes: StatisticsPreferences) {
        // The saved choices are not known yet, and would be replaced by only this one
        await isLoaded;
        const { comparison, range, ...general } = preferences.value;
        if (changes.comparison) {
            await Storage.keyValue.setItem(comparisonKey, changes.comparison);
            return;
        }
        if (changes.range) {
            await Storage.keyValue.setItem(rangeKey, JSON.stringify(changes.range));
        }
        await Storage.keyValue.setItem(generalKey, JSON.stringify(general));
    }

    return { preferences, loadPreferences, savePreferences };
}
