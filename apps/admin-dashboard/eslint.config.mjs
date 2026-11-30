import { defineConfig } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextVitals,
  // Report existing findings while keeping the default severity elsewhere.
  {
    files: [
      "app/page.tsx",
      "components/admin/{AdminDashboard,BookArchiveManager,CatalogueEditor,CheckoutQueue,CompleteAddVolume,EditBookCover,InventoryAlerts,ReturnCartStation}.tsx",
    ],
    rules: { "react-hooks/set-state-in-effect": "warn" },
  },
  {
    files: ["components/admin/{AdminBonChat,AdminDashboard,TopUpTerminal}.tsx"],
    rules: { "react-hooks/purity": "warn" },
  },
  {
    files: ["components/admin/CompleteAddVolume.tsx"],
    rules: { "react-hooks/refs": "warn" },
  },
  {
    files: ["components/admin/CheckoutQueue.tsx"],
    rules: { "react/no-unescaped-entities": "warn" },
  },
  {
    files: ["tests/{catalog-ai-completion,kiosk-rfid-route,readers-route}.test.mts"],
    rules: { "@next/next/no-assign-module-variable": "warn" },
  },
]);
