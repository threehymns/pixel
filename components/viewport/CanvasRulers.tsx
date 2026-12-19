import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CanvasGuide, CropRect, Position } from '../../types';
import { getCanvasViewport, subscribeCanvasViewport } from '../../hooks/useViewportStore';
import { getCursorMousePos, subscribeCursorMousePos } from '../../hooks/useCursorStore';
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
  createMenuController,
} from '../ui/menu';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui/tooltip';
import {
  EyeOff,
  LayoutGrid,
  Lock,
  Maximize,
  Plus,
  Ruler,
  Trash2,
} from '../Icons';
import {
  DEFAULT_GUIDE_COLOR,
  RULER_THICKNESS,
  computeRulerStep,
} from './viewportUtils';
import { updateViewportOverlaySettings } from './viewportSettings';

export interface CanvasRulersProps {
  projectId: string;
  spriteWidth: number;
  spriteHeight: number;
  initialPan: Position;
  initialZoom: number;
  guides: readonly CanvasGuide[];
  showGuides: boolean;
  lockGuides: boolean;
  selectionBox: { x: number; y: number; w: number; h: number } | null;
  cropRect?: CropRect | null;
  onStartGuideDragFromRuler: (
    orientation: 'horizontal' | 'vertical',
    clientX: number,
    clientY: number
  ) => void;
  onQuickAddGuide: (orientation: 'horizontal' | 'vertical', position: number) => void;
  onOpenGuideDialog: (opts: {
    mode: 'single' | 'layout';
    defaultOrientation?: 'horizontal' | 'vertical';
    defaultPosition?: number;
  }) => void;
  onClearAllGuides: () => void;
  onZoomFit: () => void;
  onZoom100: () => void;
}

interface RulerContextPayload {
  axis: 'horizontal' | 'vertical';
  coord: number;
}

