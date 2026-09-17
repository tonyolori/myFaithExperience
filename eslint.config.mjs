import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

/**
 * Vendor AI SDKs are an implementation detail of lib/ai/providers/. Everything
 * else goes through complete() from @/lib/ai, so the provider stays a
 * configuration choice (AI_PROVIDER) rather than a code dependency.
 */
const vendorSdkPatterns = ["openai", "openai/*", "@anthropic-ai/sdk", "@anthropic-ai/sdk/*"];

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: vendorSdkPatterns,
              message:
                "Vendor AI SDKs may only be imported under lib/ai/providers/. Use complete() from @/lib/ai.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["lib/ai/providers/**"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
