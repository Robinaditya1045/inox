import { describe, expect, it, vi } from "vitest";
import { holdLeaving, leaveThen } from "./leaving";

describe("leaving the page", () => {
  it("just happens when nobody minds", () => {
    const go = vi.fn();
    leaveThen(go);
    expect(go).toHaveBeenCalledOnce();
  });

  it("is asked about first by a page that wants to be asked", () => {
    const ask = vi.fn<(go: () => void) => void>();
    const release = holdLeaving(ask);
    const go = vi.fn();
    leaveThen(go);
    expect(go).not.toHaveBeenCalled();
    ask.mock.calls[0][0]();
    expect(go).toHaveBeenCalledOnce();

    release();
    leaveThen(go);
    expect(go).toHaveBeenCalledTimes(2);
  });

  it("isn't let go by a page that has already been replaced", () => {
    const old = holdLeaving(vi.fn());
    const ask = vi.fn();
    const release = holdLeaving(ask);
    old();
    leaveThen(vi.fn());
    expect(ask).toHaveBeenCalledOnce();
    release();
  });
});
