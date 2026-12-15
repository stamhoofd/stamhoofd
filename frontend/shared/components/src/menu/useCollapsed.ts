import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { reactive } from 'vue';
import { Storage } from '@stamhoofd/frontend-storage/Storage';

export function useCollapsed(globalIdentifier: string, defaultCollapsed = false) {
    const collapsedSections = reactive(new Set<string>());

    const key = defaultCollapsed ? 'opened-' : 'collapsed-';

    const load = async () => {
        try {
            const value = await Storage.keyValue.getItem(key + globalIdentifier);
            if (value) {
                const values = JSON.parse(value) as string[];
                for (const value of values) {
                    collapsedSections.add(value);
                }
            }
        } catch (e) {
            console.error(e);
        }
    };

    const save = async () => {
        try {
            const values = [...collapsedSections.values()];
            await Storage.keyValue.setItem(key + globalIdentifier, JSON.stringify(values));
        } catch (e) {
            reportBrowserException('browser.components.use_collapsed', e);
            console.error(e);
        }
    };

    load().catch(reportCaughtException('browser.components.use_collapsed'));

    return {
        toggle(id: string) {
            if (collapsedSections.has(id)) {
                collapsedSections.delete(id);
                save().catch(reportCaughtException('browser.components.use_collapsed'));
            } else {
                collapsedSections.add(id);
                save().catch(reportCaughtException('browser.components.use_collapsed'));
            }
        },
        isCollapsed(id: string) {
            if (defaultCollapsed === false) {
                return collapsedSections.has(id);
            }
            return !collapsedSections.has(id);
        },
    };
}
