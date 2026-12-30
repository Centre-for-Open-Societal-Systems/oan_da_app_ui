// Role model and role-scoped navigation (FSD D3 §2.2, §2.4, §3.1.1, Appendix B/D).
// Navigation is deny-by-default: an item is visible only to the roles listed on it.

export const ROLES = ["DA", "Supervisor", "Executive", "Admin", "CommsOfficer", "SuperAdmin"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  DA: "Development Agent",
  Supervisor: "Supervisor (Woreda)",
  Executive: "Executive (Regional)",
  Admin: "OAN / ATI Administrator",
  CommsOfficer: "Communications Officer",
  SuperAdmin: "Super Admin",
};

/** The service's name, shown in the header on every page. */
export const SERVICE_NAME = "Development Agent Services";

/** The signed-in user's role as the header names it before the service name, e.g. "DA · Development Agent Services". */
export const ROLE_SHORT_LABELS: Record<Role, string> = {
  DA: "DA",
  Supervisor: "Supervisor",
  Executive: "Executive",
  Admin: "Admin",
  CommsOfficer: "Communications Officer",
  SuperAdmin: "Super Admin",
};

/** Scope line shown under the role in the sidebar footer (Appendix D: identity shown in the sidebar footer). */
export const ROLE_SCOPES: Record<Role, string> = {
  DA: "Own record · Bako Tibe",
  Supervisor: "Woreda · Bako Tibe",
  Executive: "Region · Oromia (read)",
  Admin: "All regions",
  CommsOfficer: "Broadcast domain",
  SuperAdmin: "All regions · all departments",
};

export type Part = 1 | 2 | "shared";

export interface NavItem {
  title: string;
  href: string;
  roles: readonly Role[];
  /** A different label for some roles, e.g. the Supervisor's "My Teams" for the agents registry. */
  titleFor?: Partial<Record<Role, string>>;
  /** Part 2 items are rendered but disabled ("coming soon") — the nav shape is final per §2.4. */
  part: Part;
}

export interface NavGroup {
  /** Empty title = the ungrouped "Top" group. */
  title: string;
  items: NavItem[];
}

// Super Admin has its own four-item rail (Dashboard · Department · Users · Roles) and none of the field modules.
const ALL: readonly Role[] = ROLES.filter((r) => r !== "SuperAdmin");
const OFFICERS: readonly Role[] = ["Supervisor", "Executive", "Admin"];

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "",
    items: [
      { title: "Dashboard", href: "/dashboard", roles: [...ALL, "SuperAdmin"], part: "shared" },
      { title: "Department", href: "/department", roles: ["SuperAdmin"], part: "shared" },
      { title: "Users", href: "/users", roles: ["SuperAdmin"], part: "shared" },
      { title: "Roles", href: "/roles", roles: ["SuperAdmin"], part: "shared" },
    ],
  },
  {
    title: "Farmer Management",
    items: [
      { title: "My Farmers", href: "/farmers", roles: ["DA", "Supervisor", "Executive", "Admin"], part: 1 },
      // The Executive reads Model Farmers, Grievances, Broadcast and Advisors; their pages hide every action from them.
      { title: "Model Farmers", href: "/model-farmers", roles: ["DA", "Supervisor", "Executive", "Admin"], part: 1 },
      { title: "Grievances", href: "/grievances", roles: ["DA", "Supervisor", "Executive", "Admin"], part: 1 },
    ],
  },
  {
    title: "Agent Registry",
    items: [
      // The DA sees their own Woreda team here; the full registry is for officers.
      { title: "My Teams", href: "/my-teams", roles: ["DA"], part: 1 },
      // The Supervisor's team is the agents registry of their Woreda, so it is named "My Teams" for them.
      { title: "Agents", href: "/agents", roles: OFFICERS, titleFor: { Supervisor: "My Teams" }, part: 1 },
      // Org hierarchy (region → kebele tree, supervisors and teams) sits right under My Teams, scoped to the user's own
      // area (see features/hierarchy/scope.ts). Only Executive and Admin see it; DA, Supervisor and the Communications
      // Officer do not.
      { title: "Hierarchy", href: "/hierarchy", roles: ["Executive", "Admin"], part: 1 },
      // Supervisor sees field operations here (visits + kebele assignment) instead of the registry-admin items
      { title: "Field Visits", href: "/visits", roles: ["Supervisor"], part: 1 },
      { title: "Assignments", href: "/assignments", roles: ["Supervisor"], part: 1 },
      // Lifecycle Management (/lifecycle) is Part 2: hidden from the sidebar; the page still opens by URL.
      // Profile changes are approved twice: a Supervisor of the DA's Woreda (level 1), then an OAN Administrator (level 2).
      { title: "Approvals", href: "/approvals", roles: ["Supervisor", "Admin"], part: 1 },
      // Internal Feedback (/feedback) is hidden from the sidebar; the page still opens by URL.
    ],
  },
  // The Leave section (Leave Overview, Leave Configure, Government Calendar for the Admin; My Leave and Team Leave
  // for the others) is hidden from the sidebar; the pages still open by URL.
  {
    title: "Communication",
    items: [
      { title: "Knowledge Base", href: "/knowledge", roles: ALL, part: 1 },
      { title: "Broadcast", href: "/broadcast", roles: ["DA", "Supervisor", "Executive", "CommsOfficer", "Admin"], part: 1 },
      // The Supervisor broadcasts to their Woreda from Broadcast. The Communications Officer's rail is Dashboard,
      // Knowledge Base and Broadcast only.
      // Admin maintains the directory; DAs and Supervisors open it from the Advisors button of their team page.
      { title: "Advisors", href: "/advisors", roles: ["Executive", "Admin"], part: 1 },
    ],
  },
  {
    title: "Performance",
    items: [
      // My Performance (/performance) and Training (/training) are hidden from the sidebar; the pages still open by URL.
      // Appraisals (/appraisals), Monitoring (/monitoring), Reviews (/reviews), Coaching (/coaching) and Recognition
      // (/recognition) are Part 2: hidden from the sidebar; the pages that exist still open by URL.
      // The performance team view (/performance/teams) is hidden from the sidebar (the Supervisor's My Teams is
      // /agents); the page still opens by URL.
      { title: "Surveys", href: "/surveys", roles: ["DA", "Supervisor", "Executive", "Admin"], part: 1 },
    ],
  },
  {
    title: "Administration",
    items: [
      { title: "Users & Roles", href: "/admin/users", roles: ["Admin"], part: "shared" },
      // Reports (/admin/reports) is hidden from the sidebar for every role; the page still opens by URL.
    ],
  },
];

