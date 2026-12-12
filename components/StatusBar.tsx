import React from 'react';
import { CanvasGuide, ColorMode, InkType, Position, ProjectState, ToolType } from '../types';
import { SELECTION_TOOLS } from '../constants';
import {
  useCursorDragStartPos,
  useCursorMousePos,
  useCursorPixelSample,
  useLiveZoom,
} from '../hooks/useCursorStore';
import { useStatusMessage } from '../hooks/useStatusStore';
import { useSpringLoadedStatus } from './commands/keymap';
import { Toolbar, ToolbarButton, ToolbarSeparator } from './ui/toolbar';
import { Separator } from './ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { ViewOverlaysPopover } from './viewport/ViewOverlaysPopover';
import { ZoomPopover } from './viewport/ZoomPopover';
import {
  MousePointer2,
  Layers,
  Maximize,
  Clock,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  AngleIcon,
  Minus,
  Plus,
} from './Icons';

export interface StatusBarProps {
  tool: ToolType;
  inkType: InkType;
  smudgeMode?: 'blend' | 'push';
  width: number;
  height: number;
  activeFrameIndex: number;
  frameCount: number;
  zoom: number;
  activeLayerName?: string;
  isHome: boolean;
  mousePos?: Position | null;
  dragStartPos?: Position | null;
  selectionSize: { w: number; h: number } | null;
  colorMode?: ColorMode;
  pixelRatio?: ProjectState['pixelRatio'];
  guides?: readonly CanvasGuide[];
  gridConfig?: ProjectState['grid'];
  sliceCount?: number;
  showPixelGrid?: boolean;
  tiledMode?: boolean;
  onionSkin?: boolean;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
  onZoomFit?: () => void;
  onZoomSelection?: () => void;
  onSetZoom?: (zoom: number, centerSprite?: boolean) => void;
  onSelectFrame?: (index: number) => void;
  onOpenCanvasSize?: () => void;
  onOpenSpriteProperties?: () => void;
  onTogglePixelGrid?: () => void;
  onToggleTiledMode?: () => void;
  onToggleOnionSkin?: () => void;
  onUpdateGuides?: (guides: CanvasGuide[], actionLabel?: string) => void;
  onOpenGuideDialog?: (opts: { mode: 'single' | 'layout'; editGuideId?: string }) => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  tool,
  inkType,
  smudgeMode,
  width,
  height,
  activeFrameIndex,
  frameCount,
  zoom,
  activeLayerName,
  isHome,
  mousePos: mousePosProp,
  dragStartPos: dragStartPosProp,
  selectionSize,
  colorMode = 'rgba',
  pixelRatio,
  guides = [],
  gridConfig,
  sliceCount = 0,
  showPixelGrid = false,
  tiledMode = false,
  onionSkin = false,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onZoomFit,
  onZoomSelection,
  onSetZoom,
  onSelectFrame,
  onOpenCanvasSize,
  onOpenSpriteProperties,
  onTogglePixelGrid,
  onToggleTiledMode,
  onToggleOnionSkin,
  onUpdateGuides,
  onOpenGuideDialog,
}) => {
  const storeMousePos = useCursorMousePos();
  const storeDragStartPos = useCursorDragStartPos();
  const pixelSample = useCursorPixelSample();
  const liveZoom = useLiveZoom();
  const statusMessage = useStatusMessage();
  const springLoaded = useSpringLoadedStatus();
  const mousePos = mousePosProp !== undefined ? mousePosProp : storeMousePos;
  const dragStartPos = dragStartPosProp !== undefined ? dragStartPosProp : storeDragStartPos;

  let dragInfo: { start: Position; end: Position; dx: number; dy: number; angle: string } | null = null;
  if (dragStartPos && mousePos) {
    const dx = mousePos.x - dragStartPos.x;
    const dy = mousePos.y - dragStartPos.y;
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle < 0) angle += 360;

    dragInfo = {
      start: dragStartPos,
      end: mousePos,
      dx: Math.abs(dx),
      dy: Math.abs(dy),
      angle: angle.toFixed(1),
    };
  }

  if (isHome) {
    return null;
  }

  const renderHints = () => {
    if (statusMessage.text) {
      const styleMap = {
        error: { cls: 'text-destructive', Icon: AlertCircle },
        warning: { cls: 'text-warning', Icon: AlertTriangle },
        success: { cls: 'text-success', Icon: CheckCircle2 },
        info: { cls: 'text-primary', Icon: Info },
      } as const;
      const { cls, Icon } = styleMap[statusMessage.type] || styleMap.info;
      return (
        <div role="status" aria-live="polite" className={`flex items-center gap-1.5 font-medium ${cls}`}>
          <Icon size={12} className="shrink-0" />
          <span className="truncate">{statusMessage.text}</span>
        </div>
      );
    }

    if (springLoaded) {
      const formatToolName = (t: ToolType) =>
        t
          .replace('-select', ' Select')
          .replace('filled-', 'Filled ')
          .replace('color-replace', 'Color Replace')
          .replace('magic-wand', 'Magic Wand');
      return (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-1.5 font-medium text-primary"
        >
          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
            Spring-Loaded
          </span>
          <span className="capitalize text-foreground">
            {formatToolName(springLoaded.activeTool)}
          </span>
          <span className="text-muted-foreground">
            · release key to return to{' '}
            <span className="capitalize text-foreground">
              {formatToolName(springLoaded.previousTool)}
            </span>
          </span>
        </div>
      );
    }

    const isSelection = SELECTION_TOOLS.includes(tool);
    const isShading = inkType === 'shading';

    const toolLabel = `${isShading ? 'Shading ' : ''}${tool
      .replace('-select', ' Select')
      .replace('filled-', 'Filled ')
      .replace('color-replace', 'Color Replace')}`;

    return (
      <div className="flex items-center gap-2.5 overflow-hidden text-muted-foreground">
        <span className="shrink-0 font-medium capitalize text-foreground">{toolLabel}</span>
        <span className="text-border-strong">·</span>

        <div className="flex min-w-0 items-center gap-2.5 truncate">
          {isSelection ? (
            tool === 'poly-lasso-select' ? (
              <>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Click</kbd> Vertex
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Shift</kbd> 45° Snap
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Bksp</kbd> Undo pt
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Enter</kbd> Close
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                </span>
              </>
            ) : tool === 'magic-wand' ? (
              <>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Shift</kbd> Add
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Alt</kbd> Subtract
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Shift+Alt</kbd> Intersect
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Arrows</kbd> Nudge mask
                </span>
              </>
            ) : (
              <>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Shift</kbd> Add / 1:1
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Alt</kbd> Sub / Center
                </span>
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Shift+Alt</kbd> Intersect
                </span>
                {(tool === 'rect-select' || tool === 'ellipse-select') && (
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Space</kbd> Reposition
                  </span>
                )}
                <span className="shrink-0">
                  <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                </span>
              </>
            )
          ) : (
            <>
              {['pencil', 'line', 'rect', 'filled-rect', 'ellipse', 'filled-ellipse', 'bucket'].includes(tool) &&
                isShading && (
                  <>
                    <span className="shrink-0">
                      <kbd className="font-mono text-foreground">Left</kbd> Next shade
                    </span>
                    <span className="shrink-0">
                      <kbd className="font-mono text-foreground">Right / Ctrl</kbd> Prev shade
                    </span>
                    <span className="shrink-0">
                      <kbd className="font-mono text-foreground">Alt</kbd> Eyedropper
                    </span>
                    <span className="shrink-0">
                      <kbd className="font-mono text-foreground">Space</kbd> Pan
                    </span>
                  </>
                )}
              {tool === 'pencil' && !isShading && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> Line / Chain
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Right-Click</kbd> Secondary
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Eyedropper
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Space</kbd> Pan
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {tool === 'smudge' && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Drag</kbd>{' '}
                    {smudgeMode === 'push' ? 'Push pixels' : 'Smear colors'}
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> Line / Chain
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Eyedropper
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Space</kbd> Pan
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {tool === 'line' && !isShading && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> 15° Snap
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Center / Eyedropper
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Space</kbd> Reposition
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Right-Click</kbd> Secondary
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {['rect', 'filled-rect', 'ellipse', 'filled-ellipse'].includes(tool) && !isShading && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> 1:1
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Center / Eyedropper
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Space</kbd> Reposition
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Right-Click</kbd> Secondary
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {tool === 'eraser' && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> Line / Chain
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Eyedropper
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Space</kbd> Pan
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {(tool === 'blur' || tool === 'sharpen') && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> Line / Chain
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Eyedropper
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Space</kbd> Pan
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {tool === 'color-replace' && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Left</kbd> BG→FG
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Right</kbd> FG→BG
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> Line / Chain
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Eyedropper
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {tool === 'bucket' && !isShading && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> Global fill
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Right-Click</kbd> Secondary
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Eyedropper
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Space</kbd> Pan
                  </span>
                </>
              )}
              {tool === 'move' && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Drag</kbd> Move / Handles
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> Duplicate / Center
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> Constrain / 15°
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Arrows</kbd> Nudge
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {tool === 'crop' && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Drag</kbd> Resize or move frame
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Shift</kbd> Ratio
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Alt</kbd> From center
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Enter</kbd> Apply
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
              {tool === 'eyedropper' && (
                <>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Drag</kbd> Live Loupe
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Right-Click / Alt</kbd> Secondary
                  </span>
                  <span className="shrink-0">
                    <kbd className="font-mono text-foreground">Esc</kbd> Cancel
                  </span>
                </>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const isFreeformTool =
    tool === 'pencil' ||
    tool === 'eraser' ||
    tool === 'smudge' ||
    tool === 'blur' ||
    tool === 'sharpen' ||
    tool === 'color-replace';

  const effectiveZoom = liveZoom ?? zoom;
  const zoomPercent = Math.round(effectiveZoom * 100);
  const handleSetZoom = onSetZoom ?? ((z: number) => {
    if (z === 1 && onZoomReset) onZoomReset();
  });

  return (
    <div className="flex h-7 shrink-0 items-center overflow-hidden border-t border-border bg-card/90 px-2.5 text-[11px] text-muted-foreground select-none">
      <div className="mr-3 min-w-0 flex-1">{renderHints()}</div>

      <div className="flex h-full shrink-0 items-center gap-1.5 tabular-nums">
        {dragInfo && (
          <div className="flex items-center gap-2 font-mono text-primary">
            {isFreeformTool ? (
              <span>
                {dragInfo.start.x},{dragInfo.start.y} → {dragInfo.end.x},{dragInfo.end.y}
              </span>
            ) : (
              <>
                <span className="flex items-center gap-1">
                  <Maximize size={11} aria-hidden="true" /> {dragInfo.dx}×{dragInfo.dy}
                </span>
                <span className="flex items-center gap-1">
                  <AngleIcon size={11} aria-hidden="true" /> {dragInfo.angle}°
                </span>
              </>
            )}
            <Separator orientation="vertical" className="h-3" />
          </div>
        )}

        <div
          className="flex w-[72px] items-center gap-1 font-mono text-foreground"
          title="Cursor sprite coordinates"
        >
          <MousePointer2 size={11} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>{mousePos ? `${mousePos.x}, ${mousePos.y}` : '—, —'}</span>
        </div>

        <div
          className="hidden lg:flex w-[118px] items-center gap-1.5 font-mono text-foreground"
          title="Hovered pixel color"
        >
          <Separator orientation="vertical" className="h-3" />
          {pixelSample ? (
            pixelSample.isTransparent ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 rounded-[2px] border border-border-strong"
                  style={{
                    backgroundImage:
                      'conic-gradient(var(--checker-a) 90deg, var(--checker-b) 90deg 180deg, var(--checker-a) 180deg 270deg, var(--checker-b) 270deg)',
                    backgroundSize: '6px 6px',
                  }}
                />
                <span className="truncate text-muted-foreground">Empty</span>
              </>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 rounded-[2px] border border-border-strong"
                  style={{ backgroundColor: pixelSample.hex ?? undefined }}
                />
                <span className="truncate">{pixelSample.hex}</span>
                {pixelSample.alphaPercent < 100 && (
                  <span className="text-[10px] text-muted-foreground">
                    {pixelSample.alphaPercent}%
                  </span>
                )}
                {pixelSample.paletteIndex !== null && (
                  <span className="text-[10px] text-primary">#{pixelSample.paletteIndex}</span>
                )}
              </>
            )
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </div>

        <Separator orientation="vertical" className="h-3" />

        <Toolbar aria-label="Canvas status controls" className="gap-0.5">
          {onOpenCanvasSize ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    aria-label={`Canvas size ${width} by ${height} pixels`}
                    onClick={onOpenCanvasSize}
                    className="h-5 gap-1 px-1.5 font-mono text-[11px] text-foreground"
                  />
                }
              >
                <Maximize size={11} className="text-muted-foreground" aria-hidden="true" />
                <span>
                  {width}×{height}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">Canvas Size (Alt+C)</TooltipContent>
            </Tooltip>
          ) : (
            <div className="flex items-center gap-1 px-1 font-mono text-foreground">
              <Maximize size={11} className="text-muted-foreground" aria-hidden="true" />
              <span>
                {width}×{height}
              </span>
            </div>
          )}

          {onOpenSpriteProperties && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    aria-label={`Color mode ${colorMode === 'indexed' ? 'Indexed' : 'RGBA'}`}
                    onClick={onOpenSpriteProperties}
                    className="hidden md:inline-flex h-5 px-1.5 font-mono text-[10px] uppercase text-muted-foreground hover:text-foreground"
                  />
                }
              >
                {colorMode === 'indexed' ? 'IDX' : 'RGBA'}
                {pixelRatio && (pixelRatio.width !== 1 || pixelRatio.height !== 1)
                  ? ` · ${pixelRatio.width}:${pixelRatio.height}`
                  : ''}
              </TooltipTrigger>
              <TooltipContent side="top">Sprite Properties (Color Mode & Tile Grid)</TooltipContent>
            </Tooltip>
          )}

          {selectionSize && (
            <>
              <ToolbarSeparator className="mx-0.5 h-3" />
              <div className="flex items-center gap-1 px-1 font-mono text-primary">
                <span className="text-muted-foreground">Sel</span>
                <span>
                  {selectionSize.w}×{selectionSize.h}
                </span>
              </div>
            </>
          )}

          <ToolbarSeparator className="mx-0.5 h-3" />

          <div
            className="flex items-center gap-1 px-1 font-mono text-foreground"
            title={
              frameCount > 1 && onSelectFrame
                ? 'Active frame (scroll wheel to step frames)'
                : 'Active frame'
            }
            onWheel={
              frameCount > 1 && onSelectFrame
                ? (e) => {
                    e.preventDefault();
                    const dir = e.deltaY > 0 ? 1 : -1;
                    const nextIdx = (activeFrameIndex + dir + frameCount) % frameCount;
                    onSelectFrame(nextIdx);
                  }
                : undefined
            }
          >
            <Clock size={11} className="text-muted-foreground" aria-hidden="true" />
            <span>
              {activeFrameIndex + 1}/{frameCount}
            </span>
          </div>

          {onTogglePixelGrid && onToggleTiledMode && onToggleOnionSkin && onUpdateGuides && onOpenGuideDialog && (
            <>
              <ToolbarSeparator className="mx-0.5 h-3" />
              <ViewOverlaysPopover
                spriteWidth={width}
                spriteHeight={height}
                guides={guides}
                gridConfig={gridConfig}
                sliceCount={sliceCount}
                showPixelGrid={showPixelGrid}
                tiledMode={tiledMode}
                onionSkin={onionSkin}
                onTogglePixelGrid={onTogglePixelGrid}
                onToggleTiledMode={onToggleTiledMode}
                onToggleOnionSkin={onToggleOnionSkin}
                onUpdateGuides={onUpdateGuides}
                onOpenGuideDialog={onOpenGuideDialog}
                onOpenSpriteProperties={onOpenSpriteProperties}
              />
            </>
          )}

          <ToolbarSeparator className="mx-0.5 h-3" />

          {onZoomOut && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    aria-label="Zoom out"
                    onClick={onZoomOut}
                    className="h-5 w-5"
                  />
                }
              >
                <Minus size={11} aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="top">Zoom out (Ctrl+-)</TooltipContent>
            </Tooltip>
          )}

          {onSetZoom && onZoomFit ? (
            <ZoomPopover
              zoom={effectiveZoom}
              hasSelection={Boolean(selectionSize)}
              onSetZoom={handleSetZoom}
              onZoomFit={onZoomFit}
              onZoomSelection={onZoomSelection}
            />
          ) : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    aria-label="Reset zoom to 100%"
                    onClick={onZoomReset}
                    disabled={!onZoomReset}
                    className="h-5 min-w-[44px] px-1 font-mono text-[11px] text-foreground tabular-nums"
                  />
                }
              >
                {zoomPercent}%
              </TooltipTrigger>
              <TooltipContent side="top">Reset zoom</TooltipContent>
            </Tooltip>
          )}

          {onZoomIn && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    aria-label="Zoom in"
                    onClick={onZoomIn}
                    className="h-5 w-5"
                  />
                }
              >
                <Plus size={11} aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="top">Zoom in (Ctrl++)</TooltipContent>
            </Tooltip>
          )}

          {onZoomFit && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <ToolbarButton
                    aria-label="Fit canvas to screen"
                    onClick={onZoomFit}
                    className="h-5 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                  />
                }
              >
                Fit
              </TooltipTrigger>
              <TooltipContent side="top">Fit to Screen (Ctrl+0)</TooltipContent>
            </Tooltip>
          )}
        </Toolbar>

        <Separator orientation="vertical" className="h-3" />

        <div className="flex max-w-[104px] items-center gap-1 truncate text-foreground">
          <Layers size={11} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate">{activeLayerName}</span>
        </div>
      </div>
    </div>
  );
};

