import React, { useState, useEffect, useRef } from 'react';
import { ProjectState } from '../types';
import { MIN_CANVAS_DIM, MAX_CANVAS_DIM } from '../constants';
import {
  ANCHOR_ITEMS,
  AnchorId,
  CanvasFillMode,
  CanvasMargins,
  CanvasResizeOptions,
  RESAMPLE_ALGORITHM_INFO,
  ResampleAlgorithm,
  SizeUnit,
  SpriteResampleOptions,
  analyzeCanvasResizeCropLoss,
  clampCanvasDim,
  computeAnchorOffsets,
  computeDimensionsFromMargins,
  computeMarginsFromAnchor,
  displayUnitToPx,
  formatAspectRatio,
  formatByteEstimate,
  nextPowerOfTwo,
  pxToDisplayUnit,
  recommendResampleAlgorithm,
} from '../utils/documentSizing';
import { getProjectContentBounds } from '../utils/crop';
import { ModalShell } from './ui/dialog';
import { Button, IconButton } from './ui/button';
import { Field, FieldLabel } from './ui/field';
import { StudioNumberInput } from './ui/number-input';
import { Toggle } from './ui/toggle';
import { CustomCheckbox } from './ui/checkbox';
import { ColorSwatchField } from './ui/color-picker';
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from './ui/tabs';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from './ui/segmented-control';
import { Radio, RadioGroup, RadioIndicator } from './ui/radio';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { AnchorGrid, AnchorGridCell, AnchorGridRow } from './document/anchor-grid-react';
import {
  AnchorCellGlyph,
  CanvasBoundsDiagram,
  SpriteResamplePreview,
} from './document/SizingPreviews';
import {
  AlertTriangle,
  ArrowLeftRight,
  Crop,
  Link2,
  Maximize2,
  Move,
  Sparkles,
  Unlink2,
} from './Icons';
import { cn } from '../lib/utils';

export type SizingDialogMode = 'canvas' | 'sprite';
type CanvasPositionMode = 'anchor' | 'margins';

interface CanvasResizeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  currentWidth: number;
  currentHeight: number;
  state?: ProjectState | null;
  initialMode?: SizingDialogMode;
  onResize: (width: number, height: number, anchor: string, options?: CanvasResizeOptions) => void;
  onResample?: (width: number, height: number, options: SpriteResampleOptions) => void;
}

const ANCHOR_ROWS = [
  ANCHOR_ITEMS.slice(0, 3),
  ANCHOR_ITEMS.slice(3, 6),
  ANCHOR_ITEMS.slice(6, 9),
] as const;

const RESAMPLE_ORDER: readonly ResampleAlgorithm[] = ['nearest', 'scale2x', 'bilinear', 'area'];

