import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TrialSetup } from "./TrialSetup";

const setup = (props: Partial<Parameters<typeof TrialSetup>[0]> = {}) =>
  renderToStaticMarkup(
    <TrialSetup
      talkSeconds={600}
      status="ready"
      onStart={() => {}}
      {...props}
    />,
  );
const button = (html: string) => /<button[^>]*type="submit".*$/.exec(html)![0];

it("says how long it takes and what leaves the device", () => {
  const html = setup();
  expect(html).toContain("chat with the others for 10 minutes");
  expect(html).toContain("about 15 minutes");
  expect(html).toContain("No sound and no other words are sent");
  expect(html).toContain("deleted when testing ends");
});

it("records nobody who didn't ask for it", () => {
  const box = /<input[^>]*type="checkbox"[^>]*>/.exec(setup())![0];
  expect(box).toContain('name="record"');
  expect(box).not.toContain("checked");
});

it("waits for the room before it can start", () => {
  expect(button(setup({ status: "joining" }))).toContain("disabled");
  expect(button(setup())).not.toContain("disabled");
});

it("says what it is loading, and offers another go when that fails", () => {
  expect(setup({ status: "loading" })).toContain(
    "Loading the listener. About 45 MB, only the first time.",
  );
  const failed = setup({ status: "failed" });
  expect(failed).toContain("The listener didn’t load.");
  expect(button(failed)).toContain("Try again");
  expect(button(failed)).not.toContain("disabled");
});
