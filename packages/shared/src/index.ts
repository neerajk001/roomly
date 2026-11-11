export * from "./design-directions";
export * from "./concept-directions";
export * from "./concept-advice";
export * from "./render-status";

// Shared zod schemas, constants (styles, plans, credits), types.
// This barrel must stay free of side effects and Node-only IO: it is imported
// by client components too. Server-only modules live behind subpath exports
// (e.g. "@roomdesigner/shared/email") and must be imported directly.
export { DISPOSABLE_EMAIL_DOMAINS, isDisposableEmail } from "./disposable-email";
export { CURRENCIES, isSupportedCurrency } from "./currencies";
export {
  STYLES,
  STYLE_QUIZ_PAIRS,
  getStyle,
  recommendStyles,
  type StyleDefinition,
} from "./styles";
export {
  CREDIT_COST,
  MAX_VARIATIONS,
  MIN_VARIATIONS,
  costPerVariation,
  totalCreditCost,
  type RenderQuality,
} from "./credits";
export {
  QUEUE_CLEANUP_UNCONFIRMED,
  QUEUE_RECOVER_STUCK,
  QUEUE_RENDER_GENERATE,
  RENDER_QUEUE_OPTIONS,
  RENDER_QUEUE_RETRY_LIMIT,
  renderJobPayloadSchema,
  type RenderJobPayload,
} from "./jobs";
export type { UploadTarget } from "./uploads";
export {
  formatArea,
  formatLength,
  formatMoney,
  mmPerDisplayUnit,
  type DisplayLengthUnit,
  type UnitSystem,
} from "./format";
export {
  CATEGORY_IMPACT,
  defaultScopeFor,
  type ScopeCategory,
  type ScopeItem,
} from "./default-scope";
export {
  DEFAULT_RATE_CARD_CURRENCIES,
  defaultRateItems,
  type DefaultRateItem,
} from "./rate-card-defaults";
export {
  TYPICAL_ROOM_SIZES,
  roomNeeds,
  typicalSizeFor,
  type RoomNeed,
  type RoomNeedsInput,
} from "./room-needs";
export * from "./edit-target";
export * from "./room-checklists";
export * from "./room-assessment";
export * from "./plans";
export * from "./ai-usage";
export { miniAnalysisCostMicros } from "@roomdesigner/estimate";
export { averageCostMicros, billingMargin } from "@roomdesigner/estimate";
