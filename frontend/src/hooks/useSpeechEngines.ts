import { useCallback, useEffect, useState } from "react";
import type { SpeechModel } from "../speech/engine";
import {
  afterHandPhrases,
  amountPhrases,
  questionPhrases,
  talkKeyPhrases,
  turnPhrases,
} from "../speech/phrases";
import { loadSpeechModel, NoSpaceError } from "../speech/voskEngine";
import type { Engines } from "../utils/poker/voiceDesk";
import type { ModelProblem } from "../utils/poker/voiceStatus";

const enginesFrom = (model: SpeechModel): Engines => ({
  turn: model.listenFor(turnPhrases()),
  question: model.listenFor(questionPhrases()),
  amount: model.listenFor(amountPhrases()),
  after: model.listenFor(afterHandPhrases()),
  key: model.listenFor(talkKeyPhrases()),
  check: model.listenFor(turnPhrases()),
});

/** What turns speech into words, for as long as it is wanted. The model is 41 MB. */
export const useSpeechEngines = (isWanted: boolean) => {
  const [engines, setEngines] = useState<Engines | null>(null);
  const [problem, setProblem] = useState<ModelProblem | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isWanted) return;
    let isOver = false;
    let loaded: SpeechModel | null = null;
    loadSpeechModel().then(
      (model) => {
        if (isOver) {
          model.dispose();
          return;
        }
        loaded = model;
        setEngines(enginesFrom(model));
      },
      (err: unknown) => {
        if (isOver) return;
        setProblem(err instanceof NoSpaceError ? "no-space" : "failed");
      },
    );
    return () => {
      isOver = true;
      loaded?.dispose();
      setEngines(null);
      setProblem(null);
    };
  }, [isWanted, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { engines, problem, retry };
};
