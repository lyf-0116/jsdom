"use strict";

const assert = require("node:assert/strict");
const { setImmediate: setImmediatePromise } = require("node:timers/promises");
const { describe, it } = require("mocha-sugar-free");

const { JSDOM } = require("../..");

describe("DOM batch lifecycle", () => {
  it("does not invoke listeners from a removed subtree", () => {
    const { window } = new JSDOM();
    const { document } = window;
    const parent = document.createElement("div");
    const child = document.createElement("div");

    parent.appendChild(child);
    document.body.appendChild(parent);

    const calls = [];
    parent.addEventListener("ping", () => calls.push("parent"));
    child.addEventListener("ping", () => calls.push("child"));

    child.dispatchEvent(new window.CustomEvent("ping", { bubbles: true }));
    assert.deepEqual(calls, ["child", "parent"]);

    parent.removeChild(child);
    child.dispatchEvent(new window.CustomEvent("ping", { bubbles: true }));
    assert.deepEqual(calls, ["child", "parent"]);
  });

  it("does not invoke listeners on descendants after their root is removed", () => {
    const { window } = new JSDOM();
    const root = window.document.createElement("div");
    const middle = window.document.createElement("div");
    const leaf = window.document.createElement("span");
    let calls = 0;

    middle.appendChild(leaf);
    root.appendChild(middle);
    window.document.body.appendChild(root);
    leaf.addEventListener("ping", () => ++calls);

    root.remove();
    leaf.dispatchEvent(new window.CustomEvent("ping", { bubbles: true }));

    assert.equal(calls, 0);
  });

  it("releases IDL event handlers when their element is removed", () => {
    const { window } = new JSDOM();
    const element = window.document.createElement("button");
    let clicks = 0;

    element.onclick = () => ++clicks;
    window.document.body.appendChild(element);

    element.remove();
    element.click();

    assert.equal(clicks, 0);
    assert.equal(element.onclick, null);
  });

  it("preserves listeners when a node is moved between parents", () => {
    const { window } = new JSDOM();
    const { document } = window;
    const source = document.createElement("div");
    const destination = document.createElement("section");
    const moved = document.createElement("span");
    let calls = 0;

    moved.addEventListener("ping", () => ++calls);
    source.appendChild(moved);
    document.body.append(source, destination);

    destination.appendChild(moved);
    moved.dispatchEvent(new window.CustomEvent("ping", { bubbles: true }));

    assert.equal(calls, 1);
  });

  it("preserves listeners on children moved out of a document fragment", () => {
    const { window } = new JSDOM();
    const { document } = window;
    const fragment = document.createDocumentFragment();
    const fragmentChild = document.createElement("b");
    const target = document.createElement("div");
    let calls = 0;

    fragmentChild.addEventListener("ping", () => ++calls);
    fragment.appendChild(fragmentChild);
    target.appendChild(fragment);
    document.body.appendChild(target);

    fragmentChild.dispatchEvent(new window.CustomEvent("ping", { bubbles: true }));

    assert.equal(calls, 1);
  });

  it("uses capture-target-bubble order for bubbling custom events", () => {
    const { window } = new JSDOM();
    const parent = window.document.createElement("div");
    const child = window.document.createElement("div");
    const order = [];

    parent.appendChild(child);
    window.document.body.appendChild(parent);
    parent.addEventListener("boom", () => order.push("parent-bubble"));
    parent.addEventListener("boom", () => order.push("parent-capture"), true);
    child.addEventListener("boom", () => order.push("child-bubble"));
    child.addEventListener("boom", () => order.push("child-capture"), true);

    child.dispatchEvent(new window.Event("boom", { bubbles: true }));

    assert.deepEqual(order, ["parent-capture", "child-capture", "child-bubble", "parent-bubble"]);
  });

  it("coalesces fifty synchronous childList mutations into one record", async () => {
    const { window } = new JSDOM();
    const { document } = window;
    const target = document.createElement("div");
    document.body.appendChild(target);

    const records = await new Promise((resolve) => {
      const observer = new window.MutationObserver(resolve);
      observer.observe(target, { childList: true });

      for (let i = 0; i < 50; ++i) {
        target.appendChild(document.createElement("span"));
      }
    });

    assert.equal(records.length, 1);
    assert.equal(records[0].type, "childList");
    assert.equal(records[0].target, target);
    assert.equal(records[0].addedNodes.length, 50);
    assert.equal(records[0].removedNodes.length, 0);
    assert.ok(Array.from(records[0].addedNodes).every((node) => node.localName === "span"));
  });

  it("coalesces records returned by takeRecords", () => {
    const { window } = new JSDOM();
    const target = window.document.createElement("div");
    window.document.body.appendChild(target);
    const observer = new window.MutationObserver(() => {});

    observer.observe(target, { childList: true });
    for (let i = 0; i < 3; ++i) {
      target.appendChild(window.document.createElement("span"));
    }

    const records = observer.takeRecords();

    assert.equal(records.length, 1);
    assert.equal(records[0].addedNodes.length, 3);
    observer.disconnect();
  });

  it("keeps separate microtask batches as separate coalesced deliveries", async () => {
    const { window } = new JSDOM();
    const target = window.document.createElement("div");
    const deliveries = [];
    window.document.body.appendChild(target);

    const observer = new window.MutationObserver((records) => deliveries.push(records));
    observer.observe(target, { childList: true });

    target.appendChild(window.document.createElement("span"));
    target.appendChild(window.document.createElement("span"));
    await setImmediatePromise();

    target.appendChild(window.document.createElement("span"));
    await setImmediatePromise();

    assert.equal(deliveries.length, 2);
    assert.deepEqual(
      deliveries.map((records) => records.length),
      [1, 1],
    );
    assert.equal(deliveries[0][0].addedNodes.length, 2);
    assert.equal(deliveries[1][0].addedNodes.length, 1);
    observer.disconnect();
  });

  it("does not coalesce attribute records with childList records", async () => {
    const { window } = new JSDOM();
    const target = window.document.createElement("div");
    window.document.body.appendChild(target);

    const records = await new Promise((resolve) => {
      const observer = new window.MutationObserver(resolve);
      observer.observe(target, { attributes: true });
      target.setAttribute("data-first", "1");
      target.setAttribute("data-second", "2");
    });

    assert.equal(records.length, 2);
    assert.deepEqual(
      records.map((record) => record.attributeName),
      ["data-first", "data-second"],
    );
  });

  it("handles ten thousand append and remove cycles with constant linked-tree updates", () => {
    const { window } = new JSDOM();
    const target = window.document.createElement("main");
    window.document.body.appendChild(target);

    for (let i = 0; i < 10_000; ++i) {
      const node = window.document.createElement("div");
      target.appendChild(node);
      target.removeChild(node);
    }

    assert.equal(target.childNodes.length, 0);
    assert.equal(target.children.length, 0);
  });
});
