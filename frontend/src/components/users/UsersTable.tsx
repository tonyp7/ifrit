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

import { ApiError } from "@/api/client";
import { deactivateUser, listUsers, resetPassword } from "@/api/users";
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
import { Badge } from "@/components/ui/badge";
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
import { useAuth } from "@/hooks/useAuth";
import { useKeptState } from "@/hooks/useKeptState";
import { lastExistingPage } from "@/lib/pagination";
import { ROLE_LABELS, type User } from "@/types/user";
import { ResetPasswordDialog } from "@/components/users/ResetPasswordDialog";

const SEARCH_DEBOUNCE_MS = 300;

/** The user's full name, as the link that opens their form from anywhere on the row. */
export function UserNameCell({ id, fullName }: { id: string; fullName: string }) {
  return <RowLink to={`/configuration/users/${id}`}>{fullName}</RowLink>;
}

export function UsersTable() {
  const navigate = useNavigate();
  const { t } = useTranslation(["user", "common"]);
  const { user: currentUser } = useAuth();

  const [items, setItems] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useKeptState("page", 1);
  const [searchInput, setSearchInput] = useKeptState("searchInput", "");
  const [search, setSearch] = useKeptState("search", "");
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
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

  // Same debounce pattern as CompaniesTable.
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
    listUsers({ search: search || undefined, page, ...toSortParams(sorting) })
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
        setError(err instanceof ApiError ? err.message : t("Failed to load users."));
      });
    return () => {
      cancelled = true;
    };
  }, [search, page, sorting, refreshToken, t, setPage]);

  function handleDuplicate(user: User) {
    // Client-side only, unlike Company's server-side /duplicate: name_id is
    // globally unique, so there's no valid placeholder to persist immediately.
    navigate("/configuration/users/new", {
      state: { duplicateFrom: { roles: user.roles, is_sso: user.is_sso } },
    });
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deactivateUser(deleteTarget.id);
      toast.success(t("{{name}} deleted.", { name: deleteTarget.full_name }));
      setDeleteTarget(null);
      setRefreshToken((n) => n + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Failed to delete user."));
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleResetPassword(newPassword: string) {
    if (!resetTarget) return;
    await resetPassword(resetTarget.id, newPassword);
    toast.success(t("Password reset for {{name}}.", { name: resetTarget.full_name }));
    setResetTarget(null);
  }

  const columns: ColumnDef<typeof features, User>[] = [
    {
      accessorKey: "full_name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("Name", { ns: "common" })} />
      ),
      enableHiding: false,
      cell: ({ row }) => (
        <UserNameCell id={row.original.id} fullName={row.original.full_name} />
      ),
    },
    {
      accessorKey: "name_id",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("Login identity")} />
      ),
      enableHiding: false,
    },
    {
      accessorKey: "roles",
      header: t("Roles"),
      // Not sortable: a role list can't be meaningfully ordered the way a plain
      // scalar column can.
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.roles.map((role) => (
            <Badge key={role} variant="secondary">
              {t(ROLE_LABELS[role])}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      accessorKey: "is_sso",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("Login method")} />
      ),
      enableHiding: false,
      cell: ({ row }) => (row.original.is_sso ? t("SSO") : t("Local")),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("Actions", { ns: "common" })}</span>,
      enableHiding: false,
      enableSorting: false,
      cell: ({ row }) => {
        const isSelf = row.original.id === currentUser?.id;
        return (
          <div className="relative z-10 flex justify-end">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">
                    {t("Actions for {{name}}", { ns: "common", name: row.original.full_name })}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => navigate(`/configuration/users/${row.original.id}`)}
                >
                  {t("Edit", { ns: "common" })}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleDuplicate(row.original)}>
                  {t("Duplicate", { ns: "common" })}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={row.original.is_sso}
                  onClick={() => setResetTarget(row.original)}
                >
                  {t("Reset Password")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={isSelf}
                  className="text-destructive focus:text-destructive"
                  onClick={() => setDeleteTarget(row.original)}
                >
                  {t("Delete", { ns: "common" })}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      },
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
          placeholder={t("Search by name or login identity…")}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="max-w-sm"
        />
        <Button onClick={() => navigate("/configuration/users/new")}>
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          {t("New", { ns: "common" })}
        </Button>
      </div>

      {error && <p className="text-destructive text-sm">{error}</p>}

      <DataTable
        table={table}
        columnCount={columns.length}
        emptyMessage={t("No users found.")}
      />

      <DataTablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        countLabel={t("userCount", { count: total })}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Delete {{name}}?", { name: deleteTarget?.full_name })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This removes the user from this list and they can no longer log in. They are also removed as project manager from every project. Their history (timesheets, service line assignments) is kept. This can't be undone from the app.",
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

      <ResetPasswordDialog
        open={resetTarget !== null}
        onOpenChange={(open) => !open && setResetTarget(null)}
        userName={resetTarget?.full_name ?? ""}
        onConfirm={handleResetPassword}
      />
    </div>
  );
}
