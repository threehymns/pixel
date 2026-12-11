import React from "react";
import { Toggle } from "./ui/toggle";
import { ToolbarButton } from "./ui/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "./ui/tooltip";
import { cn } from "../lib/utils";

export interface ToolButtonProps {
  active?: boolean;
  mode?: "toggle" | "action";
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  tooltipSide?: "top" | "right" | "bottom" | "left";
  className?: string;
}

export const ToolButton: React.FC<ToolButtonProps> = ({
  active = false,
  mode = "toggle",
  onClick,
  icon,
  label,
  shortcut,
  disabled = false,
  tooltipSide = "right",
  className = "",
}) => {
  const triggerControl =
    mode === "action" ? (
      <ToolbarButton
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={cn(
          "h-7 w-7 p-0 text-muted-foreground hover:bg-accent hover:text-foreground",
          className
        )}
      />
    ) : (
      <Toggle
        pressed={active}
        onPressedChange={() => onClick()}
        variant="solid"
        size="icon-sm"
        disabled={disabled}
        aria-label={label}
        className={cn("h-7 w-7", className)}
      />
    );

  return (
    <Tooltip>
      <TooltipTrigger render={triggerControl}>{icon}</TooltipTrigger>
      <TooltipContent side={tooltipSide} sideOffset={8}>
        <span>{label}</span>
        {shortcut && <TooltipShortcut>{shortcut}</TooltipShortcut>}
      </TooltipContent>
    </Tooltip>
  );
};
