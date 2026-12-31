// Local profile convenience, not an OS keychain. A process controlling this
// browser profile can use the key. Keep persistence opt-in.
function database() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("astra-device", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("login");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function access(mode, action) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("login", mode);
      const request = action(tx.objectStore("login"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
const encoder = new TextEncoder();
function identity(t) {
  return encoder.encode(
    JSON.stringify([t.repoId, t.repo, t.branch, t.folder, t.private]),
  );
}
export async function remember(token, target) {
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: identity(target) },
    key,
    encoder.encode(token),
  );
  await access("readwrite", (store) =>
    store.put({ key, iv, ciphertext }, "current"),
  );
}
export async function recover(target) {
  const item = await access("readonly", (store) => store.get("current"));
  if (!item) return;
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: item.iv, additionalData: identity(target) },
    item.key,
    item.ciphertext,
  );
  return new TextDecoder().decode(plain);
}
export const forget = () => access("readwrite", (store) => store.clear());