export const CanvasResizeDialog: React.FC<CanvasResizeDialogProps> = ({
  isOpen,
  onClose,
  currentWidth,
  currentHeight,
  state,
  initialMode = 'canvas',
  onResize,
  onResample,
}) => {
  const [mode, setMode] = useState<SizingDialogMode>(initialMode);
  const [unit, setUnit] = useState<SizeUnit>('px');

  // Canvas Size state
  const [canvasWidth, setCanvasWidth] = useState(currentWidth);
  const [canvasHeight, setCanvasHeight] = useState(currentHeight);
  const [canvasAspectLocked, setCanvasAspectLocked] = useState(false);
  const [canvasLockedRatio, setCanvasLockedRatio] = useState(
    currentWidth / Math.max(1, currentHeight)
  );
  const [positionMode, setPositionMode] = useState<CanvasPositionMode>('anchor');
  const [anchor, setAnchor] = useState<AnchorId>('cc');
  const [margins, setMargins] = useState<CanvasMargins>({ top: 0, right: 0, bottom: 0, left: 0 });
  const [fillMode, setFillMode] = useState<CanvasFillMode>('transparent');
  const [customFillHex, setCustomFillHex] = useState('#1e1e24');
  const [shiftGuidesAndSlices, setShiftGuidesAndSlices] = useState(true);
  const [preserveSelection, setPreserveSelection] = useState(true);

  // Sprite Size (Resample) state
  const [spriteWidth, setSpriteWidth] = useState(currentWidth);
  const [spriteHeight, setSpriteHeight] = useState(currentHeight);
  const [spriteAspectLocked, setSpriteAspectLocked] = useState(true);
  const [spriteLockedRatio, setSpriteLockedRatio] = useState(
    currentWidth / Math.max(1, currentHeight)
  );
  const [algorithm, setAlgorithm] = useState<ResampleAlgorithm>('nearest');
  const [scaleGuidesAndSlices, setScaleGuidesAndSlices] = useState(true);
  const [scaleTileGrid, setScaleTileGrid] = useState(true);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!justOpened) return;

    const ratio = currentWidth / Math.max(1, currentHeight);
    setMode(onResample ? initialMode : 'canvas');
    setUnit('px');
    setCanvasWidth(currentWidth);
    setCanvasHeight(currentHeight);
    setCanvasAspectLocked(false);
    setCanvasLockedRatio(ratio);
    setPositionMode('anchor');
    setAnchor('cc');
    setMargins({ top: 0, right: 0, bottom: 0, left: 0 });
    setFillMode('transparent');
    setShiftGuidesAndSlices(true);
    setPreserveSelection(true);

    setSpriteWidth(currentWidth);
    setSpriteHeight(currentHeight);
    setSpriteAspectLocked(true);
    setSpriteLockedRatio(ratio);
    setAlgorithm('nearest');
    setScaleGuidesAndSlices(true);
    setScaleTileGrid(true);
  }, [isOpen, currentWidth, currentHeight, initialMode, onResample]);

  const tileW = Math.max(1, state?.grid?.width ?? 16);
  const tileH = Math.max(1, state?.grid?.height ?? 16);
  const colorMode = state?.colorMode ?? 'rgba';
  const layerCount = Math.max(1, state?.layers.filter((l) => l.type !== 'group').length ?? 1);
  const frameCount = Math.max(1, state?.frames.length ?? 1);

  const effectiveCanvas =
    positionMode === 'margins'
      ? computeDimensionsFromMargins(currentWidth, currentHeight, margins)
      : {
          width: clampCanvasDim(canvasWidth, currentWidth),
          height: clampCanvasDim(canvasHeight, currentHeight),
          ...computeAnchorOffsets(currentWidth, currentHeight, canvasWidth, canvasHeight, anchor),
        };

  const isExpanding =
    effectiveCanvas.ox > 0 ||
    effectiveCanvas.oy > 0 ||
    effectiveCanvas.ox + currentWidth < effectiveCanvas.width ||
    effectiveCanvas.oy + currentHeight < effectiveCanvas.height;

  const resolvedFillHex = (() => {
    if (!isExpanding) return null;
    if (fillMode === 'secondary') return state?.secondaryColor ?? '#000000';
    if (fillMode === 'primary') return state?.primaryColor ?? '#ffffff';
    if (fillMode === 'custom') return customFillHex;
    return null;
  })();

  const cropLoss = state
    ? analyzeCanvasResizeCropLoss(
        state.frames,
        currentWidth,
        currentHeight,
        effectiveCanvas.width,
        effectiveCanvas.height,
        effectiveCanvas.ox,
        effectiveCanvas.oy
      )
    : { clippedPixels: 0, affectedFrames: 0, willCrop: false };

  const selectedAnchorMeta = ANCHOR_ITEMS.find((a) => a.id === anchor) ?? ANCHOR_ITEMS[4];
  const recommendedAlgorithm = recommendResampleAlgorithm(
    currentWidth,
    currentHeight,
    spriteWidth,
    spriteHeight,
    colorMode
  );

  const syncCanvasDims = (nextW: number, nextH: number) => {
    const w = clampCanvasDim(nextW, currentWidth);
    const h = clampCanvasDim(nextH, currentHeight);
    setCanvasWidth(w);
    setCanvasHeight(h);
    setMargins(computeMarginsFromAnchor(currentWidth, currentHeight, w, h, anchor));
  };

  const handleCanvasWidthInput = (displayVal: number) => {
    const nextW = displayUnitToPx(displayVal, currentWidth, tileW, unit);
    const nextH = canvasAspectLocked
      ? clampCanvasDim(nextW / canvasLockedRatio, currentHeight)
      : canvasHeight;
    syncCanvasDims(nextW, nextH);
  };

  const handleCanvasHeightInput = (displayVal: number) => {
    const nextH = displayUnitToPx(displayVal, currentHeight, tileH, unit);
    const nextW = canvasAspectLocked
      ? clampCanvasDim(nextH * canvasLockedRatio, currentWidth)
      : canvasWidth;
    syncCanvasDims(nextW, nextH);
  };

  const handleCanvasAnchorChange = (nextAnchor: AnchorId) => {
    setAnchor(nextAnchor);
    setMargins(
      computeMarginsFromAnchor(currentWidth, currentHeight, canvasWidth, canvasHeight, nextAnchor)
    );
  };

  const handleMarginChange = (side: keyof CanvasMargins, val: number) => {
    const nextMargins: CanvasMargins = { ...margins, [side]: Math.round(val) };
    const nextDims = computeDimensionsFromMargins(currentWidth, currentHeight, nextMargins);
    setMargins(nextMargins);
    setCanvasWidth(nextDims.width);
    setCanvasHeight(nextDims.height);
  };

  const handleSwitchPositionMode = (nextMode: CanvasPositionMode) => {
    if (nextMode === 'margins') {
      setMargins(
        computeMarginsFromAnchor(currentWidth, currentHeight, canvasWidth, canvasHeight, anchor)
      );
    }
    setPositionMode(nextMode);
  };

  const handleTrimPreviewToContent = () => {
    if (!state) return;
    const bounds = getProjectContentBounds(state.frames, state.layers, currentWidth, currentHeight);
    if (!bounds) return;
    const nextMargins: CanvasMargins = {
      left: -bounds.x,
      top: -bounds.y,
      right: -(currentWidth - (bounds.x + bounds.w)),
      bottom: -(currentHeight - (bounds.y + bounds.h)),
    };
    setPositionMode('margins');
    setMargins(nextMargins);
    setCanvasWidth(bounds.w);
    setCanvasHeight(bounds.h);
  };

  const handleSpriteWidthInput = (displayVal: number) => {
    const effectiveUnit = unit === 'tiles' ? 'px' : unit;
    const nextW = displayUnitToPx(displayVal, currentWidth, tileW, effectiveUnit);
    setSpriteWidth(nextW);
    if (spriteAspectLocked) {
      setSpriteHeight(clampCanvasDim(nextW / spriteLockedRatio, currentHeight));
    }
  };

  const handleSpriteHeightInput = (displayVal: number) => {
    const effectiveUnit = unit === 'tiles' ? 'px' : unit;
    const nextH = displayUnitToPx(displayVal, currentHeight, tileH, effectiveUnit);
    setSpriteHeight(nextH);
    if (spriteAspectLocked) {
      setSpriteWidth(clampCanvasDim(nextH * spriteLockedRatio, currentWidth));
    }
  };

  const applySpriteScaleFactor = (factor: number) => {
    const nextW = clampCanvasDim(currentWidth * factor, currentWidth);
    const nextH = clampCanvasDim(currentHeight * factor, currentHeight);
    setSpriteWidth(nextW);
    setSpriteHeight(nextH);
    if (spriteAspectLocked) {
      setSpriteLockedRatio(nextW / Math.max(1, nextH));
    }
  };

  const isCanvasUnchanged =
    effectiveCanvas.width === currentWidth &&
    effectiveCanvas.height === currentHeight &&
    effectiveCanvas.ox === 0 &&
    effectiveCanvas.oy === 0;

  const isSpriteUnchanged = spriteWidth === currentWidth && spriteHeight === currentHeight;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'sprite' && onResample) {
      if (!isSpriteUnchanged) {
        onResample(clampCanvasDim(spriteWidth, currentWidth), clampCanvasDim(spriteHeight, currentHeight), {
          algorithm,
          scaleGuides: scaleGuidesAndSlices,
          scaleSlices: scaleGuidesAndSlices,
          scaleGrid: scaleTileGrid,
          scaleSelection: true,
        });
      }
      onClose();
      return;
    }

    if (!isCanvasUnchanged) {
      onResize(effectiveCanvas.width, effectiveCanvas.height, anchor, {
        anchor,
        offsetX: effectiveCanvas.ox,
        offsetY: effectiveCanvas.oy,
        fillHex: resolvedFillHex,
        shiftGuides: shiftGuidesAndSlices,
        shiftSlices: shiftGuidesAndSlices,
        preserveSelection,
      });
    }
    onClose();
  };

  const unitSuffix = unit === 'px' ? 'px' : unit === 'percent' ? '%' : 't';
  const unitStep = unit === 'percent' ? 10 : unit === 'tiles' ? 0.5 : 1;
  const spriteUnit: SizeUnit = unit === 'tiles' ? 'px' : unit;
  const spriteSuffix = spriteUnit === 'percent' ? '%' : 'px';

  const activeTargetW = mode === 'sprite' ? spriteWidth : effectiveCanvas.width;
  const activeTargetH = mode === 'sprite' ? spriteHeight : effectiveCanvas.height;

  return (
    <ModalShell
      open={isOpen}
      onClose={onClose}
      title={mode === 'sprite' ? 'Sprite Size' : 'Canvas Size'}
      subtitle={`Current: ${currentWidth} × ${currentHeight} px · ${formatAspectRatio(activeTargetW, activeTargetH)} · ${formatByteEstimate(activeTargetW, activeTargetH, layerCount, frameCount, colorMode)}`}
      maxWidthClassName="max-w-lg"
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="canvas-resize-form"
            variant="primary"
            size="sm"
            disabled={mode === 'sprite' ? isSpriteUnchanged : isCanvasUnchanged}
          >
            {mode === 'sprite' ? 'Resample Sprite' : 'Resize Canvas'}
          </Button>
        </>
      }
    >
      <form id="canvas-resize-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Tabs
          value={mode}
          onValueChange={(next) => {
            if (next === 'canvas' || (next === 'sprite' && onResample)) {
              setMode(next);
            }
          }}
        >
          <TabsList aria-label="Sizing mode">
            <TabsTab value="canvas">
              <Crop size={13} aria-hidden="true" />
              <span>Canvas Size</span>
            </TabsTab>
            {onResample && (
              <TabsTab value="sprite">
                <Maximize2 size={13} aria-hidden="true" />
                <span>Sprite Size (Resample)</span>
              </TabsTab>
            )}
            <TabsIndicator />
          </TabsList>

          <TabsPanel value="canvas" className="flex flex-col gap-4 pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    syncCanvasDims(
                      Math.max(MIN_CANVAS_DIM, Math.round(canvasWidth / 2)),
                      Math.max(MIN_CANVAS_DIM, Math.round(canvasHeight / 2))
                    )
                  }
                >
                  ½×
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => syncCanvasDims(canvasWidth * 2, canvasHeight * 2)}
                >
                  2×
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    syncCanvasDims(nextPowerOfTwo(canvasWidth), nextPowerOfTwo(canvasHeight))
                  }
                >
                  Pow2
                </Button>
                {state && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={handleTrimPreviewToContent}
                  >
                    Trim
                  </Button>
                )}
              </div>

              <div className="w-36">
                <SegmentedControl<SizeUnit>
                  value={unit}
                  onValueChange={(next) => next && setUnit(next as SizeUnit)}
                  aria-label="Dimension unit"
                >
                  <SegmentedControlIndicator />
                  <SegmentedControlItem value="px">px</SegmentedControlItem>
                  <SegmentedControlItem value="percent">%</SegmentedControlItem>
                  <SegmentedControlItem value="tiles">tiles</SegmentedControlItem>
                </SegmentedControl>
              </div>
            </div>

            <div className="flex items-end gap-1.5">
              <Field className="flex-1">
                <FieldLabel>Width</FieldLabel>
                <StudioNumberInput
                  value={pxToDisplayUnit(effectiveCanvas.width, currentWidth, tileW, unit)}
                  onValueChange={handleCanvasWidthInput}
                  min={unit === 'px' ? MIN_CANVAS_DIM : 1}
                  max={unit === 'px' ? MAX_CANVAS_DIM : undefined}
                  step={unitStep}
                  largeStep={unit === 'px' ? 8 : unitStep * 4}
                  suffix={unitSuffix}
                  showSteppers
                  aria-label="Canvas width"
                />
              </Field>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Toggle
                      pressed={canvasAspectLocked}
                      onPressedChange={(pressed) => {
                        setCanvasAspectLocked(pressed);
                        if (pressed) {
                          setCanvasLockedRatio(
                            effectiveCanvas.width / Math.max(1, effectiveCanvas.height)
                          );
                        }
                      }}
                      variant="tint"
                      size="icon-md"
                      aria-label="Lock canvas aspect ratio"
                    />
                  }
                >
                  {canvasAspectLocked ? <Link2 size={14} /> : <Unlink2 size={14} />}
                </TooltipTrigger>
                <TooltipContent>
                  {canvasAspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                </TooltipContent>
              </Tooltip>

              <Field className="flex-1">
                <FieldLabel>Height</FieldLabel>
                <StudioNumberInput
                  value={pxToDisplayUnit(effectiveCanvas.height, currentHeight, tileH, unit)}
                  onValueChange={handleCanvasHeightInput}
                  min={unit === 'px' ? MIN_CANVAS_DIM : 1}
                  max={unit === 'px' ? MAX_CANVAS_DIM : undefined}
                  step={unitStep}
                  largeStep={unit === 'px' ? 8 : unitStep * 4}
                  suffix={unitSuffix}
                  showSteppers
                  aria-label="Canvas height"
                />
              </Field>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <IconButton
                      type="button"
                      variant="ghost"
                      size="md"
                      onClick={() => syncCanvasDims(effectiveCanvas.height, effectiveCanvas.width)}
                      aria-label="Swap canvas width and height"
                    />
                  }
                >
                  <ArrowLeftRight size={13} />
                </TooltipTrigger>
                <TooltipContent>Swap width & height</TooltipContent>
              </Tooltip>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-2 rounded-lg border border-border bg-background/50 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Move size={12} aria-hidden="true" />
                    <span>Placement</span>
                  </span>
                  <div className="w-32">
                    <SegmentedControl<CanvasPositionMode>
                      value={positionMode}
                      onValueChange={(next) =>
                        next && handleSwitchPositionMode(next as CanvasPositionMode)
                      }
                      aria-label="Placement mode"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem value="anchor">Anchor</SegmentedControlItem>
                      <SegmentedControlItem value="margins">Margins</SegmentedControlItem>
                    </SegmentedControl>
                  </div>
                </div>

                {positionMode === 'anchor' ? (
                  <div className="flex flex-col items-center gap-1.5 py-1">
                    <AnchorGrid
                      value={anchor}
                      onValueChange={(next) => handleCanvasAnchorChange(next)}
                      aria-label="Resize anchor position"
                      className="flex flex-col gap-1 rounded-lg border border-border bg-background p-1.5"
                    >
                      {ANCHOR_ROWS.map((row, rowIndex) => (
                        <AnchorGridRow
                          key={row[0].id}
                          rowIndex={rowIndex}
                          className="grid grid-cols-3 gap-1"
                        >
                          {row.map((cell) => (
                            <AnchorGridCell
                              key={cell.id}
                              value={cell.id}
                              label={cell.label}
                              rowIndex={cell.row}
                              colIndex={cell.col}
                              className={cn(
                                'flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:bg-primary data-[selected]:text-primary-foreground hover:bg-accent'
                              )}
                            >
                              <AnchorCellGlyph
                                cellRow={cell.row}
                                cellCol={cell.col}
                                selectedRow={selectedAnchorMeta.row}
                                selectedCol={selectedAnchorMeta.col}
                                deltaW={effectiveCanvas.width - currentWidth}
                                deltaH={effectiveCanvas.height - currentHeight}
                              />
                            </AnchorGridCell>
                          ))}
                        </AnchorGridRow>
                      ))}
                    </AnchorGrid>
                    <span className="text-[11px] text-muted-foreground">
                      {selectedAnchorMeta.label} · Offset ({effectiveCanvas.ox},{' '}
                      {effectiveCanvas.oy})
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <StudioNumberInput
                      value={margins.top}
                      onValueChange={(v) => handleMarginChange('top', v)}
                      prefix="T"
                      suffix="px"
                      aria-label="Top margin in pixels"
                    />
                    <StudioNumberInput
                      value={margins.bottom}
                      onValueChange={(v) => handleMarginChange('bottom', v)}
                      prefix="B"
                      suffix="px"
                      aria-label="Bottom margin in pixels"
                    />
                    <StudioNumberInput
                      value={margins.left}
                      onValueChange={(v) => handleMarginChange('left', v)}
                      prefix="L"
                      suffix="px"
                      aria-label="Left margin in pixels"
                    />
                    <StudioNumberInput
                      value={margins.right}
                      onValueChange={(v) => handleMarginChange('right', v)}
                      prefix="R"
                      suffix="px"
                      aria-label="Right margin in pixels"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between gap-2.5">
                <CanvasBoundsDiagram
                  oldWidth={currentWidth}
                  oldHeight={currentHeight}
                  newWidth={effectiveCanvas.width}
                  newHeight={effectiveCanvas.height}
                  ox={effectiveCanvas.ox}
                  oy={effectiveCanvas.oy}
                  anchor={anchor}
                  fillHex={resolvedFillHex}
                />

                <Field>
                  <FieldLabel>Extension Fill</FieldLabel>
                  <div className="flex items-center gap-1.5">
                    <SegmentedControl<CanvasFillMode>
                      value={fillMode}
                      onValueChange={(next) => next && setFillMode(next as CanvasFillMode)}
                      disabled={!isExpanding}
                      aria-label="Canvas extension fill"
                    >
                      <SegmentedControlIndicator />
                      <SegmentedControlItem value="transparent">Clear</SegmentedControlItem>
                      <SegmentedControlItem value="secondary">BG</SegmentedControlItem>
                      <SegmentedControlItem value="primary">FG</SegmentedControlItem>
                      <SegmentedControlItem value="custom">Custom</SegmentedControlItem>
                    </SegmentedControl>
                    {fillMode === 'custom' && isExpanding && (
                      <ColorSwatchField
                        value={customFillHex}
                        onChange={setCustomFillHex}
                        palette={state?.palette}
                        label="Extension fill color"
                        className="w-24 shrink-0"
                      />
                    )}
                  </div>
                </Field>
              </div>
            </div>

            {cropLoss.willCrop && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Cropping will permanently clip{' '}
                  <strong className="font-mono tabular-nums">
                    {cropLoss.clippedPixels.toLocaleString()}
                  </strong>{' '}
                  non-transparent pixel{cropLoss.clippedPixels === 1 ? '' : 's'} across{' '}
                  {cropLoss.affectedFrames} frame{cropLoss.affectedFrames === 1 ? '' : 's'}. Undo
                  remains available.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4 border-t border-border pt-2.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
                <CustomCheckbox
                  checked={shiftGuidesAndSlices}
                  onCheckedChange={setShiftGuidesAndSlices}
                  aria-label="Shift guides, slices, and reference image"
                />
                <span>Shift guides & slices</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
                <CustomCheckbox
                  checked={preserveSelection}
                  onCheckedChange={setPreserveSelection}
                  aria-label="Preserve active selection"
                />
                <span>Keep selection</span>
              </label>
            </div>
          </TabsPanel>

          {onResample && (
            <TabsPanel value="sprite" className="flex flex-col gap-4 pt-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {[
                    { label: '25%', factor: 0.25 },
                    { label: '50%', factor: 0.5 },
                    { label: '200%', factor: 2 },
                    { label: '300%', factor: 3 },
                    { label: '400%', factor: 4 },
                  ].map((preset) => (
                    <Button
                      key={preset.label}
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => applySpriteScaleFactor(preset.factor)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>

                <div className="w-24">
                  <SegmentedControl<'px' | 'percent'>
                    value={spriteUnit === 'percent' ? 'percent' : 'px'}
                    onValueChange={(next) => next && setUnit(next as SizeUnit)}
                    aria-label="Sprite size unit"
                  >
                    <SegmentedControlIndicator />
                    <SegmentedControlItem value="px">px</SegmentedControlItem>
                    <SegmentedControlItem value="percent">%</SegmentedControlItem>
                  </SegmentedControl>
                </div>
              </div>

              <div className="flex items-end gap-1.5">
                <Field className="flex-1">
                  <FieldLabel>Width</FieldLabel>
                  <StudioNumberInput
                    value={pxToDisplayUnit(spriteWidth, currentWidth, tileW, spriteUnit)}
                    onValueChange={handleSpriteWidthInput}
                    min={spriteUnit === 'px' ? MIN_CANVAS_DIM : 1}
                    max={spriteUnit === 'px' ? MAX_CANVAS_DIM : undefined}
                    step={spriteUnit === 'percent' ? 25 : 1}
                    largeStep={spriteUnit === 'percent' ? 100 : 16}
                    suffix={spriteSuffix}
                    showSteppers
                    aria-label="Resampled sprite width"
                  />
                </Field>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Toggle
                        pressed={spriteAspectLocked}
                        onPressedChange={(pressed) => {
                          setSpriteAspectLocked(pressed);
                          if (pressed) {
                            setSpriteLockedRatio(spriteWidth / Math.max(1, spriteHeight));
                          }
                        }}
                        variant="tint"
                        size="icon-md"
                        aria-label="Lock sprite aspect ratio"
                      />
                    }
                  >
                    {spriteAspectLocked ? <Link2 size={14} /> : <Unlink2 size={14} />}
                  </TooltipTrigger>
                  <TooltipContent>
                    {spriteAspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                  </TooltipContent>
                </Tooltip>

                <Field className="flex-1">
                  <FieldLabel>Height</FieldLabel>
                  <StudioNumberInput
                    value={pxToDisplayUnit(spriteHeight, currentHeight, tileH, spriteUnit)}
                    onValueChange={handleSpriteHeightInput}
                    min={spriteUnit === 'px' ? MIN_CANVAS_DIM : 1}
                    max={spriteUnit === 'px' ? MAX_CANVAS_DIM : undefined}
                    step={spriteUnit === 'percent' ? 25 : 1}
                    largeStep={spriteUnit === 'percent' ? 100 : 16}
                    suffix={spriteSuffix}
                    showSteppers
                    aria-label="Resampled sprite height"
                  />
                </Field>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <IconButton
                        type="button"
                        variant="ghost"
                        size="md"
                        onClick={() => {
                          const nw = spriteHeight;
                          const nh = spriteWidth;
                          setSpriteWidth(nw);
                          setSpriteHeight(nh);
                          if (spriteAspectLocked) setSpriteLockedRatio(nw / Math.max(1, nh));
                        }}
                        aria-label="Swap sprite width and height"
                      />
                    }
                  >
                    <ArrowLeftRight size={13} />
                  </TooltipTrigger>
                  <TooltipContent>Swap width & height</TooltipContent>
                </Tooltip>
              </div>

              {state && (
                <SpriteResamplePreview
                  state={state}
                  targetWidth={spriteWidth}
                  targetHeight={spriteHeight}
                  algorithm={algorithm}
                />
              )}

              <Field>
                <FieldLabel>Resampling Method</FieldLabel>
                <RadioGroup<ResampleAlgorithm>
                  value={algorithm}
                  onValueChange={(next) => next && setAlgorithm(next)}
                  className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                >
                  {RESAMPLE_ORDER.map((alg) => {
                    const meta = RESAMPLE_ALGORITHM_INFO[alg];
                    const isRecommended = alg === recommendedAlgorithm;
                    return (
                      <label
                        key={alg}
                        className="flex cursor-pointer items-start gap-2 rounded-md border border-border bg-background/60 p-2 text-xs transition-colors hover:border-border-strong has-[data-checked]:border-primary/70 has-[data-checked]:bg-primary/10"
                      >
                        <Radio value={alg} className="mt-0.5">
                          <RadioIndicator />
                        </Radio>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex items-center gap-1.5 font-medium text-foreground">
                            <span>{meta.label}</span>
                            {isRecommended && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-primary/15 px-1 py-0.5 text-[10px] font-medium text-primary">
                                <Sparkles size={9} aria-hidden="true" />
                                Best
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] leading-snug text-muted-foreground">
                            {meta.description}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </RadioGroup>
              </Field>

              <div className="flex flex-wrap items-center gap-4 border-t border-border pt-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
                  <CustomCheckbox
                    checked={scaleGuidesAndSlices}
                    onCheckedChange={setScaleGuidesAndSlices}
                    aria-label="Scale guides and slices proportionally"
                  />
                  <span>Scale guides & slices</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
                  <CustomCheckbox
                    checked={scaleTileGrid}
                    onCheckedChange={setScaleTileGrid}
                    aria-label="Scale tile grid proportionally"
                  />
                  <span>Scale tile grid</span>
                </label>
                <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">
                  {layerCount}L · {frameCount}F · {(spriteWidth / Math.max(1, currentWidth)).toFixed(2)}×
                </span>
              </div>
            </TabsPanel>
          )}
        </Tabs>
      </form>
    </ModalShell>
  );
};
