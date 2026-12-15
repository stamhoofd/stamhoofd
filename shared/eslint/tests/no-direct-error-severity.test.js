import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import rule from '../src/rules/no-direct-error-severity.js';

RuleTester.describe = describe;
RuleTester.it = it;

const errors = [{ messageId: 'directSeverity' }];

new RuleTester().run('no-direct-error-severity', rule, {
    valid: [
        'logger.emit({ severityNumber: SeverityNumber.WARN });',
        'void reportException({ error, boundary, logger });',
        'reportException({ error, logger, severityNumber: SeverityNumber.ERROR });',
        'await reportException({ error, logger, severityNumber: SeverityNumber.FATAL });',
        'reportException({ error, logger, severityNumber: fatal ? SeverityNumber.FATAL : SeverityNumber.ERROR });',
        'other.ERROR;',
        'SeverityNumber[level];',
        `// eslint-disable-next-line rule-to-test/no-direct-error-severity -- Compare incoming records.
        const failed = severity >= SeverityNumber.ERROR;`,
    ],
    invalid: [
        { code: 'logger.emit({ severityNumber: SeverityNumber.ERROR });', errors },
        { code: 'other.emit({ severityNumber: SeverityNumber.FATAL });', errors },
        { code: 'const severity = failed ? SeverityNumber.ERROR : SeverityNumber.INFO;', errors },
        { code: "const fatal = SeverityNumber['FATAL'];", errors },
        { code: 'reportException({ error, logger, severityNumber: log(SeverityNumber.ERROR) });', errors },
        { code: 'reportException({ attributes: { severityNumber: SeverityNumber.FATAL } });', errors },
        { code: 'reportException({ other: SeverityNumber.FATAL });', errors },
        { code: 'reportException({}, { severityNumber: SeverityNumber.FATAL });', errors },
        { code: 'try { work(); } catch (error) { log(SeverityNumber.ERROR); throw error; }', errors },
    ],
});
