import type { StringLike } from './StringLike.js';
import { friendlyFormatIBAN } from 'ibantools';
import { DateTime } from 'luxon';
import { Sorter } from './Sorter.js';
import jsvat from 'jsvat-next';
export class Formatter {
    static timezone = 'Europe/Brussels';

    static removeAccents(name: StringLike): string {
        return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    /**
     * Replace unofficial whitespace characters (not detected by \s) with normal whitespaces
     */
    static normalizeWhitespace(input: StringLike) {
        if (!input || !input.length) return input;

        // 1. Target the "imposter" whitespace characters and replace them with standard spaces
        const imposterRegex = /[\u200B-\u200D\uFEFF\u180E\u2800\u3164]/g;
        return input.replace(imposterRegex, ' ');
    }

    static emailSenderName(name: StringLike): string {
        return this.removeAccents(name)
            .replace(/[^\w-]+/g, ' ')
            .trim();
    }

    static iban(ibanRaw: string) {
        try {
            return (friendlyFormatIBAN(ibanRaw) ?? ibanRaw)
                .trim()
                .replaceAll('*', '•')
                .replace(/(?:••••\s)+/, '•••• ');
        } catch (e) {
            console.error('Invalid IBAN', ibanRaw, e);
            return ibanRaw
                .trim()
                .replaceAll('*', '•')
                .replace(/(?:••••\s)+/, '•••• ');
        }
    }

    static VATNumber(vatNumber: string) {
        const vat = vatNumber.toUpperCase().replace(/[\s.-]/g, '');

        // Belgium: BE + 10 digits
        if (vat.startsWith('BE')) {
            const belgian = vat.match(/^BE(\d{4})(\d{3})(\d{3})$/);
            if (belgian) {
                return `BE${belgian[1]}.${belgian[2]}.${belgian[3]}`;
            }
        }

        // Netherlands: NL + 9 digits + B + 2 digits
        if (vat.startsWith('NL')) {
            const dutch = vat.match(/^NL(\d{3})(\d{3})(\d{3})(B\d{2})$/);
            if (dutch) {
                return `NL${dutch[1]}.${dutch[2]}.${dutch[3]}.${dutch[4]}`;
            }
        }

        return vatNumber;
    }

    /**
     * Removes dots and special characters from a VAT number
     */
    static slugVATNumber(vatNumber: string) {
        return vatNumber.replace(/[^a-z0-9]+/gi, '');
    }

    static slug(name: StringLike): string {
        return this.removeAccents(name)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+/, '')
            .replace(/-+$/, '');
    }

