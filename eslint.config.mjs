import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  {
    ignores: ["**/dist/**", "**/target/**", "**/node_modules/**", ".corax/**"],
  },
  {
    files: ["**/*.{js,mjs,cjs,ts,tsx,mts,cts}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
  {
    files: ["apps/desktop-ui/src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "JSXOpeningElement[name.name=/^(select|option|optgroup|button|input|fieldset|form|a)$/]",
          message:
            "Use the shared desktop controls or @base-ui/react primitives.",
        },
        {
          selector:
            'JSXOpeningElement[name.name=/^(dialog|progress|meter|textarea|details|summary)$/]:not(JSXAttribute[name.name="render"] JSXOpeningElement)',
          message: "Use Base UI render composition for semantic hosts.",
        },
        {
          selector:
            'CallExpression[callee.name="createElement"][arguments.0.value="select"], CallExpression[callee.property.name="createElement"][arguments.0.value="select"]',
          message: "Use the Base UI dropdown.",
        },
      ],
    },
  },
]);
