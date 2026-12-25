/** Where a menu opens from: the bounds of a button, or a point (without a size). */
export interface MenuAnchor {
    left: number;
    top: number;
    width: number;
    height: number;
}

interface MenuPlacementOptions {
    /** Opens over the anchor instead of below or above it. */
    coversAnchor: boolean;
    anchor: MenuAnchor;
    menu: { width: number; height: number };
    viewport: { width: number; height: number };
    /** Room to keep between the menu and the edges of the screen. */
    margin: { horizontal: number; top: number; bottom: number };
}

export interface MenuPlacement {
    left: number;
    top: number;
    /** CSS variables for the animations in platform-menu.scss. */
    variables: Record<string, string>;
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(value, max));
}

/**
 * Places a menu like iOS and Android do.
 *
 * - iOS: over the button, aligned with its nearest side. The menu grows out of the middle of the button.
 * - Android: below the button and aligned with its left side, or above it and with its right side when there is no room
 *   (DropdownMenuPositionProvider in Compose). It scales from the place where the menu touches the button.
 */
export function placeMenu({ coversAnchor, anchor, menu, viewport, margin }: MenuPlacementOptions): MenuPlacement {
    const anchorRight = anchor.left + anchor.width;
    const anchorBottom = anchor.top + anchor.height;
    const centerX = anchor.left + anchor.width / 2;
    const maxLeft = Math.max(margin.horizontal, viewport.width - margin.horizontal - menu.width);
    const maxTop = Math.max(margin.top, viewport.height - margin.bottom - menu.height);

    const alignRight = coversAnchor ? centerX > viewport.width / 2 : anchor.left > maxLeft;
    const below = coversAnchor ? anchor.top : anchorBottom;
    const above = (coversAnchor ? anchorBottom : anchor.top) - menu.height;
    const left = clamp(alignRight ? anchorRight - menu.width : anchor.left, margin.horizontal, maxLeft);
    // Without room on either side, the menu only moves up as far as it needs to
    const top = clamp(below > maxTop && above >= margin.top ? above : below, margin.top, maxTop);

    return { left, top, variables: getMenuVariables(anchor, { left, top, ...menu }) };
}

/** The CSS variables that let a menu at these bounds open from, and close to, the anchor. */
function getMenuVariables(anchor: MenuAnchor, menu: MenuAnchor): Record<string, string> {
    const centerX = anchor.left + anchor.width / 2;
    const centerY = anchor.top + anchor.height / 2;
    const y = centerY - (menu.top + menu.height / 2);
    // The middle of the part of the side that the menu and the button share
    const originX = (Math.max(menu.left, anchor.left) + Math.min(menu.left + menu.width, anchor.left + anchor.width)) / 2 - menu.left;

    return {
        '--menu-width': `${menu.width}px`,
        // iOS: a submenu unfolds from the row that opened it
        '--menu-height': `${menu.height}px`,
        '--menu-row-height': `${anchor.height}px`,
        '--menu-row-y': `${anchor.top - menu.top}px`,
        // iOS: the menu starts as a drop of 20px in the middle of the button
        '--menu-drop-scale': `${20 / menu.width}`,
        '--menu-x': `${centerX - (menu.left + menu.width / 2)}px`,
        '--menu-y': `${y}px`,
        // iOS: on its way, the menu swings past its place by up to 45px
        '--menu-swing': `${-Math.sign(y) * Math.min(45, Math.abs(y) / 2)}px`,
        // Android
        '--menu-origin': `${clamp(originX, 0, menu.width)}px ${clamp(centerY - menu.top, 0, menu.height)}px`,
    };
}
