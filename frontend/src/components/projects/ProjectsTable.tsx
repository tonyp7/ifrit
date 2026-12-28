import {
  useTable,
  type ColumnDef,
  type OnChangeFn,
  type SortingState,
  type ColumnVisibilityState,
} from "@tanstack/react-table";
import { Columns3, MoreHorizontal, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MineOnlySwitch } from "@/components/MineOnlySwitch";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { features } from "@/components/data-table/features";
import { RowLink } from "@/components/data-table/RowControl";
import { toSortParams } from "@/components/data-table/sorting";
import { ApiError } from "@/api/client";
import { useKeptState } from "@/hooks/useKeptState";
import { lastExistingPage } from "@/lib/pagination";
import { deactivateProject, duplicateProject, listProjects } from "@/api/projects";
import { PROJECT_TYPE_LABELS, STATUS_LABELS, type ProjectListItem } from "@/types/project";
import { currentLocale } from "@/lib/language";

const SEARCH_DEBOUNCE_MS = 300;

const STATUS_BADGE_VARIANT: Record<ProjectListItem["status"], BadgeProps["variant"]> = {
  draft: "secondary",
  active: "default",
  closed: "outline",
};

// Labels for the "Columns" visibility dropdown: keyed by column id, kept separate from
// the columns' own `header` (which is only rendered when the column is visible).
const HIDEABLE_COLUMN_LABELS: Record<string, string> = {
  vendor_company_name: "Vendor",
};

/** The project's name, as the link that opens its form from anywhere on the row. */
export function ProjectNameCell({ id, name }: { id: string; name: string }) {
  return <RowLink to={`/projects/${id}`}>{name}</RowLink>;
}

export interface ProjectsTableViewProps {
  items: ProjectListItem[];
  sorting: SortingState;
  onSortingChange: OnChangeFn<SortingState>;
  pageCount: number;
  columnVisibility: ColumnVisibilityState;
  onColumnVisibilityChange: OnChangeFn<ColumnVisibilityState>;
  onOpen: (project: ProjectListItem) => void;
  onDuplicate: (project: ProjectListItem) => void;
  onDelete: (project: ProjectListItem) => void;
}

/** The table itself, with no data fetching or dialogs, so it can be rendered on its own. */
export function ProjectsTableView({
  items,
  sorting,
  onSortingChange,
  pageCount,
  columnVisibility,
  onColumnVisibilityChange,
  onOpen,
  onDuplicate,
  onDelete,
}: ProjectsTableViewProps) {
  const { t } = useTranslation(["projects", "common"]);

  const columns: ColumnDef<typeof features, ProjectListItem>[] = [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("Name")} />,
      enableHiding: false,
      cell: ({ row }) => <ProjectNameCell id={row.original.id} name={row.original.name} />,
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("Status")} />,
      enableHiding: false,
      cell: ({ row }) => (
        <Badge variant={STATUS_BADGE_VARIANT[row.original.status]}>
          {t(STATUS_LABELS[row.original.status])}
        </Badge>
      ),
    },
    {
      accessorKey: "client_company_name",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("Client")} />,
      enableHiding: false,
      cell: ({ row }) => row.original.client_company_name ?? "—",
    },
    {
      accessorKey: "vendor_company_name",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("Vendor")} />,
      enableHiding: true,
      cell: ({ row }) => row.original.vendor_company_name ?? "—",
    },
    {
      accessorKey: "project_type",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("Project Type")} />
      ),
      enableHiding: false,
      cell: ({ row }) => t(PROJECT_TYPE_LABELS[row.original.project_type]),
    },
    {
      accessorKey: "created_at",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("Creation Date")} />
      ),
      enableHiding: false,
      cell: ({ row }) => new Date(row.original.created_at).toLocaleDateString(currentLocale()),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("Actions", { ns: "common" })}</span>,
      enableHiding: false,
      enableSorting: false,
      cell: ({ row }) => (
        <div className="relative z-10 flex justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">
                  {t("Actions for {{name}}", { ns: "common", name: row.original.name })}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onOpen(row.original)}>
                {t("Edit", { ns: "common" })}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onDuplicate(row.original)}>
                {t("Duplicate", { ns: "common" })}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => onDelete(row.original)}
              >
                {t("Delete", { ns: "common" })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  const table = useTable({
    features,
    data: items,
    columns,
    // No columnFilteringFeature registered: search is entirely custom (a debounced
    // server-side query, not TanStack's own filter row-model), so there's no
    // `manualFiltering` flag to set: that option only exists as part of
    // columnFilteringFeature, which this app never uses.
    manualPagination: true,
    // `data` already arrives sorted from the server (see the fetch effect above):
    // no sortedRowModel slot on `features`, it would only ever reorder this one
    // page in memory.
    manualSorting: true,
    pageCount,
    state: { columnVisibility, sorting },
    onColumnVisibilityChange,
    onSortingChange,
  });

  return (
    <DataTable
      table={table}
      columnCount={columns.length}
      emptyMessage={t("No projects found.")}
    />
  );
}

