import { loadSessionLocale } from '@stamhoofd/frontend-application/SessionLocalization';
import { configureFrontendServices } from '@stamhoofd/components/context/configureFrontendServices';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { afterEach, beforeAll, beforeEach } from 'vitest';

// In vitest there is no alternative for setupfiles after env, so the env has not been setup yet...
(window as any).beforeAll = beforeAll;
(window as any).beforeEach = beforeEach;
(window as any).afterEach = afterEach;

TestUtils.setup();
TestUtils.loadEnvironment();
configureFrontendServices();

// Test files run next to each other in one browser, so most of their pages do not have the focus
document.hasFocus = () => true;

Error.stackTraceLimit = Infinity;

beforeAll(async () => {
    await loadSessionLocale(null, {
        defaultCountry: Country.Belgium,
        defaultLanguage: Language.Dutch,
        country: Country.Belgium,
    });
});
