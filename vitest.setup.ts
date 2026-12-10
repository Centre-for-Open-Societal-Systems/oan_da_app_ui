import { beforeEach } from "vitest";
import { resetAuthReads } from "@/features/auth/session";
import { resetSharedReads } from "@/lib/sharedRead";

// Every test starts with no shared reads kept from the test before it (the API layer shares identical GETs for a few seconds).
// Imported from the session module, not the feature barrel: the barrel would load the whole auth feature before a test
// file's vi.mock calls run, and modules loaded that early keep the real implementations.
beforeEach(() => {
  resetAuthReads();
  resetSharedReads();
});
