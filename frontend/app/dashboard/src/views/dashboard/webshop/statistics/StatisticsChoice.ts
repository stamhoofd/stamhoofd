import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import type { DateRange } from './webshopStatistics';

/** A choice in the menu of a StatisticsDropdownButton. */
export interface StatisticsChoice {
    /** Name of the choice, for screen readers and above the options. */
    label: string;
    options: DropdownOption<string>[];
    selected: string;
    choose: (value: string) => void;
    icon?: string;
    /** Shows a search field above the options. */
    searchable?: boolean;
    /** Own dates instead of one of the options. `description` shows the chosen dates, `initial` fills in the fields. */
    range?: { label: string; description?: string; initial: DateRange; max: Date; choose: (range: DateRange) => void };
    /** A setting that goes with the choice, below the options. */
    toggle?: { label: string; checked: boolean; change: (checked: boolean) => void };
}
