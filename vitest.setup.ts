import { beforeEach } from "vitest";
import { resetAuthReads } from "@/features/auth";
import { resetSharedReads } from "@/lib/sharedRead";

// Every test starts with no shared reads kept from the test before it (the API layer shares identical GETs for a few seconds).
beforeEach(() => {
  resetAuthReads();
  resetSharedReads();
});
