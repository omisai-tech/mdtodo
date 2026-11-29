import {
  CheckCheck,
  FolderOpen,
  Search,
  Inbox,
  Circle,
  CircleCheck,
  FileText,
  AlertCircle,
  X,
} from "lucide-react";
import type { WorkspaceState } from "../../shared/models";
import type { Filter } from "../types";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";
import { Appearance } from "./appearance";
interface Props {
  workspace?: WorkspaceState;
  sidebar: boolean;
  setSidebar: (value: boolean) => void;
  selected: string;
  setSelected: (id: string) => void;
  filter: Filter;
  setFilter: (value: Filter) => void;
  focusSearch: () => void;
}
export function Sidebar({
  workspace,
  sidebar,
  setSidebar,
  selected,
  setSelected,
  filter,
  setFilter,
  focusSearch,
}: Props) {
  return (
    <aside
      className={cn("sidebar", !sidebar && "sidebar-hidden")}
      aria-label="Workspace navigation"
      id="sidebar-nav"
    >
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-3 top-3 sm:hidden"
        aria-label="Close sidebar"
        onClick={() => setSidebar(false)}
      >
        <X />
      </Button>
      <a className="brand" href="/" aria-label="mdtodo home">
        <span className="brand-mark">
          <CheckCheck />
        </span>
        <span>
          mdtodo<span className="brand-dot">.</span>
        </span>
      </a>
      <div className="workspace-label">
        <span className="workspace-avatar">
          {workspace?.name.slice(0, 1).toUpperCase() ?? "M"}
        </span>
        <div className="min-w-0">
          <strong className="block truncate text-sm font-medium">
            {workspace?.name ?? "Your workspace"}
          </strong>
          <span className="text-[11px] text-muted-foreground">
            LOCAL WORKSPACE
          </span>
        </div>
        <FolderOpen className="ml-auto size-4 text-muted-foreground" />
      </div>
      <button className="nav-search" onClick={focusSearch}>
        <Search className="size-4" /> Search tasks{" "}
        <kbd className="ml-auto">⌘ K</kbd>
      </button>
      <nav className="space-y-1" aria-label="Task filters">
        {(
          [
            ["all", Inbox, "All tasks"],
            ["pending", Circle, "Pending"],
            ["completed", CircleCheck, "Completed"],
          ] as const
        ).map(([value, Icon, label]) => (
          <button
            key={value}
            className={cn(
              "nav-item",
              filter === value && selected === "all" && "active",
            )}
            onClick={() => {
              setSelected("all");
              setFilter(value);
            }}
          >
            <Icon />
            <span>{label}</span>
            <span className="nav-count">
              {workspace?.files.reduce(
                (sum, file) =>
                  sum +
                  (value === "all"
                    ? file.total
                    : value === "pending"
                      ? file.total - file.completed
                      : file.completed),
                0,
              ) ?? 0}
            </span>
          </button>
        ))}
      </nav>
      <div className="mt-8 flex items-center justify-between px-3 text-[10px] font-semibold tracking-[.14em] text-muted-foreground">
        <span>MARKDOWN FILES</span>
        <span>{workspace?.files.length ?? 0}</span>
      </div>
      <nav
        className="mt-3 min-h-20 flex-1 space-y-1 overflow-y-auto"
        aria-label="Markdown files"
      >
        {workspace?.files.map((file) => (
          <button
            key={file.id}
            className={cn("nav-item", selected === file.id && "active")}
            onClick={() => {
              setSelected(file.id);
              if (window.innerWidth <= 640) setSidebar(false);
            }}
            title={file.path}
          >
            <FileText />
            <span className="truncate">{file.path}</span>
            {file.error ? (
              <AlertCircle className="text-destructive" />
            ) : (
              <span className="nav-count">{file.total - file.completed}</span>
            )}
          </button>
        ))}
        {workspace?.files.length === 0 && (
          <p className="px-3 text-xs leading-5 text-muted-foreground">
            Add a TODO.md file to your workspace to get started.
          </p>
        )}
      </nav>
      <Appearance />
    </aside>
  );
}
