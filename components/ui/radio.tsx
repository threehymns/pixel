import * as React from "react";
import {
  Radio as PrimitiveRadio,
  RadioGroup as PrimitiveRadioGroup,
  RadioIndicator as PrimitiveRadioIndicator,
  createRadioGroupController,
} from "@ui-sdk/react/radio";
import { cn } from "../../lib/utils";

function RadioGroup<T extends string = string>({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof PrimitiveRadioGroup<T>>) {
  return (
    <PrimitiveRadioGroup<T>
      className={cn("flex flex-col gap-1.5", className)}
      {...props}
    />
  );
}

function Radio({
  className,
  ...props
}: React.ComponentPropsWithRef<typeof PrimitiveRadio>) {
  return (
    <PrimitiveRadio
      className={cn(
        "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border-strong bg-background text-primary transition-colors hover:border-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-45 data-[checked]:border-primary cursor-pointer",
        className
      )}
      {...props}
    />
  );
}

function RadioIndicator({
  className,
  children,
  ...props
}: React.ComponentPropsWithRef<typeof PrimitiveRadioIndicator>) {
  return (
    <PrimitiveRadioIndicator
      className={cn("flex items-center justify-center text-primary", className)}
      {...props}
    >
      {children ?? <span className="h-2 w-2 rounded-full bg-primary" />}
    </PrimitiveRadioIndicator>
  );
}

export {
  Radio,
  RadioGroup,
  RadioIndicator,
  createRadioGroupController,
};
