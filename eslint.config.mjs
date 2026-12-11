import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const compat = new FlatCompat({ baseDirectory: __dirname });

export default [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "public/pose/**",
      "public/anatomy/**",
      "public/__vision_bundle.mjs",
      "backups/**",
      "ref/**",
      "media/**",
      "next-env.d.ts",
      "src/lib/scoring/engine.mjs",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    files: ["**/*.cjs"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    rules: {
      // 历史脚本中仍有少量显式 any；先作为警告，避免把 lint 变成不可完成的清理工程。
      "@typescript-eslint/no-explicit-any": "warn",
      // 未使用变量先警告；新代码应逐步清零。
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "react/no-unescaped-entities": "off",
    },
  },
];
