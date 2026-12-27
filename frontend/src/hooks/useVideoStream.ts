import { useEffect, useRef } from "react";

/** Attaches a stream to a <video>; srcObject has no attribute to render. */
export function useVideoStream(stream: MediaStream) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (element && element.srcObject !== stream) {
      element.srcObject = stream;
      // A track can arrive well after the click that started the call, which is
      // late enough for autoplay to be refused; play() surfaces that instead of
      // leaving a silently frozen frame.
      element.play().catch(() => {});
    }
  }, [stream]);

  return ref;
}
