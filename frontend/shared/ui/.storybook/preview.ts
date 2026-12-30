import 'virtual:vite-svg-2-webfont.css';
import './preview.scss';

import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import type { Preview } from '@storybook/vue3-vite';
import { setup } from '@storybook/vue3-vite';
import { installTranslate } from '@stamhoofd/web-environment/Translate';
import { installWebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import { ref } from 'vue';
import type { Device, Platform } from '../tests/environment.ts';
import { getWebEnvironment, setAppIdPrefix } from '../tests/environment.ts';

const viewports = {
    phone: { name: 'Telefoon', styles: { width: '390px', height: '844px' }, type: 'mobile' },
    tablet: { name: 'Tablet', styles: { width: '820px', height: '1180px' }, type: 'tablet' },
    desktop: { name: 'Desktop', styles: { width: '1280px', height: '800px' }, type: 'desktop' },
} as const;

/** The viewport global is a key of `viewports`, or undefined for the full preview area. */
function getDevice(platform: Platform, viewport: unknown): Device {
    const value = typeof viewport === 'object' && viewport !== null ? (viewport as { value?: string; isRotated?: boolean }) : { value: viewport as string | undefined };
    const preset = value.value ? viewports[value.value as keyof typeof viewports] : undefined;
    if (!preset) {
        return { platform, phone: false };
    }
    const width = parseInt(preset.styles.width);
    const height = parseInt(preset.styles.height);
    return {
        platform,
        phone: preset.type === 'mobile',
        width: value.isRotated ? height : width,
        height: value.isRotated ? width : height,
    };
}

// The decorator below updates this object for the chosen platform and viewport
const environment = getWebEnvironment();
const deviceKey = ref('');

setup((app) => {
    setAppIdPrefix(app);
    installWebEnvironment(app, environment);
    // eslint-disable-next-line stamhoofd/no-dynamic-t -- Passes on the literal key of the caller.
    installTranslate(app, (key, replace) => I18nController.getI18n().$t(key, replace));
});

const preview: Preview = {
    globalTypes: {
        platform: {
            description: 'Platform styling (navigation bar, back buttons, toolbars). Combine with the viewport to switch between phone, tablet and desktop.',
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
            const device = getDevice(context.globals.platform as Platform, context.globals.viewport);
            Object.assign(environment, getWebEnvironment(device));
            document.body.classList.remove('web-web', 'web-iOS', 'web-android');
            document.body.classList.add('web-' + device.platform);

            // The environment is not reactive, so remount the story when the device changes.
            // Storybook keeps the mounted decorator when globals change, so the key has to be reactive.
            deviceKey.value = JSON.stringify(device);
            return {
                components: { story },
                setup: () => ({ deviceKey }),
                template: '<story :key="deviceKey" />',
            };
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
        viewport: {
            options: viewports,
        },
    },
};

export default preview;
