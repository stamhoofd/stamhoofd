<template>
    <SaveView class="seating-masterplan-editor" :title="patched.name || $t('Plattegrond')" show-title fill hide-toolbar :action="{ type: 'action', text: $t('Klaar') }" data-testid="seating-masterplan-editor" @save="save">
        <template #buttons>
            <STButton :variant="isReady ? 'primary' : 'secondary'" size="small" :loading="uploading" data-testid="masterplan-done-button" @click="save">
                {{ $t('Klaar') }}
            </STButton>
        </template>
        <template #navigation-buttons>
            <STButton v-tooltip="$t('Ongedaan maken')" variant="icon" icon="undo" :label="$t('Ongedaan maken')" :disabled="!undoStack.length" data-testid="undo-button" @click="undo" />
            <STButton v-tooltip="$t('Opnieuw')" variant="icon" icon="redo" :label="$t('Opnieuw')" :disabled="!redoStack.length" data-testid="redo-button" @click="redo" />
            <STButton v-tooltip="$t('Uitzoomen')" variant="icon" icon="zoom-out" :label="$t('Uitzoomen')" @click="zoomBy(1 / 1.4)" />
            <STButton v-tooltip="$t('Inzoomen')" variant="icon" icon="zoom-in" :label="$t('Inzoomen')" @click="zoomBy(1.4)" />
            <STButton v-tooltip="$t('Alles tonen')" variant="icon" icon="fullscreen" :label="$t('Alles tonen')" @click="showAll" />
            <STButton v-tooltip="$t('Voorbeeld voor bestellers')" variant="icon" icon="eye" :label="$t('Voorbeeld voor bestellers')" data-testid="masterplan-preview-button" @click="openPreview" />
        </template>

        <div class="columns">
            <aside class="menu">
                <STTitle :level="2">
                    {{ $t('Toevoegen') }}
                </STTitle>
                <LayerRow v-for="tool of tools" :key="tool.name" :name="tool.name" :icon="tool.icon" :selected="drawing?.id === tool.id" :data-testid="'add-' + tool.id" @click="tool.action($event)">
                    <template v-if="tool.id === 'image' && uploading" #right>
                        <STSpinner size="small" />
                    </template>
                </LayerRow>
                <input ref="fileInput" type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" data-testid="masterplan-image-input" @change="addImage">

                <template v-if="masterplan.zones.length">
                    <STTitle :level="2">
                        {{ $t('Zones') }}
                    </STTitle>
                    <LayerRow v-for="{ zone, section, seatCount } of zones" :key="zone.sectionId" :name="section.name || $t('Zone')" icon="seat" :selected="isSelected('zone', zone.sectionId)" data-testid="masterplan-zone-row" @click="selectLayer('zone', zone.sectionId)" @contextmenu.prevent="openRowMenu($event, 'zone', zone.sectionId)">
                        <template #right>
                            <span class="count">{{ seatCount }}</span>
                        </template>
                    </LayerRow>
                </template>

                <template v-if="unplaced.length">
                    <STTitle :level="2">
                        {{ $t('Nog te plaatsen') }}
                    </STTitle>
                    <STSecondaryText class="unplaced-hint" :label="$t('Bestellers zien de plattegrond pas als deze zones erop staan.')" />
                    <div v-for="section of unplaced" :key="section.id" class="unplaced-zone">
                        <LayerRow :name="section.name || $t('Zone zonder naam')" icon="add" data-testid="unplaced-zone-row" @click="drawZone(section)" />
                        <STButton variant="icon" icon="trash" size="small" :label="$t('Verwijderen')" @click="deleteSection(section)" />
                    </div>
                </template>

                <template v-if="masterplan.elements.length">
                    <STTitle :level="2">
                        {{ $t('Onderdelen') }}
                    </STTitle>
                    <!-- The front one first, like the layers of other editors -->
                    <LayerRow v-for="element of [...masterplan.elements].reverse()" :key="element.id" :name="getElementName(element)" :icon="getElementIcon(element)" :selected="isSelected('element', element.id)" @click="selectLayer('element', element.id)" @contextmenu.prevent="openRowMenu($event, 'element', element.id)">
                        <template v-if="element.locked" #right>
                            <STIcon name="lock" size="small" />
                        </template>
                    </LayerRow>
                </template>
            </aside>

            <div class="stage-column">
                <div
                    ref="stage"
                    class="stage"
                    :class="{ panning, drawing: !!drawing }"
                    data-testid="masterplan-stage"
                    @pointerdown="onPointerDown"
                    @pointermove="onPointerMove"
                    @pointerup="onPointerUp"
                    @pointercancel="onPointerUp"
                    @dblclick="onDoubleClick"
                    @contextmenu.prevent="openMenu"
                    @touchmove.prevent.stop
                >
                    <!-- Not in the drawing, because a pattern is drawn again for every movement -->
                    <div class="grid" :style="gridStyle" />
                    <svg>

                        <g :transform="`translate(${size.width / 2} ${size.height / 2}) scale(${camera.scale}) translate(${-camera.x} ${-camera.y})`">
                            <g v-for="element of layers.background" :key="element.id" data-item="element" :opacity="element.onlyInEditor && !isSelected('element', element.id) ? 0.35 : 1" :data-id="element.id" :transform="`translate(${element.x} ${element.y}) rotate(${element.rotation})`">
                                <MasterplanFigure :element="element" :scale="camera.scale" :dark="dark" />
                            </g>

                            <g v-for="{ zone, seatCount, outline } of zones" :key="zone.sectionId" data-item="zone" :data-id="zone.sectionId" :transform="`translate(${zone.x} ${zone.y}) rotate(${zone.rotation})`" class="zone" :class="{ empty: !seatCount }">
                                <path :d="outline" class="area" />
                            </g>
                            <g v-for="element of layers.figures.filter(e => !e.overlay)" :key="element.id" data-item="element" :data-id="element.id" :transform="`translate(${element.x} ${element.y}) rotate(${element.rotation})`">
                                <MasterplanFigure :element="element" :scale="camera.scale" :dark="dark" />
                            </g>
                            <!-- Above the areas of all zones, which overlap when the zones stand around the stage -->
                            <g v-for="{ zone, section } of zones" :key="'seats-' + zone.sectionId" :transform="`translate(${zone.x} ${zone.y}) rotate(${zone.rotation})`" class="zone-seats" :class="{ traced: traced && isSelected('zone', zone.sectionId) }">
                                <MasterplanSeats :seating-plan="patched" :section="section" :zone="zone" />
                            </g>

                            <g v-for="element of layers.figures.filter(e => e.overlay)" :key="element.id" data-item="element" :data-id="element.id" :transform="`translate(${element.x} ${element.y}) rotate(${element.rotation})`">
                                <MasterplanFigure :element="element" :scale="camera.scale" :dark="dark" />
                            </g>
                        </g>

                        <!-- Texts keep the same size while zooming -->
                        <text v-for="{ element, screen } of visibleLabels" :key="'label-' + element.id" :transform="`translate(${screen.x} ${screen.y})`" class="label" :class="{ landmark: element.landmark }" :style="{ stroke: getOutlineColor(element, dark) ?? undefined }" data-item="element" :data-id="element.id">{{ element.label }}</text>

                        <g v-for="tag of zoneTags" :key="'name-' + tag.id" :transform="`translate(${tag.x} ${tag.y})`" class="zone-name" data-item="zone" :data-id="tag.id">
                            <rect class="shadow" :x="-tag.width / 2 - 1" :y="-tag.height / 2" :width="tag.width + 2" :height="tag.height + 2" rx="10" />
                            <rect :x="-tag.width / 2" :y="-tag.height / 2" :width="tag.width" :height="tag.height" rx="9" />
                            <text :y="tag.detail ? -7 : 1">{{ tag.name }}</text>
                            <text v-if="tag.detail" y="9" class="secondary">{{ tag.detail }}</text>
                        </g>

                        <line v-for="(guide, index) of guides" :key="index" class="guide" v-bind="guide" />

                        <g v-if="selectedBox && !drawing" class="selection" data-testid="masterplan-selection">
                            <polygon v-if="!showPoints" :points="corners.map(c => c.screen.x + ',' + c.screen.y).join(' ')" />
                            <template v-if="!selectedLocked">
                                <template v-if="canResize && !showPoints">
                                    <rect v-for="corner of corners" :key="corner.x + '/' + corner.y" :x="corner.screen.x - 6" :y="corner.screen.y - 6" width="12" height="12" rx="3" class="handle" :data-handle="corner.x + ',' + corner.y" :data-testid="'resize-handle-' + corner.x + '-' + corner.y" />
                                </template>
                                <circle v-for="(p, index) of linePoints" :key="'point-' + index" :cx="p.x" :cy="p.y" r="6" class="handle point" :data-handle="'point-' + index" :data-testid="'point-handle-' + index" />
                                <!-- Yellow, like the other handles that change the shape -->
                                <circle v-for="middle of lineMiddles" :key="'bend-' + middle.index" v-tooltip="$t('Sleep om de lijn te buigen')" :cx="middle.x" :cy="middle.y" r="6" class="handle bend" :data-handle="'bend-' + middle.index" :data-testid="'bend-handle-' + middle.index" />
                                <template v-if="rotateHandle">
                                    <line :x1="rotateHandle.from.x" :y1="rotateHandle.from.y" :x2="rotateHandle.to.x" :y2="rotateHandle.to.y" />
                                    <circle :cx="rotateHandle.to.x" :cy="rotateHandle.to.y" r="7" class="handle rotate" data-handle="rotate" data-testid="rotate-handle" />
                                </template>
                                <g v-if="skewHandle" v-tooltip="$t('Sleep om de rijen scheef te trekken')" :transform="`translate(${skewHandle.x} ${skewHandle.y}) rotate(${selectedBox.rotation + selectedZone!.skew})`" class="handle skew" data-handle="skew" data-testid="skew-handle">
                                    <rect x="-9" y="-17" width="18" height="34" rx="9" />
                                    <path d="M-3.5 -4V9L3.5 4V-9Z" />
                                </g>
                                <g v-if="curveHandle" v-tooltip="$t('Sleep om de rijen te buigen')" :transform="`translate(${curveHandle.x} ${curveHandle.y}) rotate(${selectedBox.rotation})`" class="handle curve" data-handle="curve" data-testid="curve-handle">
                                    <rect x="-17" y="-9" width="34" height="18" rx="9" />
                                    <path d="M-8 -2.5Q0 5 8 -2.5" />
                                </g>
                            </template>
                        </g>

                        <g v-if="circle" class="circle" data-testid="curve-center">
                            <path :d="circle.path" />
                            <circle :cx="circle.x" :cy="circle.y" r="4" :class="{ snapped: circle.snapped }" />
                        </g>

                        <g v-if="drawing?.points" class="drawn line" data-testid="drawn-line">
                            <polyline :points="drawnLine.map(p => p.x + ',' + p.y).join(' ')" />
                            <circle v-for="(p, index) of drawing.points.map(toScreen)" :key="index" :cx="p.x" :cy="p.y" r="5" :class="{ closing: index === 0 && nextPoint?.closes }" />
                        </g>
                        <g v-if="drawnBox" class="drawn" data-testid="drawn-box">
                            <component :is="drawing?.type === SeatingMasterplanElementType.Ellipse ? 'ellipse' : 'rect'" v-bind="drawnShape" />
                        </g>
                        <g v-if="sizeLabel" class="size" :transform="`translate(${sizeLabel.x} ${sizeLabel.y})`" data-testid="size-label">
                            <rect :x="-sizeLabel.width / 2" y="-12" :width="sizeLabel.width" height="24" rx="6" />
                            <text y="1">{{ sizeLabel.text }}</text>
                        </g>
                    </svg>

                    <div v-if="drawing" class="drawing-bar" data-testid="drawing-bar" @pointerdown.stop>
                        <span>{{ drawing.hint }}</span>
                        <STButton v-if="drawing.points && drawing.points.length > 1" size="small" data-testid="finish-line-button" @click="finishLine(false)">
                            {{ $t('Klaar') }}
                        </STButton>
                        <STButton variant="text" size="small" @click="stopDrawing">
                            {{ $t('Annuleren') }}
                        </STButton>
                    </div>
                </div>
            </div>

            <aside class="panel" data-testid="masterplan-panel">
                <template v-if="!selection || !selectedBox">
                    <div v-if="!drawing" class="empty">
                        <template v-if="!patched.sections.length">
                            <STSecondaryText :label="$t('Teken eerst een zone, daarna plaats je er de zetels in. Heb je een foto of tekening van de zaal? Voeg die eerst toe als afbeelding en teken erover.')" />
                            <STButton variant="primary" size="medium" width="full" icon="seat" data-testid="first-zone-button" @click="drawZone()">
                                {{ $t('Zone tekenen') }}
                            </STButton>
                        </template>
                        <STSecondaryText v-else :label="$t('Klik op een zone of onderdeel om het aan te passen.')" />
                    </div>
                </template>

                <template v-else>
                    <div class="panel-actions">
                        <STTitle :level="2">
                            {{ selectedZone ? $t('Zone') : getElementType(selectedElement!) }}
                        </STTitle>
                        <STButton v-if="selectedElement" v-tooltip="selectedElement.locked ? $t('Ontgrendelen') : $t('Vergrendelen')" variant="icon" size="small" :icon="selectedElement.locked ? 'lock' : 'unlock'" :label="selectedElement.locked ? $t('Ontgrendelen') : $t('Vergrendelen')" @click="toggleLock" />
                        <STButton v-tooltip="$t('Dupliceren')" variant="icon" size="small" icon="copy" :label="$t('Dupliceren')" @click="duplicate(false)" />
                        <STButton v-tooltip="$t('Verwijderen')" variant="icon" size="small" icon="trash" :label="$t('Verwijderen')" @click="remove" />
                    </div>

                    <div class="name-field">
                        <STInput v-if="selectedZone" v-model="zoneName" class="name" :label="$t('Naam van de zone')" :placeholder="$t('Naam van de zone')" autocomplete="off" data-testid="zone-name-input" />
                        <STInput v-else v-model="elementLabel" class="name" :label="$t('Label')" :placeholder="$t('Label, bv. Podium')" autocomplete="off" data-testid="element-label-input" />
                        <STSecondaryText v-if="sameName" :label="$t('Zones met dezelfde naam zijn voor bestellers één deel van de zaal.')" />
                    </div>
                    <div v-if="arrangeCommands.length" class="tools" role="toolbar" :aria-label="$t('Schikken')" data-testid="arrange-tools">
                        <button v-for="item of arrangeCommands" :key="item.id" v-tooltip="item.name" type="button" class="tool" :aria-label="item.name" :disabled="!!item.disabled" :data-testid="'arrange-' + item.id" @click="item.action()">
                            <STIcon :name="item.icon" size="small" />
                            <span>{{ item.short }}</span>
                        </button>
                    </div>

                    <STMessageBox v-if="problem && problem.sectionId === selection.id" variant="error" data-testid="masterplan-problem">
                        {{ problem.message }}
                    </STMessageBox>

                    <section>
                        <div v-if="shownValues" class="fields" data-testid="position-fields">
                            <InspectorField prefix="X" :label="$t('Plaats van links')" :model-value="shownValues.x" :disabled="selectedLocked" data-testid="position-x" @update:model-value="movePosition({ ...position, x: $event })" />
                            <InspectorField prefix="Y" :label="$t('Plaats van boven')" :model-value="shownValues.y" :disabled="selectedLocked" data-testid="position-y" @update:model-value="movePosition({ ...position, y: $event })" />
                            <template v-if="canResize">
                                <InspectorField prefix="°" :label="$t('Draaien')" :model-value="shownValues.rotation" :disabled="selectedLocked" data-testid="position-rotation" @update:model-value="setRotation" />
                                <InspectorField :prefix="$t('B')" :label="$t('Breedte')" :model-value="shownValues.width" :min="0" :disabled="selectedLocked" data-testid="position-width" @update:model-value="setSize({ width: $event })" />
                                <InspectorField :prefix="$t('H')" :label="$t('Hoogte')" :model-value="shownValues.height" :min="0" :disabled="selectedLocked" data-testid="position-height" @update:model-value="setSize({ height: $event })" />
                                <div v-if="canMirror" class="flips">
                                    <STButton v-for="item of mirrorCommands" :key="item.id" v-tooltip="item.name" variant="icon" size="small" :icon="item.icon" :label="item.name" :disabled="!!item.disabled" :data-testid="'arrange-' + item.id" @click="item.action()" />
                                </div>
                                <InspectorField icon="tilt" :label="selectedZone ? $t('Rijen scheef trekken, in graden') : $t('Scheef trekken, in graden')" :model-value="shownValues.skew" :min="-50" :max="50" :disabled="selectedLocked" data-testid="position-skew" @update:model-value="setSelectedSkew" />
                                <InspectorField v-if="selectedZone" icon="curve" :label="$t('Rijen buigen, in graden')" :model-value="shownValues.curve" :min="0" :max="180" data-testid="zone-curve-input" @update:model-value="setZoneCurve" />
                            </template>
                        </div>
                    </section>

                    <section v-if="selectedElement && (selectedElement.label || selectedElement.type === SeatingMasterplanElementType.Icon)">
                        <STList>
                            <STCheckboxListItem v-if="selectedElement.type === SeatingMasterplanElementType.Text" :model-value="selectedElement.fixed" :title="$t('Vast op het plan')" :description="$t('Het label blijft altijd op zijn plaats. Anders schuift het opzij voor de zetels.')" data-testid="fixed-checkbox" @update:model-value="setFixed" />
                            <STCheckboxListItem v-if="isSign(selectedElement)" :model-value="selectedElement.scales" :title="$t('Meeschalen met het plan')" :description="selectedElement.scales ? $t('Wordt groter als je inzoomt en kleiner als je uitzoomt.') : $t('Blijft altijd even groot, hoe ver je ook in- of uitzoomt.')" data-testid="scales-checkbox" @update:model-value="updateElement(e => e.scales = $event)" />
                            <STCheckboxListItem v-if="selectedElement.type === SeatingMasterplanElementType.Icon" :model-value="selectedElement.showDirection" :title="$t('Aan de rand tonen')" :description="$t('Is het icoon uit beeld, dan zie je aan de rand welke kant het op is.')" data-testid="show-direction-checkbox" @update:model-value="updateElement(e => e.showDirection = $event)" />
                            <STCheckboxListItem v-else :model-value="selectedElement.landmark" :title="$t('De richting aanwijzen')" :description="$t('Wie inzoomt, ziet een pijltje naar {name}. Nieuwe zones kijken ook die kant op.', { name: selectedElement.label })" data-testid="landmark-checkbox" @update:model-value="updateElement(e => e.landmark = $event)" />
                            <STCheckboxListItem v-if="!selectedElement.landmark" :model-value="selectedElement.labelVisibility === SeatingMasterplanLabelVisibility.ZoomedIn" :title="$t('Alleen tonen bij inzoomen')" @update:model-value="updateElement(e => e.labelVisibility = $event ? SeatingMasterplanLabelVisibility.ZoomedIn : SeatingMasterplanLabelVisibility.Always)" />
                        </STList>
                    </section>

                    <section v-if="selectedZone && selectedSection" data-testid="zone-seats-summary">
                        <template v-if="selectedSeatCount">
                            <STTitle :level="3">
                                {{ $t('Zetels') }}
                            </STTitle>
                            <STSecondaryText :label="seatsSummary" />
                            <STTitle :level="3" class="next">
                                {{ $t('Prijscategorie') }}
                            </STTitle>
                            <STDropdown :model-value="zoneCategory" :label="$t('Prijscategorie')" :options="categoryOptions" :placeholder="zoneCategory === null ? $t('Verschillende prijscategorieën') : $t('Geen prijscategorie')" width="full" class="zone-category" data-testid="zone-category-dropdown" @update:model-value="setZoneCategory" />
                            <template v-if="aisleWidth !== null">
                                <STTitle :level="3" class="next">
                                    {{ $t('Breedte van de gangen') }}
                                </STTitle>
                                <InspectorField icon="seat" :label="$t('Breedte van de gangen, in zetels')" :model-value="Math.round(aisleWidth * 100)" :min="10" :max="5000" :fraction-digits="2" :suffix="aisleWidth === 1 ? $t('zetel') : $t('zetels')" data-testid="aisle-width-input" @update:model-value="changeAisleWidth($event / 100)" />
                            </template>
                            <STTitle :level="3" class="next">
                                {{ $t('Ruimte tussen de zetels') }}
                            </STTitle>
                            <InspectorField icon="seat" :label="$t('Ruimte tussen de zetels, in procent van de breedte van een zetel')" :model-value="selectedZone.seatGap" :min="0" :max="100" suffix="%" data-testid="seat-gap-input" @update:model-value="setSeatGap($event, selectedZone.sectionId)" />
                        </template>
                        <STButton :variant="selectedSeatCount ? 'secondary' : 'primary'" size="medium" width="full" icon="seat" data-testid="edit-seats-button" @click="openSeats">
                            {{ selectedSeatCount ? $t('Zetels bewerken') : $t('Zetels plaatsen') }}
                        </STButton>
                    </section>

                    <section v-if="hasColor || selectedElement?.type === SeatingMasterplanElementType.Image">
                        <STTitle :level="3">
                            {{ $t('Uiterlijk') }}
                        </STTitle>
                        <STInputBox v-if="selectedElement?.type === SeatingMasterplanElementType.Icon" v-slot="{ id }" :title="$t('Icoon')" :error-box="null" class="max">
                            <STIconPicker :id="id" :key="selectedElement.id" v-model="pickedIcon" v-model:color="elementColor" :label="$t('Icoon')" :suggestions="iconSuggestions" :load-more-icons="loadMaterialIcons" :loading="uploading" data-testid="icon-picker" @upload="replaceIconByImage" />
                        </STInputBox>
                        <ColorInput v-else-if="hasColor" :key="selectedElement!.id" v-model="elementColor" class="max" :title="''" :required="true" :validator="errors.validator" />
                        <div v-if="hasLineWidth || hasRoundness" class="fields">
                            <InspectorField v-if="hasLineWidth" icon="line-width" :label="$t('Dikte van de lijn')" :model-value="lineWidth" :min="1" :max="100" data-testid="line-width-input" @update:model-value="lineWidth = $event" />
                            <InspectorField v-if="hasRoundness" icon="corner" :label="$t('Ronde hoeken')" :model-value="selectedElement!.roundness" :min="0" :max="100" suffix="%" data-testid="roundness-input" @update:model-value="percentage => updateElement(e => e.roundness = percentage)" />
                        </div>
                        <STList v-if="selectedElement">
                            <STCheckboxListItem v-if="canFill(selectedElement)" :model-value="selectedElement.filled" :title="isSign(selectedElement) ? $t('Gekleurde achtergrond') : $t('Opvullen')" data-testid="filled-checkbox" @update:model-value="setFilled" />
                            <STCheckboxListItem v-if="selectedElement.type === SeatingMasterplanElementType.Image" :model-value="!selectedElement.onlyInEditor" :title="$t('Tonen aan bestellers')" :description="$t('Laat dit uit als je er alleen over tekent')" data-testid="image-visible-checkbox" @update:model-value="updateElement(e => e.onlyInEditor = !$event)" />
                            <STCheckboxListItem v-if="selectedElement.type === SeatingMasterplanElementType.Image" :model-value="selectedElement.invertInDarkMode" :title="$t('Aanpassen aan donkere modus')" :description="$t('Wit wordt donker en zwart wordt licht. Laat dit uit voor een foto.')" data-testid="invert-image-checkbox" @update:model-value="updateElement(e => e.invertInDarkMode = $event)" />
                            <STCheckboxListItem :model-value="selectedElement.overlay" :title="$t('Boven de zetels tonen')" @update:model-value="updateElement(e => e.overlay = $event)" />
                        </STList>
                    </section>
                </template>
            </aside>
        </div>
    </SaveView>
