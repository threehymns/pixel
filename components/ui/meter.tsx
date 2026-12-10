import * as React from "react";
import {
  Meter as PrimitiveMeter,
  MeterIndicator as PrimitiveMeterIndicator,
  MeterLabel as PrimitiveMeterLabel,
  MeterTrack as PrimitiveMeterTrack,
  MeterValue as PrimitiveMeterValue,
} from "@ui-sdk/react/meter";
import { cn } from "../../lib/utils";

type MeterProps = Omit<Parameters<typeof PrimitiveMeter>[0], "className"> & {
  className?: string;
};

const Meter: React.FC<MeterProps> = ({ className, value, ...props }) => (
  <PrimitiveMeter
    {...props}
    value={value}
    className={cn("flex w-full flex-col gap-1.5", className)}
  />
);
Meter.displayName = "Meter";

const MeterLabel = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveMeterLabel>
>(({ className, ...props }, ref) => (
  <PrimitiveMeterLabel
    ref={ref}
    className={cn("text-xs font-medium text-foreground", className)}
    {...props}
  />
));
MeterLabel.displayName = "MeterLabel";

const MeterValue = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveMeterValue>
>(({ className, ...props }, ref) => (
  <PrimitiveMeterValue
    ref={ref}
    className={cn("text-[11px] font-mono tabular-nums text-muted-foreground", className)}
    {...props}
  />
));
MeterValue.displayName = "MeterValue";

const MeterTrack = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveMeterTrack>
>(({ className, ...props }, ref) => (
  <PrimitiveMeterTrack
    ref={ref}
    className={cn(
      "relative h-1.5 w-full overflow-hidden rounded-full border border-border bg-secondary",
      className
    )}
    {...props}
  />
));
MeterTrack.displayName = "MeterTrack";

const MeterIndicator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveMeterIndicator>
>(({ className, ...props }, ref) => (
  <PrimitiveMeterIndicator
    ref={ref}
    className={cn(
      "h-full rounded-full bg-primary transition-[width,background-color] duration-150 data-[status=suboptimum]:bg-amber-500 data-[status=even-less-good]:bg-destructive",
      className
    )}
    {...props}
  />
));
MeterIndicator.displayName = "MeterIndicator";

export { Meter, MeterIndicator, MeterLabel, MeterTrack, MeterValue };
