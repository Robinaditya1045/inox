import { apiClient } from "../api/client";
import type { TrialResult } from "./score";

export const trialApi = {
  /** Whether the server takes results from the signed-in person. */
  async isInvited(): Promise<boolean> {
    const { allowed } = await apiClient.get<{ allowed: boolean }>(
      "/voice-trials/access",
    );
    return allowed;
  },

  /**
   * Stores the results and, when there is one, the recording, which takes much
   * longer. Safe to call again after a failure: the server keeps one trial per
   * person and start.
   */
  async send(
    result: TrialResult,
    recording: Blob | null,
    onStored: () => void,
  ): Promise<void> {
    const { id } = await apiClient.post<{ id: string }>(
      "/voice-trials",
      result,
    );
    onStored();
    if (!recording) return;
    await apiClient.request(`/voice-trials/${id}/recording`, {
      method: "PUT",
      headers: { "Content-Type": "audio/wav" },
      body: recording,
    });
  },
};
