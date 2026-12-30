import { I18n } from '@stamhoofd/backend-i18n';
import { BalanceItemService } from '../services/BalanceItemService.js';
import { FileSignService } from '../services/FileSignService.js';
import { MemberRecordStore } from '../services/MemberRecordStore.js';
import { ContextInstance } from './Context.js';

export class GlobalHelper {
    static async load() {
        await I18n.load();
        this.loadGlobalTranslateFunction();
        await FileSignService.load();

        MemberRecordStore.init();

        BalanceItemService.listen();
    }

    static loadGlobalTranslateFunction() {
        function getI18n() {
            return (
                I18n.override ??
                ContextInstance.optional?.i18n ??
                new I18n(I18n.defaultLanguage, STAMHOOFD.fixedCountry ?? I18n.defaultCountry)
            );
        }
        (global as any).$t = (key: string, replace?: Record<string, string>) =>
            // oxlint-disable-next-line stamhoofd/no-dynamic-t -- Passes on the literal key of the caller.
            getI18n().$t(key, replace);
        (global as any).$getLanguage = () => getI18n().language;
        (global as any).$getCountry = () => getI18n().country;
    }
}