</template>

<script lang="ts" setup>
import { useFocused, usePop, usePresent } from '@stamhoofd/browser-navigation';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import { loadIconMarkup } from '@stamhoofd/components/icons/loadIconMarkup.ts';
import { loadMaterialIcons } from '@stamhoofd/components/icons/loadMaterialIcons.ts';
import { useImageUpload } from '@stamhoofd/components/hooks/useImageUpload.ts';
import { useImageEditor } from '@stamhoofd/components/images/useImageEditor.ts';
import { SimpleError } from '@stamhoofd/common-errors';
import { usePatch } from '@stamhoofd/components/hooks/usePatch.ts';
import ColorInput from '@stamhoofd/components/inputs/ColorInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import type { Point } from '@stamhoofd/components/views/masterplan/camera.ts';
import { rotate } from '@stamhoofd/components/views/masterplan/camera.ts';
import type { Box } from '@stamhoofd/components/views/masterplan/geometry.ts';
import { curveAround, getCircleCenter, getCurve, getElementBox, getLocalSeats, getRotationToward, getSeatGrid, getSeatsOutline, getSideMiddle, getNormalScale, getUsualZoneSize, getZoneBox, getZoneMiddle, getZoneOutline, keepSeatSize, mirrorZone, placeZone, pullCurve, pullSkew, resizeZone, seatSize, setColumn, setCurve, setSkew, toDegrees, toPath, toRadians } from '@stamhoofd/components/views/masterplan/geometry.ts';
import { addLinePoint, bendLine, canFill, cropElement, fitText, getLineMiddles, getLinePoints, hasFixedRatio, isFilled, isSign, mirrorElement, resizeElement, setLinePoints, splitBackground } from '@stamhoofd/components/views/masterplan/figures.ts';
import { getOutlineColor, useDarkMode } from '@stamhoofd/components/views/masterplan/themeColor.ts';
import MasterplanFigure from '@stamhoofd/components/views/masterplan/MasterplanFigure.vue';
import MasterplanSeats from '@stamhoofd/components/views/masterplan/MasterplanSeats.vue';
import type { Rect } from '@stamhoofd/components/views/masterplan/placeLabels.ts';
import { getBoundingRect, overlaps, placeZoneNames, separateBoxes } from '@stamhoofd/components/views/masterplan/placeLabels.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { ReservedSeat } from '@stamhoofd/structures';
import { ResolutionRequest, SeatingMasterplan, SeatingMasterplanElement, SeatingMasterplanElementType, SeatingMasterplanLabelVisibility, SeatingMasterplanZone, SeatingPlan, SeatingPlanCategory, SeatingPlanSection, seatingGridSize } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSpinner from '@stamhoofd/ui/feedback/STSpinner.vue';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import { Formatter } from '@stamhoofd/utility';
import type { DropdownOption } from '@stamhoofd/ui/inputs/DropdownOption.ts';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STInput from '@stamhoofd/ui/inputs/STInput.vue';
import { getPickerIcons } from '@stamhoofd/ui/inputs/getPickerIcons.ts';
import type { PickedIcon } from '@stamhoofd/ui/inputs/PickedIcon.ts';
import type { ImageCrop } from '@stamhoofd/ui/inputs/imageCrop.ts';
import STIconPicker from '@stamhoofd/ui/inputs/STIconPicker.vue';
import { useIconPickerMenu } from '@stamhoofd/ui/inputs/useIconPickerMenu.ts';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';

import { fitZone, getAisleWidth, getRowsFromStage, getZoneCategory, isTraced, setAisleWidth } from './generateSeats.ts';
import InspectorField from './InspectorField.vue';
import LayerRow from './LayerRow.vue';
import { getMasterplanIconSuggestions } from './masterplanIconSuggestions.ts';
import { getSeatRows } from './numbering.ts';
import { describeSoldSeats, findMasterplanProblem, formatSeatCount } from './validateMasterplan.ts';

const props = defineProps<{
    seatingPlan: SeatingPlan;
    selectedSectionId?: string | null;
    /** The seats of sold tickets in every zone: their numbers should not change */
    soldSeats: Record<string, ReservedSeat[]>;
    saveHandler: (patch: AutoEncoderPatchType<SeatingPlan>) => void;
}>();

type Kind = 'zone' | 'element';

const lineColor = '#cdcdd2';
const areaColor = SeatingMasterplanElement.create({}).color;
/** For texts and icons, which have to be readable */
const signColor = '#6f6f7a';
const dark = useDarkMode();
const gridSize = seatingGridSize;
const errors = useErrors();
const pop = usePop();
const present = usePresent();
const isFocused = useFocused();
const { patch, patched, addPatch, hasChanges } = usePatch(props.seatingPlan);

// -- Changes

/** The masterplan during a drag, which only becomes a change when the pointer is released */
const draft = shallowRef<SeatingMasterplan | null>(null);
const masterplan = computed(() => draft.value ?? patched.value.masterplan ?? SeatingMasterplan.create({}));

const undoStack = shallowRef<AutoEncoderPatchType<SeatingPlan>[]>([]);
const redoStack = shallowRef<AutoEncoderPatchType<SeatingPlan>[]>([]);

/** What has to change before the plan can be used, in the panel of its zone */
const problem = shallowRef<{ sectionId: string; message: string } | null>(null);

/** Typing a name is one step to undo, not one for every letter */
let lastStep: string | null = null;

function commit(change: AutoEncoderPatchType<SeatingPlan>, step: string | null = null) {
    if (step === null || step !== lastStep) {
        undoStack.value = [...undoStack.value, patch.value];
    }
    lastStep = step;
    problem.value = null;
    redoStack.value = [];
    const before = masterplan.value;
    addPatch(change);
    followScale(before);
}

