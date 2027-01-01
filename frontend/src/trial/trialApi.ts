import { apiClient } from "../api/client";
import type { TrialResult } from "./score";

export const trialApi = {
  /**
   * Stores the results and, when there is one, the recording. Safe to call again
   * after a failure: the server keeps one trial per person and start.
   */
  async send(result: TrialResult, recording: Blob | null): Promise<void> {
    const { id } = await apiClient.post<{ id: string }>(
      "/voice-trials",
      result,
    );
    if (!recording) return;
    await apiClient.request(`/voice-trials/${id}/recording`, {
      method: "PUT",
      headers: { "Content-Type": "audio/wav" },
      body: recording,
    });
  },
};
