"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Switch } from "@/components/ui/Switch";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { createKbCategory, isKbCategoryEnabled, listKbCategoryRows, updateKbCategory, type KbCategory } from "@/features/communication";
import { newestFirst } from "@/lib/utils";
import { TablePagination, usePagination } from "@/components/ui/TablePagination";

const FORM_ID = "kb-category-form";
const EMPTY = { name: "", sortOrder: "", enabled: true };
/** The longest category name: it is shown as a tab. */
const NAME_MAX = 60;
/** The most digits of a sort order: it only orders the tabs, so a small whole number is enough. */
const SORT_ORDER_DIGITS = 4;

const DUPLICATE_NAME = "A category with this name already exists.";
const sameName = (a: string | null | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
/**
 * The server's refusal of a name already taken: a 409, or Frappe's duplicate-entry error, whose only text is the
 * DocType's name ("KB Category").
 */
const isDuplicateName = (err: unknown) => err instanceof ApiError && (err.status === 409 || /^kb category$/i.test(err.message.trim()) || /duplicate|already exists/i.test(err.message));

interface KbCategoriesModalProps {
  onClose: () => void;
  /** After a category is added, enabled or disabled, so the Knowledge Base tabs read the list again. */
  onChanged: () => void;
}

// "Create Category" (Communications Officer, Admin): a KB Category form, and below it every category on record.
export function KbCategoriesModal({ onClose, onChanged }: KbCategoriesModalProps) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  // null while the list loads.
  const [list, setList] = useState<{ rows: KbCategory[]; error: string | null } | null>(null);
  // The category whose Enabled toggle is being saved.
  const [toggling, setToggling] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listKbCategoryRows().then(
      (rows) => live && setList({ rows: newestFirst(rows, (c) => c.category_id), error: null }),
      (err: unknown) => live && setList({ rows: [], error: err instanceof Error ? err.message : "Could not load the categories." }),
    );
    return () => {
      live = false;
    };
  }, [reload]);

  const change = (patch: Partial<typeof EMPTY>) => setForm((prev) => ({ ...prev, ...patch }));

  // Enable / disable one category: shown at once, put back if the save fails.
  const setEnabled = async (c: KbCategory, enabled: boolean) => {
    const label = c.category_name || c.category_id;
    const put = (value: 0 | 1) =>
      setList((prev) => (prev ? { ...prev, rows: prev.rows.map((r) => (r.category_id === c.category_id ? { ...r, enabled: value } : r)) } : prev));
    setToggling(c.category_id);
    setError(null);
    setNotice(null);
    put(enabled ? 1 : 0);
    try {
      await updateKbCategory(c.category_id, { enabled: enabled ? 1 : 0 });
      setNotice(`Category "${label}" ${enabled ? "enabled" : "disabled"}.`);
      onChanged();
    } catch (err) {
      put(enabled ? 0 : 1);
      setError(err instanceof Error && err.message ? err.message : `Could not ${enabled ? "enable" : "disable"} "${label}".`);
    } finally {
      setToggling(null);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const categoryName = form.name.trim();
    if (!categoryName) return setError("Enter the category name.");
    const sortOrder = form.sortOrder.trim() === "" ? undefined : Number(form.sortOrder);
    if (sortOrder !== undefined && !Number.isInteger(sortOrder)) return setError("Sort order must be a whole number.");
    // A category name is unique: said here, before the call, when the list already holds it (DA-553).
    if ((list?.rows ?? []).some((c) => sameName(c.category_name, categoryName))) return setError(DUPLICATE_NAME);
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createKbCategory({
        category_name: categoryName,
        ...(sortOrder !== undefined && { sort_order: sortOrder }),
        enabled: form.enabled ? 1 : 0,
      });
      setNotice(`Category "${created?.category_name || categoryName}" added.`);
      setForm(EMPTY);
      setReload((n) => n + 1);
      onChanged();
    } catch (err) {
      setError(isDuplicateName(err) ? DUPLICATE_NAME : err instanceof Error && err.message ? err.message : "Could not add the category.");
    } finally {
      setSaving(false);
    }
  };

  const rows = list?.rows ?? [];
  const { pageRows, paginationProps } = usePagination(rows);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Create Category"
      subtitle="Add a Knowledge Base category; it shows as a tab once added."
      size="lg"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          <Button type="submit" form={FORM_ID} variant="brand" disabled={saving}>
            {saving ? "Saving…" : "Create category"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-3.5" noValidate>
          {error && <Banner tone="error" onDismiss={() => setError(null)}>{error}</Banner>}
          {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}
          <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor="kb-cat-name" className="text-[13.5px] font-medium text-ink">
                Category name <span className="text-danger">*</span>
              </label>
              <Input id="kb-cat-name" value={form.name} onChange={(e) => change({ name: e.target.value })} placeholder="e.g. Fertilizers and Pesticides" required maxLength={NAME_MAX} />
              <span className="text-[12px] text-muted">Up to {NAME_MAX} characters.</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="kb-cat-sort" className="text-[13.5px] font-medium text-ink">Sort order</label>
              {/* Digits only, as they are typed or pasted: a number box lets a decimal and any length in (DA-551). */}
              <Input
                id="kb-cat-sort"
                inputMode="numeric"
                maxLength={SORT_ORDER_DIGITS}
                value={form.sortOrder}
                onChange={(e) => change({ sortOrder: e.target.value.replace(/\D/g, "").slice(0, SORT_ORDER_DIGITS) })}
                placeholder="0"
              />
              <span className="text-[12px] text-muted">A whole number from 0 to {"9".repeat(SORT_ORDER_DIGITS)}.</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-medium text-ink">Show as tab</span>
              <div className="flex h-10 items-center gap-2.5 rounded-lg border border-line bg-white px-3">
                <Switch checked={form.enabled} onChange={(enabled) => change({ enabled })} label="Show this category as a tab" />
                <span className="text-[13px] text-muted">{form.enabled ? "Shown" : "Hidden"}</span>
              </div>
            </div>
          </div>
        </form>

        <div>
          <h4 className="text-[14px] font-semibold text-ink">Categories{list ? ` (${rows.length})` : ""}</h4>
          {list?.error && <p className="mt-2 text-[13px] text-danger">{list.error}</p>}
          {!list && <p className="mt-2 text-[13px] text-muted">Loading categories…</p>}
          {list && !list.error && rows.length === 0 && <p className="mt-2 text-[13px] text-muted">No categories yet.</p>}
          {rows.length > 0 && (
            <div className="mt-2 overflow-hidden rounded-lg border border-line">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[360px] text-left text-[13px]">
                  <thead className="bg-surface text-[12px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Category name</th>
                      <th className="px-3 py-2 text-right">Sort order</th>
                      <th className="px-3 py-2 text-center">Enabled</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pageRows.map((c) => (
                      <tr key={c.category_id} className={cn(!isKbCategoryEnabled(c) && "bg-slate-50/70 text-muted")}>
                        <td className="px-3 py-2 text-muted">{rows.indexOf(c) + 1}</td>
                        <td className="px-3 py-2 font-medium text-ink">{c.category_name || c.category_id}</td>
                        <td className="px-3 py-2 text-right text-slate-700">{c.sort_order ?? 0}</td>
                        <td className="px-3 py-2">
                          <div className="flex justify-center">
                            <Switch
                              checked={isKbCategoryEnabled(c)}
                              onChange={(enabled) => setEnabled(c, enabled)}
                              disabled={toggling === c.category_id}
                              label={`${isKbCategoryEnabled(c) ? "Disable" : "Enable"} ${c.category_name || c.category_id}`}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Stacked: the popup is narrower than a page, so the summary sits above the page buttons and none is cut off (DA-631). */}
              <TablePagination {...paginationProps} itemLabel="categories" stacked />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
