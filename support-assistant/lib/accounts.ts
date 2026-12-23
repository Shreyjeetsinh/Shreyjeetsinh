import { users, type User } from "./users";

/**
 * Stands in for the product's own REST API. Every read goes through `accountApi(user)`,
 * where `user` comes from the signed session, never from the question or from a model.
 */
type Property = { name: string; units: number };
type Lease = { tenant: string; unit: string; property: string; ends: string };
type Request = { title: string; unit: string; property: string; status: string; opened: string };
type Overdue = { tenant: string; property: string; amount: number; days: number };

type Company = {
  properties: Property[];
  leases: Lease[];
  requests: Request[];
  overdue: Overdue[];
  billing: { plan: string; price: number; unitLimit: number; nextPayment: string; card: string; lastInvoice: { number: string; amount: number; date: string } };
};

const companies: Record<string, Company> = {
  harbor: {
    properties: [
      { name: "Quayside Court", units: 48 },
      { name: "Mill Lane", units: 22 },
      { name: "Station Yard", units: 36 },
    ],
    leases: [
      { tenant: "D. Okafor", unit: "Flat 12", property: "Quayside Court", ends: "2027-01-14" },
      { tenant: "R. and L. Marsh", unit: "Flat 31", property: "Quayside Court", ends: "2027-01-31" },
      { tenant: "S. Lindqvist", unit: "No. 7", property: "Mill Lane", ends: "2027-02-10" },
      { tenant: "J. Abara", unit: "Unit 18", property: "Station Yard", ends: "2027-02-28" },
    ],
    requests: [
      { title: "Boiler losing pressure", unit: "No. 3", property: "Mill Lane", status: "Assigned", opened: "2026-12-21" },
      { title: "Entry buzzer not working", unit: "Flat 9", property: "Quayside Court", status: "New", opened: "2026-12-22" },
      { title: "Leak under kitchen sink", unit: "Unit 22", property: "Station Yard", status: "Assigned", opened: "2026-12-19" },
    ],
    overdue: [
      { tenant: "T. Brennan", property: "Station Yard", amount: 1180, days: 9 },
      { tenant: "P. Castellanos", property: "Quayside Court", amount: 640, days: 4 },
    ],
    billing: { plan: "Growth", price: 129, unitLimit: 250, nextPayment: "2027-01-06", card: "Visa ending 4242", lastInvoice: { number: "LN-20418", amount: 129, date: "2026-12-06" } },
  },
  northgate: {
    properties: [{ name: "Alder House", units: 31 }],
    leases: [{ tenant: "M. Tanaka", unit: "Flat 4", property: "Alder House", ends: "2027-02-05" }],
    requests: [{ title: "Hallway light out", unit: "Common area", property: "Alder House", status: "New", opened: "2026-12-20" }],
    overdue: [],
    billing: { plan: "Starter", price: 49, unitLimit: 50, nextPayment: "2027-01-19", card: "Mastercard ending 5100", lastInvoice: { number: "LN-20655", amount: 49, date: "2026-12-19" } },
  },
};

export class NotAllowed extends Error {}

export function accountApi(user: User) {
  const company = companies[user.companyId];
  const visible = (property: string) => user.properties === "all" || user.properties.includes(property);
  const requireScope = (scope: User["scopes"][number]) => {
    if (!user.scopes.includes(scope)) throw new NotAllowed(scope);
  };
  return {
    properties: () => company.properties.filter((p) => visible(p.name)),
    leases: () => company.leases.filter((l) => visible(l.property)),
    requests: () => company.requests.filter((r) => visible(r.property)),
    overdue: () => {
      requireScope("payments");
      return company.overdue.filter((o) => visible(o.property));
    },
    billing: () => {
      requireScope("billing");
      return company.billing;
    },
  };
}

/** Names this user may mention. Anything else that looks like a company or person gets refused. */
export function ownNames(user: User): string[] {
  const api = accountApi(user);
  return [user.company, user.name, ...api.properties().map((p) => p.name), ...api.leases().map((l) => l.tenant)];
}

/** Every other customer's name. Used only to refuse, never to answer. */
export const otherCompanies = (user: User) =>
  [...new Set(users.filter((u) => u.companyId !== user.companyId).map((u) => u.company))];
