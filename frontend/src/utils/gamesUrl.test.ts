import { describe, expect, it } from "vitest";
import { gamesBaseUrl, gamesSocketUrl } from "./gamesUrl";

describe("where the games program is", () => {
  it("is behind the same address as the API in production", () => {
    expect(
      gamesBaseUrl(
        { PROD: true, VITE_API_BASE_URL: "https://inox.example/api/v1" },
        "inox.example",
      ),
    ).toBe("https://inox.example/api/v1/games");
  });

  it("is a program of its own in development", () => {
    expect(
      gamesBaseUrl(
        { PROD: false, VITE_API_BASE_URL: "http://localhost:8080/api/v1" },
        "localhost",
      ),
    ).toBe("http://localhost:8090/api/v1/games");
  });

  it("follows the page to another device on the network", () => {
    expect(gamesBaseUrl({ PROD: false }, "192.168.1.20")).toBe(
      "http://192.168.1.20:8090/api/v1/games",
    );
  });

  it("can be told", () => {
    const env = { PROD: true, VITE_GAMES_API_URL: "https://g.example/api/v1/" };
    expect(gamesBaseUrl(env, "inox.example")).toBe(
      "https://g.example/api/v1/games",
    );
  });
});

describe("the address of a table's socket", () => {
  it("carries the login and what was last seen", () => {
    expect(
      gamesSocketUrl("https://inox.example/api/v1/games", "t1", "s&1", "m.1.2"),
    ).toBe(
      "wss://inox.example/api/v1/games/tables/t1/ws?session_id=s%261&seen=m.1.2",
    );
  });

  it("leaves out what there isn't", () => {
    expect(
      gamesSocketUrl("http://localhost:8090/api/v1/games", "t1", "", ""),
    ).toBe("ws://localhost:8090/api/v1/games/tables/t1/ws");
  });
});
