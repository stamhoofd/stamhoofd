import type { Image, StamhoofdFilter } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant.ts';
import type { FilterOptionVisual } from './FilterOptionVisual';

export class MultipleChoiceUIFilterOption implements FilterOptionVisual {
    name: string;
    value: StamhoofdFilter;
    icon?: string;
    color?: IconVariant;
    image?: Image | null;

    constructor(name: string, value: StamhoofdFilter, visual: FilterOptionVisual = {}) {
        this.name = name;
        this.value = value;
        this.icon = visual.icon;
        this.color = visual.color;
        this.image = visual.image;
    }
}

export interface MultipleChoiceUIFilterEditor {
    selectedOptions: MultipleChoiceUIFilterOption[];
    configuration: {
        showOptionSelectAll: boolean;
    };
    builder: {
        multipleChoiceOptions: MultipleChoiceUIFilterOption[];
    };
}
