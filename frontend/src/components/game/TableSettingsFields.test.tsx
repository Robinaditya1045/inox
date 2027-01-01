import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { asForm, DEFAULT_SETTINGS, readForm } from "../../utils/poker/settings";
import { TableSettingsFields } from "./TableSettingsFields";

const fields = (
  rest: Partial<Parameters<typeof TableSettingsFields>[0]> = {},
) => {
  const form = rest.form ?? asForm(DEFAULT_SETTINGS);
  return renderToStaticMarkup(
    <TableSettingsFields
      form={form}
      errors={readForm(form).errors}
      onChange={() => {}}
      isPrivate={false}
      {...rest}
    />,
  );
};

describe("the settings of a table", () => {
  it("show the preset that is chosen, and no preset for other times", () => {
    expect(fields()).toMatch(/checked=""[^>]*value="standard"/);
    const other = { ...asForm(DEFAULT_SETTINGS), act: "25" };
    expect(fields({ form: other })).not.toContain('checked=""');
  });

  it("name the big blind, which nobody has to type", () => {
    expect(fields()).toContain("Big blind 10");
  });

  it("say what is allowed where something is wrong", () => {
    const html = fields({
      form: { ...asForm(DEFAULT_SETTINGS), seats: "12" },
    });
    expect(html).toContain("Has to be 2 to 9");
    expect(html).toMatch(/<details[^>]* open=""/);
    expect(fields()).not.toMatch(/<details[^>]* open=""/);
  });

  it("offer to approve people only at a private table", () => {
    expect(fields()).not.toContain("Approve");
    expect(fields({ isPrivate: true })).toContain("Approve who sits");
  });
});
