import React, { useEffect, useMemo, useState } from 'react';
import type { CanvasGuide } from '../../types';
import { ModalShell } from '../ui/dialog';
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '../ui/tabs';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { StudioNumberInput } from '../ui/number-input';
import { Field, FieldLabel } from '../ui/field';
import { CustomCheckbox } from '../ui/checkbox';
import { ColorSwatchField } from '../ui/color-picker';
import { Button } from '../ui/button';
import { Trash2 } from '../Icons';
import {
  DEFAULT_GUIDE_COLOR,
  GUIDE_LAYOUT_PRESETS,
  type GuideLayoutConfig,
  dedupeGuides,
  generateGuideLayout,
} from './viewportUtils';

const GUIDE_COLOR_PRESETS = [
  '#22d3ee',
  '#f43f5e',
  '#f59e0b',
  '#22c55e',
  '#a855f7',
  '#ffffff',
];

export interface GuideLayoutDialogProps {
  isOpen: boolean;
  onClose: () => void;
  spriteWidth: number;
  spriteHeight: number;
  existingGuides: readonly CanvasGuide[];
  initialMode?: 'single' | 'layout';
  editingGuide?: CanvasGuide | null;
  defaultOrientation?: 'horizontal' | 'vertical';
  defaultPosition?: number;
  onApplyGuides: (guides: CanvasGuide[], actionLabel: string) => void;
}

