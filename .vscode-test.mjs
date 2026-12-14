import { defineConfig } from "@vscode/test-cli";

export default defineConfig({
  version: "1.105.1",
  files: "out/test/**/*.test.js",
  mocha: {
    timeout: 20000, // 20 seconds timeout
  },
});
