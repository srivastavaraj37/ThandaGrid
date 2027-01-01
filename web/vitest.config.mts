import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url)).replace(/[\\/]$/, "");
// files that only the family app has, so that its own code can be tested here
const app = Object.fromEntries(["hmac", "liveLine", "lockText"].map((f) => [`@/lib/${f}`, at(`../family-app/src/lib/${f}.ts`)]));

export default defineConfig({ resolve: { alias: { ...app, "@": at(".") } } });