/** Groups + items the given role may see; groups with nothing visible are dropped. */
export function navForRole(role: Role): NavGroup[] {
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)).map((i) => ({ ...i, title: i.titleFor?.[role] ?? i.title })) })).filter((g) => g.items.length > 0);
  // Admin works registry-first: Agent Registry sits right after the Dashboard, Farmer Management second.
  if (role !== "Admin") return groups;
  const registry = groups.find((g) => g.title === "Agent Registry");
  if (!registry) return groups;
  const rest = groups.filter((g) => g !== registry);
  return [rest[0], registry, ...rest.slice(1)];
}

/** Sub-routes that are not their own nav item but belong under a parent for the header title. */
export const PAGE_TITLES: { prefix: string; title: string }[] = [
  { prefix: "/dashboard", title: "Dashboard" },
  { prefix: "/profile", title: "My Profile" },
  // DA-ID, Fayda and Registry sync are tabs of the Agents module, so the header keeps the parent title.
  { prefix: "/agents/daid", title: "Agents" },
  { prefix: "/agents/fayda", title: "Agents" },
  { prefix: "/agents/", title: "DA Profile" },
  { prefix: "/agents", title: "Agents" },
  { prefix: "/my-teams", title: "My Teams" },
  { prefix: "/hierarchy", title: "Org Hierarchy" },
  { prefix: "/approvals", title: "Approvals" },
  { prefix: "/lifecycle/leave", title: "My Leave" },
  { prefix: "/team-leave", title: "Team Leave" },
  { prefix: "/leave-overview", title: "Leave Overview" },
  { prefix: "/leave-configure", title: "Leave Configure" },
  { prefix: "/government-calendar", title: "Government Calendar" },
  { prefix: "/lifecycle", title: "Lifecycle Management" },
  { prefix: "/feedback", title: "Internal Feedback" },
  { prefix: "/farmers/crop-report", title: "Crop Sown Survey" },
  { prefix: "/farmers/livestock-report", title: "Livestock Survey" },
  { prefix: "/farmers/", title: "Farmer Profile" },
  { prefix: "/farmers", title: "My Farmers" },
  { prefix: "/visits/", title: "Visit Planner" },
  { prefix: "/visits", title: "Visits" },
  { prefix: "/assignments", title: "Agent Assignment" },
  { prefix: "/model-farmers/packages", title: "Packages" },
  { prefix: "/model-farmers", title: "Model Farmers" },
  { prefix: "/grievances", title: "Grievances" },
  { prefix: "/knowledge", title: "Knowledge Base" },
  { prefix: "/broadcast", title: "Broadcast" },
  { prefix: "/notifications", title: "Notifications" },
  { prefix: "/404-error", title: "Page not found" },
  { prefix: "/advisors", title: "Advisors" },
  { prefix: "/performance/kpi-entry", title: "KPI Entry" },
  { prefix: "/performance/teams/targets", title: "Set Targets" },
  { prefix: "/performance/teams", title: "My Teams" },
  { prefix: "/appraisals", title: "Appraisals" },
  { prefix: "/monitoring", title: "Monitoring" },
  { prefix: "/coaching", title: "Coaching" },
  { prefix: "/recognition", title: "Recognition" },
  { prefix: "/performance", title: "My Performance" },
  { prefix: "/reviews/history", title: "Review History" },
  { prefix: "/reviews", title: "Reviews" },
  { prefix: "/surveys/templates/", title: "Survey Template" },
  { prefix: "/surveys/", title: "Survey Capture" },
  { prefix: "/surveys", title: "Surveys" },
  { prefix: "/training/agents", title: "Agent Training" },
  { prefix: "/training", title: "Training" },
  { prefix: "/department", title: "Department" },
  { prefix: "/users", title: "Users" },
  { prefix: "/roles", title: "Roles" },
  { prefix: "/admin/users", title: "Users & Roles" },
  { prefix: "/admin/reports", title: "Reports" },
];

export const pageTitleFor = (pathname: string, role?: Role) => {
  if (role === "Supervisor" && pathname === "/agents") return "My Teams";
  if (pathname.startsWith("/visits/") && pathname.endsWith("/outcome")) return "Visit Outcome";
  if (pathname.startsWith("/farmers/") && pathname.endsWith("/services")) return "Farmer Services";
  return PAGE_TITLES.find((p) => pathname.startsWith(p.prefix))?.title ?? "Dashboard";
};
