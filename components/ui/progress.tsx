import * as React from "react";
import {
  Progress as PrimitiveProgress,
  ProgressIndicator as PrimitiveProgressIndicator,
  ProgressLabel as PrimitiveProgressLabel,
  ProgressTrack as PrimitiveProgressTrack,
  ProgressValue as PrimitiveProgressValue,
} from "@ui-sdk/react/progress";
import { cn } from "../../lib/utils";

const Progress = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveProgress>
>(({ className, ...props }, ref) => (
  <PrimitiveProgress
    ref={ref}
    className={cn("flex w-full flex-col gap-1.5", className)}
    {...props}
  />
));
Progress.displayName = "Progress";

const ProgressLabel = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveProgressLabel>
>(({ className, ...props }, ref) => (
  <PrimitiveProgressLabel
    ref={ref}
    className={cn("text-xs font-medium text-foreground", className)}
    {...props}
  />
));
ProgressLabel.displayName = "ProgressLabel";

const ProgressValue = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveProgressValue>
>(({ className, ...props }, ref) => (
  <PrimitiveProgressValue
    ref={ref}
    className={cn("text-[11px] font-mono tabular-nums text-muted-foreground", className)}
    {...props}
  />
));
ProgressValue.displayName = "ProgressValue";

const ProgressTrack = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveProgressTrack>
>(({ className, ...props }, ref) => (
  <PrimitiveProgressTrack
    ref={ref}
    className={cn(
      "relative h-1.5 w-full overflow-hidden rounded-full bg-secondary border border-border",
      className
    )}
    {...props}
  />
));
ProgressTrack.displayName = "ProgressTrack";

const ProgressIndicator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveProgressIndicator>
>(({ className, ...props }, ref) => (
  <PrimitiveProgressIndicator
    ref={ref}
    className={cn(
      "h-full rounded-full bg-primary transition-[width] duration-150 ease-out data-[indeterminate]:w-1/3 data-[indeterminate]:animate-pulse",
      className
    )}
    {...props}
  />
));
ProgressIndicator.displayName = "ProgressIndicator";

export {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
};
