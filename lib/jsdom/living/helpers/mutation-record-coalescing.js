"use strict";

const MutationRecord = require("../../../generated/idl/MutationRecord");

const CHILD_LIST = "childList";

function coalesceMutationRecords(records) {
  const coalesced = [];
  const groupsByTarget = new Map();

  for (const record of records) {
    if (record.type !== CHILD_LIST) {
      coalesced.push(record);
      continue;
    }

    let group = groupsByTarget.get(record.target);
    if (group === undefined) {
      group = {
        globalObject: record._globalObject,
        target: record.target,
        addedNodes: [],
        removedNodes: [],
        previousSibling: record.previousSibling,
        nextSibling: record.nextSibling,
        records: [],
      };
      groupsByTarget.set(record.target, group);
      coalesced.push(group);
    }

    group.records.push(record);
    group.addedNodes.push(...record._addedNodes);
    group.removedNodes.push(...record._removedNodes);
    group.nextSibling = record.nextSibling;
  }

  return coalesced.map((entry) => {
    if (!Array.isArray(entry.records)) {
      return entry;
    }

    if (entry.records.length === 1) {
      return entry.records[0];
    }

    return MutationRecord.createImpl(entry.globalObject, [], {
      type: CHILD_LIST,
      target: entry.target,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
      addedNodes: entry.addedNodes,
      removedNodes: entry.removedNodes,
      previousSibling: entry.previousSibling,
      nextSibling: entry.nextSibling,
    });
  });
}

module.exports = {
  coalesceMutationRecords,
};
