import { describe, expect, it } from "vitest";
import { settleAccess } from "./gamesAccess";

const memory = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
};
const answers = (allowed: boolean) => async () => ({ allowed });
const fails = (status: number) => async () => {
  throw Object.assign(new Error("no"), { status });
};

describe("who sees Games", () => {
  it("is what the games program says", async () => {
    expect(await settleAccess("ana", answers(true), memory())).toBe("yes");
    expect(await settleAccess("ana", answers(false), memory())).toBe("no");
  });

  it("stays hidden when nobody knows", async () => {
    for (const status of [401, 404, 500, 502]) {
      expect(await settleAccess("ana", fails(status), memory())).toBe("no");
    }
  });

  it("says so when it is down for somebody who had it", async () => {
    const storage = memory();
    await settleAccess("ana", answers(true), storage);
    expect(await settleAccess("ana", fails(500), storage)).toBe("down");
    // Somebody else on the same browser hasn't had it.
    expect(await settleAccess("ben", fails(500), storage)).toBe("no");
  });

  it("isn't called down where there is no games program at all", async () => {
    const storage = memory();
    await settleAccess("ana", answers(true), storage);
    for (const status of [401, 403, 404]) {
      expect(await settleAccess("ana", fails(status), storage)).toBe("no");
    }
  });

  it("forgets it once it is taken away", async () => {
    const storage = memory();
    await settleAccess("ana", answers(true), storage);
    await settleAccess("ana", answers(false), storage);
    expect(await settleAccess("ana", fails(500), storage)).toBe("no");
  });

  it("works without storage", async () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(await settleAccess("ana", answers(true), broken)).toBe("yes");
    expect(await settleAccess("ana", fails(500), broken)).toBe("no");
  });
});
