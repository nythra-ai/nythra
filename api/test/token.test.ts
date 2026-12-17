import { describe, expect, it } from "vitest";
import { explorerUrl, isEvmAddress, NYTHRA_TOKEN, ponsUrl, tokenContract } from "@nythra/shared";
import { systemPrompt } from "../src/prompts/system";

describe("$NYTHRA config", () => {
  it("accepts only a 0x address with 40 hex characters", () => {
    expect(isEvmAddress("0x39dBED3a2bd333467115dE45665cC57F813C4571")).toBe(true);
    expect(isEvmAddress("0x39dbed3a2bd333467115de45665cc57f813c457")).toBe(false);
    expect(isEvmAddress("39dbed3a2bd333467115de45665cc57f813c45711")).toBe(false);
    expect(isEvmAddress("0x39dbed3a2bd333467115de45665cc57f813c457g")).toBe(false);
    expect(isEvmAddress("")).toBe(false);
  });

  it("links to Pons and the Robinhood Chain explorer by address", () => {
    const a = "0x39dBED3a2bd333467115dE45665cC57F813C4571";
    expect(ponsUrl(a)).toBe(`https://ponsfamily.com/launchpad/${a}`);
    expect(explorerUrl(a)).toBe(`https://robinhoodchain.blockscout.com/token/${a}`);
  });

  it("chat names the official address once launched, says there is none before, and never advises", () => {
    const prompt = systemPrompt({ today: "2026-12-17", workspace: null, mode: "normal", signedIn: false });
    const contract = tokenContract();
    if (contract) {
      expect(prompt).toContain(`The only official contract address is ${contract}`);
      expect(NYTHRA_TOKEN.contract).toBe(contract);
    } else {
      expect(prompt).toContain("There is no Nythra token yet.");
    }
    expect(prompt).toContain("Never give buy, sell or hold advice or price predictions about it");
  });
});
