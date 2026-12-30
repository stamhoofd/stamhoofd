import type { StatisticsMetric } from './webshopStatistics';

/** A total in a tab of StatisticsMetrics. */
export interface StatisticsMetricTab {
    id: StatisticsMetric;
    name: string;
    value: string;
    /** The value in full when a part of it is left out, such as the cents. Shown by hovering the tab. */
    exactValue?: string;
    /** The change since what it is compared with. The percentage is null when that was zero. */
    comparison?: { trend: 'up' | 'down' | 'same'; percentage: number | null };
    /** A ring after the value, such as the part of the tickets that is scanned. */
    progress?: { share: number; text: string };
    /** The earlier value in a comparison, or something else about the total. */
    detail?: string;
    /** Below the earlier value in a comparison, such as what still has to be paid. */
    secondDetail?: string;
    testId?: string;
    detailTestId?: string;
}
