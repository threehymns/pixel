import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@ui-sdk/react/command';
import { ProjectTabItem } from '../hooks/useProject';
import {
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FilePlus,
  Home,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Save,
  Search,
  Sliders,
  X,
} from './Icons';
import { Tabs, TabsList, TabsTab } from './ui/tabs';
import { IconButton } from './ui/button';
import { Input } from './ui/input';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuShortcut,
  createMenuController,
} from './ui/menu';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import {
  PrimitiveScrollArea,
  PrimitiveScrollAreaContent,
  PrimitiveScrollAreaScrollbar,
  PrimitiveScrollAreaThumb,
  PrimitiveScrollAreaViewport,
} from './ui/scroll-area';
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from './ui/tooltip';
import { toast } from './ui/toast';
import { cn } from '../lib/utils';
import { extractDroppedFiles, isFileDragEvent } from '../utils/fileDrop';
import { DocTabOrder, DocTabOrderItem } from './document/doc-tab-order-react';
import { confirmCloseSingleTab, confirmCloseTabs } from './document/confirmTabClose';
import {
  computeRevealScrollLeft,
  findMovedTab,
  formatTabSubtitle,
  getPinBounds,
  getTabDisplayMeta,
  reorderOrderWithPins,
  splitTabFilename,
} from './document/tabStripUtils';

interface DocTabMenuPayload {
  tabId: string;
}

export interface TabStripProps {
  tabs: ProjectTabItem[];
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onCloseProject: (id: string) => void;
  onCloseOtherProjects?: (keepId: string) => void;
  onCloseProjectsToRight?: (anchorId: string) => void;
  onCloseSavedProjects?: () => void;
  onCloseAllProjects?: () => void;
  onDuplicateProject?: (id: string) => void;
  onRenameProject?: (id: string, nextTitle: string) => void;
  onTogglePinProject?: (id: string) => void;
  onReorderProjects?: (fromId: string, targetIndex: number) => void;
  onSaveProject?: (targetProjectId?: string) => void;
  onOpenSpriteProperties?: (targetProjectId?: string) => void;
  onNewProject: () => void;
  onDropFiles?: (files: File[]) => void;
  newProjectShortcut?: string;
  closeTabShortcut?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface InlineTabRenameInputProps {
  initialTitle: string;
  onCommit: (nextTitle: string) => void;
  onCancel: () => void;
}

const InlineTabRenameInput: React.FC<InlineTabRenameInputProps> = ({
  initialTitle,
  onCommit,
  onCancel,
}) => {
  const [draft, setDraft] = useState(initialTitle);
  const inputRef = useRef<HTMLInputElement>(null);
  const finishedRef = useRef(false);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const { base } = splitTabFilename(initialTitle);
    const end = base.length > 0 ? base.length : initialTitle.length;
    try {
      el.setSelectionRange(0, end);
    } catch {
      el.select();
    }
  }, [initialTitle]);

  const commit = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const trimmed = draft.trim();
    if (trimmed && trimmed !== initialTitle) {
      onCommit(trimmed);
    } else {
      onCancel();
    }
  };

  const cancel = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onCancel();
  };

  return (
    <Input
      ref={inputRef}
      data-tab-action=""
      aria-label="Rename document"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancel();
        }
      }}
      className="h-5 min-w-[72px] flex-1 rounded-none border-primary bg-background px-1 py-0 text-[11px] font-medium focus-visible:ring-1"
    />
  );
};

