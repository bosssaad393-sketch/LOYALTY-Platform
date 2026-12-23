import { Fragment } from "react";
import { ORBYN_SITE, orbynLink } from "@/lib/brand";

/**
 * A footer line with "orbyn.co" as a quiet link to Orbyn's site, opened in a new tab (Saad, 2026-12-11: guests who
 * tap it reach his site, where they can contact him). Everything else in the line stays plain text; a line without
 * "orbyn.co" (a client's own BRAND_POWERED_BY words) renders as it is. Works in server and client components.
 */
export default function PoweredBy({ text, href }: { text: string; /** Pass it from a client component, where the venue setting cannot be read. */ href?: string }) {
  const to = href ?? orbynLink();
  if (!text) return null;
  const parts = text.split(ORBYN_SITE);
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <a className="orbyn-link" href={to} target="_blank" rel="noopener" dir="ltr">{ORBYN_SITE}</a>
          )}
        </Fragment>
      ))}
    </>
  );
}
