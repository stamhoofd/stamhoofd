import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';

/** The bottom of an editor is taken by its text tools on phones, so it cannot be a step of a flow or a confirmation. */
export type EditorViewAction = Exclude<ViewAction, { type: 'next' | 'finish' | 'confirm' }>;
