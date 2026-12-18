import * as React from "react";
import {
  Listbox as PrimitiveListbox,
  ListboxGroup as PrimitiveListboxGroup,
  ListboxGroupLabel as PrimitiveListboxGroupLabel,
  ListboxItem as PrimitiveListboxItem,
  ListboxItemIcon as PrimitiveListboxItemIcon,
  ListboxItemIndicator as PrimitiveListboxItemIndicator,
  ListboxSeparator as PrimitiveListboxSeparator,
  createListboxController,
} from "@ui-sdk/react/listbox";
import { cn } from "../../lib/utils";

function Listbox<T = string, Multiple extends boolean = false>({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof PrimitiveListbox<T, Multiple>>) {
  return (
    <PrimitiveListbox<T, Multiple>
      className={cn(
        "flex flex-col gap-0.5 outline-none data-[orientation=horizontal]:flex-row data-[orientation=horizontal]:items-center data-[orientation=horizontal]:gap-1.5",
        className
      )}
      {...props}
    />
  );
}

const ListboxGroup = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveListboxGroup>
>(({ className, ...props }, ref) => (
  <PrimitiveListboxGroup
    ref={ref}
    className={cn("flex flex-col gap-0.5", className)}
    {...props}
  />
));
ListboxGroup.displayName = "ListboxGroup";

const ListboxGroupLabel = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveListboxGroupLabel>
>(({ className, ...props }, ref) => (
  <PrimitiveListboxGroupLabel
    ref={ref}
    className={cn(
      "px-2 pb-1 pt-0.5 text-[11px] font-medium text-muted-foreground select-none",
      className
    )}
    {...props}
  />
));
ListboxGroupLabel.displayName = "ListboxGroupLabel";

const ListboxSeparator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveListboxSeparator>
>(({ className, ...props }, ref) => (
  <PrimitiveListboxSeparator
    ref={ref}
    className={cn("mx-1 my-1.5 h-px bg-border", className)}
    {...props}
  />
));
ListboxSeparator.displayName = "ListboxSeparator";

function ListboxItem<T = string>({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof PrimitiveListboxItem<T>>) {
  return (
    <PrimitiveListboxItem<T>
      className={cn(
        "flex h-7 w-full cursor-pointer select-none items-center justify-between gap-2 rounded-md px-2 text-xs text-foreground/85 outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[highlighted]:bg-accent data-[highlighted]:text-foreground data-[selected]:bg-primary/15 data-[selected]:font-medium data-[selected]:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
        className
      )}
      {...props}
    />
  );
}

const ListboxItemIndicator = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveListboxItemIndicator>
>(({ className, ...props }, ref) => (
  <PrimitiveListboxItemIndicator
    ref={ref}
    className={cn("flex shrink-0 items-center justify-center text-primary", className)}
    {...props}
  />
));
ListboxItemIndicator.displayName = "ListboxItemIndicator";

const ListboxItemIcon = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<typeof PrimitiveListboxItemIcon>
>(({ className, ...props }, ref) => (
  <PrimitiveListboxItemIcon
    ref={ref}
    className={cn("flex shrink-0 items-center justify-center text-muted-foreground", className)}
    {...props}
  />
));
ListboxItemIcon.displayName = "ListboxItemIcon";

export {
  Listbox,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxItemIcon,
  ListboxItemIndicator,
  ListboxSeparator,
  createListboxController,
};