export const CanvasRulers: React.FC<CanvasRulersProps> = ({
  projectId,
  spriteWidth,
  spriteHeight,
  initialPan,
  initialZoom,
  guides,
  showGuides,
  lockGuides,
  selectionBox,
  cropRect = null,
  onStartGuideDragFromRuler,
  onQuickAddGuide,
  onOpenGuideDialog,
  onClearAllGuides,
  onZoomFit,
  onZoom100,
}) => {
  const topCanvasRef = useRef<HTMLCanvasElement>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const [rulerMenu] = useState(() => createMenuController<RulerContextPayload>());

  const propsRef = useRef({
    projectId,
    spriteWidth,
    spriteHeight,
    initialPan,
    initialZoom,
    guides,
    showGuides,
    selectionBox,
    cropRect,
  });
  useLayoutEffect(() => {
    propsRef.current = {
      projectId,
      spriteWidth,
      spriteHeight,
      initialPan,
      initialZoom,
      guides,
      showGuides,
      selectionBox,
      cropRect,
    };
  });

  useEffect(() => {
    let rafId = 0;

    const getViewport = () => {
      const snap = getCanvasViewport();
      const cur = propsRef.current;
      if (snap && snap.projectId === cur.projectId) {
        return { pan: snap.pan, zoom: snap.zoom };
      }
      return { pan: cur.initialPan, zoom: cur.initialZoom };
    };

    const drawRulers = () => {
      rafId = 0;
      const topCanvas = topCanvasRef.current;
      const leftCanvas = leftCanvasRef.current;
      if (!topCanvas || !leftCanvas) return;

      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const cur = propsRef.current;
      const { pan, zoom } = getViewport();
      const mousePos = getCursorMousePos();
      const { majorStep, minorStep, subdivisions } = computeRulerStep(zoom);

      const styles =
        typeof window !== 'undefined' ? window.getComputedStyle(document.documentElement) : null;
      const readToken = (name: string, fallback: string) => {
        const val = styles?.getPropertyValue(name).trim();
        return val || fallback;
      };
      const bgColor = readToken('--background', 'oklch(0.17 0 0)');
      const spriteBandColor = 'oklch(1 0 0 / 0.055)';
      const primaryToken = readToken('--primary', 'oklch(0.60 0.20 248)');
      const warningToken = readToken('--warning', 'oklch(0.75 0.16 70)');
      const selBandColor = `color-mix(in oklch, ${primaryToken} 20%, transparent)`;
      const cropBandColor = `color-mix(in oklch, ${warningToken} 18%, transparent)`;
      const borderColor = readToken('--border-strong', 'oklch(1 0 0 / 0.16)');
      const majorTickColor = 'oklch(0.88 0 0 / 0.56)';
      const minorTickColor = 'oklch(0.70 0 0 / 0.28)';
      const labelColor = readToken('--muted-foreground', 'oklch(0.74 0 0)');
      const cursorColor = primaryToken;
      const cursorBandColor = `color-mix(in oklch, ${primaryToken} 18%, transparent)`;

      // Top horizontal ruler (origin offset by RULER_THICKNESS on X)
      const topW = topCanvas.clientWidth;
      const topH = topCanvas.clientHeight;
      if (topW > 0 && topH > 0) {
        const targetW = Math.round(topW * dpr);
        const targetH = Math.round(topH * dpr);
        if (topCanvas.width !== targetW || topCanvas.height !== targetH) {
          topCanvas.width = targetW;
          topCanvas.height = targetH;
        }
        const ctx = topCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, topW, topH);

          const spriteLeft = pan.x - RULER_THICKNESS;
          const spriteRight = pan.x + cur.spriteWidth * zoom - RULER_THICKNESS;
          ctx.fillStyle = spriteBandColor;
          ctx.fillRect(spriteLeft, 0, Math.max(1, spriteRight - spriteLeft), topH);

          if (cur.selectionBox) {
            const selL = pan.x + cur.selectionBox.x * zoom - RULER_THICKNESS;
            const selW = cur.selectionBox.w * zoom;
            ctx.fillStyle = selBandColor;
            ctx.fillRect(selL, 0, Math.max(1, selW), topH);
          }

          if (cur.cropRect) {
            const cropL = pan.x + cur.cropRect.x * zoom - RULER_THICKNESS;
            const cropR = pan.x + (cur.cropRect.x + cur.cropRect.w) * zoom - RULER_THICKNESS;
            ctx.fillStyle = cropBandColor;
            ctx.fillRect(cropL, 0, Math.max(1, cropR - cropL), topH);
            ctx.strokeStyle = warningToken;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(Math.floor(cropL) + 0.5, 0);
            ctx.lineTo(Math.floor(cropL) + 0.5, topH);
            ctx.moveTo(Math.floor(cropR) + 0.5, 0);
            ctx.lineTo(Math.floor(cropR) + 0.5, topH);
            ctx.stroke();
          }

          const minPx = Math.floor((RULER_THICKNESS - pan.x) / zoom / minorStep) * minorStep - majorStep;
          const maxPx = Math.ceil((RULER_THICKNESS + topW - pan.x) / zoom / minorStep) * minorStep + majorStep;

          ctx.font = '9px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';

          const startIdx = Math.round(minPx / minorStep);
          const endIdx = Math.round(maxPx / minorStep);
          const maxTicks = 600;
          const stepMul = endIdx - startIdx > maxTicks ? Math.ceil((endIdx - startIdx) / maxTicks) : 1;

          for (let i = startIdx; i <= endIdx; i += stepMul) {
            const px = i * minorStep;
            const sx = pan.x + px * zoom - RULER_THICKNESS;
            if (sx < -2 || sx > topW + 2) continue;
            const isMajor = Math.abs(i % subdivisions) === 0;
            const isMid = !isMajor && subdivisions >= 4 && Math.abs(i % (subdivisions / 2)) === 0;
            const lineX = Math.floor(sx) + 0.5;
            const tickH = isMajor ? topH : isMid ? 7 : 4;

            ctx.beginPath();
            ctx.strokeStyle = isMajor ? majorTickColor : minorTickColor;
            ctx.lineWidth = 1;
            ctx.moveTo(lineX, topH - tickH);
            ctx.lineTo(lineX, topH);
            ctx.stroke();

            if (isMajor) {
              ctx.fillStyle = labelColor;
              ctx.fillText(String(Math.round(px)), lineX + 3, 2);
            }
          }

          if (cur.showGuides) {
            for (const g of cur.guides) {
              if (g.orientation !== 'vertical') continue;
              const gx = pan.x + g.position * zoom - RULER_THICKNESS;
              if (gx < -6 || gx > topW + 6) continue;
              ctx.fillStyle = g.color || DEFAULT_GUIDE_COLOR;
              ctx.beginPath();
              ctx.moveTo(gx, topH);
              ctx.lineTo(gx - 4, topH - 6);
              ctx.lineTo(gx + 4, topH - 6);
              ctx.closePath();
              ctx.fill();
            }
          }

          if (mousePos) {
            const cx = Math.floor(pan.x + mousePos.x * zoom - RULER_THICKNESS) + 0.5;
            if (cx >= 0 && cx <= topW) {
              ctx.fillStyle = cursorBandColor;
              ctx.fillRect(cx, 0, Math.max(1, zoom), topH);
              ctx.beginPath();
              ctx.strokeStyle = cursorColor;
              ctx.lineWidth = 1;
              ctx.moveTo(cx, 0);
              ctx.lineTo(cx, topH);
              ctx.stroke();
            }
          }

          ctx.strokeStyle = borderColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, topH - 0.5);
          ctx.lineTo(topW, topH - 0.5);
          ctx.stroke();
        }
      }

      // Left vertical ruler (origin offset by RULER_THICKNESS on Y)
      const leftW = leftCanvas.clientWidth;
      const leftH = leftCanvas.clientHeight;
      if (leftW > 0 && leftH > 0) {
        const targetW = Math.round(leftW * dpr);
        const targetH = Math.round(leftH * dpr);
        if (leftCanvas.width !== targetW || leftCanvas.height !== targetH) {
          leftCanvas.width = targetW;
          leftCanvas.height = targetH;
        }
        const ctx = leftCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, leftW, leftH);

          const spriteTop = pan.y - RULER_THICKNESS;
          const spriteBottom = pan.y + cur.spriteHeight * zoom - RULER_THICKNESS;
          ctx.fillStyle = spriteBandColor;
          ctx.fillRect(0, spriteTop, leftW, Math.max(1, spriteBottom - spriteTop));

          if (cur.selectionBox) {
            const selT = pan.y + cur.selectionBox.y * zoom - RULER_THICKNESS;
            const selH = cur.selectionBox.h * zoom;
            ctx.fillStyle = selBandColor;
            ctx.fillRect(0, selT, leftW, Math.max(1, selH));
          }

          if (cur.cropRect) {
            const cropT = pan.y + cur.cropRect.y * zoom - RULER_THICKNESS;
            const cropB = pan.y + (cur.cropRect.y + cur.cropRect.h) * zoom - RULER_THICKNESS;
            ctx.fillStyle = cropBandColor;
            ctx.fillRect(0, cropT, leftW, Math.max(1, cropB - cropT));
            ctx.strokeStyle = warningToken;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, Math.floor(cropT) + 0.5);
            ctx.lineTo(leftW, Math.floor(cropT) + 0.5);
            ctx.moveTo(0, Math.floor(cropB) + 0.5);
            ctx.lineTo(leftW, Math.floor(cropB) + 0.5);
            ctx.stroke();
          }

          const minPx = Math.floor((RULER_THICKNESS - pan.y) / zoom / minorStep) * minorStep - majorStep;
          const maxPx = Math.ceil((RULER_THICKNESS + leftH - pan.y) / zoom / minorStep) * minorStep + majorStep;

          ctx.font = '9px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';

          const startIdx = Math.round(minPx / minorStep);
          const endIdx = Math.round(maxPx / minorStep);
          const maxTicks = 600;
          const stepMul = endIdx - startIdx > maxTicks ? Math.ceil((endIdx - startIdx) / maxTicks) : 1;

          for (let i = startIdx; i <= endIdx; i += stepMul) {
            const px = i * minorStep;
            const sy = pan.y + px * zoom - RULER_THICKNESS;
            if (sy < -2 || sy > leftH + 2) continue;
            const isMajor = Math.abs(i % subdivisions) === 0;
            const isMid = !isMajor && subdivisions >= 4 && Math.abs(i % (subdivisions / 2)) === 0;
            const lineY = Math.floor(sy) + 0.5;
            const tickW = isMajor ? leftW : isMid ? 7 : 4;

            ctx.beginPath();
            ctx.strokeStyle = isMajor ? majorTickColor : minorTickColor;
            ctx.lineWidth = 1;
            ctx.moveTo(leftW - tickW, lineY);
            ctx.lineTo(leftW, lineY);
            ctx.stroke();

            if (isMajor) {
              ctx.save();
              ctx.translate(2, lineY + 3);
              ctx.rotate(-Math.PI / 2);
              ctx.fillStyle = labelColor;
              ctx.textAlign = 'right';
              ctx.fillText(String(Math.round(px)), 0, 0);
              ctx.restore();
            }
          }

          if (cur.showGuides) {
            for (const g of cur.guides) {
              if (g.orientation !== 'horizontal') continue;
              const gy = pan.y + g.position * zoom - RULER_THICKNESS;
              if (gy < -6 || gy > leftH + 6) continue;
              ctx.fillStyle = g.color || DEFAULT_GUIDE_COLOR;
              ctx.beginPath();
              ctx.moveTo(leftW, gy);
              ctx.lineTo(leftW - 6, gy - 4);
              ctx.lineTo(leftW - 6, gy + 4);
              ctx.closePath();
              ctx.fill();
            }
          }

          if (mousePos) {
            const cy = Math.floor(pan.y + mousePos.y * zoom - RULER_THICKNESS) + 0.5;
            if (cy >= 0 && cy <= leftH) {
              ctx.fillStyle = cursorBandColor;
              ctx.fillRect(0, cy, leftW, Math.max(1, zoom));
              ctx.beginPath();
              ctx.strokeStyle = cursorColor;
              ctx.lineWidth = 1;
              ctx.moveTo(0, cy);
              ctx.lineTo(leftW, cy);
              ctx.stroke();
            }
          }

          ctx.strokeStyle = borderColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(leftW - 0.5, 0);
          ctx.lineTo(leftW - 0.5, leftH);
          ctx.stroke();
        }
      }
    };

    const schedule = () => {
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(drawRulers);
      }
    };

    schedule();
    const unsubVp = subscribeCanvasViewport(schedule);
    const unsubCursor = subscribeCursorMousePos(schedule);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      if (topCanvasRef.current) ro.observe(topCanvasRef.current);
      if (leftCanvasRef.current) ro.observe(leftCanvasRef.current);
    }

    return () => {
      unsubVp();
      unsubCursor();
      ro?.disconnect();
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [projectId, spriteWidth, spriteHeight, guides, showGuides, selectionBox, cropRect]);

  const coordFromClient = (axis: 'horizontal' | 'vertical', clientPos: number, el: HTMLElement): number => {
    const rect = el.getBoundingClientRect();
    const snap = getCanvasViewport();
    const pan = snap && snap.projectId === projectId ? snap.pan : initialPan;
    const zoom = snap && snap.projectId === projectId ? snap.zoom : initialZoom;
    if (axis === 'horizontal') {
      const localX = clientPos - rect.left + RULER_THICKNESS;
      return Math.round((localX - pan.x) / zoom);
    }
    const localY = clientPos - rect.top + RULER_THICKNESS;
    return Math.round((localY - pan.y) / zoom);
  };

  return (
    <div
      data-canvas-ui="rulers"
      className="pointer-events-none absolute inset-0 z-30 select-none"
    >
      <Menu>
        <Tooltip>
          <TooltipTrigger
            render={
              <MenuTrigger
                render={
                  <button
                    type="button"
                    aria-label="Ruler and guide options"
                    className="pointer-events-auto absolute left-0 top-0 z-20 flex items-center justify-center border-b border-r border-border-strong bg-card text-[9px] font-mono font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                    style={{ width: RULER_THICKNESS, height: RULER_THICKNESS }}
                  />
                }
              >
                px
              </MenuTrigger>
            }
          />
          <TooltipContent side="bottom" align="start">
            Ruler &amp; guide options (px)
          </TooltipContent>
        </Tooltip>
        <MenuContent align="start" side="bottom" className="w-56">
          <MenuGroup>
            <MenuGroupLabel>Rulers & Guides</MenuGroupLabel>
            <MenuItem
              value="ruler-new-guide"
              onSelect={() => onOpenGuideDialog({ mode: 'single' })}
            >
              <MenuItemIcon>
                <Plus size={13} aria-hidden="true" />
              </MenuItemIcon>
              <span>New Guide...</span>
            </MenuItem>
            <MenuItem
              value="ruler-guide-layout"
              onSelect={() => onOpenGuideDialog({ mode: 'layout' })}
            >
              <MenuItemIcon>
                <LayoutGrid size={13} aria-hidden="true" />
              </MenuItemIcon>
              <span>New Guide Layout...</span>
            </MenuItem>
          </MenuGroup>
          <MenuSeparator />
          <MenuGroup>
            <MenuCheckboxItem
              value="ruler-show-guides"
              checked={showGuides}
              onCheckedChange={(checked) =>
                updateViewportOverlaySettings({ showGuides: checked })
              }
            >
              <span>Show Guides</span>
              <MenuShortcut>Ctrl+;</MenuShortcut>
            </MenuCheckboxItem>
            <MenuCheckboxItem
              value="ruler-lock-guides"
              checked={lockGuides}
              onCheckedChange={(checked) =>
                updateViewportOverlaySettings({ lockGuides: checked })
              }
            >
              <span>Lock Guides</span>
              <MenuShortcut>Ctrl+Alt+;</MenuShortcut>
            </MenuCheckboxItem>
            <MenuItem
              value="ruler-clear-guides"
              destructive
              disabled={guides.length === 0 || lockGuides}
              data-agent-confirm="Clear all canvas guides"
              onSelect={onClearAllGuides}
            >
              <MenuItemIcon>
                <Trash2 size={13} aria-hidden="true" />
              </MenuItemIcon>
              <span>Clear All Guides</span>
            </MenuItem>
          </MenuGroup>
          <MenuSeparator />
          <MenuGroup>
            <MenuItem value="ruler-fit" onSelect={onZoomFit}>
              <MenuItemIcon>
                <Maximize size={13} aria-hidden="true" />
              </MenuItemIcon>
              <span>Fit to Screen</span>
              <MenuShortcut>Ctrl+0</MenuShortcut>
            </MenuItem>
            <MenuItem value="ruler-100" onSelect={onZoom100}>
              <MenuItemIcon>
                <Ruler size={13} aria-hidden="true" />
              </MenuItemIcon>
              <span>Actual Pixels (100%)</span>
              <MenuShortcut>Ctrl+1</MenuShortcut>
            </MenuItem>
            <MenuItem
              value="ruler-hide"
              onSelect={() => updateViewportOverlaySettings({ showRulers: false })}
            >
              <MenuItemIcon>
                <EyeOff size={13} aria-hidden="true" />
              </MenuItemIcon>
              <span>Hide Rulers</span>
              <MenuShortcut>Ctrl+R</MenuShortcut>
            </MenuItem>
          </MenuGroup>
        </MenuContent>
      </Menu>

      <canvas
        ref={topCanvasRef}
        aria-label="Horizontal pixel ruler"
        title={
          lockGuides
            ? 'Guides are locked'
            : 'Drag down to pull a horizontal guide; double-click to place a vertical guide'
        }
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          if (!lockGuides) {
            onStartGuideDragFromRuler('horizontal', e.clientX, e.clientY);
          }
        }}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (lockGuides) return;
          const x = coordFromClient('horizontal', e.clientX, e.currentTarget);
          onQuickAddGuide('vertical', x);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const coord = coordFromClient('horizontal', e.clientX, e.currentTarget);
          rulerMenu.open({
            payload: { axis: 'horizontal', coord },
            anchor: { x: e.clientX, y: e.clientY },
          });
        }}
        className="pointer-events-auto absolute right-0 top-0 block cursor-ns-resize"
        style={{
          left: RULER_THICKNESS,
          height: RULER_THICKNESS,
          width: `calc(100% - ${RULER_THICKNESS}px)`,
        }}
      />

      <canvas
        ref={leftCanvasRef}
        aria-label="Vertical pixel ruler"
        title={
          lockGuides
            ? 'Guides are locked'
            : 'Drag right to pull a vertical guide; double-click to place a horizontal guide'
        }
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          if (!lockGuides) {
            onStartGuideDragFromRuler('vertical', e.clientX, e.clientY);
          }
        }}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (lockGuides) return;
          const y = coordFromClient('vertical', e.clientY, e.currentTarget);
          onQuickAddGuide('horizontal', y);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const coord = coordFromClient('vertical', e.clientY, e.currentTarget);
          rulerMenu.open({
            payload: { axis: 'vertical', coord },
            anchor: { x: e.clientX, y: e.clientY },
          });
        }}
        className="pointer-events-auto absolute bottom-0 left-0 block cursor-ew-resize"
        style={{
          top: RULER_THICKNESS,
          width: RULER_THICKNESS,
          height: `calc(100% - ${RULER_THICKNESS}px)`,
        }}
      />

      <Menu controller={rulerMenu}>
        <MenuContent<RulerContextPayload> align="start" className="w-56">
          {(menuState) => {
            const payload = menuState.payload;
            if (!payload) return null;
            const addOrientation: 'horizontal' | 'vertical' =
              payload.axis === 'horizontal' ? 'vertical' : 'horizontal';
            const axisTag = addOrientation === 'vertical' ? 'X' : 'Y';
            return (
              <>
                <MenuGroup>
                  <MenuGroupLabel>
                    Ruler ({axisTag}: {payload.coord}px)
                  </MenuGroupLabel>
                  <MenuItem
                    value="ctx-add-at-cursor"
                    disabled={lockGuides}
                    onSelect={() => onQuickAddGuide(addOrientation, payload.coord)}
                  >
                    <MenuItemIcon>
                      <Plus size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>
                      Add {addOrientation === 'vertical' ? 'Vertical' : 'Horizontal'} Guide at{' '}
                      {payload.coord}px
                    </span>
                  </MenuItem>
                  <MenuItem
                    value="ctx-new-guide"
                    onSelect={() =>
                      onOpenGuideDialog({
                        mode: 'single',
                        defaultOrientation: addOrientation,
                        defaultPosition: payload.coord,
                      })
                    }
                  >
                    <MenuItemIcon>
                      <Ruler size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>New Guide...</span>
                  </MenuItem>
                  <MenuItem
                    value="ctx-guide-layout"
                    onSelect={() => onOpenGuideDialog({ mode: 'layout' })}
                  >
                    <MenuItemIcon>
                      <LayoutGrid size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>New Guide Layout...</span>
                  </MenuItem>
                </MenuGroup>
                <MenuSeparator />
                <MenuGroup>
                  <MenuCheckboxItem
                    value="ctx-show-guides"
                    checked={showGuides}
                    onCheckedChange={(checked) =>
                      updateViewportOverlaySettings({ showGuides: checked })
                    }
                  >
                    <span>Show Guides</span>
                    <MenuShortcut>Ctrl+;</MenuShortcut>
                  </MenuCheckboxItem>
                  <MenuCheckboxItem
                    value="ctx-lock-guides"
                    checked={lockGuides}
                    onCheckedChange={(checked) =>
                      updateViewportOverlaySettings({ lockGuides: checked })
                    }
                  >
                    <MenuItemIcon>
                      <Lock size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Lock Guides</span>
                  </MenuCheckboxItem>
                  <MenuItem
                    value="ctx-clear-guides"
                    destructive
                    disabled={guides.length === 0 || lockGuides}
                    data-agent-confirm="Clear all canvas guides"
                    onSelect={onClearAllGuides}
                  >
                    <MenuItemIcon>
                      <Trash2 size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Clear All Guides</span>
                  </MenuItem>
                </MenuGroup>
                <MenuSeparator />
                <MenuItem
                  value="ctx-hide-rulers"
                  onSelect={() => updateViewportOverlaySettings({ showRulers: false })}
                >
                  <MenuItemIcon>
                    <EyeOff size={13} aria-hidden="true" />
                  </MenuItemIcon>
                  <span>Hide Rulers</span>
                  <MenuShortcut>Ctrl+R</MenuShortcut>
                </MenuItem>
              </>
            );
          }}
        </MenuContent>
      </Menu>
    </div>
  );
};
