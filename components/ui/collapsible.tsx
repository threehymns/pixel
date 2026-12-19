import * as React from "react";
import {
  Collapsible as PrimitiveCollapsible,
  CollapsiblePanel as PrimitiveCollapsiblePanel,
  CollapsibleTrigger as PrimitiveCollapsibleTrigger,
  createCollapsibleController,
} from "@ui-sdk/react/collapsible";
import { cn } from "../../lib/utils";

const Collapsible = PrimitiveCollapsible;

const CollapsibleTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveCollapsibleTrigger>
>(({ className, ...props }, ref) => (
  <PrimitiveCollapsibleTrigger
    ref={ref}
    className={cn(
      "flex w-full cursor-pointer items-center justify-between gap-2 text-left text-xs font-medium text-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45",
      className
    )}
    {...props}
  />
));
CollapsibleTrigger.displayName = "CollapsibleTrigger";

const CollapsiblePanel = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveCollapsiblePanel>
>(({ className, ...props }, ref) => (
  <PrimitiveCollapsiblePanel
    ref={ref}
    className={cn("overflow-hidden", className)}
    {...props}
  />
));
CollapsiblePanel.displayName = "CollapsiblePanel";

export {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
  createCollapsibleController,
};
