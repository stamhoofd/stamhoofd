import type { Image, StamhoofdFilter } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant.ts';
import type { ThumbnailInitials } from '../thumbnails/thumbnailInitials';
import type { FilterOptionVisual } from './FilterOptionVisual';

export class MultipleChoiceUIFilterOption implements FilterOptionVisual {
    name: string;
    value: StamhoofdFilter;
    icon?: string;
    color?: IconVariant;
    image?: Image | null;
    src?: string;
    initials?: ThumbnailInitials | null;

    constructor(name: string, value: StamhoofdFilter, visual: FilterOptionVisual = {}) {
        this.name = name;
        this.value = value;
        this.icon = visual.icon;
        this.color = visual.color;
        this.image = visual.image;
        this.src = visual.src;
        this.initials = visual.initials;
    }
}
