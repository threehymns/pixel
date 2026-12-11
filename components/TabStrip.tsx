import React, { useEffect, useRef, useState } from 'react';
import { ProjectTabItem } from '../hooks/useProject';
import { ChevronDown, Home, Plus, Save, Sliders, X } from './Icons';
import { Tabs, TabsList, TabsTab } from './ui/tabs';
import { IconButton } from './ui/button';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
  createMenuController,
} from './ui/menu';
import { Separator } from './ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { cn } from '../lib/utils';
import { extractDroppedFiles, isFileDragEvent } from '../utils/fileDrop';

interface DocTabMenuPayload {
  tabId: string;
  title: string;
  index: number;
}

export interface TabStripProps {
  tabs: ProjectTabItem[];
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onCloseProject: (id: string) => void;
  onCloseOtherProjects?: (keepId: string) => void;
  onCloseProjectsToRight?: (anchorId: string) => void;
  onCloseAllProjects?: () => void;
  onReorderProjects?: (fromId: string, targetIndex: number) => void;
  onSaveProject?: () => void;
  onOpenSpriteProperties?: () => void;
  onNewProject: () => void;
  onDropFiles?: (files: File[]) => void;
}

export const TabStrip: React.FC<TabStripProps> = ({
  tabs,
  activeProjectId,
  onSelectProject,
  onCloseProject,
  onCloseOtherProjects,
  onCloseProjectsToRight,
  onCloseAllProjects,
  onReorderProjects,
  onSaveProject,
  onOpenSpriteProperties,
  onNewProject,
  onDropFiles,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dropInsertIndex, setDropInsertIndex] = useState<number | null>(null);
  const [docTabMenu] = useState(() => createMenuController<DocTabMenuPayload>());

  useEffect(() => {
    if (!isFileDragOver && !draggedTabId) return;
    const clear = () => {
      setIsFileDragOver(false);
      setDraggedTabId(null);
      setDropInsertIndex(null);
    };
    window.addEventListener('drop', clear);
    window.addEventListener('dragend', clear);
    return () => {
      window.removeEventListener('drop', clear);
      window.removeEventListener('dragend', clear);
    };
  }, [isFileDragOver, draggedTabId]);

  const handleDragEnter = (e: React.DragEvent) => {
    if (!onDropFiles || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsFileDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (onDropFiles && isFileDragEvent(e)) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      if (!isFileDragOver) setIsFileDragOver(true);
      return;
    }
    if (draggedTabId && onReorderProjects) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsFileDragOver(false);
      setDropInsertIndex(null);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (onDropFiles && isFileDragEvent(e)) {
      e.preventDefault();
      e.stopPropagation();
      setIsFileDragOver(false);
      const files = extractDroppedFiles(e);
      if (files.length > 0) {
        onDropFiles(files);
      }
      return;
    }
    if (draggedTabId && onReorderProjects) {
      e.preventDefault();
      e.stopPropagation();
      const targetIndex = dropInsertIndex ?? tabs.length;
      onReorderProjects(draggedTabId, targetIndex);
      setDraggedTabId(null);
      setDropInsertIndex(null);
    }
  };

  useEffect(() => {
    if (scrollRef.current && activeProjectId !== 'home') {
      const activeEl = scrollRef.current.querySelector('[data-selected]');
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    }
  }, [activeProjectId]);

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
        className={cn(
          'flex h-8 shrink-0 items-end gap-1 overflow-hidden border-b border-border bg-background px-2 select-none transition-colors',
          isFileDragOver && 'border-b-primary bg-primary/10 ring-1 ring-inset ring-primary/50'
        )}
      >
        <TabsList
          aria-label="Open projects"
          className="flex h-full min-w-0 flex-1 items-end gap-1 border-b-0"
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <TabsTab
                  value="home"
                  aria-label="Home"
                  className={cn(
                    'flex h-7 w-9 shrink-0 items-center justify-center rounded-t-md border-x border-t p-0 transition-colors',
                    activeProjectId === 'home'
                      ? 'border-border bg-card text-primary'
                      : 'border-transparent bg-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  )}
                />
              }
            >
              <Home size={14} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="bottom">Home</TooltipContent>
          </Tooltip>

          <Separator orientation="vertical" className="my-auto mx-0.5 h-4" />

          <div
            ref={scrollRef}
            className="flex h-full min-w-0 flex-1 items-end gap-1 overflow-x-auto no-scrollbar"
            onDoubleClick={(e) => {
              if ((e.target as HTMLElement).closest('[data-doc-tab], button, [role="tab"]')) {
                return;
              }
              onNewProject();
            }}
            onWheel={(e) => {
              if (e.deltaY !== 0) {
                e.currentTarget.scrollLeft += e.deltaY;
                e.preventDefault();
              }
            }}
          >
            {tabs.map((tab, index) => {
              const isActive = tab.id === activeProjectId;
              const isDirty = tab.isDirty;
              const showDropLeft = draggedTabId !== null && dropInsertIndex === index;
              const showDropRight =
                draggedTabId !== null &&
                index === tabs.length - 1 &&
                dropInsertIndex === tabs.length;

              return (
                <div
                  key={tab.id}
                  data-doc-tab={tab.id}
                  draggable={Boolean(onReorderProjects)}
                  onDragStart={(e) => {
                    if (!onReorderProjects) return;
                    setDraggedTabId(tab.id);
                    e.dataTransfer.setData('text/x-pixelforge-tab', tab.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (!draggedTabId || isFileDragEvent(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const insertIdx = e.clientX < rect.left + rect.width / 2 ? index : index + 1;
                    if (dropInsertIndex !== insertIdx) setDropInsertIndex(insertIdx);
                  }}
                  onDragEnd={() => {
                    setDraggedTabId(null);
                    setDropInsertIndex(null);
                  }}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      onCloseProject(tab.id);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    docTabMenu.open({
                      payload: { tabId: tab.id, title: tab.title, index },
                      anchor: { x: e.clientX, y: e.clientY },
                    });
                  }}
                  className={cn(
                    'group relative flex h-7 min-w-[120px] max-w-[200px] items-center rounded-t-md border-x border-t transition-colors',
                    isActive
                      ? 'border-border border-t-primary bg-card text-foreground'
                      : 'border-transparent bg-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                    draggedTabId === tab.id && 'opacity-50'
                  )}
                >
                  {showDropLeft && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -left-1 top-1 bottom-1 z-20 w-0.5 rounded-full bg-primary"
                    />
                  )}
                  {showDropRight && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-1 top-1 bottom-1 z-20 w-0.5 rounded-full bg-primary"
                    />
                  )}

                  <TabsTab
                    value={tab.id}
                    className={cn(
                      'flex h-full min-w-0 flex-1 items-center justify-start gap-2 rounded-t-md py-0 pl-2.5 pr-7 text-xs',
                      isActive ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground'
                    )}
                  >
                    <span className="truncate">{tab.title}</span>
                  </TabsTab>

                  <div className="absolute right-1.5 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center">
                    {isDirty && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'pointer-events-none h-1.5 w-1.5 rounded-full transition-opacity group-hover:opacity-0',
                          isActive ? 'bg-primary' : 'bg-primary/75'
                        )}
                      />
                    )}
                    <IconButton
                      size="xs"
                      variant="ghost"
                      aria-label={`Close ${tab.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseProject(tab.id);
                      }}
                      className={cn(
                        'absolute inset-0 h-4 w-4 rounded-sm text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100',
                        isDirty
                          ? 'opacity-0 group-hover:opacity-100'
                          : isActive
                            ? 'opacity-65 hover:opacity-100'
                            : 'opacity-0 group-hover:opacity-100'
                      )}
                    >
                      <X size={12} aria-hidden="true" />
                    </IconButton>
                  </div>
                </div>
              );
            })}

            {isFileDragOver && (
              <div className="pointer-events-none flex h-7 shrink-0 items-center gap-1.5 rounded-t-md border border-b-0 border-dashed border-primary bg-primary/15 px-2.5 text-xs font-medium text-primary">
                <Plus size={12} aria-hidden="true" />
                <span>Open in new tab</span>
              </div>
            )}
          </div>
        </TabsList>

        <div className="flex h-full items-center gap-0.5 pb-0.5">
          {tabs.length > 1 && (
            <Menu>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <MenuTrigger
                      render={
                        <IconButton
                          size="xs"
                          variant="ghost"
                          aria-label="Switch open project tab"
                        />
                      }
                    />
                  }
                >
                  <ChevronDown size={13} aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="bottom">All Open Projects ({tabs.length})</TooltipContent>
              </Tooltip>
              <MenuContent align="end" className="w-56">
                <MenuGroup>
                  <MenuGroupLabel>Open Projects ({tabs.length})</MenuGroupLabel>
                  <MenuRadioGroup
                    value={activeProjectId}
                    onValueChange={(next) => {
                      if (next) onSelectProject(next);
                    }}
                  >
                    {tabs.map((t) => (
                      <MenuRadioItem key={t.id} value={t.id}>
                        <span className="flex-1 truncate">{t.title}</span>
                        {t.isDirty && (
                          <span className="ml-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                        )}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuGroup>
              </MenuContent>
            </Menu>
          )}

          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  size="xs"
                  variant="ghost"
                  aria-label="New Project"
                  onClick={onNewProject}
                />
              }
            >
              <Plus size={14} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="bottom">New Project (Alt+T)</TooltipContent>
          </Tooltip>
        </div>
      </Tabs>

      <Menu controller={docTabMenu}>
        <MenuContent<DocTabMenuPayload> align="start" className="w-52">
          {(menuState) => {
            const ctx = menuState.payload;
            if (!ctx) return null;
            const hasOthers = tabs.length > 1;
            const hasToRight = ctx.index < tabs.length - 1;

            return (
              <>
                <MenuGroup>
                  <MenuGroupLabel className="truncate">{ctx.title}</MenuGroupLabel>
                  {onSaveProject && (
                    <MenuItem
                      value="doc-save"
                      onSelect={() => {
                        onSelectProject(ctx.tabId);
                        onSaveProject();
                      }}
                    >
                      <MenuItemIcon>
                        <Save size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Save Project</span>
                    </MenuItem>
                  )}
                  {onOpenSpriteProperties && (
                    <MenuItem
                      value="doc-properties"
                      onSelect={() => {
                        onSelectProject(ctx.tabId);
                        onOpenSpriteProperties();
                      }}
                    >
                      <MenuItemIcon>
                        <Sliders size={13} aria-hidden="true" />
                      </MenuItemIcon>
                      <span>Sprite Properties...</span>
                    </MenuItem>
                  )}
                </MenuGroup>

                <MenuSeparator />

                <MenuGroup>
                  <MenuItem value="doc-close" onSelect={() => onCloseProject(ctx.tabId)}>
                    <MenuItemIcon>
                      <X size={13} aria-hidden="true" />
                    </MenuItemIcon>
                    <span>Close Tab</span>
                  </MenuItem>
                  {onCloseOtherProjects && (
                    <MenuItem
                      value="doc-close-others"
                      disabled={!hasOthers}
                      onSelect={() => onCloseOtherProjects(ctx.tabId)}
                    >
                      <span>Close Other Tabs</span>
                    </MenuItem>
                  )}
                  {onCloseProjectsToRight && (
                    <MenuItem
                      value="doc-close-right"
                      disabled={!hasToRight}
                      onSelect={() => onCloseProjectsToRight(ctx.tabId)}
                    >
                      <span>Close Tabs to the Right</span>
                    </MenuItem>
                  )}
                  {onCloseAllProjects && (
                    <MenuItem
                      value="doc-close-all"
                      destructive
                      data-agent-confirm="Close all open project tabs"
                      onSelect={onCloseAllProjects}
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