/** Placing seats can make everything larger. The view follows, so nothing seems to change. */
function followScale(before: SeatingMasterplan) {
    // An element that is resized keeps the width of its line, so then these are not the same
    const factors = masterplan.value.elements.flatMap((element) => {
        const old = before.elements.find(e => e.id === element.id);
        // A straight line has no width or no height
        return old ? [Math.hypot(element.width, element.height) / Math.hypot(old.width, old.height), element.lineWidth / old.lineWidth] : [];
    }).filter(factor => Number.isFinite(factor));
    const [factor] = factors;
    if (!factor || Math.abs(factor - 1) < 0.001 || factors.some(other => Math.abs(other - factor) > 0.001)) {
        return;
    }
    camera.x *= factor;
    camera.y *= factor;
    camera.scale = clamp(camera.scale / factor, 0.05, 3);
}

function restore(from: typeof undoStack, to: typeof undoStack) {
    const previous = from.value.at(-1);
    if (!previous) {
        return;
    }
    lastStep = null;
    problem.value = null;
    to.value = [...to.value, patch.value];
    from.value = from.value.slice(0, -1);
    const before = masterplan.value;
    patch.value = previous;
    followScale(before);
    if (selection.value && !selectedBox.value) {
        selection.value = null;
    }
}

const undo = () => restore(undoStack, redoStack);
const redo = () => restore(redoStack, undoStack);

/** Always from the last change, so a drag does not add up its own steps */
function withItem(kind: Kind, id: string, change: (item: { zone?: SeatingMasterplanZone; element?: SeatingMasterplanElement }) => void) {
    const { zones, elements } = patched.value.masterplan ?? SeatingMasterplan.create({});
    return SeatingMasterplan.create({
        zones: kind !== 'zone'
            ? zones
            : zones.map((z) => {
                    if (z.sectionId !== id) {
                        return z;
                    }
                    const zone = z.clone();
                    change({ zone });
                    return zone;
                }),
        elements: kind !== 'element'
            ? elements
            : elements.map((e) => {
                    if (e.id !== id) {
                        return e;
                    }
                    const element = e.clone();
                    change({ element });
                    return element;
                }),
    });
}

function commitMasterplan(next: SeatingMasterplan, step: string | null = null) {
    commit(SeatingPlan.patch({ masterplan: next }), step);
}

function updateElement(change: (element: SeatingMasterplanElement) => void, step: string | null = null) {
    commitMasterplan(withItem('element', selection.value!.id, ({ element }) => change(element!)), step);
}

function updateZone(change: (zone: SeatingMasterplanZone) => void) {
    commitMasterplan(withItem('zone', selection.value!.id, ({ zone }) => change(zone!)));
}

// -- Selection

const selection = ref<{ kind: Kind; id: string } | null>(props.selectedSectionId ? { kind: 'zone', id: props.selectedSectionId } : null);

const layers = computed(() => splitBackground(masterplan.value.elements));
/** Counted again after a change, not for every movement of a drag */
const seatCounts = computed(() => new Map(patched.value.sections.map(s => [s.id, s.seatCount])));
const zones = computed(() => masterplan.value.zones.flatMap((zone) => {
    const section = patched.value.sections.find(s => s.id === zone.sectionId);
    if (!section) {
        return [];
    }
    const { box, seatsOutline, zoneOutline } = getZoneShapes(zone, section);
    return [{ zone, section, seatCount: seatCounts.value.get(section.id)!, box, outline: seatsOutline && !isSelected('zone', zone.sectionId) ? seatsOutline : zoneOutline }];
}));

type ZoneShapes = { section: SeatingPlanSection; box: Box; seatsOutline: string | null; zoneOutline: string; /** The middle of every seat on the plan */ seats: Point[] };
const zoneShapes = new WeakMap<SeatingMasterplanZone, ZoneShapes>();

/** Every change makes a new zone or section. While you drag one zone, the seats of the other ones do not have to be calculated again. */
function getZoneShapes(zone: SeatingMasterplanZone, section: SeatingPlanSection): ZoneShapes {
    const known = zoneShapes.get(zone);
    if (known?.section === section) {
        return known;
    }
    const seats = getLocalSeats(section, zone).map((s) => {
        const p = rotate(s, toRadians(zone.rotation));
        return { x: zone.x + p.x, y: zone.y + p.y };
    });
    const shapes = { section, box: getZoneBox(zone), seatsOutline: seats.length ? toPath(getSeatsOutline(section, zone), 12) : null, zoneOutline: toPath(getZoneOutline(zone), 12), seats };
    zoneShapes.set(zone, shapes);
    return shapes;
}

/** Zones of the seating plan without a place on the masterplan */
const unplaced = computed(() => patched.value.sections.filter(s => !masterplan.value.zones.some(z => z.sectionId === s.id)));

const selectedZone = computed(() => selection.value?.kind === 'zone' ? masterplan.value.zones.find(z => z.sectionId === selection.value!.id) ?? null : null);
const selectedSection = computed(() => selectedZone.value ? patched.value.sections.find(s => s.id === selectedZone.value!.sectionId) ?? null : null);
const selectedSeatCount = computed(() => seatCounts.value.get(selectedSection.value?.id ?? '') ?? 0);
const selectedElement = computed(() => selection.value?.kind === 'element' ? masterplan.value.elements.find(e => e.id === selection.value!.id) ?? null : null);
const selectedLocked = computed(() => selectedElement.value?.locked ?? false);
const isLine = computed(() => selectedElement.value?.type === SeatingMasterplanElementType.Line);
/** A label that is not a part of the drawing always has the same size */
const isFloatingText = computed(() => selectedElement.value?.type === SeatingMasterplanElementType.Text && !selectedElement.value.fixed);
const canResize = computed(() => !!selection.value && !isFloatingText.value);
/** A straight line only has two ends. The corners of other lines are changed after a double click. */
const editingPoints = ref(false);
const showPoints = computed(() => isLine.value && (editingPoints.value || selectedElement.value!.points.length === 2));
const hasColor = computed(() => !!selectedElement.value && selectedElement.value.type !== SeatingMasterplanElementType.Image && !isFloatingText.value);
const hasLineWidth = computed(() => hasColor.value && !isFilled(selectedElement.value!) && !isSign(selectedElement.value!));
const hasRoundness = computed(() => !!selectedElement.value && (selectedElement.value.type === SeatingMasterplanElementType.Rectangle || (isSign(selectedElement.value) && isFilled(selectedElement.value))));
const sameName = computed(() => zones.value.filter(z => z.section.name === selectedSection.value?.name).length > 1);
const firstLandmark = computed(() => masterplan.value.elements.find(e => e.landmark && e.label));

const selectedBox = computed<Box | null>(() => {
    if (selectedZone.value) {
        return getZoneBox(selectedZone.value);
    }
    const element = selectedElement.value;
    if (element && isFloatingText.value) {
        return { ...getElementBox(element), width: (element.label.length * 8 + 16) / camera.scale, height: 26 / camera.scale, rotation: 0 };
    }
    return element ? getElementBox(element) : null;
});

function isSelected(kind: Kind, id: string) {
    return selection.value?.kind === kind && selection.value.id === id;
}

function select(kind: Kind, id: string) {
    drawing.value = null;
    selection.value = { kind, id };
}

function getElementIcon(element: SeatingMasterplanElement) {
    return element.landmark ? 'flag' : { image: 'image', rectangle: 'square', ellipse: 'circle', line: 'pencil', stairs: 'stairs', text: 'label', icon: element.icon || 'image' }[element.type];
}

function getElementName(element: SeatingMasterplanElement) {
    return element.label || (element.type === SeatingMasterplanElementType.Icon && [...iconSuggestions, ...getPickerIcons($t)].find(o => o.name === element.icon)?.label) || getElementType(element);
}

function getElementType(element: SeatingMasterplanElement) {
    if (element.landmark && (element.type === SeatingMasterplanElementType.Rectangle || element.type === SeatingMasterplanElementType.Ellipse)) {
        return $t('Podium');
    }
    return { image: $t('Afbeelding'), rectangle: $t('Rechthoek'), ellipse: $t('Cirkel'), line: $t('Lijn'), stairs: $t('Trap'), text: $t('Label'), icon: $t('Icoon') }[element.type];
}

watch(() => selection.value?.id, () => editingPoints.value = false);

// -- Properties of the selection

const zoneName = computed({
    get: () => selectedSection.value?.name ?? '',
    set: (name: string) => {
        const p = SeatingPlan.patch({});
        p.sections.addPatch(SeatingPlanSection.patch({ id: selection.value!.id, name }));
        commit(p, 'name ' + selection.value!.id);
    },
});
const elementLabel = computed({ get: () => selectedElement.value?.label ?? '', set: label => updateElement((e) => {
    e.label = label;
    if (e.fixed) {
        fitText(e);
    }
}, 'label ' + selection.value!.id) });

const iconSuggestions = getMasterplanIconSuggestions();

/** The name and the markup, because a plan is drawn without the icon font */
async function readPickedIcon(picked: PickedIcon): Promise<{ icon: string; svg: string }> {
    if ('icon' in picked) {
        return { icon: picked.icon, svg: await loadIconMarkup(picked.icon) ?? '' };
    }
    return { icon: '', svg: 'svg' in picked ? picked.svg : '' };
}

const pickedIcon = computed<PickedIcon | null>({
    get: () => {
        const { icon, svg } = selectedElement.value!;
        return icon ? { icon } : { svg };
    },
    set: (picked) => {
        const id = selectedElement.value?.id;
        if (!picked) {
            return;
        }
        readPickedIcon(picked).then((icon) => {
            if (selectedElement.value?.id === id) {
                updateElement(e => Object.assign(e, icon));
            }
        }).catch(e => Toast.fromError(e).show());
    },
});

function setFixed(fixed: boolean) {
    updateElement((e) => {
        e.fixed = fixed;
        e.rotation = 0;
        fitText(e);
    });
}
const lineWidth = computed({
    get: () => Math.round(selectedElement.value?.lineWidth ?? 0),
    set: width => updateElement(e => e.lineWidth = width),
});

/** A large area is lighter than a line, unless somebody chose a color */
function setFilled(filled: boolean) {
    updateElement((e) => {
        e.filled = filled;
        if (e.color === (filled ? lineColor : areaColor)) {
            e.color = filled ? areaColor : lineColor;
        }
    });
}

const elementColor = computed({ get: () => selectedElement.value?.color ?? null, set: color => color && updateElement(e => e.color = color) });

const seatsSummary = computed(() => {
    const labels = getSeatRows(selectedSection.value!).map(r => r.label);
    const [first, last] = [labels[0], labels[labels.length - 1]];
    return formatSeatCount(selectedSeatCount.value) + ', ' + (labels.length > 1 ? $t('rij {first} tot {last}', { first, last }) : $t('rij {row}', { row: first ?? '' }));
});

// -- Place and size

/** The top left corner of the space the selection takes, also when it is turned */
const position = computed(() => {
    const points = getCorners(isFloatingText.value ? { ...selectedBox.value!, width: 0, height: 0 } : selectedBox.value!).map(c => c.world);
    return { x: Math.round(Math.min(...points.map(p => p.x))), y: Math.round(Math.min(...points.map(p => p.y))) };
});

function movePosition(next: Point) {
    const { kind, id } = selection.value!;
    const box = selectedBox.value!;
    commitMasterplan(setBox(kind, id, { ...box, x: box.x + next.x - position.value.x, y: box.y + next.y - position.value.y }), 'position ' + id);
}

function setSize(size: { width?: number; height?: number }) {
    const { kind, id } = selection.value!;
    const box = selectedBox.value!;
    const next = { width: size.width ?? box.width, height: size.height ?? box.height };
    if (selectedElement.value && hasFixedRatio(selectedElement.value)) {
        const factor = size.width === undefined ? next.height / box.height : next.width / box.width;
        next.width = box.width * factor;
        next.height = box.height * factor;
    }
    // The top left corner stays where it is
    commitMasterplan(resize(kind, id, next, { x: -1, y: -1 }), 'size ' + id);
    if (isLargerThan(next)) {
        Toast.info($t('Kleiner kan niet, want dan raken de rijen elkaar.')).show();
    }
}

function setRotation(degrees: number) {
    const { kind, id } = selection.value!;
    commitMasterplan(setBox(kind, id, { ...selectedBox.value!, rotation: degrees % 360 }), 'rotation ' + id);
}

const selectedSkew = computed(() => selectedZone.value?.skew ?? selectedElement.value?.skew ?? 0);

const fieldValues = computed(() => {
    const box = selectedBox.value;
    if (!box) {
        return null;
    }
    const { rotation, width, height } = box;
    return { ...position.value, rotation: Math.round(rotation), width: Math.round(width), height: Math.round(height), skew: Math.round(selectedSkew.value), curve: selectedZone.value ? Math.round(getCurve(selectedZone.value)) : 0 };
});
function setSelectedSkew(degrees: number) {
    const { kind, id } = selection.value!;
    commitMasterplan(withItem(kind, id, ({ zone, element }) => {
        if (zone) {
            setSkew(zone, degrees);
        }
        if (element) {
            element.skew = degrees;
        }
    }), 'skew ' + id);
}

function setZoneCurve(degrees: number) {
    commitMasterplan(withItem('zone', selection.value!.id, ({ zone }) => setCurve(zone!, degrees)), 'curve ' + selection.value!.id);
}

/** Resizes around a point of the box that stays where it is: (-1, -1) is the top left corner */
function resize(kind: Kind, id: string, size: { width: number; height: number }, fixed: Point) {
    return withItem(kind, id, ({ zone, element }) => {
        if (element) {
            resizeElement(element, size, fixed);
        }
        const section = patched.value.sections.find(s => s.id === id);
        if (zone && section) {
            resizeZone(zone, section, size, fixed);
        }
    });
}

/** The selected zone did not become as small as asked, because of its seats */
function isLargerThan(size: { width: number; height: number }) {
    const box = selectedZone.value && selectedSeatCount.value ? selectedBox.value : null;
    return !!box && (box.width > size.width + 2 || box.height > size.height + 2);
}

function roundSize(size: number) {
    return Math.max(1, Math.round(size));
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}

function setBox(kind: Kind, id: string, box: Box) {
    return withItem(kind, id, ({ zone, element }) => {
        if (element) {
            element.x = box.x;
            element.y = box.y;
            element.rotation = box.rotation;
        }
        if (zone) {
            placeZone(zone, box);
        }
    });
}

/** Turns the zone so its front row looks at the stage, in steps of 15 degrees */
function faceLandmark() {
    const box = selectedBox.value!;
    const landmark = firstLandmark.value!;
    const angle = toDegrees(Math.atan2(landmark.y - box.y, landmark.x - box.x)) + 90;
    turnZone(zone => placeZone(zone, { ...box, rotation: normalize(Math.round(angle / 15) * 15 - zone.skew) }));
}

