// The DISCOM account types and what each may do. Used by the pages to show the right buttons and by the server to decide.

export type DiscomRole = "admin" | "operator" | "viewer" | "master";
export interface DiscomUser {
  id: string;
  login: string;
  name: string;
  role: DiscomRole;
  mustChange: boolean;
}

export const ROLES: Record<DiscomRole, { label: string; about: string }> = {
  admin: { label: "Admin", about: "Manages staff and can ask homes for help" },
  operator: { label: "Operator", about: "Can ask homes for help" },
  viewer: { label: "Viewer", about: "Can only look" },
  master: { label: "Master", about: "Sees everything and can ask homes for help. Cannot change accounts" },
};
/** Accounts an admin can create on the website. The master account is made only with `npm run discom:account`. */
export const STAFF_ROLES = ["operator", "viewer", "admin"] as const;

export const canAsk = (r: DiscomRole) => r !== "viewer";
export const canSeeTeam = (r: DiscomRole) => r === "admin" || r === "master";
export const canManageTeam = (r: DiscomRole) => r === "admin";
/** A home's own readings are never for DISCOM staff; reviewers may see those of our own test puck. */
export const canSeePrototype = (r: DiscomRole) => r === "master";
/** The master account is shared, so nobody who uses it may change its password and lock the others out. */
export const canChangePassword = (r: DiscomRole) => r !== "master";
