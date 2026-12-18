import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { installTranslate } from '@stamhoofd/web-environment/Translate';
import { installWebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import { config } from '@vue/test-utils';
import { afterEach, beforeAll } from 'vitest';
import { setAppIdPrefix, setTestDevice, testEnvironment } from './environment.ts';

config.global.plugins.push({
    install: (app) => {
        setAppIdPrefix(app);
        installWebEnvironment(app, testEnvironment);
        installTranslate(app, (key, replace) => I18nController.getI18n().$t(key, replace));
    },
});

beforeAll(async () => {
    if (!I18nController.shared) {
        await I18nController.loadDefault({
            defaultCountry: Country.Belgium,
            defaultLanguage: Language.Dutch,
            country: Country.Belgium,
        });
    }
});

afterEach(() => {
    setTestDevice({ platform: 'web', phone: false });
});
