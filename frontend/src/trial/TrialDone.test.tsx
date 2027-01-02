import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { TrialResult } from "./score";
import { DoneScreen } from "./TrialDone";

// The API client needs a browser as soon as it is loaded.
vi.mock("./trialApi", () => ({ trialApi: {} }));

const result: TrialResult = {
  version: 1,
  person: "ana",
  startedAt: "2027-01-05T19:00:00.000Z",
  device: "test",
  output: "headphones",
  languages: "English",
  prompts: [
    { say: "Call", heard: { kind: "call" }, confidence: 1, delayMs: 300 },
  ],
  talk: { seconds: 600, moves: [] },
};
const screen = (
  state: "sending" | "sent" | "failed",
  recordingMB = 0,
  isStored = state === "sent",
) =>
  renderToStaticMarkup(
    <DoneScreen
      result={result}
      isStored={isStored}
      recordingMB={recordingMB}
      state={state}
      onRetry={() => {}}
      onSave={() => {}}
      onLeave={() => {}}
    />,
  );

it("shows what came of the trial while it sends it", () => {
  expect(screen("sending")).toContain("It got 1 right away");
  expect(screen("sending")).toContain("Sending your results…");
  expect(screen("sending")).not.toContain("Leave");
});

it("says so when a recording makes it slow", () => {
  expect(screen("sending", 31, true)).toContain("your recording (31 MB)");
});

it("lets people go only once their results have arrived", () => {
  expect(screen("sent")).toContain("You can close this page.");
  expect(screen("sent")).toContain("Leave");
});

it("keeps the results safe when they can't be sent", () => {
  const html = screen("failed");
  expect(html).toContain("Your results didn’t reach Inox.");
  expect(html).toContain("Try again");
  expect(html).toContain("Save a copy");
  expect(html).not.toContain("Leave");
});

it("lets people go without their recording once the results are in", () => {
  const html = screen("sending", 31, true);
  expect(html).toContain("Your results have arrived.");
  expect(html).toContain("your recording (31 MB)");
  expect(html).toContain("Leave");
  expect(html).toContain("Save a copy");
});

it("says what is missing when only the recording failed", () => {
  const html = screen("failed", 31, true);
  expect(html).toContain("Your results have arrived, but your recording");
  expect(html).not.toContain("Your results didn’t reach Inox");
  for (const way of ["Try again", "Save a copy", "Leave"])
    expect(html).toContain(way);
});
