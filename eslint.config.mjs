import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The TerraSpec screens moved over from the Laravel app (laravel/resources/js) as they were:
    // React Compiler rules and copy-text escaping are not enforced on them.
    files: ["src/terraspec/**/*.js", "src/terraspec/**/*.jsx", "src/terraspec/components/**"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react/no-unescaped-entities": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The original Laravel capstone, kept for reference; not part of this app.
    "laravel/**",
    // Minified MapLibre worker copied from node_modules at build time.
    "public/maplibre-gl-worker.mjs",
  ]),
]);

export default eslintConfig;
