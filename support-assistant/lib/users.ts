export type Scope = "billing" | "payments";

export type User = {
  id: string;
  name: string;
  role: "Owner" | "Leasing agent";
  company: string;
  companyId: string;
  properties: "all" | string[];
  scopes: Scope[];
};

export const users: User[] = [
  { id: "maya", name: "Maya Ellison", role: "Owner", company: "Harbor Lettings", companyId: "harbor", properties: "all", scopes: ["billing", "payments"] },
  { id: "tom", name: "Tom Reyes", role: "Leasing agent", company: "Harbor Lettings", companyId: "harbor", properties: ["Mill Lane"], scopes: [] },
  { id: "priya", name: "Priya Nair", role: "Owner", company: "Northgate Homes", companyId: "northgate", properties: "all", scopes: ["billing", "payments"] },
];

export const findUser = (id: string | undefined) => users.find((u) => u.id === id);
