import type { AutofocusDirective } from '#directives/AutofocusDirective';
import type { ColorDirective } from '#directives/ColorDirective';
import type CopyableDirective from '#directives/Copyable';
import type { FormatInputDirective } from '#directives/FormatInputDirective';
import type LongPressDirective from '#directives/LongPress';
import type TooltipDirective from '#directives/Tooltip';
import type { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import type { MemberManager } from '@stamhoofd/frontend-application/MemberManager';
import type { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { CountryHelper, Organization, Platform, User } from '@stamhoofd/structures';
import type { FrontendEnvironment } from '@stamhoofd/types/Environment';
import type { Formatter } from '@stamhoofd/utility';

export { };

/* declare module 'vue' {
    import type { CompatVue } from 'vue';
    const Vue: CompatVue;
    export default Vue;
    export * from '@vue/runtime-dom';
} */

declare module 'vue' {
    interface ComponentCustomProperties {
        $OS: 'android' | 'iOS' | 'web' | 'macOS' | 'windows' | 'unknown';
        $isNative: boolean;
        $isTouch: boolean;
        $isAndroid: boolean;
        $isIOS: boolean;
        $isMac: boolean;
        $isMobile: boolean;
        /** Phone (not a tablet), based on the device, regardless of the window size */
        $isPhone: boolean;
        $isStamhoofd: boolean;
        $isPlatform: boolean;
        $t: typeof import('@stamhoofd/frontend-i18n/I18n').I18n.prototype.$t;
        $feature: ReturnType<typeof import('#hooks/useFeatureFlag').useFeatureFlag>;

        $context: SessionContext;
        $organization: Organization;
        $platform: Platform;
        $user: User | null;
        $organizationManager: OrganizationManager;
        $memberManager: MemberManager;
        $app: ReturnType<typeof import('#context/appContext').useAppContext>;
        STAMHOOFD: FrontendEnvironment;
        $domains: typeof LocalizedDomains;

        // Formatters
        formatPrice: typeof Formatter.price;
        formatDate: typeof Formatter.date;
        formatDateRange: typeof Formatter.dateRange;
        formatStartDate: typeof Formatter.startDate;
        formatEndDate: typeof Formatter.endDate;
        formatDateTime: typeof Formatter.dateTime;
        formatPriceChange: typeof Formatter.priceChange;
        formatMinutes: typeof Formatter.minutes;
        capitalizeFirstLetter: typeof Formatter.capitalizeFirstLetter;
        formatDateWithDay: typeof Formatter.dateWithDay;
        formatTime: typeof Formatter.time;
        formatCountry: typeof CountryHelper.getName;
        formatInteger: typeof Formatter.integer;
        formatFloat: typeof Formatter.float;
        formatPercentage: typeof Formatter.percentage;
        pluralText: typeof Formatter.pluralText;
    }

    // Registered in VueGlobalHelper
    interface GlobalComponents {
        STList: typeof import('#layout/STList.vue').default;
        STListItem: typeof import('#layout/STListItem.vue').default;
        STNavigationBar: typeof import('#navigation/STNavigationBar.vue').default;
        STInputBox: typeof import('#inputs/STInputBox.vue').default;
        STErrorsDefault: typeof import('#errors/STErrorsDefault.vue').default;
        SaveView: typeof import('#navigation/SaveView.vue').default;
        Checkbox: typeof import('#inputs/Checkbox.vue').default;
        Radio: typeof import('#inputs/Radio.vue').default;
        LoadingView: typeof import('#containers/LoadingView.vue').default;
        Spinner: typeof import('#Spinner.vue').default;
        LoadingButton: typeof import('#navigation/LoadingButton.vue').default;
        STToolbar: typeof import('#navigation/STToolbar.vue').default;
        TTextarea: typeof import('#inputs/TTextarea.vue').default;
        TInput: typeof import('#inputs/TInput.vue').default;
        I18nComponent: typeof import('@stamhoofd/frontend-i18n/I18nComponent').default;
    }

    // Registered in VueGlobalHelper
    interface GlobalDirectives {
        vAutofocus: typeof AutofocusDirective;
        vColor: typeof ColorDirective;
        vCopyable: typeof CopyableDirective;
        vFormatInput: typeof FormatInputDirective;
        vLongPress: typeof LongPressDirective;
        vTooltip: typeof TooltipDirective;
    }
}
