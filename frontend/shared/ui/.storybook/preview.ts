import 'virtual:vite-svg-2-webfont.css';
import './preview.scss';

import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import type { Preview } from '@storybook/vue3-vite';
import { setup } from '@storybook/vue3-vite';
import type { App } from 'vue';
import type { Platform } from '../tests/globals.ts';
import { installGlobals } from '../tests/globals.ts';

let currentApp: App | null = null;

setup((app) => {
    currentApp = app;
    installGlobals(app.config.globalProperties);
});

const preview: Preview = {
    globalTypes: {
        platform: {
            description: 'Platform styling (navigation bar, back buttons, toolbars)',
            toolbar: {
                title: 'Platform',
                icon: 'mobile',
                items: [
                    { value: 'web', title: 'Web' },
                    { value: 'iOS', title: 'iOS' },
                    { value: 'android', title: 'Android' },
                ],
                dynamicTitle: true,
            },
        },
    },
    initialGlobals: {
        platform: 'web',
    },
    loaders: [
        async () => {
            if (!I18nController.shared) {
                await I18nController.loadDefault({
                    defaultCountry: Country.Belgium,
                    defaultLanguage: Language.Dutch,
                    country: Country.Belgium,
                });
            }
            return {};
        },
    ],
    decorators: [
        (story, context) => {
            if (currentApp) {
                installGlobals(currentApp.config.globalProperties, context.globals.platform as Platform);
            }
            return story();
        },
    ],
    parameters: {
        layout: 'fullscreen',
        controls: {
            expanded: true,
        },
        a11y: {
            test: 'todo',
        },
    },
};

export default preview;
