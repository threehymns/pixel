import React, { useState } from 'react';
import type { BackdropStyle, CanvasGuide, CheckerSize, ProjectState } from '../../types';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '../ui/popover';
import { ToolbarButton } from '../ui/toolbar';
import { Switch } from '../ui/switch';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { Button, IconButton } from '../ui/button';
import { Separator } from '../ui/separator';
import { ScrollArea } from '../ui/scroll-area';
import {
  Edit2,
  LayoutGrid,
  Plus,
  Ruler,
  Trash2,
} from '../Icons';
import { CanvasGuideItem, CanvasGuides } from './canvas-guides-react';
import {
  BACKDROP_THEMES,
  DEFAULT_GUIDE_COLOR,
} from './viewportUtils';
import {
  updateViewportOverlaySettings,
  useViewportOverlaySettings,
} from './viewportSettings';

export interface ViewOverlaysPopoverProps {
  spriteWidth: number;
  spriteHeight: number;
  guides: readonly CanvasGuide[];
  gridConfig?: ProjectState['grid'];
  sliceCount?: number;
  showPixelGrid: boolean;
  tiledMode: boolean;
  onionSkin: boolean;
  onTogglePixelGrid: () => void;
  onToggleTiledMode: () => void;
  onToggleOnionSkin: () => void;
  onUpdateGuides: (guides: CanvasGuide[], actionLabel?: string) => void;
  onOpenGuideDialog: (opts: {
    mode: 'single' | 'layout';
    editGuideId?: string;
  }) => void;
  onOpenSpriteProperties?: () => void;
}

const BACKDROP_LIST: readonly BackdropStyle[] = ['dark', 'medium', 'light', 'white', 'black'];
const CHECKER_SIZE_OPTIONS: readonly { value: string; label: string; size: CheckerSize }[] = [
  { value: '8', label: '8px', size: 8 },
  { value: '16', label: '16px', size: 16 },
  { value: '32', label: '32px', size: 32 },
];

