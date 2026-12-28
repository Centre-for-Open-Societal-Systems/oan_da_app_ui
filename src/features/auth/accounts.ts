import type { Role } from "@/lib/rbac";

// Former demo sign-in accounts. Login now goes to the backend (see ./login); the Register page still checks
// new emails against this list so it does not hand out one of these addresses.

export interface DemoAccount {
  email: string;
  password: string;
  role: Role;
  name: string;
}

/** A demo address. Only an account that signs in locally (MOCK_LOGIN_ROLES) has a password; the rest sign in at the backend. */
export type DemoAddress = Omit<DemoAccount, "password"> & { password?: string };

export const DEMO_ACCOUNTS: DemoAddress[] = [
  { email: "developmentagent@gmail.com", role: "DA", name: "Tadesse Alemu" },
  { email: "supervisor@gmail.com", role: "Supervisor", name: "Almaz Tesfaye" },
  { email: "executive@gmail.com", role: "Executive", name: "Dawit Haile" },
  { email: "admin@gmail.com", role: "Admin", name: "Selam Bekele" },
  { email: "communications@gmail.com", role: "CommsOfficer", name: "Hana Girma" },
  { email: "superadmin@gmail.com", password: "superadmin@123", role: "SuperAdmin", name: "Tadesse Alemu" },
];

// Accounts that still sign in locally, with no backend call (the Super Admin screens run on mock data).
export const MOCK_LOGIN_ROLES: readonly Role[] = ["SuperAdmin"];
