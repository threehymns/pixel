import * as React from "react";
import { ArrowRightLeft } from "lucide-react";
import { ModalShell } from "../ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Button, IconButton } from "../ui/button";
import { ColorSwatchField } from "../ui/color-picker";
import { StudioNumberInput } from "../ui/number-input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "../ui/segmented-control";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { toast } from "../ui/toast";
import {
  interpolateColorRamp,
  type RampInterpolationSpace,
} from "../../utils/paletteUtils";

export interface PaletteNameDialogProps {
  open: boolean;
  mode: "create" | "rename";
  initialName: string;
  onClose: () => void;
  onSubmit: (name: string) => void;
}

export const PaletteNameDialog: React.FC<PaletteNameDialogProps> = ({
  open,
  mode,
  initialName,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = React.useState(initialName);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setName(initialName);
      setError(null);
    }
  }, [open, initialName]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a palette name.");
      return;
    }
    onSubmit(trimmed);
    onClose();
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={mode === "create" ? "New Palette" : "Rename Palette"}
      subtitle={
        mode === "create"
          ? "Create a new palette starting with your current primary and secondary colors."
          : "Update the display name for the active palette."
      }
      maxWidthClassName="max-w-xs"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="palette-name-form"
          >
            {mode === "create" ? "Create" : "Save"}
          </Button>
        </>
      }
    >
      <form id="palette-name-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
        <Field invalid={Boolean(error)}>
          <FieldLabel>Palette Name</FieldLabel>
          <Input
            value={name}
            onValueChange={(next) => {
              setName(next);
              if (error) setError(null);
            }}
            placeholder="e.g. Retro Forest 16"
            autoFocus
          />
          {error && <FieldError>{error}</FieldError>}
        </Field>
      </form>
    </ModalShell>
  );
};

export type GradientApplyMode = "append" | "ramp";

export interface GradientRampDialogProps {
  open: boolean;
  defaultFrom: string;
  defaultTo: string;
  palette: string[];
  onClose: () => void;
  onApply: (colors: string[], mode: GradientApplyMode) => void;
}

export const GradientRampDialog: React.FC<GradientRampDialogProps> = ({
  open,
  defaultFrom,
  defaultTo,
  palette,
  onClose,
  onApply,
}) => {
  const [fromColor, setFromColor] = React.useState(defaultFrom);
  const [toColor, setToColor] = React.useState(defaultTo);
  const [steps, setSteps] = React.useState(6);
  const [space, setSpace] = React.useState<RampInterpolationSpace>("oklch");
  const [applyMode, setApplyMode] = React.useState<GradientApplyMode>("append");

  React.useEffect(() => {
    if (open) {
      setFromColor(defaultFrom);
      setToColor(defaultTo);
    }
  }, [open, defaultFrom, defaultTo]);

  const previewColors = React.useMemo(
    () => interpolateColorRamp(fromColor, toColor, steps, space),
    [fromColor, toColor, steps, space]
  );

  const handleApply = () => {
    onApply(previewColors, applyMode);
    onClose();
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Generate Gradient Ramp"
      subtitle="Interpolate perceptually uniform steps between two colors."
      maxWidthClassName="max-w-sm"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" onClick={handleApply}>
            {applyMode === "append" ? `Append ${previewColors.length} Colors` : "Set Shading Ramp"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <Field>
            <FieldLabel>Start Color</FieldLabel>
            <ColorSwatchField
              value={fromColor}
              onChange={setFromColor}
              palette={palette}
              label="Gradient start color"
              className="w-full"
            />
          </Field>
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  variant="ghost"
                  size="sm"
                  aria-label="Swap start and end colors"
                  className="mb-0.5 h-8 w-8 text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setFromColor(toColor);
                    setToColor(fromColor);
                  }}
                />
              }
            >
              <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>Swap start &amp; end colors</TooltipContent>
          </Tooltip>
          <Field>
            <FieldLabel>End Color</FieldLabel>
            <ColorSwatchField
              value={toColor}
              onChange={setToColor}
              palette={palette}
              label="Gradient end color"
              className="w-full"
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel>Steps</FieldLabel>
            <StudioNumberInput
              value={steps}
              onValueChange={(next) => setSteps(Math.max(2, Math.min(32, Math.round(next))))}
              min={2}
              max={32}
              step={1}
              showSteppers
              aria-label="Gradient step count"
            />
          </Field>

          <Field>
            <FieldLabel>Color Space</FieldLabel>
            <SegmentedControl<RampInterpolationSpace>
              aria-label="Interpolation color space"
              value={space}
              onValueChange={(next) => {
                if (next) setSpace(next);
              }}
              className="h-8"
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="oklch" className="px-1.5 text-[11px]">
                OKLCH
              </SegmentedControlItem>
              <SegmentedControlItem value="oklab" className="px-1.5 text-[11px]">
                Oklab
              </SegmentedControlItem>
              <SegmentedControlItem value="srgb" className="px-1.5 text-[11px]">
                sRGB
              </SegmentedControlItem>
            </SegmentedControl>
          </Field>
        </div>

        <Field>
          <FieldLabel>Destination</FieldLabel>
          <SegmentedControl<GradientApplyMode>
            aria-label="Gradient destination"
            value={applyMode}
            onValueChange={(next) => {
              if (next) setApplyMode(next);
            }}
            className="h-8"
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="append" className="text-[11px]">
              Append to Palette
            </SegmentedControlItem>
            <SegmentedControlItem value="ramp" className="text-[11px]">
              Set Shading Ramp
            </SegmentedControlItem>
          </SegmentedControl>
        </Field>

        <Field>
          <FieldLabel>Preview</FieldLabel>
          <div className="flex h-8 w-full overflow-hidden rounded-md border border-border-strong">
            {previewColors.map((hex, i) => {
              const upper = hex.toUpperCase();
              return (
                <button
                  key={`${hex}-${i}`}
                  type="button"
                  aria-label={`Copy ${upper}`}
                  title={`Copy ${upper}`}
                  style={{ backgroundColor: hex }}
                  onClick={() => {
                    if (typeof navigator !== "undefined" && navigator.clipboard) {
                      navigator.clipboard.writeText(upper).catch(() => {});
                    }
                    toast.info(`Copied ${upper}`);
                  }}
                  className="h-full flex-1 cursor-pointer transition-transform hover:z-10 hover:scale-y-110 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground"
                />
              );
            })}
          </div>
          <FieldDescription>
            Click any step to copy its hex value. OKLCH preserves chroma along hue shifts; Oklab avoids muddy midtones.
          </FieldDescription>
        </Field>
      </div>
    </ModalShell>
  );
};
