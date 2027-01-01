import { beforeEach, expect, it, vi } from "vitest";
import { apiClient } from "../api/client";
import type { TrialResult } from "./score";
import { trialApi } from "./trialApi";

vi.mock("../api/client", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), request: vi.fn() },
}));
const get = vi.mocked(apiClient.get);
const post = vi.mocked(apiClient.post);
const request = vi.mocked(apiClient.request);

const result = { version: 1, person: "ana" } as TrialResult;
const wav = new Blob(["RIFF"], { type: "audio/wav" });

beforeEach(() => {
  vi.resetAllMocks();
  post.mockResolvedValue({ id: "trial-1" });
  request.mockResolvedValue({});
});

it("sends the results, and nothing else when there is no recording", async () => {
  await trialApi.send(result, null, () => {});
  expect(post).toHaveBeenCalledWith("/voice-trials", result);
  expect(request).not.toHaveBeenCalled();
});

it("sends the recording to the trial the server just stored", async () => {
  await trialApi.send(result, wav, () => {});
  expect(request).toHaveBeenCalledWith("/voice-trials/trial-1/recording", {
    method: "PUT",
    headers: { "Content-Type": "audio/wav" },
    body: wav,
  });
});

it("says so when the recording didn't make it, even though the results did", async () => {
  request.mockRejectedValue(new Error("network"));
  const onStored = vi.fn();
  await expect(trialApi.send(result, wav, onStored)).rejects.toThrow("network");
  expect(onStored).toHaveBeenCalledOnce();
});

it("doesn't say the results are in when they aren't", async () => {
  post.mockRejectedValue(new Error("network"));
  const onStored = vi.fn();
  await expect(trialApi.send(result, wav, onStored)).rejects.toThrow("network");
  expect(onStored).not.toHaveBeenCalled();
});

it("asks whether somebody may take part", async () => {
  get.mockResolvedValue({ allowed: false });
  await expect(trialApi.isInvited()).resolves.toBe(false);
  expect(get).toHaveBeenCalledWith("/voice-trials/access");
});
