import { reportCaughtException } from '#errors/reportCaughtException';
import { ContextMenu, ContextMenuItem } from '../overlays/ContextMenu';
import type { ListedValue } from './UIFilterPillData';

/**
 * Lists all values next to a text that only names the first ones (“Kapoenen, Welpen +2”).
 */
export function showValuesMenu(groups: ListedValue[][], event: MouseEvent) {
    const menu = new ContextMenu(groups.map(values => values.map(({ name, rightText, ...visual }) => new ContextMenuItem({ name, rightText: rightText ?? null, visual }))));
    menu.show({ button: event.currentTarget as HTMLElement, yOffset: 4 }).catch(reportCaughtException('browser.navigation.present'));
}
