import * as React from "react";
import {
  Resizable as PrimitiveResizable,
  ResizableHandle as PrimitiveResizableHandle,
  ResizablePanel as PrimitiveResizablePanel,
  createResizableController,
} from "@ui-sdk/react/resizable";
import { cn } from "../../lib/utils";

const Resizable = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveResizable>
>(({ className, ...props }, ref) => (
  <PrimitiveResizable
    ref={ref}
    className={cn(
      "flex h-full w-full min-h-0 min-w-0 data-[orientation=vertical]:flex-col",
      className
    )}
    {...props}
  />
));
Resizable.displayName = "Resizable";

const ResizablePanel = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveResizablePanel>
>(({ className, ...props }, ref) => (
  <PrimitiveResizablePanel
    ref={ref}
    className={cn("min-h-0 min-w-0 overflow-hidden", className)}
    {...props}
  />
));
ResizablePanel.displayName = "ResizablePanel";

const ResizableHandle = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveResizableHandle>
>(({ className, ...props }, ref) => (
  <PrimitiveResizableHandle
    ref={ref}
    className={cn(
      "relative shrink-0 bg-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[orientation=horizontal]:w-[2px] data-[orientation=horizontal]:h-full data-[orientation=vertical]:h-[2px] data-[orientation=vertical]:w-full data-[hovering]:bg-primary/80 data-[dragging]:bg-primary data-[disabled]:cursor-default data-[disabled]:opacity-50 after:absolute after:inset-0 data-[orientation=horizontal]:after:-inset-x-1.5 data-[orientation=vertical]:after:-inset-y-1.5",
      className
    )}
    {...props}
  />
));
ResizableHandle.displayName = "ResizableHandle";

export {
  Resizable,
  ResizableHandle,
  ResizablePanel,
  createResizableController,
};