export const ViewOverlaysPopover: React.FC<ViewOverlaysPopoverProps> = ({
  spriteWidth,
  spriteHeight,
  guides,
  gridConfig,
  sliceCount = 0,
  showPixelGrid,
  tiledMode,
  onionSkin,
  onTogglePixelGrid,
  onToggleTiledMode,
  onToggleOnionSkin,
  onUpdateGuides,
  onOpenGuideDialog,
  onOpenSpriteProperties,
}) => {
  const [open, setOpen] = useState(false);
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const settings = useViewportOverlaySettings();

  const activeCount =
    (settings.showRulers ? 1 : 0) +
    (settings.showGuides && guides.length > 0 ? 1 : 0) +
    (showPixelGrid ? 1 : 0) +
    (settings.showTileGrid ? 1 : 0) +
    (settings.showSlices && sliceCount > 0 ? 1 : 0) +
    (tiledMode ? 1 : 0);

  const tileW = gridConfig?.width ?? 16;
  const tileH = gridConfig?.height ?? 16;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <ToolbarButton
            aria-label="Canvas overlays, guides, and backdrop"
            title="Rulers, guides, grids, slices, and transparency backdrop"
            className="h-5 gap-1 px-1.5 text-[11px]"
          />
        }
      >
        <Ruler size={12} aria-hidden="true" />
        <span className="hidden sm:inline">View</span>
        {activeCount > 0 && (
          <span className="rounded bg-primary/20 px-1 font-mono text-[10px] leading-tight text-primary">
            {activeCount}
          </span>
        )}
      </PopoverTrigger>

      <PopoverContent side="top" align="end" className="w-80 p-3">
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <PopoverTitle>Canvas View & Guides</PopoverTitle>
            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="xs"
                aria-label="Add new guide"
                onClick={() => {
                  setOpen(false);
                  onOpenGuideDialog({ mode: 'single' });
                }}
              >
                <Plus size={11} aria-hidden="true" />
                Guide
              </Button>
              <Button
                variant="secondary"
                size="xs"
                aria-label="Open guide layout generator"
                onClick={() => {
                  setOpen(false);
                  onOpenGuideDialog({ mode: 'layout' });
                }}
              >
                <LayoutGrid size={11} aria-hidden="true" />
                Layout
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vo-rulers" className="text-xs text-foreground cursor-pointer">
                Rulers
              </label>
              <Switch
                id="vo-rulers"
                aria-label="Show pixel rulers"
                checked={settings.showRulers}
                onCheckedChange={(checked) =>
                  updateViewportOverlaySettings({ showRulers: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vo-guides" className="text-xs text-foreground cursor-pointer">
                Guides
              </label>
              <Switch
                id="vo-guides"
                aria-label="Show canvas guides"
                checked={settings.showGuides}
                onCheckedChange={(checked) =>
                  updateViewportOverlaySettings({ showGuides: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vo-lock-guides" className="text-xs text-foreground cursor-pointer">
                Lock Guides
              </label>
              <Switch
                id="vo-lock-guides"
                aria-label="Lock canvas guides"
                checked={settings.lockGuides}
                onCheckedChange={(checked) =>
                  updateViewportOverlaySettings({ lockGuides: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vo-snap-guides" className="text-xs text-foreground cursor-pointer">
                Snap Guides
              </label>
              <Switch
                id="vo-snap-guides"
                aria-label="Snap to canvas guides"
                checked={settings.snapToGuides}
                onCheckedChange={(checked) =>
                  updateViewportOverlaySettings({ snapToGuides: checked })
                }
              />
            </div>
          </div>

          {guides.length > 0 && (
            <div className="flex flex-col gap-1 rounded-md border border-border bg-muted/20 p-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Active Guides ({guides.length}) · ←/→ nudge, F flip
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={settings.lockGuides}
                  data-agent-confirm="Clear all canvas guides"
                  aria-label="Clear all canvas guides"
                  className="h-5 px-1.5 text-[10px] text-destructive hover:bg-destructive/15 hover:text-destructive"
                  onClick={() => onUpdateGuides([], 'Clear All Guides')}
                >
                  Clear All
                </Button>
              </div>
              <ScrollArea className="max-h-28">
                <CanvasGuides
                  aria-label="Canvas guides"
                  guides={guides as CanvasGuide[]}
                  selectedId={selectedGuideId}
                  locked={settings.lockGuides}
                  spriteWidth={spriteWidth}
                  spriteHeight={spriteHeight}
                  onSelectedIdChange={(id) => setSelectedGuideId(id)}
                  onGuidesChange={(next, details) => {
                    onUpdateGuides(next, `Guide ${details.reason}`);
                  }}
                  onEditGuide={(id) => {
                    setOpen(false);
                    onOpenGuideDialog({ mode: 'single', editGuideId: id });
                  }}
                  className="flex flex-col gap-0.5 pr-1 outline-none"
                >
                  {guides.map((guide, index) => (
                    <CanvasGuideItem
                      key={guide.id}
                      value={guide.id}
                      index={index}
                      setSize={guides.length}
                      orientation={guide.orientation}
                      position={guide.position}
                      color={guide.color}
                      className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs text-foreground outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring data-[selected]:bg-accent data-[locked]:opacity-65 cursor-default"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/40"
                          style={{ backgroundColor: guide.color || DEFAULT_GUIDE_COLOR }}
                        />
                        <span className="rounded bg-muted px-1 font-mono text-[10px] font-semibold text-muted-foreground">
                          {guide.orientation === 'vertical' ? 'X' : 'Y'}
                        </span>
                        <span className="font-mono tabular-nums text-xs">
                          {guide.position}px
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <IconButton
                          variant="ghost"
                          size="xs"
                          disabled={settings.lockGuides}
                          aria-label={`Edit ${guide.orientation} guide at ${guide.position}px`}
                          onKeyDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpen(false);
                            onOpenGuideDialog({ mode: 'single', editGuideId: guide.id });
                          }}
                        >
                          <Edit2 size={11} aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          variant="ghost"
                          size="xs"
                          disabled={settings.lockGuides}
                          data-agent-confirm={`Delete ${guide.orientation} guide at ${guide.position}px`}
                          aria-label={`Delete ${guide.orientation} guide at ${guide.position}px`}
                          onKeyDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateGuides(
                              guides.filter((g) => g.id !== guide.id),
                              'Delete Guide'
                            );
                          }}
                        >
                          <Trash2 size={11} aria-hidden="true" />
                        </IconButton>
                      </div>
                    </CanvasGuideItem>
                  ))}
                </CanvasGuides>
              </ScrollArea>
            </div>
          )}

          <Separator />

          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold text-muted-foreground">
              Grids & Overlays
            </span>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vo-pixel-grid" className="text-xs text-foreground cursor-pointer">
                Pixel Grid <span className="font-mono text-[10px] text-muted-foreground">Shift+G</span>
              </label>
              <Switch
                id="vo-pixel-grid"
                aria-label="Show pixel grid"
                checked={showPixelGrid}
                onCheckedChange={() => onTogglePixelGrid()}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="vo-tile-grid" className="text-xs text-foreground cursor-pointer">
                  Tile Grid
                </label>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {tileW}×{tileH}
                </span>
                {onOpenSpriteProperties && (
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Edit tile grid size"
                    className="h-5 px-1 text-[10px] text-primary"
                    onClick={() => {
                      setOpen(false);
                      onOpenSpriteProperties();
                    }}
                  >
                    Edit
                  </Button>
                )}
              </div>
              <Switch
                id="vo-tile-grid"
                aria-label="Show tile grid"
                checked={settings.showTileGrid}
                onCheckedChange={(checked) =>
                  updateViewportOverlaySettings({ showTileGrid: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vo-slices" className="text-xs text-foreground cursor-pointer">
                Slices Overlay{' '}
                <span className="font-mono text-[10px] text-muted-foreground">
                  ({sliceCount})
                </span>
              </label>
              <Switch
                id="vo-slices"
                aria-label="Show slices overlay"
                checked={settings.showSlices}
                onCheckedChange={(checked) =>
                  updateViewportOverlaySettings({ showSlices: checked })
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="vo-tiled" className="text-xs text-foreground cursor-pointer">
                  Tiled Mode
                </label>
                <Switch
                  id="vo-tiled"
                  aria-label="Toggle tiled preview mode"
                  checked={tiledMode}
                  onCheckedChange={() => onToggleTiledMode()}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <label htmlFor="vo-onion" className="text-xs text-foreground cursor-pointer">
                  Onion Skin
                </label>
                <Switch
                  id="vo-onion"
                  aria-label="Toggle onion skin"
                  checked={onionSkin}
                  onCheckedChange={() => onToggleOnionSkin()}
                />
              </div>
            </div>
          </div>

          <Separator />

          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold text-muted-foreground">
              Transparency Backdrop
            </span>
            <SegmentedControl<BackdropStyle>
              aria-label="Transparency backdrop style"
              value={settings.backdrop}
              onValueChange={(next) => {
                if (next) updateViewportOverlaySettings({ backdrop: next });
              }}
            >
              <SegmentedControlIndicator />
              {BACKDROP_LIST.map((id) => (
                <SegmentedControlItem
                  key={id}
                  value={id}
                  className="px-1.5 py-1 text-[11px]"
                >
                  {BACKDROP_THEMES[id].shortLabel}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>

            {!BACKDROP_THEMES[settings.backdrop].solid && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Checker Size</span>
                <SegmentedControl<string>
                  aria-label="Checkerboard tile size"
                  value={String(settings.checkerSize)}
                  onValueChange={(next) => {
                    const matched = CHECKER_SIZE_OPTIONS.find((opt) => opt.value === next);
                    if (matched) {
                      updateViewportOverlaySettings({ checkerSize: matched.size });
                    }
                  }}
                  className="w-36"
                >
                  <SegmentedControlIndicator />
                  {CHECKER_SIZE_OPTIONS.map((opt) => (
                    <SegmentedControlItem
                      key={opt.value}
                      value={opt.value}
                      className="px-1.5 py-0.5 font-mono text-[10px]"
                    >
                      {opt.label}
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>
              </div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
