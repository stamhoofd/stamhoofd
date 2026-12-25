import type { Column } from '#tables/classes/Column';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import { Formatter } from '@stamhoofd/utility';

export interface ListRowFact {
    /** Only for a value that says too little on its own. */
    label?: string;
    value: string;
    /** For a value that needs attention. */
    icon?: string;
    iconVariant?: IconVariant;
}

export interface ListRowPill {
    label: string;
    icon: string;
    /** What the icon adds to the label, such as delivery to a date. Also in the tooltip. */
    iconLabel?: string;
    /** Omit for neutral information. */
    variant?: IconVariant;
}

/** Props of a large STThumbnail. */
export interface ListRowThumbnail {
    src?: string;
    fit?: 'contain';
    initials?: string;
    color?: string | null;
    /** When there is no image or initials. */
    icon: string;
    iconSize?: 'large';
    variant?: 'gray' | 'white' | 'error';
    /** What the picture says if no text of the row says it, such as the payment method of a logo. */
    label?: string;
}

/** What a table shows at the fixed places of a list row, next to the title and the thumbnail. Empty values are left out. */
export interface ListRowContent {
    /** Directly after the title: a number or an amount. */
    suffix?: string;
    /** Small icons directly after the title. */
    titleIcons?: { icon: string; label: string }[];
    /** The most important ones on one line, in this order. */
    facts?: (string | ListRowFact)[];
    /** Sentences or lists that each start on their own line, such as the articles of an order. */
    details?: { label: string; icon?: string }[];
    /** At the end of the title line. */
    value?: string;
    /** Only what deviates or needs action, not the normal status. */
    pills?: (ListRowPill | undefined)[];
}

/** Which value of a table goes where in its list view. TableListRow does the layout. */
export interface ListRow<Row> {
    /** Who or what the row is about. Also the accessible name of the row. */
    getTitle: (row: Row) => string;
    /** Fields that can be the title themselves. A row leaves them out if they repeat it. */
    titleFields?: string[];
    thumbnail?: {
        /** The field that turns the thumbnail on or off. Without it, the thumbnail always shows. */
        field?: string;
        get: (row: Row) => ListRowThumbnail;
    };
    /** Most rows have several lines below the title, so the ones that are not loaded yet get more room. */
    hasSeveralLines?: boolean;
    /** The fields that show until the user changes them. */
    isDefaultField: (column: Column<Row, any>) => boolean;
    getContent: (row: Row, fields: ListRowFields<Row>) => ListRowContent;
}

/** The fields the user chose. The ones that a table gives no place of their own end up together on one line. */
export class ListRowFields<Row> {
    private readonly placed = new Set<string>();

    constructor(private readonly row: Row, private readonly columns: readonly Column<Row, any>[]) {}

    /** Whether the user chose this field. The table then shows it itself. */
    has(id: string): boolean {
        this.placed.add(id);
        return this.columns.some(column => column.id === id);
    }

    /** The formatted value, or an empty string if the field is off or has no value. */
    text(id: string): string {
        this.placed.add(id);
        const column = this.columns.find(column => column.id === id);
        return column ? this.read(column) : '';
    }

    /** Leaves out the fields that only repeat the title. */
    skip(ids: string[], title: string) {
        for (const column of this.columns) {
            if (ids.includes(column.id) && this.read(column) === title) {
                this.placed.add(column.id);
            }
        }
    }

    /** The fields that were not asked for with has or text, and not skipped. */
    rest(): ListRowFact[] {
        return this.columns.filter(column => !this.placed.has(column.id)).map(column => ({ label: column.name, value: this.read(column) }));
    }

    private read(column: Column<Row, any>): string {
        const field = column.getListField(this.row);
        return field?.value instanceof Date ? Formatter.dateShort(field.value) : field?.label ?? '';
    }
}
