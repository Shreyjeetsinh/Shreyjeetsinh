import type { Tasks } from "./ports.ts";

type Issue = { identifier: string };

/** Linear's GraphQL API. It accepts our own UUID as the issue's id, which is what makes a retry safe. */
export function linear(o: { key: string; teamId: string; http?: typeof fetch }): Tasks {
  const http = o.http ?? fetch;
  const call = async <T>(query: string, variables: object): Promise<T> => {
    const res = await http("https://api.linear.app/graphql", {
      method: "POST",
      headers: { authorization: o.key, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(10_000),
    });
    // A GraphQL failure can arrive with status 200, so both are checked.
    const body = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] };
    if (body.errors?.length) throw new Error(`Linear: ${body.errors[0]!.message}`);
    if (!res.ok || !body.data) throw new Error(`Linear answered ${res.status}`);
    return body.data;
  };
  return {
    find: async (id) => {
      const d = await call<{ issues: { nodes: Issue[] } }>("query Find($id: ID!) { issues(filter: { id: { eq: $id } }) { nodes { identifier } } }", { id });
      return d.issues.nodes[0]?.identifier;
    },
    create: async (t) => {
      const d = await call<{ issueCreate: { success: boolean; issue: Issue | null } }>(
        "mutation Create($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier } } }",
        { input: { ...t, teamId: o.teamId } },
      );
      if (!d.issueCreate.success || !d.issueCreate.issue) throw new Error("Linear didn't create the issue");
      return d.issueCreate.issue.identifier;
    },
  };
}