/** The seat that is on the left of the screen stays there, also when the zone turns to the other side */
function turnZone(change: (zone: SeatingMasterplanZone) => void) {
    const before = selectedZone.value!.rotation;
    const p = SeatingPlan.patch({ masterplan: withItem('zone', selection.value!.id, ({ zone }) => change(zone!)) });
    const after = (p.masterplan as SeatingMasterplan).zones.find(z => z.sectionId === selection.value!.id)!.rotation;
    if (Math.abs(normalize(after - before)) > 90) {
        const section = selectedSection.value!.clone();
        section.rows.forEach(r => r.seats.reverse());
        p.sections.addPatch(SeatingPlanSection.patch({ id: section.id, rows: section.rows as any }));
    }
    commit(p);
}

function normalize(degrees: number) {
    const angle = ((degrees % 360) + 360) % 360;
    return angle > 180 ? angle - 360 : angle;
}

/** 1 is one step to the front, Infinity all the way */
function moveLayer(steps: number) {
    const elements = [...masterplan.value.elements];
    const index = elements.findIndex(e => e.id === selection.value!.id);
    const [element] = elements.splice(index, 1);
    elements.splice(clamp(index + steps, 0, elements.length), 0, element);
    commitMasterplan(SeatingMasterplan.create({ zones: masterplan.value.zones, elements }));
}

function toggleLock() {
    updateElement(e => e.locked = !e.locked);
}

/** In a question before changing a zone, when people already have a ticket for it */
function getSoldDescription(sectionId: string) {
    const count = props.soldSeats[sectionId]?.length;
    return count ? describeSoldSeats(count) : null;
}

async function mirror(direction: 'horizontal' | 'vertical') {
    if (selectedElement.value) {
        updateElement(e => mirrorElement(e, direction));
        return;
    }
    const sold = getSoldDescription(selection.value!.id);
    if (sold && !await CenteredMessage.confirm({
        title: $t('Deze zone spiegelen?'),
        confirmText: $t('Spiegelen'),
        description: sold + ' ' + $t('Die plaatsen staan daarna aan de andere kant van de zone.'),
    })) {
        return;
    }
    const section = selectedSection.value!.clone();
    const p = SeatingPlan.patch({ masterplan: withItem('zone', selection.value!.id, ({ zone }) => mirrorZone(zone!, section, direction)) });
    p.sections.addPatch(SeatingPlanSection.patch({ id: section.id, rows: section.rows as any }));
    commit(p);
}

/** A text always stays readable, so mirroring it does nothing */
const canMirror = computed(() => canResize.value && selectedElement.value?.type !== SeatingMasterplanElementType.Text);

type Command = { id: string; name: string; icon: string; /** Below the icon in the panel */ short?: string; disabled?: boolean; action: () => void };

/** The same commands in the panel and in the menu of the right mouse button */
const arrangeGroups = computed<Command[][]>(() => {
    const landmark = firstLandmark.value;
    const locked = selectedLocked.value;
    const groups: Command[][] = [];
    if (selectedElement.value?.type === SeatingMasterplanElementType.Image) {
        groups.push([{ id: 'crop', name: $t('%aHG'), short: $t('%aHG'), icon: 'crop', disabled: locked || uploading.value, action: cropImage }]);
    }
    if (canResize.value) {
        groups.push([
            ...(canMirror.value
                ? [
                        { id: 'mirror-horizontal', name: $t('Horizontaal spiegelen'), icon: 'mirror-horizontal', disabled: locked, action: () => mirror('horizontal') },
                        { id: 'mirror-vertical', name: $t('Verticaal spiegelen'), icon: 'mirror-vertical', disabled: locked, action: () => mirror('vertical') },
                    ]
                : []),
            ...(landmark && landmark.id !== selection.value?.id ? [{ id: 'mirror-copy', name: $t('Kopie aan de andere kant van {name}', { name: landmark.label }), short: selectedElement.value?.type === SeatingMasterplanElementType.Image ? undefined : $t('Spiegelkopie'), icon: 'mirror-copy', action: () => duplicate(true) }] : []),
        ]);
    }
    if (selectedZone.value && landmark) {
        groups.push([
            { id: 'face', name: $t('Richt naar {name}', { name: landmark.label }), short: $t('Richten'), icon: 'aim', action: faceLandmark },
            { id: 'curve-around', name: $t('Buig rond {name}', { name: landmark.label }), short: $t('Buigen'), icon: 'curve-around', action: () => turnZone(z => curveAround(z, landmark)) },
        ]);
    }
    const element = selectedElement.value;
    if (element && !isFloatingText.value && masterplan.value.elements.length > 1) {
        const { elements } = masterplan.value;
        const front = elements.at(-1)?.id === element.id;
        const back = elements[0]?.id === element.id;
        groups.push([
            { id: 'front', name: $t('Naar voorgrond'), short: $t('Vooraan'), icon: 'layer-front', disabled: front, action: () => moveLayer(Infinity) },
            { id: 'forward', name: $t('Eén laag naar voren'), icon: 'arrow-up', disabled: front, action: () => moveLayer(1) },
            { id: 'backward', name: $t('Eén laag naar achteren'), icon: 'arrow-down', disabled: back, action: () => moveLayer(-1) },
            { id: 'back', name: $t('Naar achtergrond'), short: $t('Achteraan'), icon: 'layer-back', disabled: back, action: () => moveLayer(-Infinity) },
        ]);
    }
    return groups.filter(g => g.length);
});

const mirrorCommands = computed(() => arrangeGroups.value.flat().filter(c => c.id === 'mirror-horizontal' || c.id === 'mirror-vertical'));
/** The other ones are only in the menu of the right mouse button */
const arrangeCommands = computed(() => [
    ...(isLine.value && selectedElement.value!.points.length > 2 ? [{ id: 'points', name: $t('Punten bewerken'), short: $t('Punten'), icon: 'edit', action: () => { editingPoints.value = !editingPoints.value; } } as Command] : []),
    ...arrangeGroups.value.flat().filter(c => c.short),
]);

// -- Clipboard and menu

type Clipping = { box: Box; /** Moved away instead of copied: comes back as the same zone */ cut?: boolean; element?: SeatingMasterplanElement; zone?: SeatingMasterplanZone; section?: SeatingPlanSection };
const clipboard = shallowRef<Clipping | null>(null);

function copySelection() {
    clipboard.value = { box: { ...selectedBox.value! }, element: selectedElement.value?.clone(), zone: selectedZone.value?.clone(), section: selectedSection.value?.clone() };
}

function paste(at?: Point) {
    const clipping = clipboard.value;
    if (clipping) {
        const { box } = clipping;
        const place = { ...box, x: at?.x ?? box.x + 40, y: at?.y ?? box.y + 40 };
        const isGone = !patched.value.sections.some(s => s.id === clipping.section?.id);
        if (clipping.cut && clipping.section && isGone) {
            const zone = clipping.zone!.clone();
            placeZone(zone, place);
            const p = SeatingPlan.patch({ masterplan: SeatingMasterplan.create({ zones: [...masterplan.value.zones, zone], elements: masterplan.value.elements }) });
            p.sections.addPut(clipping.section.clone());
            commit(p);
            select('zone', clipping.section.id);
            keepVisible();
        } else {
            insertCopy(clipping, place);
        }
        // The next one next to this one
        clipboard.value = { ...clipping, cut: false, box: { ...selectedBox.value! } };
    }
}

async function openRowMenu(event: MouseEvent, kind: Kind, id: string) {
    select(kind, id);
    await showMenu(event);
}

type Layer = { kind: Kind; id: string };

/** Everything on this place, the front one first */
function getLayersAt({ clientX, clientY }: MouseEvent): Layer[] {
    const layers = new Map<string, Layer>();
    for (const target of document.elementsFromPoint(clientX, clientY)) {
        const item = stage.value!.contains(target) ? target.closest('[data-item]') : null;
        const kind = item?.getAttribute('data-item') as Kind | undefined;
        const id = item?.getAttribute('data-id');
        if (kind && id) {
            layers.set(kind + id, { kind, id });
        }
    }
    return [...layers.values()];
}

function getLayerItem({ kind, id }: Layer) {
    const element = kind === 'element' ? masterplan.value.elements.find(e => e.id === id) : null;
    const section = patched.value.sections.find(s => s.id === id);
    return new ContextMenuItem({
        name: element ? getElementName(element) : (section?.name || $t('Zone')),
        icon: element ? getElementIcon(element) : 'seat',
        selected: isSelected(kind, id),
        action: () => select(kind, id),
    });
}

async function openMenu(event: MouseEvent) {
    if (drawing.value) {
        return;
    }
    const handle = (event.target as Element).closest('[data-handle]')?.getAttribute('data-handle');
    if (handle?.startsWith('point-') || handle?.startsWith('bend-')) {
        await openLineMenu(event, handle);
        return;
    }
    const layers = getLayersAt(event);
    // The selection can be below something else
    if (!layers.some(l => isSelected(l.kind, l.id)) && !(event.target as Element).closest('.selection')) {
        selection.value = layers[0] ?? null;
    }
    await showMenu(event, toWorld(getPoint(event)), layers);
}

/** For one corner of a line, or the part between two corners */
async function openLineMenu(event: MouseEvent, handle: string) {
    const index = Number(handle.split('-')[1]);
    const line = selectedElement.value!;
    const setBulge = (bulge: number) => updateElement((e) => {
        const points = getLinePoints(e);
        points[index].bulge = bulge;
        setLinePoints(e, points);
    });
    const { bulge } = line.points[index];
    await new ContextMenu([handle.startsWith('point-')
        ? [new ContextMenuItem({
                name: $t('Punt verwijderen'),
                icon: 'trash',
                destructive: true,
                disabled: line.points.length <= (line.closed ? 3 : 2),
                action: () => updateElement(e => setLinePoints(e, getLinePoints(e).filter((_, i) => i !== index))),
            })]
        : [
                new ContextMenuItem({ name: $t('Punt toevoegen'), icon: 'add', action: () => {
                    updateElement(e => addLinePoint(e, index));
                    editingPoints.value = true;
                } }),
                new ContextMenuItem({ name: $t('Recht'), selected: bulge === 0, action: () => setBulge(0) }),
                new ContextMenuItem({ name: $t('Halve cirkel'), selected: Math.abs(bulge) === 1, action: () => setBulge(bulge < 0 ? -1 : 1) }),
            ],
    ]).show({ clickEvent: event });
}

async function showMenu(event: MouseEvent, point?: Point, layers: Layer[] = []) {
    const toItem = ({ name, icon, disabled, action }: Command) => new ContextMenuItem({ name, icon, disabled, action });
    const pasteItem = new ContextMenuItem({ name: $t('Plakken'), disabled: !clipboard.value, action: () => paste(point) });

    if (!selection.value) {
        await new ContextMenu([
            [pasteItem, new ContextMenuItem({ name: $t('Alles tonen'), icon: 'fullscreen', action: showAll })],
        ]).show({ clickEvent: event });
        return;
    }
    const element = selectedElement.value;
    await new ContextMenu([
        [
            ...(selectedZone.value ? [new ContextMenuItem({ name: selectedSeatCount.value ? $t('Zetels bewerken') : $t('Zetels plaatsen'), icon: 'seat', action: openSeats })] : []),
            ...(selectedSeatCount.value ? [new ContextMenuItem({ name: $t('Prijscategorie'), icon: 'category', childMenu: new ContextMenu([categoryOptions.value.map(o => new ContextMenuItem({ name: o.label, icon: o.icon, selected: o.value === zoneCategory.value, action: () => setZoneCategory(o.value) }))]) })] : []),
            ...(isLine.value && element!.points.length > 2 ? [new ContextMenuItem({ name: $t('Punten bewerken'), icon: 'edit', action: () => editingPoints.value = true })] : []),
        ],
        layers.length > 1 ? [new ContextMenuItem({ name: $t('Selecteer'), childMenu: new ContextMenu([layers.map(getLayerItem)]) })] : [],
        [
            new ContextMenuItem({ name: $t('Knippen'), disabled: selectedLocked.value, action: cutSelection }),
            new ContextMenuItem({ name: $t('Kopiëren'), action: copySelection }),
            pasteItem,
            new ContextMenuItem({ name: $t('Dupliceren'), action: () => duplicate(false) }),
        ],
        ...arrangeGroups.value.map(group => group.map(toItem)),
        [
            ...(element ? [new ContextMenuItem({ name: element.locked ? $t('Ontgrendelen') : $t('Vergrendelen'), icon: element.locked ? 'unlock' : 'lock', action: toggleLock })] : []),
            new ContextMenuItem({ name: $t('Verwijderen'), icon: 'trash', destructive: true, action: remove }),
        ],
    ]).show({ clickEvent: event });
}

async function cutSelection() {
    copySelection();
    clipboard.value = { ...clipboard.value!, cut: true };
    await remove();
}

// -- Seats of a whole zone

/** The seats have to stand exactly on the picture, so it stays visible below them */
const traced = computed(() => isTraced(patched.value));

const aisleWidth = computed(() => selectedSection.value ? getAisleWidth(selectedSection.value) : null);

function changeAisleWidth(width: number) {
    const section = selectedSection.value!.clone();
    setAisleWidth(section, width);
    // On a picture the zone is already as wide as the block of seats, so the seats take the room
    const p = SeatingPlan.patch({ masterplan: withItem('zone', section.id, ({ zone }) => !traced.value && keepSeatSize(zone!, selectedSection.value!, section)) });
    p.sections.addPatch(SeatingPlanSection.patch({ id: section.id, rows: section.rows as any }));
    commit(p, 'aisles ' + section.id);
}

/** The seats become narrower or wider, and stay in the same place */
function setSeatGap(seatGap: number, sectionId: string) {
    const { zones, elements } = masterplan.value;
    commitMasterplan(SeatingMasterplan.create({
        zones: zones.map((original) => {
            const section = patched.value.sections.find(s => s.id === original.sectionId);
            if (!section || sectionId !== original.sectionId) {
                return original;
            }
            const zone = original.clone();
            zone.seatGap = seatGap;
            // On a picture the first and last seat stay at the edge of the zone
            if (!traced.value) {
                setColumn(zone, section, getSeatGrid(section, original).column);
            }
            return zone;
        }),
        elements,
    }), 'gap ' + sectionId);
}

const newCategory = 'new';

const categoryOptions = computed<DropdownOption<string>[]>(() => [
    ...patched.value.categories.map(c => ({ value: c.id, label: c.name || $t('%CL'), description: c.price ? Formatter.priceChange(c.price) : undefined })),
    { value: newCategory, label: $t('%LN'), icon: 'add' },
]);

/** Null while the seats have different categories */
const zoneCategory = computed(() => selectedSection.value ? getZoneCategory(selectedSection.value) : null);

