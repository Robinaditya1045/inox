import { expect, it } from "vitest";
import { ListenerCore, SURE, type Heard } from "./listenerCore";

it("asks about “raise to hundred”, which can be 100 or 200, however sure the engine is", async () => {
  const heard: Heard[] = [];
  const core = new ListenerCore(
    {
      onPiece: () => {},
      onPartial: () => {},
      feed: () => {},
      dispose: () => {},
      finish: async () => ({ text: "raise to hundred", confidence: 1 }),
    },
    (h) => heard.push(h),
  );
  for (let t = 20; t <= 2000; t += 20)
    core.push({
      samples: new Float32Array(320),
      rms: t > 1000 && t <= 1400 ? 0.2 : 0.002,
      atMs: t,
    });
  await new Promise((resolve) => setTimeout(resolve));
  expect(heard).toHaveLength(1);
  expect(heard[0].confidence).toBeLessThan(SURE);
});
