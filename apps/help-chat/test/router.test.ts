import assert from "node:assert/strict";
import { test } from "node:test";
import type { Llm } from "../src/llm";
import { route, routeByRules } from "../src/router";

const noLlm: Llm = async () => { throw new Error("LLM should not be called"); };

test("suggested questions route by keywords alone", () => {
  assert.equal(routeByRules("How do I upload my tree photo?")?.helper, "guide");
  assert.equal(routeByRules("How many coins can I get?")?.helper, "rewards");
  assert.equal(routeByRules("Why is my photo still waiting?")?.helper, "status");
});

test("own balance goes to account, not rewards", () => {
  assert.equal(routeByRules("How many coins do I have?")?.helper, "account");
  assert.equal(routeByRules("show my transactions")?.helper, "account");
  assert.equal(routeByRules("what is my balance")?.helper, "account");
});

test("other guide topics", () => {
  for (const q of ["How to sign up?", "I did not get the OTP, how do I log in", "How do I join an event", "how to record paani recitation"]) {
    assert.equal(routeByRules(q)?.helper, "guide", q);
  }
});

test("rewards: benefits and electricity", () => {
  assert.equal(routeByRules("what benefits do trees earn, free electricity?")?.helper, "rewards");
});

test("Hindi status question", () => {
  assert.equal(routeByRules("मेरी फोटो अभी तक रुका क्यों है")?.helper, "status");
  assert.equal(routeByRules("मेरी फोटो अभी तक क्यों रुकी है?")?.helper, "status");
});

test("screen settles an unclear question", () => {
  assert.equal(routeByRules("hello", "/wallet")?.helper, "account");
  assert.equal(routeByRules("explain this", "/benefits")?.helper, "rewards");
  assert.equal(routeByRules("hello"), null);
});

test("unclear question uses the LLM classifier", async () => {
  const llm: Llm = async () => ({ content: "rewards" });
  assert.deepEqual(await route("tell me about the tree thing", undefined, llm), { helper: "rewards", by: "llm" });
});

test("classifier outage or nonsense falls back to general", async () => {
  const broken: Llm = async () => { throw new Error("down"); };
  assert.equal((await route("hmm", undefined, broken)).helper, "general");
  const odd: Llm = async () => ({ content: "banana" });
  assert.equal((await route("hmm", undefined, odd)).helper, "general");
});

test("clear questions never call the LLM to route", async () => {
  assert.equal((await route("How do I upload my tree photo?", undefined, noLlm)).helper, "guide");
});