export function ProjectsTable() {
  const navigate = useNavigate();
  const { t } = useTranslation(["projects", "common"]);

  const [items, setItems] = useState<ProjectListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useKeptState("page", 1);
  const [searchInput, setSearchInput] = useKeptState("searchInput", "");
  const [search, setSearch] = useKeptState("search", "");
  // "Only see my projects": on at every visit to the section.
  const [mineOnly, setMineOnly] = useKeptState("mineOnly", true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  // vendor_company_name is opt-in via the "Columns" button: hidden by default.
  const [columnVisibility, setColumnVisibility] = useKeptState<ColumnVisibilityState>(
    "columnVisibility",
    { vendor_company_name: false },
  );
  // Sorting is server-side (see the `manualSorting: true` below and
  // components/data-table/sorting.ts): this table is also server-paginated, so a
  // client-side-only sort would only ever reorder whatever page is already in
  // memory, not the whole dataset.
  const [sorting, setSorting] = useKeptState<SortingState>("sorting", []);

  // A changed sort target/direction changes what "page 1" even means: same reasoning as the
  // search-resets-page-to-1 reset above. Done in the change handler, not an effect, so the new
  // sort and page 1 land in one render and no request is made with the new sort and the old page.
  const handleSortingChange: OnChangeFn<SortingState> = (updater) => {
    setSorting(updater);
    setPage(1);
  };

  // Same reasoning as the sort reset just above: a different set of projects starts at page 1.
  function handleMineOnlyChange(checked: boolean) {
    setMineOnly(checked);
    setPage(1);
  }

  useEffect(() => {
    // Nothing new was typed. Without this, coming back to the list with its search and page
    // restored would send it to page 1.
    if (searchInput === search) return;
    const handle = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [searchInput, search, setSearch, setPage]);

  useEffect(() => {
    let cancelled = false;
    listProjects({ search: search || undefined, page, mineOnly, ...toSortParams(sorting) })
      .then((response) => {
        if (cancelled) return;
        const previous = lastExistingPage(page, response);
        if (previous !== null) {
          setPage(previous);
          return;
        }
        setError(null);
        setItems(response.items);
        setTotal(response.total);
        setPageSize(response.page_size);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : t("Failed to load projects."));
      });
    return () => {
      cancelled = true;
    };
  }, [search, page, sorting, mineOnly, refreshToken, t, setPage]);

  async function handleDuplicate(project: ProjectListItem) {
    try {
      const duplicated = await duplicateProject(project.id);
      toast.success(t("{{name}} duplicated.", { name: project.name }));
      navigate(`/projects/${duplicated.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Failed to duplicate project."));
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deactivateProject(deleteTarget.id);
      toast.success(t("{{name}} deleted.", { name: deleteTarget.name }));
      setDeleteTarget(null);
      setRefreshToken((n) => n + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Failed to delete project."));
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {/* Search and switch stay together. On a phone the search box takes the whole row
            with the switch under it, and the Columns and + buttons wrap to their own row,
            instead of all of them squeezing the search box to a sliver. */}
        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 sm:w-auto">
          <Input
            placeholder={t("Search by name…")}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full sm:w-96"
          />
          <MineOnlySwitch checked={mineOnly} onCheckedChange={handleMineOnlyChange} />
        </div>
        <div className="ml-auto flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <Columns3 className="mr-2 h-4 w-4" aria-hidden="true" />
                {t("Columns", { ns: "common" })}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {Object.entries(HIDEABLE_COLUMN_LABELS).map(([id, label]) => (
                <DropdownMenuCheckboxItem
                  key={id}
                  checked={columnVisibility[id] !== false}
                  onCheckedChange={(checked) =>
                    setColumnVisibility((current) => ({ ...current, [id]: !!checked }))
                  }
                  onSelect={(e) => e.preventDefault()}
                >
                  {t(label)}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button onClick={() => navigate("/projects/new")}>
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            {t("New", { ns: "common" })}
          </Button>
        </div>
      </div>

      {error && <p className="text-destructive text-sm">{error}</p>}

      <ProjectsTableView
        items={items}
        sorting={sorting}
        onSortingChange={handleSortingChange}
        pageCount={Math.max(1, Math.ceil(total / pageSize))}
        columnVisibility={columnVisibility}
        onColumnVisibilityChange={setColumnVisibility}
        onOpen={(project) => navigate(`/projects/${project.id}`)}
        onDuplicate={(project) => void handleDuplicate(project)}
        onDelete={setDeleteTarget}
      />

      <DataTablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        countLabel={t("projectCount", { count: total })}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Delete {{name}}?", { name: deleteTarget?.name })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This deactivates the project (it can't be reactivated from the UI currently) and removes it from this list.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>
              {t("Cancel", { ns: "common" })}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeleting}
              onClick={() => void handleConfirmDelete()}
            >
              {isDeleting && <Spinner />}
              {isDeleting ? t("Deleting…", { ns: "common" }) : t("Delete", { ns: "common" })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