function patchZoneCategory(categoryId: string) {
    const section = selectedSection.value!.clone();
    for (const seat of section.rows.flatMap(r => r.seats)) {
        seat.category = seat.isValidSeat ? categoryId : seat.category;
    }
    const p = SeatingPlan.patch({});
    p.sections.addPatch(SeatingPlanSection.patch({ id: section.id, rows: section.rows as any }));
    return p;
}

function setZoneCategory(categoryId: string | null) {
    if (categoryId === newCategory) {
        addZoneCategory();
    } else if (categoryId !== null && categoryId !== zoneCategory.value) {
        commit(patchZoneCategory(categoryId));
    }
}

function addZoneCategory() {
    const category = SeatingPlanCategory.create({ id: patched.value.getNewCategoryId() });
    const p = patchZoneCategory(category.id);
    p.categories.addPut(category);
    present({
        components: [AsyncComponent(() => import('./EditSeatingPlanCategoryView.vue'), {
            seatingPlan: patched.value.patch(p),
            isNew: true,
            category,
            saveHandler: (patch: AutoEncoderPatchType<SeatingPlan>) => commit(p.patch(patch)),
        })],
        modalDisplayStyle: 'sheet',
    }).catch(reportCaughtException('browser.navigation.present'));
}

function openSeats() {
    const sectionId = selection.value!.id;
    present({
        components: [AsyncComponent(() => import('./EditZoneSeatsView.vue'), {
            seatingPlan: patched.value,
            sectionId,
            soldSeats: props.soldSeats[sectionId] ?? [],
            saveHandler: (patch: AutoEncoderPatchType<SeatingPlan>) => {
                // On the screen, because the whole plan can be scaled
                const getArea = () => {
                    const zone = masterplan.value.zones.find(z => z.sectionId === sectionId)!;
                    return zone.width * zone.height * camera.scale ** 2;
                };
                const before = getArea();
                commit(patch);
                keepVisible();
                if (getArea() > before * 1.25) {
                    // Not for long, because it covers the buttons of the next popup
                    Toast.info($t('De zone is groter geworden, zodat alle zetels erin passen.')).setHide(4000).show();
                }
            },
        })],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

// -- Adding

const fileInput = useTemplateRef<HTMLInputElement>('fileInput');
/** Large enough to read the numbers on a floor plan while zoomed in */
const imageResolutions = () => [ResolutionRequest.create({ width: 2000 })];
const { upload, uploading } = useImageUpload({ resolutions: imageResolutions });

/** Which part of a file an image shows, by the id of the image. Without one it shows the whole file. */
const imageParts = new Map<string, { file: File; part: ImageCrop }>();
const { editImage } = useImageEditor({
    resolutions: imageResolutions,
    upload: async (file, crop) => {
        const { width, height } = await readImage(file);
        const image = await upload(file, crop);
        imageParts.set(image.id, { file, part: crop ?? { x: 0, y: 0, width, height } });
        return image;
    },
});

async function cropImage() {
    const { id, image: before } = selectedElement.value!;
    if (!before) {
        return;
    }
    try {
        const image = await editImage(before);
        if (!image) {
            return;
        }
        const { file, part } = imageParts.get(image.id)!;
        const known = imageParts.get(before.id);
        const { width, height } = await readImage(file);
        await untilFocused();
        commitMasterplan(withItem('element', id, ({ element }) => {
            cropElement(element!, known?.file === file ? known.part : { x: 0, y: 0, width, height }, part);
            element!.image = image;
        }));
    } catch (e) {
        reportCaughtException('browser.dashboard.seating_masterplan_editor')(e);
        Toast.fromError(e).show();
    }
}

/** What is drawn on the plan with the next drag. A click gives it its usual size. */
type Drawing = {
    id: string;
    type: SeatingMasterplanElementType;
    hint: string;
    size: { width: number; height: number };
    create: (box: Box) => void;
    /** The corners of a line that are placed so far */
    points?: Point[];
    /** A closed shape instead of a line */
    filled?: boolean;
};
const drawing = shallowRef<Drawing | null>(null);
const drawnBox = shallowRef<Box | null>(null);

const tools = computed(() => [
    { id: 'zone', name: $t('Zone'), icon: 'seat', action: chooseZone },
    { id: 'stage', name: $t('Podium'), icon: 'flag', action: () => drawElement('stage', $t('Sleep op het plan om het podium te tekenen'), { width: 8 * seatingGridSize, height: 4 * seatingGridSize, label: $t('Podium'), landmark: true }) },
    { id: 'figure', name: $t('Figuur'), icon: 'square', action: chooseFigure },
    { id: 'line', name: $t('Lijn'), icon: 'pencil', action: drawLine },
    { id: 'stairs', name: $t('Trap'), icon: 'stairs', action: () => drawElement('stairs', $t('Sleep op het plan om de trap te tekenen'), { type: SeatingMasterplanElementType.Stairs, width: 1.2 * seatingGridSize, height: 3 * seatingGridSize, color: lineColor, lineWidth: 0.03 * seatingGridSize }) },
    { id: 'label', name: $t('Label'), icon: 'label', action: drawLabel },
    { id: 'icon', name: $t('Icoon'), icon: 'emergency-exit', action: chooseIcon },
    { id: 'image', name: $t('Afbeelding'), icon: 'image', action: () => fileInput.value!.click() },
]);

function drawElement(id: string, hint: string, properties: Partial<SeatingMasterplanElement>) {
    const { width, height, type } = Object.assign(SeatingMasterplanElement.create({}), properties);
    selection.value = null;
    drawing.value = { id, type, hint, size: { width, height }, create: box => addElement({ ...properties, ...box }) };
}

function drawEllipse() {
    drawElement('figure', $t('Sleep op het plan om de cirkel te tekenen'), { type: SeatingMasterplanElementType.Ellipse, width: 124, height: 124 });
}

/** Texts and icons start with a readable size, how far you are zoomed in */
function drawLabel() {
    drawElement('label', $t('Klik op het plan om het label te plaatsen'), { type: SeatingMasterplanElementType.Text, label: $t('Nieuw label'), fixed: true, filled: false, color: signColor, roundness: 40, height: 22 / camera.scale });
}

async function drawIcon(picked: PickedIcon, color: string | null) {
    const { icon, svg } = await readPickedIcon(picked);
    const { sign, showDirection = false, label } = iconSuggestions.find(o => o.name === icon) ?? {};
    const size = 20 / camera.scale;
    drawElement('icon', label ? $t('Klik op het plan om het icoon te plaatsen: {name}', { name: label }) : $t('Klik op het plan om het icoon te plaatsen'), { type: SeatingMasterplanElementType.Icon, icon, svg, showDirection, filled: !!sign, color: color ?? sign ?? signColor, roundness: 30, width: size, height: size });
}

const { show: showIconPicker } = useIconPickerMenu();

async function chooseIcon(event: MouseEvent) {
    const color = ref<string | null>(null);
    await showIconPicker(event, {
        label: $t('Icoon'),
        getIcon: () => null,
        getColor: () => color.value,
        placeholderColor: signColor,
        suggestions: iconSuggestions,
        loadMoreIcons: loadMaterialIcons,
        chooseHandler: (picked) => {
            if (picked) {
                drawIcon(picked, color.value).catch(e => Toast.fromError(e).show());
            }
        },
        colorHandler: (value) => {
            color.value = value;
        },
        uploadHandler: (file) => {
            addSmallImage(file).catch(e => Toast.fromError(e).show());
        },
    });
}

/** A logo or photo with its own colors, instead of an icon */
async function addSmallImage(file: File) {
    const { width, height } = await readImage(file);
    const image = await upload(file);
    await untilFocused();
    const imageHeight = 40 / camera.scale;
    addElement({ type: SeatingMasterplanElementType.Image, image, width: imageHeight * width / height, height: imageHeight, x: camera.x, y: camera.y });
}

async function replaceIconByImage(file: File) {
    const id = selectedElement.value?.id;
    try {
        const { width, height } = await readImage(file);
        const image = await upload(file);
        await untilFocused();
        if (selectedElement.value?.id === id) {
            updateElement(e => Object.assign(e, { type: SeatingMasterplanElementType.Image, image, width: e.height * width / height }));
        }
    } catch (e) {
        reportCaughtException('browser.dashboard.seating_masterplan_editor')(e);
        Toast.fromError(e).show();
    }
}

/** Walls and other outlines: a click for every corner, or one drag for a straight line */
function drawLine() {
    selection.value = null;
    drawing.value = {
        id: 'line',
        type: SeatingMasterplanElementType.Line,
        hint: $t('Klik op elke hoek. Dubbelklik om te stoppen, of klik op het eerste punt om de vorm te sluiten.'),
        size: { width: 0, height: 0 },
        create: () => {},
        points: [],
    };
}

/** Such as a stage with slanted corners */
function drawShape() {
    drawLine();
    drawing.value = { ...drawing.value!, id: 'figure', filled: true, hint: $t('Klik op elke hoek en daarna opnieuw op het eerste punt') };
}

function stopDrawing() {
    drawing.value = null;
    drawStart = null;
    draggedLine = false;
    drawnBox.value = null;
    nextPoint.value = null;
}

let lineFinishedAt = 0;
/** The first two corners of a line are one drag */
let draggedLine = false;

function finishLine(closed: boolean) {
    lineFinishedAt = Date.now();
    const { points = [], filled = false } = drawing.value ?? {};
    stopDrawing();
    if (points.length < (filled ? 3 : 2)) {
        return;
    }
    const line = SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Line, closed: closed || filled, filled, ...(filled ? {} : { color: lineColor }) });
    setLinePoints(line, points);
    addElement(line);
    // The corners can still move, and the parts between them can be bent
    nextTick(() => editingPoints.value = true).catch(console.error);
}

/** Where the next corner of the line comes, on the plan */
const nextPoint = shallowRef<(Point & { closes: boolean }) | null>(null);
const drawnLine = computed(() => [...drawing.value?.points ?? [], ...nextPoint.value ? [nextPoint.value] : []].map(toScreen));

function updateNextPoint(point: Point, free: boolean) {
    const { points } = drawing.value!;
    if (points!.length > 2 && Math.hypot(toScreen(points![0]).x - point.x, toScreen(points![0]).y - point.y) < 12) {
        nextPoint.value = { ...points![0], closes: true };
        return;
    }
    nextPoint.value = { ...snapPoint(toWorld(point), points!, points!.slice(-1), free), closes: false };
}

function placePoint(point: Point, free: boolean) {
    const { points } = drawing.value!;
    updateNextPoint(point, free);
    const { x, y, closes } = nextPoint.value!;
    const last = points!.at(-1);
    if (closes || (last && Math.hypot(last.x - x, last.y - y) * camera.scale < 6)) {
        finishLine(closes);
        return;
    }
    drawing.value = { ...drawing.value!, points: [...points!, { x, y }] };
}

/** On a corner of another line, or straight above or next to a corner of this line */
function snapPoint(p: Point, corners: Point[], neighbours: Point[], free: boolean, id?: string): Point {
    if (free) {
        return p;
    }
    const others = masterplan.value.elements.filter(e => e.type === SeatingMasterplanElementType.Line && e.id !== id).flatMap(getLinePoints);
    const near = others.find(o => Math.hypot(o.x - p.x, o.y - p.y) * camera.scale < 10);
    if (near) {
        return { x: near.x, y: near.y };
    }
    const line = (axis: 'x' | 'y') => [...neighbours, ...corners].find(o => Math.abs(o[axis] - p[axis]) * camera.scale < 6)?.[axis] ?? p[axis];
    return { x: line('x'), y: line('y') };
}

function drawZone(section?: SeatingPlanSection) {
    const { width, height } = SeatingMasterplanZone.create({ sectionId: '' });
    selection.value = null;
    drawing.value = {
        id: 'zone',
        type: SeatingMasterplanElementType.Rectangle,
        hint: section ? $t('Sleep op het plan om {name} te tekenen', { name: section.name }) : $t('Sleep op het plan om de zone te tekenen'),
        size: section?.rows.length ? getUsualZoneSize(section) : { width, height },
        create: box => addZone(box, section),
    };
}

async function chooseZone(event: MouseEvent) {
    if (!unplaced.value.length) {
        drawZone();
        return;
    }
    await new ContextMenu([
        [new ContextMenuItem({ name: $t('Nieuwe zone'), icon: 'add', action: () => drawZone() })],
        unplaced.value.map(section => new ContextMenuItem({
            name: section.name || $t('Zone zonder naam'),
            description: formatSeatCount(section.seatCount),
            action: () => drawZone(section),
        })),
    ]).show({ button: event.currentTarget as HTMLElement, xPlacement: 'right', yPlacement: 'bottom' });
}

async function chooseFigure(event: MouseEvent) {
    await new ContextMenu([[
        new ContextMenuItem({ name: $t('Rechthoek'), icon: 'square', action: () => drawElement('figure', $t('Sleep op het plan om de rechthoek te tekenen'), {}) }),
        new ContextMenuItem({ name: $t('Cirkel'), icon: 'circle', action: drawEllipse }),
        new ContextMenuItem({ name: $t('Vrije vorm'), icon: 'edit', action: drawShape }),
    ]]).show({ button: event.currentTarget as HTMLElement, xPlacement: 'right', yPlacement: 'bottom' });
}

function addZone(box: Box, existing?: SeatingPlanSection) {
    const p = SeatingPlan.patch({});
    const section = existing?.clone() ?? SeatingPlanSection.create({ name: getNewZoneName(), rows: [] });
    if (!existing) {
        p.sections.addPut(section);
    }
    const zone = SeatingMasterplanZone.create({ sectionId: section.id });
    // Most likely the same in the whole hall
    zone.seatGap = masterplan.value.zones.at(-1)?.seatGap ?? zone.seatGap;
    const rotation = firstLandmark.value ? getRotationToward(box, getElementBox(firstLandmark.value)) : 0;
    // A zone beside the stage is turned, so its rows are as long as the box is high
    const turned = Math.abs(rotation) === 90 ? { ...box, width: box.height, height: box.width, rotation } : { ...box, rotation };
    if (existing) {
        const rows = getRowsFromStage(existing);
        p.sections.addPatch(SeatingPlanSection.patch({ id: section.id, rows: rows as any }));
        section.rows = rows;
    }
    zone.width = turned.width;
    zone.height = turned.height;
    placeZone(zone, turned);
    const { zones, elements } = masterplan.value;
    p.masterplan = SeatingMasterplan.create({ zones: [...zones, zone], elements });
    if (section.seatCount) {
        p.masterplan = fitZone(patched.value.patch(p), section, zone).masterplan;
    }
    commit(p);
    select('zone', section.id);
    focusText();
}

function getNewZoneName(original?: string) {
    const isTaken = (name: string) => patched.value.sections.some(s => s.name === name);
    const getName = (number: number) => original ? `${original.replace(/ \d+$/, '')} ${number}` : $t('Zone {number}', { number: number.toString() });
    let number = original ? 2 : 1;
    while (isTaken(getName(number))) {
        number++;
    }
    return getName(number);
}

function addElement(properties: Partial<SeatingMasterplanElement>, options: { back?: boolean } = {}) {
    const element = SeatingMasterplanElement.create({});
    Object.assign(element, properties);
    if (element.type === SeatingMasterplanElementType.Icon) {
        element.width = element.height = Math.max(element.width, element.height);
    }
    if (element.fixed) {
        fitText(element);
    }
    const { zones, elements } = masterplan.value;
    commitMasterplan(SeatingMasterplan.create({ zones, elements: options.back ? [element, ...elements] : [...elements, element] }));
    select('element', element.id);
    if (element.type === SeatingMasterplanElementType.Text) {
        focusText();
    }
}

/** A popup such as the one with the seats has its own copy of the plan, so a picture is only added after closing it */
async function untilFocused() {
    if (!isFocused.value) {
        await new Promise<void>(resolve => watch(isFocused, () => resolve(), { once: true }));
    }
}

async function addImage() {
    const file = fileInput.value!.files?.[0];
    fileInput.value!.value = '';
    if (!file) {
        return;
    }
    try {
        const { width, height } = await readImage(file);
        const image = await upload(file);
        await untilFocused();
        const factor = Math.min(size.width / width, size.height / height) * 0.85 / camera.scale;
        // A floor plan goes behind everything else
        addElement({ type: SeatingMasterplanElementType.Image, image, onlyInEditor: true, invertInDarkMode: true, width: width * factor, height: height * factor, x: camera.x, y: camera.y }, { back: true });
    } catch (e) {
        reportCaughtException('browser.dashboard.seating_masterplan_editor')(e);
        Toast.fromError(e).show();
    }
}

/** An SVG without a size gets the one browsers use for it */
async function readImage(file: File) {
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return { width: image.naturalWidth || 300, height: image.naturalHeight || 150 };
    } catch (e) {
        console.error(e);
        throw new SimpleError({ code: 'invalid_image', message: 'Failed to read the image', human: $t('Deze afbeelding kan niet gelezen worden. Gebruik een PNG, JPG of SVG.') });
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** A copy next to it, or on the other side of the stage */
function duplicate(mirrored: boolean) {
    const box = selectedBox.value!;
    const original: Clipping = { box, element: selectedElement.value ?? undefined, zone: selectedZone.value ?? undefined, section: selectedSection.value ?? undefined };
    if (!mirrored) {
        insertCopy(original, { ...box, x: box.x + 40, y: box.y + 40 });
        return;
    }
    const axis = firstLandmark.value?.x ?? 0;
    insertCopy(original, { ...box, x: 2 * axis - box.x }, true);
}

function insertCopy(original: Clipping, box: Box, mirrored = false) {
    const { zones, elements } = masterplan.value;
    if (original.element) {
        const element = original.element.clone();
        Object.assign(element, { id: SeatingMasterplanElement.create({}).id, x: box.x, y: box.y, locked: false });
        if (mirrored) {
            mirrorElement(element, 'horizontal');
        }
        commitMasterplan(SeatingMasterplan.create({ zones, elements: [...elements, element] }));
        select('element', element.id);
        return;
    }
    const section = SeatingPlanSection.create({ name: getNewZoneName(original.section!.name), rows: original.section!.rows.map(r => r.clone()) });
    const zone = original.zone!.clone();
    zone.sectionId = section.id;
    placeZone(zone, box);
    if (mirrored) {
        mirrorZone(zone, section, 'horizontal');
    }
    const p = SeatingPlan.patch({ masterplan: SeatingMasterplan.create({ zones: [...zones, zone], elements }) });
    p.sections.addPut(section);
    commit(p);
    select('zone', section.id);
    keepVisible();
}

async function remove() {
    const { kind, id } = selection.value!;
    if (getSoldDescription(id) && !await confirmDeleteZone(id)) {
        return;
    }
    const { zones, elements } = masterplan.value;
    const p = SeatingPlan.patch({ masterplan: SeatingMasterplan.create({ zones: zones.filter(z => z.sectionId !== id), elements: elements.filter(e => e.id !== id) }) });
    if (kind === 'zone') {
        p.sections.addDelete(id);
    }
    selection.value = null;
    commit(p);
}

async function confirmDeleteZone(id: string) {
    return await CenteredMessage.confirm({
        title: $t('Deze zone verwijderen?'),
        confirmText: $t('%CJ'),
        description: [getSoldDescription(id), $t('Je verwijdert ook de zetels in deze zone.')].filter(Boolean).join(' '),
    });
}

async function deleteSection(section: SeatingPlanSection) {
    if (!await confirmDeleteZone(section.id)) {
        return;
    }
    const p = SeatingPlan.patch({});
    p.sections.addDelete(section.id);
    commit(p);
}

/** Every zone on the plan has seats */
const isReady = computed(() => zones.value.length > 0 && zones.value.every(z => z.seatCount));

function openPreview() {
    present({
        components: [AsyncComponent(() => import('./SeatingMasterplanPreviewView.vue'), { seatingPlan: patched.value })],
        modalDisplayStyle: 'popup',
        modalCssStyle: '--popup-padding-top-outside: 0px; --popup-padding-bottom-outside: 0px;',
    }).catch(reportCaughtException('browser.navigation.present'));
}

// -- Camera

const stage = useTemplateRef<HTMLDivElement>('stage');
const size = reactive({ width: 0, height: 0 });
const camera = reactive({ x: 0, y: 0, scale: 0.6 });

/** The numbers in the panel. During a drag they follow a bit slower: the browser calculates the style of the whole page again when one of them changes. */
const shownValues = shallowRef(fieldValues.value);
let shownAt = 0;
let shownTimeout: ReturnType<typeof setTimeout> | undefined;
function showValues() {
    shownValues.value = fieldValues.value;
    shownAt = performance.now();
}
watch(fieldValues, () => {
    clearTimeout(shownTimeout);
    if (!draft.value || performance.now() - shownAt > 100) {
        showValues();
    } else {
        shownTimeout = setTimeout(showValues, 100);
    }
});

/** Close enough to read the numbers of the seats, like for customers */
const isZoomedIn = computed(() => seatSize * camera.scale >= 15);

const gridStyle = computed(() => {
    const { x, y } = toScreen({ x: 0, y: 0 });
    const step = gridSize * camera.scale;
    return `background-size: ${step}px ${step}px; background-position: ${x}px ${y}px`;
});

function toScreen(p: Point): Point {
    return { x: size.width / 2 + (p.x - camera.x) * camera.scale, y: size.height / 2 + (p.y - camera.y) * camera.scale };
}

function toWorld(p: Point): Point {
    return { x: camera.x + (p.x - size.width / 2) / camera.scale, y: camera.y + (p.y - size.height / 2) / camera.scale };
}

function zoomAt(factor: number, origin: Point) {
    const before = toWorld(origin);
    camera.scale = clamp(camera.scale * factor, 0.05, 3);
    const after = toWorld(origin);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
}

function zoomBy(factor: number) {
    const middle = { x: size.width / 2, y: size.height / 2 };
    const selected = selectedBox.value ? toScreen(selectedBox.value) : middle;
    const isVisible = selected.x > 0 && selected.y > 0 && selected.x < size.width && selected.y < size.height;
    zoomAt(factor, isVisible ? selected : middle);
}

/** The whole plan can not leave the view, otherwise you can not find it anymore */
function keepPlanInView() {
    const bounds = getBounds();
    if (bounds) {
        const margin = 60 / camera.scale;
        const halfWidth = size.width / 2 / camera.scale;
        const halfHeight = size.height / 2 / camera.scale;
        camera.x = clamp(camera.x, bounds.left - halfWidth + margin, bounds.right + halfWidth - margin);
        camera.y = clamp(camera.y, bounds.top - halfHeight + margin, bounds.bottom + halfHeight - margin);
    }
}

/** From the list you can select something that is outside of the view */
function selectLayer(kind: Kind, id: string) {
    select(kind, id);
    const box = selectedBox.value!;
    const center = toScreen(box);
    if (center.x < 0 || center.y < 0 || center.x > size.width || center.y > size.height) {
        camera.x = box.x;
        camera.y = box.y;
    }
}

function getBounds() {
    const points = [...zones.value.map(z => z.box), ...masterplan.value.elements.map(getElementBox)].flatMap(box => getCorners(box).map(c => c.world));
    if (!points.length) {
        return null;
    }
    return { left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)), top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)) };
}

