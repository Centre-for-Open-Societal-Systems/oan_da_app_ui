import { beforeEach, describe, expect, it, vi } from "vitest";

const { authRequest } = vi.hoisted(() => ({ authRequest: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest }));

import { createKbCategory, disabledKbCategoryIds, kbCategoryLabels, listKbCategories, listKbCategoryRows, resetKbCategories, updateKbCategory } from "./knowledgeApi";

const rows = [
  { category_id: "KB-CAT-00001", category_name: "Fertilizers and Pesticides", category_name_am: null, color: null, sort_order: 0, enabled: 1 },
  { category_id: "Livestock", category_name: "Livestock", sort_order: 1, enabled: 0 },
];

beforeEach(() => {
  authRequest.mockReset();
  resetKbCategories();
});

describe("KB categories by category_id", () => {
  it("lists every category for the table, or only the enabled ones when asked", async () => {
    authRequest.mockResolvedValue({ data: rows });
    await listKbCategoryRows();
    expect(authRequest).toHaveBeenLastCalledWith("/da-services/knowledge-base/categories");
    await listKbCategoryRows({ enabled: 1 });
    expect(authRequest).toHaveBeenLastCalledWith("/da-services/knowledge-base/categories?enabled=1");
  });

  it("gives the tabs the enabled categories as id + label, and labels for every id", async () => {
    authRequest.mockResolvedValueOnce({ data: rows });
    expect(await listKbCategories()).toEqual([{ id: "KB-CAT-00001", label: "Fertilizers and Pesticides" }]);
    expect(await kbCategoryLabels()).toEqual({ "KB-CAT-00001": "Fertilizers and Pesticides", Livestock: "Livestock" });
    expect([...(await disabledKbCategoryIds())]).toEqual(["Livestock"]);
    expect(authRequest).toHaveBeenCalledTimes(1);
  });

  it("creates with POST and toggles with PATCH by category_id, then reads the list again", async () => {
    authRequest.mockResolvedValueOnce({ data: rows });
    await listKbCategories();
    authRequest.mockResolvedValueOnce({ data: { ...rows[0], category_id: "KB-CAT-00002", category_name: "Soil" } });
    await createKbCategory({ category_name: "Soil", enabled: 1 });
    expect(authRequest).toHaveBeenLastCalledWith("/da-services/knowledge-base/categories", { method: "POST", body: { category_name: "Soil", enabled: 1 } });
    authRequest.mockResolvedValueOnce({ data: { ...rows[0], enabled: 0 } });
    await updateKbCategory("KB-CAT-00001", { enabled: 0 });
    expect(authRequest).toHaveBeenLastCalledWith("/da-services/knowledge-base/categories/KB-CAT-00001", { method: "PATCH", body: { enabled: 0 } });
    authRequest.mockResolvedValueOnce({ data: [] });
    expect(await listKbCategories()).toEqual([]);
  });
});
