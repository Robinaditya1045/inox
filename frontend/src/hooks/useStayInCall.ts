import { useEffect, useRef, useState } from "react";
import { CallWatch } from "../utils/callWatch";
import { usePermissions } from "./usePermissions";
import { useRTC } from "./useRTC";

/** Joins the voice call again when it breaks off by itself, muted if it was muted. */
export const useStayInCall = (isSocketOpen: boolean): void => {
  const {
    connectionState: connection,
    hasMicrophone,
    isAudioMuted,
    connectAudio,
    toggleMute,
  } = useRTC();
  const { can_stream_audio: mayTalk } = usePermissions();
  const [watch] = useState(() => new CallWatch());
  const wasMutedRef = useRef(false);

  useEffect(() => {
    const wait = watch.wait({
      connection,
      hasMicrophone,
      isSocketOpen,
      mayTalk,
    });
    if (wait === null) return;
    const timer = setTimeout(() => {
      watch.tried();
      wasMutedRef.current = isAudioMuted;
      void connectAudio();
    }, wait);
    return () => clearTimeout(timer);
  }, [
    watch,
    connection,
    hasMicrophone,
    isSocketOpen,
    mayTalk,
    isAudioMuted,
    connectAudio,
  ]);

  // A new call starts unmuted. This is long before it carries any sound.
  useEffect(() => {
    if (!wasMutedRef.current || !hasMicrophone || connection === "failed") {
      return;
    }
    wasMutedRef.current = false;
    if (!isAudioMuted) toggleMute();
  }, [hasMicrophone, connection, isAudioMuted, toggleMute]);
};
