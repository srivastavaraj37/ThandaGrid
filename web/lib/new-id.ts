/** A random id for something a visitor sends. crypto.randomUUID needs https, and a phone testing over the local network has none. */
export const newId = () =>
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
