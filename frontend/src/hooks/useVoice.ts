import { useContext } from "react";
import {
  VoiceContext,
  type VoiceContextValue,
} from "../contexts/voice.context";

export const useVoice = (): VoiceContextValue => {
  const context = useContext(VoiceContext);
  if (!context) {
    throw new Error("useVoice must be used within a VoiceProvider");
  }
  return context;
};
