 "use strict";

 const assert = require("node:assert/strict");
 const { setImmediate } = require("node:timers/promises");
 const { JSDOM } = require("../../..");

 (async () => {
   const { window } = new JSDOM();
   const document = window.document;
   const container = document.createElement("main");
   document.body.appendChild(container);

   const observer = new window.MutationObserver(() => {});
   observer.observe(container, { childList: true });

   function runWorkload() {
     let lastNode;
     let lastListener;

     for (let i = 0; i < 5000; ++i) {
       const node = document.createElement("div");
       const listener = () => {};
       node.addEventListener("test", listener);
       container.appendChild(node);
       container.removeChild(node);

       if (i === 4999) {
         lastNode = node;
         lastListener = listener;
       }
     }

     return { node: lastNode, listener: lastListener };
   }

   let retainedPair = runWorkload();
   const nodeReference = new WeakRef(retainedPair.node);
   const listenerReference = new WeakRef(retainedPair.listener);
   retainedPair = undefined;

   let collected = false;
   for (let i = 0; i < 20; ++i) {
     await setImmediate();
     global.gc();
    const node = nodeReference.deref();
    const listener = listenerReference.deref();
    if (node === undefined && listener === undefined) {
       collected = true;
       break;
     }
   }

   observer.disconnect();
   assert.equal(collected, true);
   console.log("collected");
 })();
