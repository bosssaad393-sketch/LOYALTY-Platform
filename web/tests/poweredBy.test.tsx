import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PoweredBy from "../src/components/PoweredBy";

describe("PoweredBy (the orbyn.co link under guest pages)", () => {
  it("links orbyn.co to Orbyn's site in a new tab and keeps the rest as text", () => {
    const html = renderToStaticMarkup(<PoweredBy text="Spaloon Rewards · Powered by orbyn.co" />);
    expect(html).toBe('Spaloon Rewards · Powered by <a class="orbyn-link" href="https://orbyn.co" target="_blank" rel="noopener" dir="ltr">orbyn.co</a>');
  });

  it("works in Arabic", () => {
    expect(renderToStaticMarkup(<PoweredBy text="مقدّم من orbyn.co" />)).toContain('مقدّم من <a class="orbyn-link" href="https://orbyn.co"');
  });

  it("leaves a client's own words alone and shows nothing for an empty line", () => {
    expect(renderToStaticMarkup(<PoweredBy text="Powered by Acme Digital" />)).toBe("Powered by Acme Digital");
    expect(renderToStaticMarkup(<PoweredBy text="" />)).toBe("");
  });
});