function showAll() {
    const bounds = getBounds();
    if (!bounds || !size.width) {
        return;
    }
    const { left, right, top, bottom } = bounds;
    camera.x = (left + right) / 2;
    camera.y = (top + bottom) / 2;
    // Also with only a stage there should be room to add zones around it
    const width = Math.max(right - left, 26 * seatingGridSize);
    const height = Math.max(bottom - top, 18 * seatingGridSize);
    camera.scale = clamp(Math.min((size.width - 80) / width, (size.height - 120) / height), 0.05, 1);
}

function onWheel(event: WheelEvent) {
    event.preventDefault();
    const factor = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 30;
    if (event.ctrlKey || event.metaKey) {
        zoomAt(Math.exp(-clamp(event.deltaY * factor, -60, 60) / 150), getPoint(event));
        return;
    }
    // Scrolls in both directions, like any other page
    camera.x += event.deltaX * factor / camera.scale;
    camera.y += event.deltaY * factor / camera.scale;
    keepPlanInView();
}

/** After adding something: show everything when it is outside of the view */
function keepVisible() {
    setTimeout(() => {
        const box = selectedBox.value;
        if (box && getCorners(box).some(({ screen }) => screen.x < 0 || screen.y < 40 || screen.x > size.width || screen.y > size.height)) {
            showAll();
        }
    }, 60);
}

// -- Handles

function getCorners(box: Box) {
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
        const p = rotate({ x: x * box.width / 2, y: y * box.height / 2 }, toRadians(box.rotation));
        const world = { x: box.x + p.x, y: box.y + p.y };
        return { x, y, world, screen: toScreen(world) };
    });
}

const corners = computed(() => getCorners(selectedBox.value!));

const rotateHandle = computed(() => {
    if (!canResize.value || showPoints.value) {
        return null;
    }
    const box = selectedBox.value!;
    const at = (distance: number) => {
        const p = rotate({ x: 0, y: -box.height / 2 - distance / camera.scale }, toRadians(box.rotation));
        return toScreen({ x: box.x + p.x, y: box.y + p.y });
    };
    return { from: at(0), to: at(28) };
});

const linePoints = computed(() => showPoints.value ? getLinePoints(selectedElement.value!).map(toScreen) : []);

/** Halfway every part of the line, unless it is too short for a handle */
const lineMiddles = computed(() => showPoints.value
    ? getLineMiddles(selectedElement.value!).map((p, index) => ({ ...toScreen(p), index })).filter(({ x, y, index }) => Math.hypot(x - linePoints.value[index].x, y - linePoints.value[index].y) > 18)
    : []);

/** Between two corners, without covering them */
function hasRoomForHandle(length: number) {
    return length * camera.scale > 64;
}

/** In the middle of the right side */
const skewHandle = computed(() => selectedZone.value && selectedZone.value.radius === null && hasRoomForHandle(selectedBox.value!.height) ? toScreen(getSideMiddle(selectedZone.value)) : null);
/** In the middle of the back edge, below the handle to rotate at the front */
const curveHandle = computed(() => {
    if (!selectedZone.value || selectedZone.value.skew || !hasRoomForHandle(selectedBox.value!.width)) {
        return null;
    }
    const box = selectedBox.value!;
    const p = rotate({ x: 0, y: box.height / 2 }, toRadians(box.rotation));
    return toScreen({ x: box.x + p.x, y: box.y + p.y });
});

const curving = ref<{ snapped: boolean } | null>(null);

/** While bending: the middle of the circle, with lines along both sides of the zone */
const circle = computed(() => {
    const zone = selectedZone.value;
    const center = zone && curving.value ? getCircleCenter(zone) : null;
    if (!zone || !center) {
        return null;
    }
    const middle = toScreen(center);
    const sides = [-1, 1].map((side) => {
        const p = rotate({ x: 0, y: zone.radius! }, toRadians(zone.rotation - side * getCurve(zone) / 2));
        return toScreen({ x: center.x + p.x, y: center.y + p.y });
    });
    return { ...middle, snapped: curving.value!.snapped, path: `M${sides[0].x} ${sides[0].y}L${middle.x} ${middle.y}L${sides[1].x} ${sides[1].y}` };
});

const drawnShape = computed(() => {
    const box = drawnBox.value;
    if (!box) {
        return {};
    }
    const { x, y } = toScreen(box);
    const width = box.width * camera.scale;
    const height = box.height * camera.scale;
    return drawing.value?.type === SeatingMasterplanElementType.Ellipse
        ? { cx: x, cy: y, rx: width / 2, ry: height / 2 }
        : { x: x - width / 2, y: y - height / 2, width, height, rx: 12 * camera.scale };
});

/** The zone would become smaller than its seats */
const isSmallest = ref(false);
const isTurning = ref(false);

/** Only while changing something. There are no sizes in it, because the plan has no real scale. */
const sizeLabel = computed(() => {
    if (!draft.value) {
        return null;
    }
    const box = drawing.value || !canResize.value ? null : selectedBox.value;
    const text = isTurning.value ? `${Math.round(box?.rotation ?? 0)}°` : (isSmallest.value ? $t('Kleiner kan niet, de rijen raken elkaar') : null);
    if (!box || text === null) {
        return null;
    }
    const screen = getCorners(box).map(c => c.screen);
    return {
        text,
        width: measureText(text, 13) + 16,
        x: screen.reduce((sum, c) => sum + c.x, 0) / 4,
        y: Math.max(...screen.map(c => c.y)) + 22,
    };
});

// -- Names on the plan

const textContext = document.createElement('canvas').getContext('2d')!;
function measureText(text: string, fontSize: number) {
    textContext.font = `600 ${fontSize}px Metropolis, sans-serif`;
    return textContext.measureText(text).width;
}

/** While the plan or a part of it moves, the names keep their place next to their zone: finding the best place takes too long for every frame */
const isMoving = ref(false);
let lastMovement = 0;
let movementTimeout: ReturnType<typeof setTimeout> | undefined;
watch([() => camera.x, () => camera.y, () => camera.scale, draft], () => {
    const now = performance.now();
    isMoving.value = now - lastMovement < 150;
    lastMovement = now;
    clearTimeout(movementTimeout);
    movementTimeout = setTimeout(() => isMoving.value = false, 150);
});
/** From the middle of the zone, in the size of the plan */
const tagOffsets = new Map<string, Point & { covered: number }>();

