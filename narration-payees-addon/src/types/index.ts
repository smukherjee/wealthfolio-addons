// Export your type definitions here
// Example:
// export interface AddonConfig {
//   enabled: boolean;
//   settings: Record<string, any>;
// }
//
// export type AddonPageProps = {
//   onSettingsChange: (settings: Record<string, any>) => void;
// };

import type { PaymentMode } from "../lib";

export interface NarrationRow {
  id: string;
  mode: PaymentMode;
  date: string;
  account: string;
  amount?: number;
  currency: string;
  narration: string;
  payee?: string;
  reference?: string;
}
