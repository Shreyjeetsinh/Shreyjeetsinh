import { toHash } from "./route";

/** Stands in for next/link. */
export default function Link({ href, ...rest }: React.ComponentProps<"a"> & { href: string }) {
  return <a href={toHash(href)} {...rest} />;
}
