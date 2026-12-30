import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { expect, onTestFinished, test } from 'vitest';
import { useStatisticsPreferences } from './useStatisticsPreferences';
import { StatisticsMetric, StatisticsPeriod } from './webshopStatistics';

test('[Regression] a choice while the saved ones are loading does not replace them', async () => {
    await Storage.keyValue.setItem('webshop-statistics', JSON.stringify({ period: StatisticsPeriod.Month, future: false }));
    onTestFinished(() => Storage.keyValue.removeItem('webshop-statistics'));
    const { preferences, loadPreferences, savePreferences } = useStatisticsPreferences(crypto.randomUUID());
    const loading = loadPreferences();
    savePreferences({ metric: StatisticsMetric.Orders });
    await loading;
    const expected = { period: StatisticsPeriod.Month, future: false, metric: StatisticsMetric.Orders };
    expect(preferences.value).toMatchObject(expected);
    await expect.poll(async () => JSON.parse((await Storage.keyValue.getItem('webshop-statistics'))!)).toMatchObject(expected);
});
