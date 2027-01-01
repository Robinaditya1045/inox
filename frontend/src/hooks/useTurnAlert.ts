import { useEffect } from "react";

/** Two short notes, made here so that there is no file to load. */
function chime(): void {
  const context = new AudioContext();
  const play = (pitch: number, at: number) => {
    const note = context.createOscillator();
    const volume = context.createGain();
    const start = context.currentTime + at;
    note.type = "triangle";
    note.frequency.value = pitch;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.16, start + 0.01);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.3);
    note.connect(volume).connect(context.destination);
    note.start(start);
    note.stop(start + 0.32);
    return note;
  };
  play(660, 0);
  play(880, 0.14).onended = () => void context.close();
}

/** Calls somebody back from another tab when it is their turn. */
export const useTurnAlert = (isMyTurn: boolean, hasSound: boolean): void => {
  useEffect(() => {
    if (!isMyTurn) return;
    const title = document.title;
    const show = () => {
      document.title = document.hidden ? "Your turn! Inox" : title;
    };
    show();
    if (document.hidden && hasSound) chime();
    document.addEventListener("visibilitychange", show);
    return () => {
      document.removeEventListener("visibilitychange", show);
      document.title = title;
    };
    // Turning the sound on or off is no new turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMyTurn]);
};
