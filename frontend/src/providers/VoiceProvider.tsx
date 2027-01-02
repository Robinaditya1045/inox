import React, {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  VoiceContext,
  type VoiceContextValue,
} from "../contexts/voice.context";
import { useGame } from "../hooks/useGame";
import { useMicrophone } from "../hooks/useMicrophone";
import { useRTC } from "../hooks/useRTC";
import { useSpeechEngines } from "../hooks/useSpeechEngines";
import { type SetTablePref, TablePrefsContext } from "../hooks/useTablePrefs";
import { DealerVoice } from "../speech/dealerVoice";
import { startMoveListener } from "../speech/moveListener";
import { MOST_SURE } from "../utils/poker/voiceCheck";
import { type DeskView, QUIET_DESK, VoiceDesk } from "../utils/poker/voiceDesk";
import { isMutedInCall, voiceStatus } from "../utils/poker/voiceStatus";

/**
 * Lets a seated player play by voice. Nothing is loaded and no microphone opened before
 * they turn it on. What is said stays on this device.
 */
export const VoiceProvider: React.FC<{
  setPref: SetTablePref;
  children: ReactNode;
}> = ({ setPref, children }) => {
  const game = useGame();
  const { connectionState, isAudioMuted, peers } = useRTC();
  const { voice, voiceStyle, holdOnly, dealer, sure } =
    useContext(TablePrefsContext);
  const { state, at, pending, status: connection } = game;

  const isSeated = !!state && state.me.seat >= 0;
  const isWanted = voice && isSeated;
  // Getting up for a while is no reason to load it all again.
  const [hasSat, setHasSat] = useState(isSeated);
  if (isSeated && !hasSat) setHasSat(true);
  const model = useSpeechEngines(voice && hasSat);
  const mic = useMicrophone(isWanted, {
    stream: peers.find((peer) => peer.isLocal)?.audioStream,
    isConnecting: connectionState === "connecting",
  });
  const isMuted = isMutedInCall(connectionState, isAudioMuted);

  const [view, setView] = useState<DeskView>(QUIET_DESK);
  const deskRef = useRef<VoiceDesk | null>(null);
  const gameRef = useRef(game);
  useEffect(() => {
    gameRef.current = game;
  });

  useEffect(() => {
    const desk = new VoiceDesk({
      game: () => gameRef.current,
      dealer: (onDone) =>
        new DealerVoice(
          window.speechSynthesis,
          window.SpeechSynthesisUtterance,
          onDone,
        ),
      startListener: startMoveListener,
      onChecked: (sure, style) => {
        setPref("sure", sure);
        setPref("voiceStyle", style);
      },
      onView: setView,
    });
    deskRef.current = desk;
    return () => {
      desk.stop();
      deskRef.current = null;
      setView(QUIET_DESK);
    };
  }, [setPref]);

  const { engines } = model;
  const { microphone } = mic;
  const isReady = isWanted && engines !== null && microphone !== null;
  useEffect(() => {
    deskRef.current?.set({
      isOn: isReady,
      isMuted,
      isOnline: connection === "open",
      holdOnly,
      style: voiceStyle,
      sure: sure ?? MOST_SURE,
      hasDealer: isWanted && dealer,
    });
  }, [
    isReady,
    isWanted,
    isMuted,
    connection,
    holdOnly,
    voiceStyle,
    sure,
    dealer,
  ]);
  useEffect(() => {
    if (state) deskRef.current?.shown(state, at, pending);
  }, [state, at, pending]);
  useEffect(() => {
    deskRef.current?.hear(microphone, isWanted ? engines : null);
  }, [microphone, engines, isWanted]);

  // The first time, before chips depend on it.
  const isNew = isReady && sure === null;
  useEffect(() => {
    if (isNew) deskRef.current?.startCheck();
  }, [isNew]);

  // A page that was reloaded is silent until it is touched.
  useEffect(() => {
    if (!isReady) return;
    const wake = () => deskRef.current?.wake();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [isReady]);

  const status = voiceStatus({
    isWanted,
    modelProblem: model.problem,
    micProblem: mic.problem,
    isLoaded: engines !== null,
    hasMicrophone: microphone !== null,
    hasSound: view.hasSound,
  });

  const { retry: loadAgain, problem: modelProblem } = model;
  const { retry: openAgain } = mic;
  const retry = useCallback(() => {
    if (modelProblem) loadAgain();
    else openAgain();
  }, [modelProblem, loadAgain, openAgain]);

  const value = useMemo<VoiceContextValue>(
    () => ({
      status,
      view,
      isMuted,
      turnOn: () => setPref("voice", true),
      turnOff: () => setPref("voice", false),
      retry,
      key: (isDown) => deskRef.current?.key(isDown),
      askAmount: () => deskRef.current?.askAmount(),
      closeAmount: () => deskRef.current?.closeAmount(),
      startCheck: () => deskRef.current?.startCheck(),
      closeCheck: () => {
        deskRef.current?.closeCheck();
        // Skipped, which is an answer too.
        if (sure === null) setPref("sure", MOST_SURE);
      },
    }),
    [status, view, isMuted, retry, sure, setPref],
  );
  return (
    <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>
  );
};
