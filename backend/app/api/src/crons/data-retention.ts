/**
 * Once per period (DATA_RETENTION_INTERVAL_MONTHS): executes the previous plan of the data retention terms and records the new one.
 */

import { Email } from '@stamhoofd/email';
import { DataRetentionRun, Platform } from '@stamhoofd/models';
import { DATA_RETENTION_FEATURE_FLAG } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { TenantContext } from '../helpers/TenantContext.js';
import { DataRetentionPlanRunner } from '../services/data-retention/DataRetentionPlanRunner.js';
import { registerTenantCron } from './helpers/registerTenantCron.js';

/**
 * Each call only works for a short while, so other crons keep running. The run continues on the next call,
 * and on the next night when it does not finish before the window ends.
 */
const MAX_DURATION = 30 * 1000;

registerTenantCron('data-retention', () => runDataRetention());

function isInWindow(now: Date) {
    // Between 1 and 6 AM in Belgian time - except in development
    const hour = Formatter.luxon(now).hour;
    return STAMHOOFD.environment === 'development' || (hour >= 1 && hour < 6);
}

function isSameDay(a: Date, b: Date) {
    return Formatter.luxon(a).hasSame(Formatter.luxon(b), 'day');
}

export async function runDataRetention(now = new Date()) {
    if (!isInWindow(now)) {
        return;
    }

    const platform = await Platform.getSharedStruct();
    if (!platform.config.featureFlags.includes(DATA_RETENTION_FEATURE_FLAG)) {
        return;
    }

    const run = await DataRetentionRun.getOrCreate(TenantContext.currentOrRoot.tenantId);
    if (run.phase && run.startedAt && !isSameDay(run.startedAt, now) && !run.delayReportedAt) {
        reportDelay(run, run.startedAt);
        run.delayReportedAt = now;
        await run.save();
    }

    await DataRetentionPlanRunner.continueRun(run, {
        now,
        deadline: new Date(Date.now() + MAX_DURATION),
    });
}

/**
 * A run that takes more than a night shortens the time administrators get to react, so the webmaster hears it once per run.
 */
function reportDelay(run: DataRetentionRun, startedAt: Date) {
    Email.sendWebmaster({
        subject: 'Plan van de bewaartermijnen niet afgerond in één nacht',
        text:
            'De uitvoering en planning van de bewaartermijnen (tenant ' +
            run.tenantId +
            ') startte op ' +
            Formatter.dateTime(startedAt) +
            ' en is nog niet klaar. Ze loopt nu verder bij ' +
            run.phase +
            (run.objectType ? ' (' + run.objectType + ')' : '') +
            '.\n\n' +
            'Tot de planning klaar is, krijgen beheerders geen nieuw plan te zien. Is ze meer dan 7 dagen na het begin van de periode klaar, dan wordt het plan niet verstuurd en niet uitgevoerd. Blijft dit gebeuren, dan past de uitvoering niet meer in de nacht.',
    });
}
