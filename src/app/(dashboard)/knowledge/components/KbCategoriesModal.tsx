"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Switch } from "@/components/ui/Switch";
import { cn } from "@/lib/utils";
import { createKbCategory, isKbCategoryEnabled, listKbCategoryRows, updateKbCategory, type KbCategory } from "@/features/communication";
import { newestFirst } from "@/lib/utils";

const FORM_ID = "kb-category-form";
const EMPTY = { name: "", nameAm: "", sortOrder: "", enabled: true };
// Sort order: the place of the tab, a whole number from 0 to 9999. The box takes digits only, so no decimal or sign.
const SORT_ORDER_DIGITS = 4;
// Both names are Data fields of KB Category, which hold 140 characters.
const NAME_MAX = 140;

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
    if (sortOrder !== undefined && !/^\d{1,4}$/.test(form.sortOrder.trim())) return setError("Sort order must be a whole number from 0 to 9999.");
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createKbCategory({
        category_name: categoryName,
        ...(form.nameAm.trim() && { category_name_am: form.nameAm.trim() }),
        ...(sortOrder !== undefined && { sort_order: sortOrder }),
        enabled: form.enabled ? 1 : 0,
      });
      setNotice(`Category "${created?.category_name || categoryName}" added.`);
      setForm(EMPTY);
      setReload((n) => n + 1);
      onChanged();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not add the category.");
    } finally {
      setSaving(false);
    }
  };

  const rows = list?.rows ?? [];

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
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor="kb-cat-name" className="text-[13.5px] font-medium text-ink">
                Category name <span className="text-danger">*</span>
              </label>
              <Input id="kb-cat-name" value={form.name} onChange={(e) => change({ name: e.target.value })} placeholder="e.g. Fertilizers and Pesticides" required maxLength={NAME_MAX} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="kb-cat-name-am" className="text-[13.5px] font-medium text-ink">Category name (Amharic)</label>
              <Input id="kb-cat-name-am" value={form.nameAm} onChange={(e) => change({ nameAm: e.target.value })} placeholder="Optional" maxLength={NAME_MAX} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="kb-cat-sort" className="text-[13.5px] font-medium text-ink">Sort order</label>
              <Input id="kb-cat-sort" inputMode="numeric" maxLength={SORT_ORDER_DIGITS} value={form.sortOrder} onChange={(e) => change({ sortOrder: e.target.value.replace(/\D/g, "").slice(0, SORT_ORDER_DIGITS) })} placeholder="0" />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13.5px] font-medium text-ink">Enabled</span>
              <div className="flex h-9 items-center gap-2">
                <Switch checked={form.enabled} onChange={(enabled) => change({ enabled })} label="Show this category as a tab" />
                <span className="text-[13px] text-muted">{form.enabled ? "Shown as a tab" : "Hidden"}</span>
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
            <div className="mt-2 overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[460px] text-left text-[13px]">
                <thead className="bg-surface text-[12px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Category name</th>
                    <th className="px-3 py-2">Amharic</th>
                    <th className="px-3 py-2 text-right">Sort order</th>
                    <th className="px-3 py-2 text-center">Enabled</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((c, i) => (
                    <tr key={c.category_id} className={cn(!isKbCategoryEnabled(c) && "bg-slate-50/70 text-muted")}>
                      <td className="px-3 py-2 text-muted">{i + 1}</td>
                      <td className="px-3 py-2 font-medium text-ink">{c.category_name || c.category_id}</td>
                      <td className="px-3 py-2 text-slate-700">{c.category_name_am || "—"}</td>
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
          )}
        </div>
      </div>
    </Modal>
  );
}