    static slugEmail(name: StringLike): string {
        return this.removeAccents(name)
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, '-')
            .replace(/^-+/, '')
            .replace(/-+$/, '');
    }

    static fileSlug(name: StringLike): string {
        return this.removeAccents(name)
            .replace(/[^A-Z0-9-]+/gi, ' ')
            .trim();
    }

    static sepaPaymentSlug(name: string): string {
        // https://www.europeanpaymentscouncil.eu/document-library/guidance-documents/sepa-requirements-extended-character-set-unicode-subset-best
        return this.removeAccents(name)
            .replace(/[^A-Z0-9-.:'+]+/gi, ' ')
            .trim();
    }

    static removeDuplicateSpaces(name: StringLike): string {
        return this.normalizeWhitespace(name).replace(/\s+/g, ' ');
    }

    static spaceString(str: string, spaceLength: number = 4, spaceChar = '\u00A0'): string {
        // Insert a non breaking space every 4 characters without a regex
        let result = '';
        for (let i = 0; i < str.length; i++) {
            if (i % spaceLength === 0 && i > 0) {
                result += spaceChar;
            }
            result += str[i];
        }
        return result;
    }

    static stringToNumber(str: string, maxInt = 256) {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            const char = str.charCodeAt(i);
            hash = (hash << 5) - hash + char;
        }
        return Math.abs(hash) % maxInt;
    }

    /**
     * 1 = january
     */
    static month(index: number | Date): string {
        if (typeof index === 'object') {
            const datetime = DateTime.fromJSDate(index).setZone(this.timezone);
            index = datetime.month;
        }

        // todo translation
        const monthNames = [
            $t('%tO'),
            $t('%tP'),
            $t('%tQ'),
            $t('%tR'),
            $t('%tS'),
            $t('%tT'),
            $t('%tU'),
            $t('%tV'),
            $t('%tW'),
            $t('%tX'),
            $t('%tY'),
            $t('%tZ'),
        ];
        return monthNames[index - 1];
    }

    /**
     * 1 = jan
     */
    static monthShort(index: number): string {
        const monthNames = [
            $t('%aQC'),
            $t('%aIT'),
            $t('%aKg'),
            $t('%aKW'),
            $t('%tS'),
            $t('%aOm'),
            $t('%aNd'),
            $t('%aQe'),
            $t('%aHc'),
            $t('%aPl'),
            $t('%aII'),
            $t('%aP7'),
        ];
        return monthNames[index - 1];
    }

    /**
     * 1-31
     */
    static day(date: Date): string {
        const datetime = DateTime.fromJSDate(date).setZone(this.timezone);
        return datetime.day.toFixed(0);
    }

    static weekDay(date: Date): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }

        // todo translation
        const monthNames = [
            $t('%ta'),
            $t('%tb'),
            $t('%tc'),
            $t('%td'),
            $t('%te'),
            $t('%tf'),
            $t('%tg'),
        ];

        const datetime = DateTime.fromJSDate(date).setZone(this.timezone);
        return monthNames[datetime.weekday - 1];
    }

    /**
     * ma, di, ...
     */
    static weekDayShort(date: Date): string {
        const dayNames = [
            $t('%aOT'),
            $t('%aJV'),
            $t('%aJq'),
            $t('%aQZ'),
            $t('%aRm'),
            $t('%aTA'),
            $t('%aIh'),
        ];
        return dayNames[this.luxon(date).weekday - 1];
    }

    /**
     * 1 januari (2020). Year only in different year and in the future, if withYear is null (default)
     */
    static date(
        date: Date,
        withYear: boolean | null = null,
        options?: { timezone?: string },
    ): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }
        const timezone = options?.timezone ?? this.timezone;
        const currentYear = DateTime.now().setZone(timezone).year;

        const datetime = DateTime.fromJSDate(date).setZone(timezone);
        const year = datetime.year;
        return (
            datetime.day +
            ' ' +
            this.month(datetime.month) +
            (withYear !== false && (currentYear !== year || withYear === true || date < new Date())
                ? ' ' + year
                : '')
        );
    }

    /**
     * 5 = 5 dagen
     * 7 = 1 week
     * 8 = 8 dagen
     * ...
     */
    static days(days: number) {
        const weeks = days / 7;
        const dividable = days % 7;

        if (weeks > 0 && dividable === 0) {
            if (weeks === 1) {
                return $t('%1Y');
            }
            return weeks + ' ' + $t('%th');
        }

        if (days === 1) {
            return $t('%ti');
        }

        return $t('%tj', { days: days.toString() });
    }

    static relativeTime(date: Date, options?: { days?: boolean; hours?: boolean }) {
        const now = Date.now();
        let diff = now - date.getTime();

        const days = Math.floor(diff / (60 * 1000 * 60 * 24));

        diff = diff % (60 * 1000 * 60 * 24);
        const hours = Math.floor(diff / (60 * 1000 * 60));
        diff = diff % (60 * 1000 * 60);

        const minutes = Math.floor(diff / (60 * 1000));

        if (days > 0) {
            if (options?.days === false || options?.hours === false) {
                return this.dateTime(date, true, true);
            }
            if (days === 1) {
                return $t('%tk');
            }
            return $t('%tl', { days: days.toString() });
        }

        if (hours > 0) {
            if (options?.hours === false) {
                return this.dateTime(date, true, true);
            }

            if (hours === 1) {
                return $t('%tm');
            }
            return $t('%tn', { hours: hours.toString() });
        }

        if (minutes > 0) {
            if (minutes === 1) {
                return $t('%to');
            }
            return $t('%tp', { minutes: minutes.toString() });
        }

        const seconds = Math.floor(diff / 1000);
        if (seconds > 0) {
            if (seconds === 1) {
                return $t('%tq');
            }
            return $t('%tr', { seconds: seconds.toString() });
        }

        return $t('%ts');
    }

    /**
     * januari 2020
     */
    static dateWithoutDay(date: Date, options?: { timezone?: string }): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }
        const datetime = DateTime.fromJSDate(date).setZone(options?.timezone ?? this.timezone);
        const year = datetime.year;
        return this.month(datetime.month) + ' ' + year;
    }

    /**
     * 2020
     */
    static year(date: Date): number {
        if (!date) {
            // Crash protection in case undefined get passed
            return 0;
        }
        const datetime = DateTime.fromJSDate(date).setZone(this.timezone);
        return datetime.year;
    }

    // 1 - 12
    static monthNumber(date: Date): number {
        if (!date) {
            // Crash protection in case undefined get passed
            return 0;
        }
        const datetime = DateTime.fromJSDate(date).setZone(this.timezone);
        return datetime.month;
    }

    /**
     * maandag, 1 januari (2020). Year only in different year
     */
    static dateWithDay(date: Date, withYear: boolean | null = null): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }
        return this.weekDay(date) + ', ' + this.date(date, withYear);
    }

    /**
     * ma 1 jan (2020), for small labels. By default, the year is only added more than half a year from now: closer, the day and month can only be one date
     */
    static dateWithDayShort(date: Date, withYear: boolean | null = null): string {
        const datetime = this.luxon(date);
        const showYear = withYear ?? Math.abs(datetime.diff(this.luxon(), 'months').months) >= 6;
        return `${this.weekDayShort(date)} ${datetime.day} ${this.monthShort(datetime.month)}${showYear ? ' ' + datetime.year : ''}`;
    }

    /**
     * 1 jan (2020), for a date among other short texts. Year only in different year
     */
    static dateShort(date: Date): string {
        const { day, month, year } = this.luxon(date);
        return `${day} ${this.monthShort(month)}${year === this.luxon().year ? '' : ' ' + year}`;
    }

    /**
     * maandag, 1 januari (2020) om XX:XX. Year only in different year
     */
    static dateTimeWithDay(date: Date, hideZero = false, withYear: boolean | null = null): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }
        return this.weekDay(date) + ', ' + this.dateTime(date, hideZero, withYear);
    }

    /**
     * 01/01/2020
     */
    static dateNumber(date: Date, withYear = true): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }

        const datetime = DateTime.fromJSDate(date).setZone(this.timezone);
        return (
            (datetime.day + '').padStart(2, '0') +
            '/' +
            (datetime.month + '').padStart(2, '0') +
            (withYear ? '/' + datetime.year : '')
        );
    }

    /**
     * 2020-01-31
     */
    static dateIso(date: Date): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }

        const datetime = DateTime.fromJSDate(date).setZone(this.timezone);
        const year = datetime.year;
        return (
            year +
            '-' +
            (datetime.month + '').padStart(2, '0') +
            '-' +
            (datetime.day + '').padStart(2, '0')
        );
    }

    /**
     * unwrapLeadingParentheses("(Hello world) (test test)"); // "Hello world (test test)"
     * unwrapLeadingParentheses("Something else (test)");      // "Something else (test)"
     */
    static unwrapLeadingParentheses(value: string): string {
        return value.replace(/^\(([^)]*)\)/, '$1');
    }

    /**
     * 2020-01-31 00:00:00
     */
    static dateTimeIso(date: Date, timezone?: string): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }

        const datetime = DateTime.fromJSDate(date).setZone(timezone ?? this.timezone);
        const year = datetime.year;
        return (
            year +
            '-' +
            (datetime.month + '').padStart(2, '0') +
            '-' +
            (datetime.day + '').padStart(2, '0') +
            ' ' +
            (datetime.hour + '').padStart(2, '0') +
            ':' +
            (datetime.minute + '').padStart(2, '0') +
            ':' +
            (datetime.second + '').padStart(2, '0')
        );
    }

    static startDate(
        startDate: Date,
        includeDay = false,
        withYear: boolean | null = null,
        includeTime: boolean | null = null,
    ): string {
        if (includeTime === false) {
            if (includeDay) {
                return Formatter.dateWithDay(startDate, withYear);
            }
            return Formatter.date(startDate, withYear);
        }

        if (includeDay) {
            return Formatter.dateTimeWithDay(startDate, includeTime === null, withYear);
        }
        return Formatter.dateTime(startDate, includeTime === null, withYear);
    }

    static endDate(
        endDate: Date,
        includeDay = false,
        withYear: boolean | null = null,
        includeTime: boolean | null = null,
    ): string {
        if (
            (Formatter.time(endDate) === '23:59' && includeTime === null) ||
            includeTime === false
        ) {
            if (includeDay) {
                return Formatter.dateWithDay(endDate, withYear);
            }
            return Formatter.date(endDate, withYear);
        }

        if (includeDay) {
            return Formatter.dateTimeWithDay(endDate, false, withYear);
        }
        return Formatter.dateTime(endDate, false, withYear);
    }

    static dateRange(
        startDate: Date,
        endDate: Date,
        join = ' - ',
        includeTime: boolean | null = null,
    ): string {
        if (Formatter.dateIso(startDate) === Formatter.dateIso(endDate)) {
            if (Formatter.time(startDate) === Formatter.time(endDate) || includeTime === false) {
                return (
                    Formatter.dateWithDay(startDate) +
                    (includeTime !== false ? ', ' + Formatter.time(startDate) : '')
                );
            }

            if (Formatter.time(startDate) === '0:00' && Formatter.time(endDate) === '23:59') {
                return Formatter.dateWithDay(startDate);
            }

            return (
                Formatter.dateWithDay(startDate) +
                ', ' +
                Formatter.time(startDate) +
                join +
                Formatter.time(endDate)
            );
        }

        // If start in evening and end on the next morning: only mention date once
        const differentYear =
            startDate < new Date() ||
            Formatter.year(startDate) !== Formatter.year(endDate) ||
            Formatter.year(startDate) !== Formatter.year(new Date());
        if (
            Formatter.dateIso(startDate) ===
                Formatter.dateIso(new Date(endDate.getTime() - 24 * 60 * 60 * 1000)) &&
            Formatter.timeIso(endDate) <= '07:00' &&
            Formatter.timeIso(startDate) >= '12:00'
        ) {
            return (
                Formatter.dateWithDay(startDate, differentYear) +
                (includeTime !== false
                    ? ', ' + Formatter.time(startDate) + join + Formatter.time(endDate)
                    : '')
            );
        }

        if (
            Formatter.monthNumber(startDate) === Formatter.monthNumber(endDate) &&
            Formatter.year(startDate) === Formatter.year(endDate)
        ) {
            // Only repeat number
            if (
                includeTime === false ||
                (Formatter.time(startDate) === '0:00' && Formatter.time(endDate) === '23:59')
            ) {
                const currentYear = DateTime.now().setZone(this.timezone).year;
                const startDatetime = DateTime.fromJSDate(startDate).setZone(this.timezone);
                const endDatetime = DateTime.fromJSDate(endDate).setZone(this.timezone);

                const year = startDatetime.year;
                return (
                    startDatetime.day +
                    join +
                    endDatetime.day +
                    ' ' +
                    this.month(startDatetime.month) +
                    (currentYear !== year || startDate < new Date() ? ' ' + year : '')
                );
            }
        }

        return (
            Formatter.startDate(startDate, false, differentYear, includeTime) +
            join +
            Formatter.endDate(endDate, false, differentYear, includeTime)
        );
    }

    /**
     * Short date range without times, always with the year:
     * 11 nov 2026, 11 - 17 nov 2026, 25 nov - 3 dec 2026 or 31 dec 2026 - 5 jan 2027
     */
    static dateRangeShort(startDate: Date, endDate: Date): string {
        const start = DateTime.fromJSDate(startDate).setZone(this.timezone);
        const end = DateTime.fromJSDate(endDate).setZone(this.timezone);
        const endText = `${end.day} ${this.monthShort(end.month)} ${end.year}`;

        if (start.year !== end.year) {
            return `${start.day} ${this.monthShort(start.month)} ${start.year} - ${endText}`;
        }
        if (start.month !== end.month) {
            return `${start.day} ${this.monthShort(start.month)} - ${endText}`;
        }
        if (start.day !== end.day) {
            return `${start.day} - ${endText}`;
        }
        return endText;
    }

    /**
     * 12:00
     */
    static time(date: Date, timeZone = this.timezone): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }
        const datetime = DateTime.fromJSDate(date).setZone(timeZone);
        return datetime.hour + ':' + (datetime.minute + '').padStart(2, '0');
    }

    static luxon(date = new Date()): DateTime {
        return DateTime.fromJSDate(date).setZone(this.timezone);
    }

    /**
     * 12:00
     */
    static timeIso(date: Date): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }
        const datetime = DateTime.fromJSDate(date).setZone(this.timezone);
        return (
            (datetime.hour + '').padStart(2, '0') + ':' + (datetime.minute + '').padStart(2, '0')
        );
    }

    static uniqueArray<T>(array: T[], removeNullOrUndefined?: true): NonNullable<T>[];
    static uniqueArray<T>(array: T[], removeNullOrUndefined: false): T[];
    static uniqueArray<T>(array: T[], removeNullOrUndefined = true): T[] {
        if (removeNullOrUndefined) {
            function onlyUnique(value, index, self) {
                return value !== undefined && value !== null && self.indexOf(value) === index;
            }

            return array.filter(onlyUnique);
        }

        function onlyUnique(value, index, self) {
            return self.indexOf(value) === index;
        }

        return array.filter(onlyUnique);
    }

    /**
     * 1 januari (2020) om 12:00. Year only in different year
     */
    static dateTime(date: Date, hideZero = false, withYear: boolean | null = null): string {
        if (!date) {
            // Crash protection in case undefined get passed
            return '?';
        }
        if (hideZero && this.time(date) === '0:00') {
            return this.date(date, withYear);
        }
        return this.date(date, withYear) + ' ' + $t('%tt') + ' ' + this.time(date);
    }

    static #numberFormat = new Intl.NumberFormat('nl-BE');

    static integer(value: number): string {
        const formatted = this.#numberFormat.format(Math.abs(value));

        const v = (value < 0 ? '- ' : '') + formatted;

        return v;
    }

    static float(value: number, options?: { maximumFractionDigits?: number }): string {
        const formatted = new Intl.NumberFormat('nl-BE', {
            maximumFractionDigits: options?.maximumFractionDigits ?? 4,
        }).format(Math.abs(value));

        const v = (value < 0 ? '- ' : '') + formatted;

        return v;
    }

    static percentage(value: number): string {
        const formatted = this.#numberFormat.format(Math.abs(value / 100));

        const v = (value < 0 ? '- ' : '') + formatted;

        return v + '%';
    }

    /** Format 1/10,000-euro units as nl-BE EUR; defaults to two decimals, stripping a trailing ,00. */
    static price(
        value: number,
        {
            removeZeroDecimals = true,
            maximumFractionDigits = 2,
        }: { removeZeroDecimals?: boolean; maximumFractionDigits?: number } = {},
    ): string {
        // We store prices with up to 4 digits after the decimal point for correct VAT calculations,
        // but we never display more than 2 digits: users confuse 5,012 euro with 5.012 euro.
        // The extra digits are rounded away here.
        const formatted = this.getPriceFormat(maximumFractionDigits).format(
            Math.abs(value) / 100_00,
        );

        const v = (value < 0 ? '- ' : '') + formatted.replace(/EUR/gi, '€');
        if (removeZeroDecimals && (v.endsWith(',00') || v.endsWith('.00'))) {
            return v.substring(0, v.length - 3);
        }

        return v;
    }

    // Creating a number format is slow compared to formatting a price
    static #priceFormats = new Map<number, Intl.NumberFormat>();

    private static getPriceFormat(maximumFractionDigits: number) {
        let format = this.#priceFormats.get(maximumFractionDigits);
        if (!format) {
            format = new Intl.NumberFormat('nl-BE', {
                style: 'currency',
                currency: 'EUR',
                maximumFractionDigits,
                minimumFractionDigits: 2,
            });
            this.#priceFormats.set(maximumFractionDigits, format);
        }
        return format;
    }

    static priceChange(value: number): string {
        if (value >= 0) {
            return '+ ' + this.price(value);
        }
        return this.price(value);
    }

    static capitalizeFirstLetter(string: StringLike) {
        return string.charAt(0).toUpperCase() + string.slice(1);
    }

    static capitalizeWords(string: StringLike) {
        return string
            .split(' ')
            .map((s) => this.capitalizeFirstLetter(s))
            .join(' ');
    }

    static fileSize(bytes: number) {
        if (bytes < 1000) {
            return bytes + ' bytes';
        }

        if (bytes < 1000 * 1000) {
            return Math.round(bytes / 1000) + ' kB';
        }

        if (bytes < 1000 * 1000 * 1000) {
            return Math.round(bytes / 1000 / 100) / 10 + ' MB';
        }

        return Math.round(bytes / 1000 / 1000 / 10) / 100 + ' GB';
    }

    static minutesPadded(minutes: number): string {
        const h = Math.floor(minutes / 60);
        const m = minutes - h * 60;
        return (h + '').padStart(2, '0') + ':' + (m + '').padStart(2, '0');
    }

    static timeIndex(minutes: number): string {
        const h = Math.floor(minutes / 60);
        const m = minutes - h * 60;
        return (h + '').padStart(2, '0') + (m + '').padStart(2, '0');
    }

    static minutes(minutes: number): string {
        const h = Math.floor(minutes / 60);
        const m = minutes - h * 60;
        return h + ':' + (m + '').padStart(2, '0');
    }

    /**
     * Range between two times in minutes since midnight, for small labels: 14-16u, or 14:30 - 16:00 if one of them is not a whole hour.
     * Equal times are shown once: 14u or 14:30
     */
    static minutesRangeShort(start: number, end: number): string {
        const day = 24 * 60;
        // The end can be after midnight (26:00 is 2:00). Midnight itself is 24:00, the end of the day
        const endOfRange = end % day || day;

        if (start % 60 === 0 && end % 60 === 0) {
            if (start === end) {
                return $t('%aPW', { hour: (start / 60).toString() });
            }
            return $t('%aJY', {
                start: (start / 60).toString(),
                end: (endOfRange / 60).toString(),
            });
        }
        if (start === end) {
            return this.minutes(start);
        }
        return this.minutes(start) + ' - ' + this.minutes(endOfRange);
    }

    static escapeHtml(unsafe: string): string {
        if (!unsafe) {
            return '';
        }
        return unsafe
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    static escapeRegex(string: string) {
        return string.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
    }

    static joinLast(
        array: (string | number)[],
        separator: string | undefined,
        lastSeparator: string | undefined,
    ): string {
        array = array.slice();
        const last = array.pop();
        if (last === undefined) {
            return '';
        }
        if (array.length === 0) {
            return last + '';
        }
        return array.join(separator) + lastSeparator + last;
    }

    /**
     * Helper method to prevent long joined texts.
     * If the maxLength is exceeded the last item will be replaced by the textIfOverflow callback.
     * @param array
     * @param options
     * @returns
     */
    static joinLastLimited<T extends string | number>(
        array: T[],
        options: {
            separator?: string;
            lastSeparator?: string;
            maxCount?: number;
            maxLength?: number;
            textIfOverflow?: (notIncludedCount: number) => string;
        },
    ): string {
        if (!options.maxLength && !options.maxCount) {
            return Formatter.joinLast(array, options.separator, options.lastSeparator);
        }

        let totalLength = 0;
        const itemsToInclude: (string | number)[] = [];

        for (const item of array) {
            totalLength += item.toString().length;
            if (
                (options.maxCount && itemsToInclude.length >= options.maxCount) ||
                (options.maxLength && totalLength > options.maxLength)
            ) {
                const notIncludedCount = array.length - itemsToInclude.length;
                if (notIncludedCount > 1) {
                    const lastText = options.textIfOverflow
                        ? options.textIfOverflow(notIncludedCount)
                        : $t('%1bw', { count: notIncludedCount });
                    itemsToInclude.push(lastText);
                    break;
                }
                itemsToInclude.push(item);
                break;
            }

            itemsToInclude.push(item);
        }

        return Formatter.joinLast(itemsToInclude, options.separator, options.lastSeparator);
    }

    static ordinalNumber(number: number): string {
        if (number === 1) {
            return $t('%tK');
        }

        if (number === 2) {
            return $t('%tL');
        }

        if (number === 3) {
            return $t('%tM');
        }

        return $t('%2d', { number: number.toString() });
    }

    static pluralText(num: number, singular: StringLike, plural: StringLike): string {
        if (num === 1) {
            return $t('%tN', { singular });
        }

        return this.float(num) + ' ' + plural;
    }

    static groupNamesByFamily(names: { firstName: string; lastName: string }[]): string {
        const n = names
            .slice()
            .sort((a, b) =>
                Sorter.stack(
                    a.lastName.localeCompare(b.lastName),
                    a.firstName.localeCompare(b.firstName),
                ),
            );
        const firstNames = this.uniqueArray(n.map((n) => n.firstName));
        const lastNames = this.uniqueArray(n.map((n) => n.lastName));

        return (
            this.joinLast(firstNames, ', ', ' ' + $t('%M1') + ' ') +
            (lastNames.length > 0 ? ' ' + lastNames.join('-') : '')
        );
    }

    static firstLetters(str: StringLike, maxLength: number) {
        if (!str) {
            return '';
        }
        if (maxLength === 1) {
            return str.substr(0, 1).toLocaleUpperCase();
        }

        const splitted = Formatter.slug(str).split('-');
        return splitted
            .slice(0, maxLength)
            .map((s) => s.substr(0, 1).toLocaleUpperCase())
            .join('');
    }

    static injectPattern(value: string, parts: (string | { length: number })[]) {
        let result = '';
        for (const part of parts) {
            if (typeof part === 'string') {
                result += part;
                continue;
            }
            result += value.substring(0, part.length);
            value = value.substring(part.length);

            if (value.length === 0) {
                break;
            }
        }

        return result;
    }
}
