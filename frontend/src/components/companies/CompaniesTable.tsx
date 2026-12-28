import {
  useTable,
  type ColumnDef,
  type OnChangeFn,
  type SortingState,
} from "@tanstack/react-table";
import { MoreHorizontal, Plus } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { deactivateCompany, duplicateCompany, listCompanies } from "@/api/companies";
import type { CompanyListItem } from "@/types/company";

const SEARCH_DEBOUNCE_MS = 300;

/** The company's legal name, as the link that opens its form from anywhere on the row. */
export function CompanyNameCell({ id, legalName }: { id: string; legalName: string }) {
  return <RowLink to={`/configuration/companies/${id}`}>{legalName}</RowLink>;
}

export function CompaniesTable() {
  const navigate = useNavigate();
  const { t } = useTranslation(["company", "common"]);

  const [items, setItems] = useState<CompanyListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useKeptState("page", 1);
  const [searchInput, setSearchInput] = useKeptState("searchInput", "");
  const [search, setSearch] = useKeptState("search", "");
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CompanyListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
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

  // Debounce the search input before it drives the actual (server-side) filter:
  // kept manual/server-driven rather than tanstack's client-side row filtering,
  // since results are paginated server-side.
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
    listCompanies({ search: search || undefined, page, ...toSortParams(sorting) })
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
        setError(err instanceof ApiError ? err.message : t("Failed to load companies."));
      });
    return () => {
      cancelled = true;
    };
  }, [search, page, sorting, refreshToken, t, setPage]);

  async function handleDuplicate(company: CompanyListItem) {
    try {
      const duplicated = await duplicateCompany(company.id);
      toast.success(t("{{name}} duplicated.", { name: company.legal_name }));
      navigate(`/configuration/companies/${duplicated.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Failed to duplicate company."));
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deactivateCompany(deleteTarget.id);
      toast.success(t("{{name}} deleted.", { name: deleteTarget.legal_name }));
      setDeleteTarget(null);
      setRefreshToken((n) => n + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Failed to delete company."));
    } finally {
      setIsDeleting(false);
    }
  }

  const columns: ColumnDef<typeof features, CompanyListItem>[] = [
    {
      accessorKey: "legal_name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("Legal name")} />
      ),
      enableHiding: false,
      cell: ({ row }) => (
        <CompanyNameCell id={row.original.id} legalName={row.original.legal_name} />
      ),
    },
    {
      accessorKey: "trading_name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("Trading name")} />
      ),
      enableHiding: false,
      cell: ({ row }) => row.original.trading_name ?? "—",
    },
    {
      accessorKey: "country_of_registration",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("Country")} />,
      enableHiding: false,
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
                  {t("Actions for {{name}}", { ns: "common", name: row.original.legal_name })}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => navigate(`/configuration/companies/${row.original.id}`)}
              >
                {t("Edit", { ns: "common" })}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void handleDuplicate(row.original)}>
                {t("Duplicate", { ns: "common" })}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => setDeleteTarget(row.original)}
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
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    state: { sorting },
    onSortingChange: handleSortingChange,
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <Input
          placeholder={t("Search by legal or trading name…")}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="max-w-sm"
        />
        <Button onClick={() => navigate("/configuration/companies/new")}>
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          {t("New", { ns: "common" })}
        </Button>
      </div>

      {error && <p className="text-destructive text-sm">{error}</p>}

      <DataTable
        table={table}
        columnCount={columns.length}
        emptyMessage={t("No companies found.")}
      />

      <DataTablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        countLabel={t("companyCount", { count: total })}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Delete {{name}}?", { name: deleteTarget?.legal_name })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This removes the company from this list and it can't be restored from the app. Projects already linked to it keep working, but will need another company the next time they're edited.",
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
