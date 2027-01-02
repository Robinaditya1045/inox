import { expect, it } from "vitest";
import { isMutedInCall, voiceStatus } from "./voiceStatus";

const fine = {
  isWanted: true,
  modelProblem: null,
  micProblem: null,
  isLoaded: true,
  hasMicrophone: true,
  hasSound: true,
} as const;

it("is on when everything works", () => {
  expect(voiceStatus(fine)).toBe("on");
});

it("names what is in the way, and the worst of it first", () => {
  expect(voiceStatus({ ...fine, hasSound: false })).toBe("silent");
  expect(voiceStatus({ ...fine, hasMicrophone: false })).toBe("starting");
  expect(voiceStatus({ ...fine, isLoaded: false })).toBe("starting");
  const noMic = { ...fine, hasMicrophone: false };
  expect(voiceStatus({ ...noMic, micProblem: "blocked" })).toBe("blocked");
  expect(voiceStatus({ ...noMic, micProblem: "missing" })).toBe("missing");
  const broken = { ...noMic, isLoaded: false, micProblem: "blocked" } as const;
  expect(voiceStatus({ ...broken, modelProblem: "no-space" })).toBe("no-space");
  expect(voiceStatus({ ...broken, modelProblem: "failed" })).toBe("failed");
});

it("forgets a refusal once there is a microphone, from the call", () => {
  expect(voiceStatus({ ...fine, micProblem: "blocked" })).toBe("on");
});

it("is off for people without a seat, whatever else is wrong", () => {
  expect(
    voiceStatus({ ...fine, isWanted: false, modelProblem: "failed" }),
  ).toBe("off");
});

it("counts as muted until I unmute or leave, also while the call reconnects", () => {
  for (const call of ["connected", "connecting", "failed"] as const) {
    expect(isMutedInCall(call, true)).toBe(true);
    expect(isMutedInCall(call, false)).toBe(false);
  }
  expect(isMutedInCall("disconnected", true)).toBe(false);
});
