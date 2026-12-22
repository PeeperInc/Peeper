const { randomUUID } = require('node:crypto');

// A bounded cache of the last response sections for each viewer.
// A missed version, deployment or eviction always returns a complete snapshot.
function createDeltas(limit = 64) {
  const versions = new Map();
  return (uid, previous, snapshot) => {
    const old = versions.get(uid);
    const parts = new Map();
    const changes = {};
    for (const [key, value] of Object.entries(snapshot)) {
      const encoded = JSON.stringify(value);
      if (encoded === undefined) continue;
      parts.set(key, encoded);
      if (old?.parts.get(key) !== encoded) changes[key] = value;
    }
    const removed = old ? [...old.parts.keys()].filter(key => !parts.has(key)) : [];
    const equal = old && !removed.length && !Object.keys(changes).length;
    const version = equal ? old.version : randomUUID();
    versions.delete(uid);
    versions.set(uid, { version, parts });
    if (versions.size > limit) versions.delete(versions.keys().next().value);
    if (!old || old.version !== previous) return { version, snapshot };
    return { version, changes, removed };
  };
}

module.exports = { createDeltas };