export const TabStrip: React.FC<TabStripProps> = ({
  tabs,
  activeProjectId,
  onSelectProject,
  onCloseProject,
  onCloseOtherProjects,
  onCloseProjectsToRight,
  onCloseSavedProjects,
  onCloseAllProjects,
  onDuplicateProject,
  onRenameProject,
  onTogglePinProject,
  onReorderProjects,
  onSaveProject,
  onOpenSpriteProperties,
  onNewProject,
  onDropFiles,
  newProjectShortcut,
  closeTabShortcut,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const middleDownIdRef = useRef<string | null>(null);
  const tabsRef = useRef(tabs);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [lockedTabWidth, setLockedTabWidth] = useState<number | null>(null);
  const [docTabMenu] = useState(() => createMenuController<DocTabMenuPayload>());

  useLayoutEffect(() => {
    tabsRef.current = tabs;
  });

  // React's synthetic wheel listener is passive, so preventDefault must attach natively.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (e: WheelEvent) => {
      if (e.shiftKey || e.deltaY === 0) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      if (viewport.scrollWidth <= viewport.clientWidth) return;
      viewport.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      viewport.removeEventListener('wheel', onWheel);
    };
  }, []);

  useEffect(() => {
    if (!isFileDragOver) return;
    const clear = () => setIsFileDragOver(false);
    window.addEventListener('drop', clear);
    window.addEventListener('dragend', clear);
    return () => {
      window.removeEventListener('drop', clear);
      window.removeEventListener('dragend', clear);
    };
  }, [isFileDragOver]);

  // Minimal horizontal reveal keeps ancestor containers from scrolling.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || activeProjectId === 'home') return;
    const activeEl = viewport.querySelector<HTMLElement>(
      `[data-doc-tab="${CSS.escape ? CSS.escape(activeProjectId) : activeProjectId}"]`
    );
    if (!activeEl) return;
    const nextLeft = computeRevealScrollLeft(
      viewport.clientWidth,
      viewport.scrollLeft,
      activeEl.offsetLeft,
      activeEl.offsetWidth,
      20
    );
    if (nextLeft === null) return;
    viewport.scrollTo({
      left: nextLeft,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [activeProjectId, tabs.length]);

  const handleDragEnter = (e: React.DragEvent) => {
    if (!onDropFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsFileDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!onDropFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!isFileDragOver) setIsFileDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsFileDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!onDropFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsFileDragOver(false);
    const files = extractDroppedFiles(e);
    if (files.length > 0) {
      onDropFiles(files);
    }
  };

  const requestCloseSingle = async (tab: ProjectTabItem, lockFromEl?: HTMLElement | null) => {
    if (tab.isDirty) {
      const ok = await confirmCloseSingleTab(tab);
      if (!ok) return;
    }
    if (lockFromEl && !tab.isPinned) {
      setLockedTabWidth(lockFromEl.getBoundingClientRect().width);
    }
    if (renamingId === tab.id) setRenamingId(null);
    onCloseProject(tab.id);
  };

  const requestCloseOthers = async (keepId: string) => {
    if (!onCloseOtherProjects) return;
    const targets = tabsRef.current.filter((t) => t.id !== keepId && !t.isPinned);
    if (targets.length === 0) return;
    const ok = await confirmCloseTabs(targets, 'Close other tabs');
    if (ok) onCloseOtherProjects(keepId);
  };

  const requestCloseToRight = async (anchorId: string) => {
    if (!onCloseProjectsToRight) return;
    const idx = tabsRef.current.findIndex((t) => t.id === anchorId);
    if (idx === -1) return;
    const targets = tabsRef.current.slice(idx + 1).filter((t) => !t.isPinned);
    if (targets.length === 0) return;
    const ok = await confirmCloseTabs(targets, 'Close tabs to the right');
    if (ok) onCloseProjectsToRight(anchorId);
  };

  const requestCloseAll = async () => {
    if (!onCloseAllProjects) return;
    const targets = tabsRef.current.filter((t) => !t.isPinned);
    if (targets.length === 0) return;
    const ok = await confirmCloseTabs(targets, 'Close all open tabs');
    if (ok) onCloseAllProjects();
  };

  const stepScroll = (direction: -1 | 1) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const step = Math.max(140, Math.round(viewport.clientWidth * 0.6));
    viewport.scrollBy({
      left: direction * step,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  const handleCopyFilename = (title: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(title).then(
        () => toast.success(`Copied "${title}"`),
        () => toast.error('Could not copy filename.')
      );
    }
  };

  const tabById = new Map<string, ProjectTabItem>();
  const tabIds: string[] = [];
  let hasUnpinned = false;
  let hasSavedUnpinned = false;
  for (let i = 0; i < tabs.length; i++) {
    const t = tabs[i];
    tabById.set(t.id, t);
    tabIds.push(t.id);
    if (!t.isPinned) {
      hasUnpinned = true;
      if (!t.isDirty) hasSavedUnpinned = true;
    }
  }

  const handleReorderChange = (rawNextOrder: string[]) => {
    if (!onReorderProjects) return;
    const sanitized = reorderOrderWithPins(tabsRef.current, rawNextOrder);
    const moved = findMovedTab(tabIds, sanitized);
    if (moved) {
      onReorderProjects(moved.fromId, moved.targetIndex);
    }
  };

  const isHomeActive = activeProjectId === 'home';

  return (
    <>
      <Tabs
        value={activeProjectId}
        onValueChange={(next) => {
          if (next) onSelectProject(next);
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onPointerLeave={() => {
          if (lockedTabWidth !== null) setLockedTabWidth(null);
        }}
        className="relative flex h-8 shrink-0 items-stretch overflow-visible border-b border-border bg-background select-none"
      >
        <TabsList
          aria-label="Open projects"
          className="flex h-full min-w-0 flex-1 items-stretch gap-0 border-b-0 bg-transparent"
        >
          <Tooltip delay={500}>
            <TooltipTrigger
              render={
                <TabsTab
                  value="home"
                  aria-label="Home"
                  className={cn(
                    'relative flex h-full w-9 shrink-0 items-center justify-center rounded-none border-r border-border p-0 transition-colors',
                    isHomeActive
                      ? 'z-10 -mb-px bg-canvas pb-px text-primary hover:text-primary'
                      : 'bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                  )}
                />
              }
            >
              {isHomeActive && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-primary"
                />
              )}
              <Home size={13} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="bottom">Home</TooltipContent>
          </Tooltip>

          <PrimitiveScrollArea
            type="hover"
            className="relative flex h-full min-w-0 flex-1 items-stretch overflow-hidden"
          >
            {(sa) => (
              <>
                <PrimitiveScrollAreaViewport
                  ref={viewportRef}
                  className="flex h-full w-full items-stretch overflow-x-auto overflow-y-hidden outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  onDoubleClick={(e) => {
                    if ((e.target as HTMLElement).closest('[data-doc-tab], button, [role="tab"], input')) {
                      return;
                    }
                    onNewProject();
                  }}
                >
                  <PrimitiveScrollAreaContent className="flex h-full min-w-full items-stretch">
                    <DocTabOrder
                      value={tabIds}
                      disabled={!onReorderProjects || renamingId !== null}
                      onValueChange={handleReorderChange}
                      className="flex h-full items-stretch"
                    >
                      {({ order }) =>
                        order.map((tabId, index) => {
                          const tab = tabById.get(tabId);
                          if (!tab) return null;
                          const isActive = tab.id === activeProjectId;
                          const isDirty = tab.isDirty;
                          const isPinned = Boolean(tab.isPinned);
                          const isRenaming = renamingId === tab.id;
                          const { base, ext } = splitTabFilename(tab.title);
                          const { shortMode } = getTabDisplayMeta(tab);
                          const subtitle = formatTabSubtitle(tab);
                          const bounds = getPinBounds(tabs, tab.id);
                          const pinnedBoundary =
                            isPinned && index < order.length - 1 && !tabById.get(order[index + 1])?.isPinned;

                          return (
                            <DocTabOrderItem
                              key={tab.id}
                              value={tab.id}
                              label={tab.title}
                              disabled={!onReorderProjects || isRenaming}
                              style={
                                !isPinned && lockedTabWidth !== null
                                  ? { width: `${Math.round(lockedTabWidth)}px`, flex: '0 0 auto' }
                                  : undefined
                              }
                              onMouseDown={(e) => {
                                if (e.button === 1) {
                                  e.preventDefault();
                                  middleDownIdRef.current = tab.id;
                                }
                              }}
                              onAuxClick={(e) => {
                                if (e.button === 1) {
                                  e.preventDefault();
                                  const matched = middleDownIdRef.current === tab.id;
                                  middleDownIdRef.current = null;
                                  if (matched && !isPinned) {
                                    void requestCloseSingle(tab, e.currentTarget);
                                  }
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                docTabMenu.open({
                                  payload: { tabId: tab.id },
                                  anchor: { x: e.clientX, y: e.clientY },
                                });
                              }}
                              className={cn(
                                'group relative flex h-full shrink-0 items-center rounded-none border-r border-border transition-colors',
                                pinnedBoundary && 'border-r-border-strong',
                                isPinned
                                  ? 'min-w-[82px] max-w-[136px] px-1.5 gap-1'
                                  : 'min-w-[116px] max-w-[216px] px-2 gap-1',
                                isActive
                                  ? 'z-10 -mb-px bg-card pb-px text-foreground'
                                  : 'bg-background text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                              )}
                            >
                              {isActive && (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-primary"
                                />
                              )}

                              {isPinned && onTogglePinProject && (
                                <button
                                  type="button"
                                  data-tab-action=""
                                  aria-label={`Unpin ${tab.title}`}
                                  tabIndex={isActive ? 0 : -1}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onTogglePinProject(tab.id);
                                  }}
                                  className="relative flex h-4 w-4 shrink-0 items-center justify-center rounded-none text-primary/80 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer"
                                >
                                  <Pin
                                    size={11}
                                    aria-hidden="true"
                                    className="transition-opacity group-hover:opacity-0"
                                  />
                                  <PinOff
                                    size={11}
                                    aria-hidden="true"
                                    className="absolute opacity-0 transition-opacity group-hover:opacity-100"
                                  />
                                </button>
                              )}

                              {isRenaming && onRenameProject ? (
                                <InlineTabRenameInput
                                  initialTitle={tab.title}
                                  onCommit={(nextTitle) => {
                                    onRenameProject(tab.id, nextTitle);
                                    setRenamingId(null);
                                  }}
                                  onCancel={() => setRenamingId(null)}
                                />
                              ) : (
                                <Tooltip delay={500} disabled={isRenaming}>
                                  <TooltipTrigger
                                    render={
                                      <TabsTab
                                        value={tab.id}
                                        onDoubleClick={(e) => {
                                          if (!onRenameProject) return;
                                          e.stopPropagation();
                                          setRenamingId(tab.id);
                                        }}
                                        onKeyDown={(e) => {
                                          if (!onReorderProjects || !e.altKey) return;
                                          if (e.key === 'ArrowLeft' && index > bounds.min) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            onReorderProjects(tab.id, index - 1);
                                          } else if (e.key === 'ArrowRight' && index < bounds.max) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            onReorderProjects(tab.id, index + 1);
                                          }
                                        }}
                                        className={cn(
                                          'flex h-full min-w-0 flex-1 items-center justify-start gap-1.5 rounded-none px-0.5 py-0 text-[11.5px] leading-none hover:text-inherit',
                                          isActive
                                            ? 'font-semibold text-foreground'
                                            : 'font-normal text-muted-foreground group-hover:text-foreground'
                                        )}
                                      />
                                    }
                                  >
                                    <span className="flex min-w-0 items-baseline">
                                      <span className="truncate">{base}</span>
                                      {ext && (
                                        <span className="shrink-0 opacity-60">{ext}</span>
                                      )}
                                    </span>
                                    {shortMode && !isPinned && (
                                      <span className="shrink-0 font-mono text-[9px] tracking-wider text-muted-foreground/75">
                                        {shortMode}
                                      </span>
                                    )}
                                  </TooltipTrigger>
                                  <TooltipContent
                                    side="bottom"
                                    className="flex-col items-start gap-0.5 px-2.5 py-1.5"
                                  >
                                    <span className="max-w-[260px] break-all text-[11px] font-semibold text-foreground">
                                      {tab.title}
                                    </span>
                                    {subtitle && (
                                      <span className="text-[10px] font-normal tabular-nums text-muted-foreground">
                                        {subtitle}
                                      </span>
                                    )}
                                    <span className="text-[10px] font-normal text-muted-foreground/70">
                                      {isPinned
                                        ? 'Double-click to rename'
                                        : 'Double-click to rename · Middle-click to close'}
                                    </span>
                                  </TooltipContent>
                                </Tooltip>
                              )}

                              {!isRenaming && (
                                <div className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                                  {isDirty && (
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        'pointer-events-none h-1.5 w-1.5 rounded-full transition-opacity',
                                        !isPinned && 'group-hover:opacity-0 group-focus-within:opacity-0',
                                        isActive ? 'bg-primary' : 'bg-primary/80'
                                      )}
                                    />
                                  )}
                                  {!isPinned && (
                                    <IconButton
                                      data-tab-action=""
                                      size="xs"
                                      variant="ghost"
                                      tabIndex={isActive ? 0 : -1}
                                      aria-label={`Close ${tab.title}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const tabEl = e.currentTarget.closest(
                                          '[data-doc-tab]'
                                        ) as HTMLElement | null;
                                        void requestCloseSingle(tab, tabEl);
                                      }}
                                      className={cn(
                                        'absolute inset-0 h-4 w-4 rounded-none text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100',
                                        isDirty
                                          ? 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                                          : isActive
                                            ? 'opacity-65 hover:opacity-100'
                                            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                                      )}
                                    >
                                      <X size={11} aria-hidden="true" />
                                    </IconButton>
                                  )}
                                </div>
                              )}
                            </DocTabOrderItem>
                          );
                        })
                      }
                    </DocTabOrder>
                  </PrimitiveScrollAreaContent>
                </PrimitiveScrollAreaViewport>

                <span
                  aria-hidden="true"
                  className="doc-tab-fade-left pointer-events-none absolute inset-y-0 left-0 z-20 bg-gradient-to-r from-background to-transparent"
                />
                <span
                  aria-hidden="true"
                  className="doc-tab-fade-right pointer-events-none absolute inset-y-0 right-0 z-20 bg-gradient-to-l from-background to-transparent"
                />

                <PrimitiveScrollAreaScrollbar
                  orientation="horizontal"
                  className="absolute inset-x-0 bottom-0 z-20 flex h-[3px] touch-none select-none transition-opacity"
                >
                  <PrimitiveScrollAreaThumb className="relative flex-1 bg-white/25 hover:bg-white/40" />
                </PrimitiveScrollAreaScrollbar>

                {sa.overflowX && (
                  <div className="flex h-full shrink-0 items-center border-l border-border bg-background px-0.5">
                    <IconButton
                      size="xs"
                      variant="ghost"
                      disabled={sa.atStart}
                      aria-label="Scroll tabs left"
                      onClick={() => stepScroll(-1)}
                      className="h-6 w-5 rounded-none text-muted-foreground hover:text-foreground"
                    >
                      <ChevronLeft size={12} aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      size="xs"
                      variant="ghost"
                      disabled={sa.atEnd}
                      aria-label="Scroll tabs right"
                      onClick={() => stepScroll(1)}
                      className="h-6 w-5 rounded-none text-muted-foreground hover:text-foreground"
                    >
                      <ChevronRight size={12} aria-hidden="true" />
                    </IconButton>
                  </div>
                )}
              </>
            )}
          </PrimitiveScrollArea>
        </TabsList>

        <div className="flex h-full shrink-0 items-center gap-0.5 border-l border-border bg-background px-1">
          {tabs.length > 1 && (
            <Popover open={switcherOpen} onOpenChange={setSwitcherOpen}>
              <Tooltip delay={500}>
                <TooltipTrigger
                  render={
                    <PopoverTrigger
                      render={
                        <IconButton
                          size="xs"
                          variant="ghost"
                          aria-label="Switch open project tab"
                          className="h-6 w-auto gap-1 rounded-none px-1.5 text-muted-foreground hover:text-foreground"
                        />
                      }
                    />
                  }
                >
                  <span className="font-mono text-[10px] tabular-nums">{tabs.length}</span>
                  <ChevronDown size={12} aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="bottom">Open Projects ({tabs.length})</TooltipContent>
              </Tooltip>
              <PopoverContent align="end" sideOffset={4} className="w-72 rounded-md p-0 overflow-hidden">
                <Command
                  onAction={(value) => {
                    setSwitcherOpen(false);
                    if (value === 'action:new') {
                      onNewProject();
                      return;
                    }
                    if (value === 'action:close-saved') {
                      onCloseSavedProjects?.();
                      return;
                    }
                    if (value === 'action:close-all') {
                      void requestCloseAll();
                      return;
                    }
                    if (value.startsWith('tab:')) {
                      onSelectProject(value.slice(4));
                    }
                  }}
                >
                  <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
                    <Search size={13} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                    <CommandInput
                      aria-label="Filter open projects"
                      placeholder="Jump to open tab…"
                      className="h-5 w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground/70 outline-none"
                    />
                  </div>
                  <CommandEmpty className="px-3 py-5 text-center text-xs text-muted-foreground">
                    No matching open tabs.
                  </CommandEmpty>
                  <CommandList className="max-h-72 overflow-y-auto p-1">
                    <CommandGroup>
                      <CommandGroupLabel className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        Open Projects ({tabs.length})
                      </CommandGroupLabel>
                      {tabs.map((t) => {
                        const { dimsLabel, fullModeLabel } = getTabDisplayMeta(t);
                        const isSelected = t.id === activeProjectId;
                        const { base, ext } = splitTabFilename(t.title);
                        const metaText = [dimsLabel, fullModeLabel].filter(Boolean).join(' · ');
                        return (
                          <CommandItem
                            key={t.id}
                            value={`tab:${t.id}`}
                            keywords={[
                              t.title,
                              dimsLabel ?? '',
                              fullModeLabel ?? '',
                              t.isDirty ? 'unsaved dirty modified' : 'saved clean',
                              t.isPinned ? 'pinned' : '',
                            ]}
                            className="flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-foreground outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                          >
                            <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                              {isSelected ? (
                                <Check size={12} className="text-primary" aria-hidden="true" />
                              ) : t.isPinned ? (
                                <Pin size={10} className="text-muted-foreground" aria-hidden="true" />
                              ) : null}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="flex min-w-0 items-baseline">
                                <span className={cn('truncate', isSelected && 'font-semibold')}>
                                  {base}
                                </span>
                                {ext && (
                                  <span className="shrink-0 opacity-60">{ext}</span>
                                )}
                              </span>
                              {metaText && (
                                <span className="text-[10px] tabular-nums text-muted-foreground">
                                  {metaText}
                                </span>
                              )}
                            </span>
                            {t.isDirty && (
                              <span
                                aria-label="Unsaved changes"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                              />
                            )}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                    <CommandSeparator className="-mx-1 my-1 h-px bg-border" />
                    <CommandGroup>
                      <CommandItem
                        value="action:new"
                        keywords={['create', 'new', 'document', 'sprite']}
                        className="flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-foreground outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                      >
                        <FilePlus size={12} className="text-muted-foreground" aria-hidden="true" />
                        <span>New Project...</span>
                      </CommandItem>
                      {onCloseSavedProjects && hasSavedUnpinned && (
                        <CommandItem
                          value="action:close-saved"
                          keywords={['cleanup', 'close clean', 'saved']}
                          className="flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-foreground outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                        >
                          <X size={12} className="text-muted-foreground" aria-hidden="true" />
                          <span>Close Saved Tabs</span>
                        </CommandItem>
                      )}
                      {onCloseAllProjects && hasUnpinned && (
                        <CommandItem
                          value="action:close-all"
                          keywords={['close all', 'clear']}
                          className="flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-destructive outline-none data-[highlighted]:bg-destructive/15"
                        >
                          <X size={12} aria-hidden="true" />
                          <span>Close All Tabs</span>
                        </CommandItem>
                      )}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          )}

          <Tooltip delay={500}>
            <TooltipTrigger
              render={
                <IconButton
                  size="xs"
                  variant="ghost"
                  aria-label="New Project"
                  onClick={onNewProject}
                  className="h-6 w-6 rounded-none text-muted-foreground hover:text-foreground"
                />
              }
            >
              <Plus size={13} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="bottom">
              New Project
              {newProjectShortcut && <TooltipShortcut>{newProjectShortcut}</TooltipShortcut>}
            </TooltipContent>
          </Tooltip>
        </div>

        {isFileDragOver && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-b-2 border-primary bg-primary/12 text-[11px] font-medium text-primary backdrop-blur-[1px]"
          >
            <span className="inline-flex items-center gap-1.5 bg-background/90 px-2.5 py-0.5 text-foreground shadow-sm">
              <Plus size={12} className="text-primary" />
              Drop to open in new tab
            </span>
          </div>
        )}
      </Tabs>

      <Menu controller={docTabMenu}>
        <MenuContent<DocTabMenuPayload> align="start" className="w-56">
          {(menuState) => {
            const ctx = menuState.payload;
            if (!ctx) return null;
            const index = tabs.findIndex((t) => t.id === ctx.tabId);
            const tab = index >= 0 ? tabs[index] : undefined;
            if (!tab) return null;

            const isPinned = Boolean(tab.isPinned);
            const subtitle = formatTabSubtitle(tab);
            const bounds = getPinBounds(tabs, tab.id);
            const canMoveLeft = Boolean(onReorderProjects) && index > bounds.min;
            const canMoveRight = Boolean(onReorderProjects) && index < bounds.max;
            const hasOthers = tabs.some((t) => t.id !== tab.id && !t.isPinned);
            const hasToRight = tabs.slice(index + 1).some((t) => !t.isPinned);

            return (
              <>
                <MenuGroup>
                  <MenuGroupLabel className="flex flex-col gap-0.5 py-1.5">
                    <span className="truncate font-semibold text-foreground">{tab.title}</span>
                    {subtitle && (
                      <span className="truncate text-[10px] font-normal tabular-nums text-muted-foreground">
                        {subtitle}
                      </span>
                    )}
                  </MenuGroupLabel>
                  {onSaveProject && (
                    <MenuItem value="doc-save" onSelect={() => onSaveProject(tab.id)}>
                      <MenuItemIcon>
                        <Save size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Save Project</span>
                    </MenuItem>
                  )}
                  {onDuplicateProject && (
                    <MenuItem value="doc-duplicate" onSelect={() => onDuplicateProject(tab.id)}>
                      <MenuItemIcon>
                        <Copy size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Duplicate Tab</span>
                    </MenuItem>
                  )}
                  {onRenameProject && (
                    <MenuItem value="doc-rename" onSelect={() => setRenamingId(tab.id)}>
                      <MenuItemIcon>
                        <Pencil size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Rename Tab</span>
                    </MenuItem>
                  )}
                  {onTogglePinProject && (
                    <MenuItem value="doc-pin" onSelect={() => onTogglePinProject(tab.id)}>
                      <MenuItemIcon>
                        {isPinned ? (
                          <PinOff size={13} aria-hidden="true" />
                        ) : (
                          <Pin size={13} aria-hidden="true" />
                        )}
                      </MenuItemIcon>
                      <span>{isPinned ? 'Unpin Tab' : 'Pin Tab'}</span>
                    </MenuItem>
                  )}
                  {onOpenSpriteProperties && (
                    <MenuItem
                      value="doc-properties"
                      onSelect={() => onOpenSpriteProperties(tab.id)}
                    >
                      <MenuItemIcon>
                        <Sliders size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Sprite Properties...</span>
                    </MenuItem>
                  )}
                </MenuGroup>

                {onReorderProjects && (
                  <>
                    <MenuSeparator />
                    <MenuGroup>
                      <MenuItem
                        value="doc-move-left"
                        disabled={!canMoveLeft}
                        onSelect={() => onReorderProjects(tab.id, index - 1)}
                      >
                        <MenuItemIcon>
                          <ArrowLeft size={13} aria-hidden="true" />
                        </MenuItemIcon>
                        <span>Move Left</span>
                      </MenuItem>
                      <MenuItem
                        value="doc-move-right"
                        disabled={!canMoveRight}
                        onSelect={() => onReorderProjects(tab.id, index + 1)}
                      >
                        <MenuItemIcon>
                          <ArrowRight size={13} aria-hidden="true" />
                        </MenuItemIcon>
                        <span>Move Right</span>
                      </MenuItem>
                      <MenuItem
                        value="doc-move-first"
                        disabled={!canMoveLeft}
                        onSelect={() => onReorderProjects(tab.id, bounds.min)}
                      >
                        <MenuItemIcon>
                          <ArrowLeftToLine size={13} aria-hidden="true" />
                        </MenuItemIcon>
                        <span>Move to First</span>
                      </MenuItem>
                      <MenuItem
                        value="doc-move-last"
                        disabled={!canMoveRight}
                        onSelect={() => onReorderProjects(tab.id, bounds.max)}
                      >
                        <MenuItemIcon>
                          <ArrowRightToLine size={13} aria-hidden="true" />
                        </MenuItemIcon>
                        <span>Move to Last</span>
                      </MenuItem>
                    </MenuGroup>
                  </>
                )}

                <MenuSeparator />

                <MenuGroup>
                  <MenuItem
                    value="doc-copy-name"
                    onSelect={() => handleCopyFilename(tab.title)}
                  >
                    <MenuItemIcon>
                      <Copy size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Copy Filename</span>
                  </MenuItem>
                </MenuGroup>

                <MenuSeparator />

                <MenuGroup>
                  <MenuItem
                    value="doc-close"
                    disabled={isPinned}
                    onSelect={() => void requestCloseSingle(tab)}
                  >
                    <MenuItemIcon>
                      <X size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Close Tab</span>
                    {closeTabShortcut && <MenuShortcut>{closeTabShortcut}</MenuShortcut>}
                  </MenuItem>
                  {onCloseOtherProjects && (
                    <MenuItem
                      value="doc-close-others"
                      disabled={!hasOthers}
                      onSelect={() => void requestCloseOthers(tab.id)}
                    >
                      <span>Close Other Tabs</span>
                    </MenuItem>
                  )}
                  {onCloseSavedProjects && (
                    <MenuItem
                      value="doc-close-saved"
                      disabled={!hasSavedUnpinned}
                      onSelect={() => onCloseSavedProjects()}
                    >
                      <span>Close Saved Tabs</span>
                    </MenuItem>
                  )}
                  {onCloseProjectsToRight && (
                    <MenuItem
                      value="doc-close-right"
                      disabled={!hasToRight}
                      onSelect={() => void requestCloseToRight(tab.id)}
                    >
                      <span>Close Tabs to the Right</span>
                    </MenuItem>
                  )}
                  {onCloseAllProjects && (
                    <MenuItem
                      value="doc-close-all"
                      disabled={!hasUnpinned}
                      destructive
                      data-agent-confirm="Close all open project tabs"
                      onSelect={() => void requestCloseAll()}
                    >
                      <span>Close All Tabs</span>
                    </MenuItem>
                  )}
                </MenuGroup>
              </>
            );
          }}
        </MenuContent>
      </Menu>
    </>
  );
};