export const GuideLayoutDialog: React.FC<GuideLayoutDialogProps> = ({
  isOpen,
  onClose,
  spriteWidth,
  spriteHeight,
  existingGuides,
  initialMode = 'single',
  editingGuide = null,
  defaultOrientation = 'vertical',
  defaultPosition,
  onApplyGuides,
}) => {
  const [tab, setTab] = useState<'single' | 'layout'>(editingGuide ? 'single' : initialMode);
  const [orientation, setOrientation] = useState<'horizontal' | 'vertical'>(
    editingGuide?.orientation ?? defaultOrientation
  );
  const [position, setPosition] = useState<number>(
    editingGuide?.position ??
      defaultPosition ??
      Math.round((defaultOrientation === 'vertical' ? spriteWidth : spriteHeight) / 2)
  );
  const [color, setColor] = useState<string>(editingGuide?.color ?? DEFAULT_GUIDE_COLOR);

  const [layoutConfig, setLayoutConfig] = useState<GuideLayoutConfig>({
    columns: 3,
    rows: 3,
    columnGutter: 0,
    rowGutter: 0,
    marginTop: 0,
    marginRight: 0,
    marginBottom: 0,
    marginLeft: 0,
    color: DEFAULT_GUIDE_COLOR,
  });
  const [clearExisting, setClearExisting] = useState<boolean>(true);

  useEffect(() => {
    if (!isOpen) return;
    if (editingGuide) {
      setTab('single');
      setOrientation(editingGuide.orientation);
      setPosition(editingGuide.position);
      setColor(editingGuide.color ?? DEFAULT_GUIDE_COLOR);
    } else {
      setTab(initialMode);
      setOrientation(defaultOrientation);
      setPosition(
        defaultPosition ??
          Math.round((defaultOrientation === 'vertical' ? spriteWidth : spriteHeight) / 2)
      );
      setColor(DEFAULT_GUIDE_COLOR);
    }
  }, [isOpen, editingGuide, initialMode, defaultOrientation, defaultPosition, spriteWidth, spriteHeight]);

  const activeExtent = orientation === 'vertical' ? spriteWidth : spriteHeight;

  const previewLayoutGuides = useMemo(
    () => generateGuideLayout({ ...layoutConfig, color }, spriteWidth, spriteHeight, 'preview'),
    [layoutConfig, color, spriteWidth, spriteHeight]
  );

  const handleApply = () => {
    if (tab === 'single') {
      const clampedPos = Math.round(position);
      if (editingGuide) {
        const next = existingGuides.map((g) =>
          g.id === editingGuide.id
            ? { ...g, orientation, position: clampedPos, color }
            : g
        );
        onApplyGuides(dedupeGuides(next), 'Edit Guide');
      } else {
        const created: CanvasGuide = {
          id: `guide_${orientation[0]}_${clampedPos}_${Date.now()}`,
          orientation,
          position: clampedPos,
          color,
        };
        onApplyGuides(dedupeGuides([...existingGuides, created]), 'Add Guide');
      }
      onClose();
      return;
    }

    const generated = generateGuideLayout(
      { ...layoutConfig, color },
      spriteWidth,
      spriteHeight,
      `layout_${Date.now()}`
    );
    const merged = clearExisting ? generated : dedupeGuides([...existingGuides, ...generated]);
    onApplyGuides(merged, 'Apply Guide Layout');
    onClose();
  };

  const handleDeleteEditing = () => {
    if (!editingGuide) return;
    onApplyGuides(
      existingGuides.filter((g) => g.id !== editingGuide.id),
      'Delete Guide'
    );
    onClose();
  };

  const previewAspect = Math.max(0.25, Math.min(4, spriteWidth / Math.max(1, spriteHeight)));
  const previewBoxW = previewAspect >= 1 ? 180 : Math.round(112 * previewAspect);
  const previewBoxH = previewAspect >= 1 ? Math.round(180 / previewAspect) : 112;

  return (
    <ModalShell
      open={isOpen}
      onClose={onClose}
      title={editingGuide ? 'Edit Guide' : 'Guides & Layout'}
      subtitle={`${spriteWidth} × ${spriteHeight} px sprite`}
      maxWidthClassName="max-w-md"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div>
            {editingGuide && tab === 'single' && (
              <Button
                variant="destructive"
                size="sm"
                data-agent-confirm="Delete this canvas guide"
                onClick={handleDeleteEditing}
              >
                <Trash2 size={13} aria-hidden="true" />
                Delete Guide
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleApply}>
              {editingGuide && tab === 'single'
                ? 'Update Guide'
                : tab === 'single'
                  ? 'Add Guide'
                  : `Apply ${previewLayoutGuides.length} Guides`}
            </Button>
          </div>
        </div>
      }
    >
      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (next === 'single' || next === 'layout') setTab(next);
        }}
        className="flex flex-col gap-3"
      >
        <TabsList aria-label="Guide mode">
          <TabsTab value="single">Single Guide</TabsTab>
          <TabsTab value="layout">Guide Layout</TabsTab>
          <TabsIndicator />
        </TabsList>

        <TabsPanel value="single" className="flex flex-col gap-3">
          <Field>
            <FieldLabel>Orientation</FieldLabel>
            <SegmentedControl<'vertical' | 'horizontal'>
              aria-label="Guide orientation"
              value={orientation}
              onValueChange={(next) => {
                if (next === 'vertical' || next === 'horizontal') {
                  setOrientation(next);
                }
              }}
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="vertical">Vertical (X)</SegmentedControlItem>
              <SegmentedControlItem value="horizontal">Horizontal (Y)</SegmentedControlItem>
            </SegmentedControl>
          </Field>

          <Field>
            <FieldLabel>Position</FieldLabel>
            <StudioNumberInput
              value={position}
              onValueChange={(v) => setPosition(Math.round(v))}
              min={-activeExtent}
              max={activeExtent * 2}
              step={1}
              largeStep={8}
              prefix={orientation === 'vertical' ? 'X' : 'Y'}
              suffix="px"
              showSteppers
              aria-label="Guide pixel position"
            />
            <div className="mt-1.5 flex items-center gap-1.5">
              {[
                { label: '0', value: 0 },
                { label: '25%', value: Math.round(activeExtent * 0.25) },
                { label: 'Center', value: Math.round(activeExtent * 0.5) },
                { label: '75%', value: Math.round(activeExtent * 0.75) },
                { label: `${activeExtent}`, value: activeExtent },
              ].map((preset) => (
                <Button
                  key={preset.label}
                  variant="secondary"
                  size="xs"
                  className="flex-1 font-mono"
                  onClick={() => setPosition(preset.value)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </Field>

          <Field>
            <FieldLabel>Guide Color</FieldLabel>
            <ColorSwatchField
              value={color}
              onChange={setColor}
              presets={GUIDE_COLOR_PRESETS}
              label="Guide line color"
              className="w-full"
            />
          </Field>
        </TabsPanel>

        <TabsPanel value="layout" className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5">
            {GUIDE_LAYOUT_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                variant="secondary"
                size="xs"
                title={preset.description}
                onClick={() =>
                  setLayoutConfig((prev) => ({
                    ...preset.build(spriteWidth, spriteHeight),
                    color: prev.color,
                  }))
                }
              >
                {preset.label}
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <Field>
              <FieldLabel>Columns</FieldLabel>
              <StudioNumberInput
                value={layoutConfig.columns}
                onValueChange={(v) =>
                  setLayoutConfig((prev) => ({ ...prev, columns: Math.max(0, Math.min(64, Math.round(v))) }))
                }
                min={0}
                max={64}
                step={1}
                showSteppers
                aria-label="Layout columns"
              />
            </Field>
            <Field>
              <FieldLabel>Column Gutter</FieldLabel>
              <StudioNumberInput
                value={layoutConfig.columnGutter}
                onValueChange={(v) =>
                  setLayoutConfig((prev) => ({ ...prev, columnGutter: Math.max(0, Math.round(v)) }))
                }
                min={0}
                max={spriteWidth}
                step={1}
                suffix="px"
                showSteppers
                aria-label="Column gutter in pixels"
              />
            </Field>
            <Field>
              <FieldLabel>Rows</FieldLabel>
              <StudioNumberInput
                value={layoutConfig.rows}
                onValueChange={(v) =>
                  setLayoutConfig((prev) => ({ ...prev, rows: Math.max(0, Math.min(64, Math.round(v))) }))
                }
                min={0}
                max={64}
                step={1}
                showSteppers
                aria-label="Layout rows"
              />
            </Field>
            <Field>
              <FieldLabel>Row Gutter</FieldLabel>
              <StudioNumberInput
                value={layoutConfig.rowGutter}
                onValueChange={(v) =>
                  setLayoutConfig((prev) => ({ ...prev, rowGutter: Math.max(0, Math.round(v)) }))
                }
                min={0}
                max={spriteHeight}
                step={1}
                suffix="px"
                showSteppers
                aria-label="Row gutter in pixels"
              />
            </Field>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {(
              [
                ['marginTop', 'Top'],
                ['marginRight', 'Right'],
                ['marginBottom', 'Bottom'],
                ['marginLeft', 'Left'],
              ] as const
            ).map(([key, label]) => (
              <Field key={key}>
                <FieldLabel>{label}</FieldLabel>
                <StudioNumberInput
                  value={layoutConfig[key]}
                  onValueChange={(v) =>
                    setLayoutConfig((prev) => ({ ...prev, [key]: Math.max(0, Math.round(v)) }))
                  }
                  min={0}
                  max={Math.max(spriteWidth, spriteHeight)}
                  step={1}
                  aria-label={`${label} margin in pixels`}
                />
              </Field>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/25 p-2.5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <CustomCheckbox
                  id="guide-layout-clear-existing"
                  checked={clearExisting}
                  onCheckedChange={setClearExisting}
                />
                <label
                  htmlFor="guide-layout-clear-existing"
                  className="text-xs text-foreground select-none cursor-pointer"
                >
                  Clear existing guides
                </label>
              </div>
              <ColorSwatchField
                value={color}
                onChange={setColor}
                presets={GUIDE_COLOR_PRESETS}
                label="Layout guide color"
                className="h-7 w-32"
              />
              <span className="text-[11px] font-mono text-muted-foreground">
                Generates {previewLayoutGuides.length} guide
                {previewLayoutGuides.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="flex h-[116px] w-[184px] shrink-0 items-center justify-center rounded border border-border bg-zinc-950/90 p-1">
              <svg
                width={previewBoxW}
                height={previewBoxH}
                viewBox={`0 0 ${Math.max(1, spriteWidth)} ${Math.max(1, spriteHeight)}`}
                aria-hidden="true"
                className="overflow-visible rounded-[1px] border border-zinc-700 bg-zinc-900"
              >
                {previewLayoutGuides.map((g) =>
                  g.orientation === 'vertical' ? (
                    <line
                      key={g.id}
                      x1={g.position}
                      y1={0}
                      x2={g.position}
                      y2={spriteHeight}
                      stroke={g.color || DEFAULT_GUIDE_COLOR}
                      strokeWidth={Math.max(spriteWidth, spriteHeight) / 140}
                    />
                  ) : (
                    <line
                      key={g.id}
                      x1={0}
                      y1={g.position}
                      x2={spriteWidth}
                      y2={g.position}
                      stroke={g.color || DEFAULT_GUIDE_COLOR}
                      strokeWidth={Math.max(spriteWidth, spriteHeight) / 140}
                    />
                  )
                )}
              </svg>
            </div>
          </div>
        </TabsPanel>
      </Tabs>
    </ModalShell>
  );
};