const zoneTags = computed(() => {
    // The name of the selected zone is in the panel, and its handles need the room
    const all = zones.value.filter(({ zone, seatCount }) => !seatCount || !isSelected('zone', zone.sectionId)).map(({ zone, section, seatCount }) => {
        const detail = seatCount ? null : $t('Nog geen zetels');
        const name = section.name || $t('Zone');
        const width = Math.max(measureText(name, 13), detail ? measureText(detail, 12) : 0) + 20;
        return { id: section.id, zone, section, name, detail, width, height: detail ? 40 : 26, ...toScreen(getZoneMiddle(zone)) };
        // Without the ones outside of the view, which would otherwise stick to its edge
    }).filter(t => t.x > 0 && t.y > 0 && t.x < size.width && t.y < size.height);

    const empty = all.filter(t => t.detail);
    separateBoxes(empty, size);
    const filled = all.filter(t => !t.detail);
    // Close by there is not always room, and then you see which zone it is without its name
    if (isMoving.value && filled.every(t => tagOffsets.has(t.id))) {
        return [...empty, ...filled.map((t) => {
            const { x, y, covered } = tagOffsets.get(t.id)!;
            return { ...t, x: t.x + x * camera.scale, y: t.y + y * camera.scale, covered };
        }).filter(t => !t.covered || !isZoomedIn.value)];
    }
    const taken = [
        ...empty.map(t => ({ left: t.x - t.width / 2, right: t.x + t.width / 2, top: t.y - t.height / 2, bottom: t.y + t.height / 2 })),
        ...masterplan.value.elements.filter(e => isSign(e) || (e.landmark && e.type !== SeatingMasterplanElementType.Image)).map(e => getBoundingRect(getCorners(getElementBox(e)).map(c => c.screen))),
    ];
    const places = placeZoneNames(filled.map(t => ({ width: t.width, height: t.height, seats: getZoneShapes(t.zone, t.section).seats.map(toScreen) })), seatSize * camera.scale / 2, taken, [], { left: 6, top: 6, right: size.width - 6, bottom: size.height - 6 });
    for (const [index, { id, x, y }] of filled.entries()) {
        const place = places[index];
        tagOffsets.set(id, { x: (place.x - x) / camera.scale, y: (place.y - y) / camera.scale, covered: place.covered });
    }
    return [...empty, ...filled.map((t, index) => ({ ...t, ...places[index] })).filter(t => !t.covered || !isZoomedIn.value)];
});

/** The labels that have room, like customers see them. The selected one is always visible. */
const visibleLabels = computed(() => {
    const taken: Rect[] = zoneTags.value.map(t => ({ left: t.x - t.width / 2, right: t.x + t.width / 2, top: t.y - t.height / 2, bottom: t.y + t.height / 2 }));
    return masterplan.value.elements
        .filter(e => e.label && !e.fixed)
        // Below an icon, on other elements
        .map(element => ({ element, screen: toScreen({ x: element.x, y: element.y + (element.type === SeatingMasterplanElementType.Icon ? element.height / 2 + 13 / camera.scale : 0) }), selected: isSelected('element', element.id) }))
        .sort((a, b) => Number(b.selected) - Number(a.selected) || Number(b.element.landmark) - Number(a.element.landmark))
        .filter(({ element, screen, selected }) => {
            const width = measureText(element.label, 15) / 2 + 3;
            const rect = { left: screen.x - width, right: screen.x + width, top: screen.y - 11, bottom: screen.y + 11 };
            const visible = selected || ((isZoomedIn.value || element.labelVisibility === SeatingMasterplanLabelVisibility.Always) && !taken.some(t => overlaps(t, rect)));
            if (visible) {
                taken.push(rect);
            }
            return visible;
        });
});

// -- Dragging

type Drag = { kind: Kind; id: string; box: Box; start: Point; moved: boolean; handle: string | null };
const pointers = new Map<number, Point>();
let drag: Drag | null = null;
const panning = ref(false);
const guides = ref<{ x1: number; y1: number; x2: number; y2: number }[]>([]);

function getPoint(event: { clientX: number; clientY: number }): Point {
    const bounds = stage.value!.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) {
        return;
    }
    // A text field in the panel saves its value when it loses the focus
    (document.activeElement as HTMLElement | null)?.blur?.();
    const point = getPoint(event);
    pointers.set(event.pointerId, point);
    stage.value!.setPointerCapture(event.pointerId);

    if (pointers.size > 1) {
        // Two fingers zoom and move the plan instead of an item
        if (pan) {
            pan.moved = true;
        }
        drag = null;
        curving.value = null;
        draft.value = null;
        drawStart = null;
        draggedLine = false;
        drawnBox.value = null;
        return;
    }

    if (drawing.value) {
        drawStart = point;
        if (drawing.value.points) {
            updateNextPoint(point, event.shiftKey);
        }
        return;
    }

    const target = event.target as Element;
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle') ?? null;
    if (handle && selection.value && selectedBox.value) {
        drag = { ...selection.value, box: { ...selectedBox.value }, start: point, moved: false, handle };
        return;
    }

    const item = target.closest('[data-item]');
    const kind = item?.getAttribute('data-item') as Kind | undefined;
    const id = item?.getAttribute('data-id');
    const element = kind === 'element' ? masterplan.value.elements.find(e => e.id === id) : null;
    if (!kind || !id || (element?.locked && !isSelected(kind, id))) {
        startPan(point);
        return;
    }

    pendingSelection = { kind, id };
    if (!isSelected(kind, id) && selectedBox.value && !selectedLocked.value && getLayersAt(event).some(l => isSelected(l.kind, l.id))) {
        // Something is above the selection. Dragging moves the selection, only a click selects what is above it.
        drag = { ...selection.value!, box: { ...selectedBox.value }, start: point, moved: false, handle: null };
        return;
    }

    // Dragging a large image moves the view, until it is selected
    const canDrag = !element?.locked && (element?.type !== SeatingMasterplanElementType.Image || isSelected(kind, id));
    if (canDrag) {
        selection.value = { kind, id };
        drag = { kind, id, box: { ...selectedBox.value! }, start: point, moved: false, handle: null };
    } else {
        startPan(point);
    }
}

let pendingSelection: { kind: Kind; id: string } | null = null;
let pan: { start: Point; moved: boolean } | null = null;
let drawStart: Point | null = null;

function startPan(point: Point) {
    pan = { start: point, moved: false };
}

function onPointerMove(event: PointerEvent) {
    if (drawing.value?.points && !pointers.size) {
        updateNextPoint(getPoint(event), event.shiftKey);
    }
    const previous = pointers.get(event.pointerId);
    if (!previous) {
        return;
    }
    const point = getPoint(event);
    pointers.set(event.pointerId, point);

    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
        const from = Math.hypot(previous.x - other.x, previous.y - other.y);
        if (from > 0) {
            zoomAt(Math.hypot(point.x - other.x, point.y - other.y) / from, { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 });
        }
        camera.x -= (point.x - previous.x) / 2 / camera.scale;
        camera.y -= (point.y - previous.y) / 2 / camera.scale;
        return;
    }

    if (drawStart && drawing.value?.points) {
        if (!drawing.value.points.length && Math.hypot(point.x - drawStart.x, point.y - drawStart.y) > 8) {
            // One drag draws a straight line
            draggedLine = true;
            placePoint(drawStart, event.shiftKey);
        }
        updateNextPoint(point, event.shiftKey);
        return;
    }

    if (drawStart && drawing.value) {
        updateDrawing(drawing.value, drawStart, point, event.shiftKey);
        return;
    }

    if (drag) {
        if (!drag.moved && Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < 4) {
            return;
        }
        drag.moved = true;
        moveDrag(drag, point, event.shiftKey);
        return;
    }

    if (pan) {
        if (!pan.moved && Math.hypot(point.x - pan.start.x, point.y - pan.start.y) < 4) {
            return;
        }
        pan.moved = true;
        panning.value = true;
        camera.x -= (point.x - previous.x) / camera.scale;
        camera.y -= (point.y - previous.y) / camera.scale;
        keepPlanInView();
    }
}

function updateDrawing({ type }: Drawing, start: Point, point: Point, square: boolean) {
    if (type === SeatingMasterplanElementType.Text || (!drawnBox.value && Math.hypot(point.x - start.x, point.y - start.y) < 8)) {
        return;
    }
    const from = toWorld(start);
    const to = toWorld(point);
    let width = roundSize(Math.abs(to.x - from.x));
    let height = roundSize(Math.abs(to.y - from.y));
    if (square) {
        width = height = Math.max(width, height);
    }
    drawnBox.value = { x: from.x + Math.sign(to.x - from.x) * width / 2, y: from.y + Math.sign(to.y - from.y) * height / 2, width, height, rotation: 0 };
}

function finishDrawing({ create, size }: Drawing, start: Point) {
    const box = drawnBox.value ?? { ...toWorld(start), ...size, rotation: 0 };
    drawnBox.value = null;
    drawing.value = null;
    create(box);
}

function moveDrag({ kind, id, box, start, handle }: Drag, point: Point, shift: boolean) {
    guides.value = [];
    isTurning.value = handle === 'rotate';
    isSmallest.value = false;
    if (handle === 'rotate') {
        const center = toScreen(box);
        const angle = toDegrees(Math.atan2(point.y - center.y, point.x - center.x)) + 90;
        // Snaps to steps of 15 degrees when it is close, so other angles are possible too
        const step = Math.round(angle / 15) * 15;
        draft.value = setBox(kind, id, { ...box, rotation: normalize(!shift && Math.abs(angle - step) < 4 ? step : Math.round(angle)) });
        return;
    }

    if (handle === 'skew') {
        draft.value = withItem('zone', id, ({ zone }) => pullSkew(zone!, toWorld(point)));
        return;
    }

    if (handle?.startsWith('point-')) {
        const index = Number(handle.slice(6));
        draft.value = withItem('element', id, ({ element }) => {
            const points = getLinePoints(element!);
            const neighbours = [points[index - 1] ?? (element!.closed ? points.at(-1) : undefined), points[index + 1] ?? (element!.closed ? points[0] : undefined)].filter(p => p !== undefined);
            points[index] = { ...points[index], ...snapPoint(toWorld(point), points.filter((_, i) => i !== index), neighbours, shift, id) };
            setLinePoints(element!, points);
        });
        return;
    }

    if (handle?.startsWith('bend-')) {
        draft.value = withItem('element', id, ({ element }) => bendLine(element!, Number(handle.slice(5)), toWorld(point), shift ? 0 : 6 / camera.scale));
        return;
    }

    if (handle === 'curve') {
        bendZone(id, toWorld(point), shift);
        return;
    }

    if (handle) {
        const [x, y] = handle.split(',').map(Number);
        const opposite = rotate({ x: -x * box.width / 2, y: -y * box.height / 2 }, toRadians(box.rotation));
        const world = toWorld(point);
        const local = rotate({ x: world.x - box.x - opposite.x, y: world.y - box.y - opposite.y }, -toRadians(box.rotation));
        let width = Math.max(12, local.x * x);
        let height = Math.max(12, local.y * y);
        const resized = masterplan.value.elements.find(e => e.id === id);
        const keepRatio = !!resized && hasFixedRatio(resized);
        if (shift || keepRatio) {
            const factor = Math.max(width / box.width, height / box.height);
            width = box.width * factor;
            height = box.height * factor;
        }
        const next = shift || keepRatio ? { width, height } : { width: roundSize(width), height: roundSize(height) };
        draft.value = resize(kind, id, next, { x: -x, y: -y });
        // Without a picture the seats get their normal size when they are close to it, like in the other zones
        const scale = selectedZone.value && selectedSection.value && selectedSeatCount.value && !traced.value ? getNormalScale(selectedSection.value, selectedZone.value) : 1;
        if (!shift && scale !== 1 && Math.abs(scale - 1) < 0.06) {
            draft.value = resize(kind, id, { ...next, width: next.width * scale }, { x: -x, y: -y });
        }
        isSmallest.value = isLargerThan({ width: width * 1.07, height });
        return;
    }

    const next = { ...box, x: box.x + (point.x - start.x) / camera.scale, y: box.y + (point.y - start.y) / camera.scale };
    if (!shift) {
        snap(next, id);
    }
    draft.value = setBox(kind, id, next);
}

/** The circle snaps to the stage or to the circle of another zone, so blocks next to each other look like one */
function bendZone(id: string, pointer: Point, free: boolean) {
    let snapped = false;
    draft.value = withItem('zone', id, ({ zone }) => {
        pullCurve(zone!, rotate({ x: pointer.x - zone!.x, y: pointer.y - zone!.y }, -toRadians(zone!.rotation)).y);
        const center = getCircleCenter(zone!);
        if (!center || free) {
            return;
        }
        const targets = [...masterplan.value.elements.filter(e => e.landmark), ...masterplan.value.zones.filter(z => z.sectionId !== id).flatMap(z => getCircleCenter(z) ?? [])];
        const near = targets.find((t) => {
            const p = rotate({ x: t.x - center.x, y: t.y - center.y }, -toRadians(zone!.rotation));
            return Math.abs(p.x) < 2 && Math.abs(p.y) * camera.scale < 12;
        });
        if (near) {
            snapped = true;
            zone!.radius = Math.hypot(near.x - zone!.x, near.y - zone!.y);
        }
    });
    curving.value = { snapped };
}

/** Lines up the middle with the middle of other things */
function snap(box: Box, id: string) {
    const others = [...zones.value.filter(z => z.zone.sectionId !== id).map(z => z.box), ...masterplan.value.elements.filter(e => e.id !== id).map(getElementBox)];
    for (const axis of ['x', 'y'] as const) {
        const nearest = others.map(o => o[axis]).sort((a, b) => Math.abs(a - box[axis]) - Math.abs(b - box[axis]))[0];
        if (nearest === undefined || Math.abs(nearest - box[axis]) * camera.scale > 6) {
            continue;
        }
        box[axis] = nearest;
        const screen = toScreen(box)[axis];
        guides.value.push(axis === 'x' ? { x1: screen, x2: screen, y1: 0, y2: size.height } : { x1: 0, x2: size.width, y1: screen, y2: screen });
    }
}

function onPointerUp(event: PointerEvent) {
    if (!pointers.delete(event.pointerId) || pointers.size) {
        return;
    }
    if (drawStart) {
        const start = drawStart;
        drawStart = null;
        if (drawing.value?.points) {
            if (event.type === 'pointerup') {
                placePoint(getPoint(event), event.shiftKey);
            }
            if (draggedLine) {
                finishLine(false);
            }
            draggedLine = false;
            return;
        }
        if (drawing.value && event.type === 'pointerup') {
            finishDrawing(drawing.value, start);
        }
        drawnBox.value = null;
        return;
    }
    if (drag?.moved && draft.value && event.type === 'pointerup') {
        const next = draft.value;
        draft.value = null;
        commitMasterplan(next);
    } else if ((pan && !pan.moved) || (drag && !drag.moved && !drag.handle && event.type === 'pointerup')) {
        selection.value = pendingSelection;
    }
    draft.value = null;
    drag = null;
    curving.value = null;
    pan = null;
    pendingSelection = null;
    panning.value = false;
    guides.value = [];
}

