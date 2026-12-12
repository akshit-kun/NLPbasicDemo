import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Cross-origin isolation lets on-device speech use multithreaded WebAssembly (several times faster).
  server: { headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "credentialless" } },
  preview: { headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "credentialless" } },
  // ONNX Runtime (used by on-device speech) loads its own WebAssembly; Vite must not pre-bundle it.
  optimizeDeps: { exclude: ["@huggingface/transformers", "onnxruntime-web"] },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/react")) return "vendor-react";
          if (id.includes("/node_modules/three/")) return "vendor-three";
        },
      },
    },
  },
});