/** The name of what was just added is the first thing to change */
function focusText() {
    nextTick(() => document.querySelector<HTMLInputElement>('.seating-masterplan-editor .panel .input.name')?.select()).catch(console.error);
}

function onDoubleClick() {
    // The click that finishes a line can be a double click
    if (!selection.value || Date.now() - lineFinishedAt < 500) {
        return;
    }
    if (selectedZone.value) {
        openSeats();
    } else if (isLine.value) {
        editingPoints.value = !editingPoints.value;
    } else {
        focusText();
    }
}

// Safari sends a pinch on a trackpad as gesture events
let gestureScale = 1;
function onGesture(event: Event) {
    event.preventDefault();
    const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number };
    if (event.type === 'gesturechange' && !pointers.size) {
        zoomAt(scale / gestureScale, getPoint({ clientX, clientY }));
    }
    gestureScale = event.type === 'gesturestart' ? 1 : scale;
}

function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && drawing.value) {
        // Otherwise it also closes the builder
        event.stopImmediatePropagation();
        stopDrawing();
        return;
    }
    if (drawing.value?.points?.length && (event.key === 'Enter' || event.key === 'Backspace')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.key === 'Enter') {
            finishLine(false);
        } else {
            drawing.value = { ...drawing.value, points: drawing.value.points.slice(0, -1) };
        }
        return;
    }
    const target = event.target as HTMLElement;
    if (!isFocused.value || document.querySelector('.centered-message')) {
        // The preview or a question is open
        return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !target.closest('input, textarea, [contenteditable]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.shiftKey) {
            redo();
        } else {
            undo();
        }
        return;
    }
    if (target.closest('input:not([type="checkbox"]), textarea, [contenteditable], [role="listbox"], [role="menu"]')) {
        return;
    }
    if (event.key === 'Enter' && target.closest('button, a, select, input, [role]')) {
        // Presses the button that has the focus
        return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
        // Not the text of the whole page
        event.preventDefault();
        return;
    }
    const shortcut = getShortcut(event);
    if (shortcut) {
        event.preventDefault();
        event.stopImmediatePropagation();
        shortcut();
    }
}

/** The keys that people know from other drawing apps */
function getShortcut(event: KeyboardEvent): (() => void) | null {
    const command = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    // ⌥ changes the character, so this looks at the place of the key
    if (command && event.altKey && selectedElement.value && (event.code === 'BracketRight' || event.code === 'BracketLeft')) {
        return () => moveLayer(event.code === 'BracketRight' ? Infinity : -Infinity);
    }
    const general: Record<string, () => void> = command
        ? { 'v': () => paste(), '=': () => zoomBy(1.4), '+': () => zoomBy(1.4), '-': () => zoomBy(1 / 1.4), '0': showAll }
        : { r: () => drawElement('figure', $t('Sleep op het plan om de rechthoek te tekenen'), {}), o: drawEllipse, l: drawLine, t: drawLabel, z: () => drawZone() };
    if (general[key] && !event.shiftKey && !event.altKey) {
        return general[key];
    }
    if (!selection.value || !selectedBox.value) {
        return null;
    }
    const element = selectedElement.value;
    if (command) {
        if (event.shiftKey && key === 'l' && element) {
            return toggleLock;
        }
        const layers: Record<string, () => void> = element ? { ']': () => moveLayer(1), '[': () => moveLayer(-1) } : {};
        const commands: Record<string, () => void> = { c: copySelection, d: () => duplicate(false), ...layers, ...(selectedLocked.value ? {} : { x: cutSelection }) };
        return commands[key] ?? null;
    }
    if (key === 'escape') {
        return editingPoints.value ? () => editingPoints.value = false : () => selection.value = null;
    }
    if (key === 'enter') {
        return onDoubleClick;
    }
    if (element && (key === ']' || key === '[')) {
        return () => moveLayer(key === ']' ? Infinity : -Infinity);
    }
    if (selectedLocked.value) {
        return null;
    }
    if (key === 'backspace' || key === 'delete') {
        return remove;
    }
    if (event.shiftKey && canMirror.value && (key === 'h' || key === 'v')) {
        return () => mirror(key === 'h' ? 'horizontal' : 'vertical');
    }
    const direction = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (direction) {
        const step = event.shiftKey ? 10 : 1;
        const { kind, id } = selection.value;
        const box = selectedBox.value;
        return () => commitMasterplan(setBox(kind, id, { ...box, x: box.x + direction[0] * step, y: box.y + direction[1] * step }), 'move ' + id);
    }
    return null;
}

let observer: ResizeObserver | null = null;

onMounted(() => {
    let first = true;
    observer = new ResizeObserver(() => {
        const { clientWidth, clientHeight } = stage.value!;
        if (!clientWidth) {
            return;
        }
        size.width = clientWidth;
        size.height = clientHeight;
        if (first) {
            first = false;
            showAll();
        }
    });
    observer.observe(stage.value!);
    // Opened from the list of zones, before this one has a place
    const chosen = unplaced.value.find(s => s.id === props.selectedSectionId);
    if (chosen) {
        drawZone(chosen);
    }
    stage.value!.addEventListener('wheel', onWheel, { passive: false });
    stage.value!.addEventListener('gesturestart', onGesture);
    stage.value!.addEventListener('gesturechange', onGesture);
    window.addEventListener('keydown', onKeyDown, { capture: true });
});

onBeforeUnmount(() => {
    clearTimeout(movementTimeout);
    clearTimeout(shownTimeout);
    observer?.disconnect();
    window.removeEventListener('keydown', onKeyDown, { capture: true });
});

async function save() {
    if (uploading.value) {
        // The picture would be lost
        return;
    }
    const found = findMasterplanProblem(patched.value, masterplan.value.zones.map(z => z.sectionId));
    if (found) {
        select('zone', found.sectionId);
        problem.value = found;
        keepVisible();
        return;
    }
    const empty = zones.value.filter(z => !z.seatCount);
    if ((empty.length || !patched.value.seatCount) && !await CenteredMessage.confirm({
        title: !empty.length ? $t('Er zijn nog geen zetels') : empty.length === 1 ? $t('{name} heeft nog geen zetels', { name: empty[0].section.name }) : $t('{count} zones hebben nog geen zetels', { count: empty.length.toString() }),
        description: $t('Bestellers kunnen er nog geen plaats kiezen. Je kan de zetels later nog plaatsen.'),
        confirmText: $t('Toch stoppen'),
        cancelText: $t('Verder werken'),
        destructive: false,
    })) {
        return;
    }
    // A label without a text is not visible, so nobody would find it again
    const { elements } = masterplan.value;
    const visible = elements.filter(e => e.type !== SeatingMasterplanElementType.Text || e.label.trim());
    if (visible.length !== elements.length) {
        addPatch(SeatingPlan.patch({ masterplan: SeatingMasterplan.create({ zones: masterplan.value.zones, elements: visible }) }));
    }
    props.saveHandler(patch.value);
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}

async function shouldNavigateAway() {
    return !hasChanges.value || await CenteredMessage.confirm({ title: $t('%A0'), confirmText: $t('%4X') });
}

defineExpose({ shouldNavigateAway });
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.seating-masterplan-editor {
    --st-popup-width: 100vw;

    > main > .columns {
        display: flex;
        flex-grow: 1;
        min-height: 0;
        height: calc(100vh - 60px);
        border-top: $border-width-thin solid $color-border;
    }

    .menu, .panel {
        --st-horizontal-padding: 18px;
        flex-shrink: 0;
        box-sizing: border-box;
        overflow-y: auto;
        padding: 16px 18px 40px;
        background: $color-background;

        h2 {
            font-size: 13px;
            font-weight: $font-weight-semibold;
            color: $color-gray-text;
            padding: 0 0 6px;
            margin: 0;
        }
    }

    .menu {
        width: 230px;
        padding: 16px 10px 40px;
        border-right: $border-width-thin solid $color-border;

        .unplaced-hint {
            padding: 0 8px 6px;
        }

        .unplaced-zone {
            display: flex;
            align-items: center;
        }

        > h2 {
            padding: 18px 8px 6px;

            &:first-child {
                padding-top: 0;
            }
        }
    }

    .panel {
        width: 300px;
        border-left: $border-width-thin solid $color-border;

        > section {
            padding: 14px 0;
            border-top: $border-width-thin solid $color-border;

            > h3 {
                margin: 0;
                padding: 0 0 8px;
                font-size: 13px;
                font-weight: $font-weight-semibold;
                color: $color-dark;
            }

            > h3.next {
                padding-top: 14px;
            }

            > .st-button {
                margin-top: 10px;
            }

            > .fields + .st-list, > .max + .fields, > .max + .st-list {
                margin-top: 8px;
            }
        }

        > .name-field + section, > .tools + section {
            border-top: 0;
            padding-top: 4px;
        }

        .name-field {
            margin-bottom: 14px;
        }

        .input.name {
            width: 100%;
            max-width: none;
            box-sizing: border-box;
        }

        .st-input-box, .st-input-box .input {
            max-width: none !important;
            width: 100%;
        }

        .st-input-box {
            padding: 0;
        }

        .panel-actions {
            display: flex;
            align-items: center;
            gap: 14px;
            padding-bottom: 8px;

            > h2 {
                flex-grow: 1;
                padding: 0;
            }
        }

        .fields {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 8px;
        }

        .flips {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;

            > button {
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 100%;
                height: 32px;
                border: $border-width solid $color-border;
                border-radius: 7px;
            }
        }

        .tools {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
            gap: 4px;
            margin: 0 -6px;
            padding-bottom: 12px;

            > .tool {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                min-width: 62px;
                padding: 6px;
                border-radius: 7px;
                font-size: 11px;
                font-weight: $font-weight-medium;
                color: $color-dark;
                cursor: pointer;
                touch-action: manipulation;

                &:hover {
                    background: $color-background-shade;
                }

                &:disabled {
                    opacity: 0.4;
                    pointer-events: none;
                }
            }
        }

        .empty {
            display: flex;
            flex-direction: column;
            gap: 14px;
            padding-bottom: 14px;
        }
    }

    .stage-column {
        position: relative;
        flex-grow: 1;
        min-width: 0;
        display: flex;
        background: $color-background-shade;

    }

    .stage {
        position: relative;
        flex-grow: 1;
        overflow: hidden;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;

        &.panning {
            cursor: grabbing;
        }

        &.drawing, &.drawing [data-item] {
            cursor: crosshair;
        }

        > svg {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            will-change: transform;
        }

        > .grid {
            position: absolute;
            inset: 0;
            pointer-events: none;
            background-image: radial-gradient(circle at 1px 1px, $color-gray-2 0.8px, transparent 1.2px);
        }

        [data-item] {
            cursor: move;
        }

        .zone-seats {
            pointer-events: none;

            // The picture stays visible below the seats, to put them exactly on it
            &.traced {
                opacity: 0.6;
            }
        }

        .zone {
            // A zone with seats only shows its area while the mouse is on it
            > .area {
                fill: $color-gray-text;
                fill-opacity: 0;
                stroke: $color-gray-text;
                stroke-opacity: 0;
                stroke-width: 1.5;
                vector-effect: non-scaling-stroke;
            }

            &.empty > .area {
                fill-opacity: 0.13;
                stroke-opacity: 0.6;
            }

            &:hover > .area {
                fill-opacity: 0.13;
            }
        }

        .zone-name {
            > rect {
                fill: $color-background;
            }

            // Browsers calculate a real shadow again for every movement
            > .shadow {
                fill: #000000;
                fill-opacity: 0.14;
            }

            > text {
                stroke: none;
            }
        }

        .drawn > * {
            fill: $color-primary;
            fill-opacity: 0.12;
            stroke: $color-primary;
            stroke-width: 1.5;
        }

        .drawn.line > * {
            fill: none;
            stroke-width: 2;
            pointer-events: none;
        }

        .drawn.line > circle {
            fill: $color-background;
            fill-opacity: 1;

            &.closing {
                fill: $color-primary;
            }
        }

        .size {
            pointer-events: none;

            > rect {
                fill: $color-primary;
            }

            > text {
                fill: $color-primary-contrast;
                stroke: none;
            }
        }

        text {
            text-anchor: middle;
            dominant-baseline: middle;
            font-size: 13px;
            font-weight: $font-weight-semibold;
            fill: $color-dark;
            paint-order: stroke;
            stroke: $color-background;
            stroke-width: 5px;
            stroke-linejoin: round;

            &.secondary {
                font-size: 12px;
                font-weight: $font-weight-medium;
                fill: $color-gray-text;
            }

            &.label {
                font-size: 14px;
            }

            &.landmark {
                font-size: 16px;
                font-weight: $font-weight-bold;
            }

        }

        .guide {
            stroke: #ff17b2;
            stroke-width: 1;
            pointer-events: none;
        }

        .circle {
            pointer-events: none;

            > path {
                fill: none;
                stroke: $color-primary;
                stroke-dasharray: 4 5;
                opacity: 0.6;
            }

            > circle {
                fill: $color-background;
                stroke: $color-primary;
                stroke-width: 1.5;

                &.snapped {
                    fill: #ff17b2;
                    stroke: #ff17b2;
                }
            }
        }

        .selection {
            > polygon, > line {
                fill: none;
                stroke: $color-primary;
                stroke-width: 1.5;
                pointer-events: none;
            }

            > .handle {
                outline: none;
                fill: $color-background;
                stroke: $color-primary;
                stroke-width: 1.5;
                cursor: nwse-resize;

                &[data-handle='1,-1'], &[data-handle='-1,1'] {
                    cursor: nesw-resize;
                }

                // The colors of PowerPoint: green turns, yellow changes the shape
                &.rotate {
                    cursor: grab;
                    fill: $color-success;
                    stroke: $color-success-dark;
                }

                &.point {
                    cursor: move;
                }

                &.bend {
                    cursor: move;
                }

                &.curve, &.skew {
                    cursor: ns-resize;
                }

                &.curve, &.skew, &.bend {
                    fill: #ffd21f;
                    stroke: #7a5a00;

                    > path {
                        fill: none;
                        stroke-width: 2;
                        stroke-linecap: round;
                    }
                }
            }

        }

        > .drawing-bar {
            position: absolute;
            top: 14px;
            left: 50%;
            transform: translateX(-50%);
            display: flex;
            align-items: center;
            gap: 14px;
            padding: 8px 14px;
            border-radius: 10px;
            background: $color-background;
            box-shadow: 0 2px 10px rgba(0, 0, 0, 0.16);
            font-size: 14px;
            font-weight: $font-weight-medium;
            white-space: nowrap;
            // You can also draw below it
            pointer-events: none;

            > button {
                pointer-events: auto;
            }
        }
    }
}
</style>
