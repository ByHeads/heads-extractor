import { z } from 'zod';

const ParameterBase = z.object({
  name: z
    .string()
    .min(1)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, {
      message: 'parameter name must be a valid identifier',
    }),
  label: z.string().min(1),
  description: z.string().optional(),
  required: z.boolean().default(false),
  /**
   * Optional path-substitution template. When set, a non-empty value is
   * wrapped via `template.replace('{value}', value)` before being inserted
   * into `{name}` placeholders. An empty/unset value substitutes as `""`.
   *
   * For multi-value parameters (apiFetched + multiple), `template` wraps the
   * already-joined list — apply `itemTemplate` per element first.
   *
   * Boolean parameters use their own trueValue/falseValue mechanism and
   * ignore this field.
   */
  template: z.string().optional(),
  /**
   * For multi-value parameters: per-item template applied to each picked
   * value before the items are joined. Defaults to `"{value}"` (no
   * wrapping). Lets the bundle author render each picked item as a full
   * operator predicate. Example:
   *
   *   "itemTemplate": "posTerminal/identifiers/posTerminalName={value}"
   */
  itemTemplate: z.string().optional(),
  /**
   * For multi-value parameters: separator joining the rendered items.
   * Defaults to `","`. The result then runs through `template` (if any).
   */
  joinSeparator: z.string().default(','),
});

export const StringParameter = ParameterBase.extend({
  type: z.literal('string'),
  default: z.string().optional(),
  placeholder: z.string().optional(),
  pattern: z.string().optional(),
});
export type StringParameter = z.infer<typeof StringParameter>;

export const NumberParameter = ParameterBase.extend({
  type: z.literal('number'),
  default: z.number().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
});
export type NumberParameter = z.infer<typeof NumberParameter>;

/**
 * Checkbox. The boolean value is mapped to a substitution string when the
 * parameter appears in an endpoint path or output filename via `{name}`:
 *
 *   - `true`  → `trueValue`  (default `"true"`)
 *   - `false` → `falseValue` (default `"false"`)
 *
 * This keeps bundle paths fully declarative — e.g. a checkbox can toggle an
 * operator on/off without any procedural logic:
 *
 *   "trueValue": "", "falseValue": "~where(status=Active)"
 *   "path": "/api/v1/products{statusFilter}"
 */
export const BooleanParameter = ParameterBase.extend({
  type: z.literal('boolean'),
  default: z.boolean().default(false),
  trueValue: z.string().default('true'),
  falseValue: z.string().default('false'),
});
export type BooleanParameter = z.infer<typeof BooleanParameter>;

export const DateParameter = ParameterBase.extend({
  type: z.literal('date'),
  default: z
    .union([z.string(), z.enum(['today', 'yesterday', 'startOfMonth', 'startOfYear'])])
    .optional(),
  min: z.string().optional(),
  max: z.string().optional(),
});
export type DateParameter = z.infer<typeof DateParameter>;

export const DateRangeParameter = ParameterBase.extend({
  type: z.literal('dateRange'),
  defaultFrom: z.string().optional(),
  defaultTo: z.string().optional(),
});
export type DateRangeParameter = z.infer<typeof DateRangeParameter>;

const EnumOption = z.object({
  value: z.string(),
  label: z.string(),
});

export const EnumParameter = ParameterBase.extend({
  type: z.literal('enum'),
  options: z.array(EnumOption).min(1),
  default: z.string().optional(),
  multiple: z.boolean().default(false),
});
export type EnumParameter = z.infer<typeof EnumParameter>;

/**
 * Parameter whose options are fetched from the API at runtime.
 * `request.path` is the path appended to the tenant base URL.
 * `valueExpr` / `labelExpr` are dot-paths applied per record to derive
 * each option's value and label.
 *
 * `recordsExpr` is an optional dot-path into the response that points to
 * the array of records to map over. When omitted, the response itself
 * must be an array — true for most CommerceOS collection endpoints, but
 * some wrap data under e.g. `data` or `items`.
 */
export const ApiFetchedParameter = ParameterBase.extend({
  type: z.literal('apiFetched'),
  request: z.object({
    path: z.string().min(1),
    query: z.record(z.string()).optional(),
    headers: z.record(z.string()).optional(),
  }),
  recordsExpr: z.string().optional(),
  valueExpr: z.string().min(1),
  labelExpr: z.string().min(1),
  /**
   * Optional dot-path producing a group label per record. When present, the
   * picker UI renders entries grouped under their resolved label
   * (e.g. POS terminals grouped by the store they belong to). Records with
   * an empty group fall into an "Ungrouped" section.
   */
  groupExpr: z.string().optional(),
  default: z.string().optional(),
  multiple: z.boolean().default(false),
  /**
   * When `multiple: true`, the picker pre-selects every loaded option on
   * first render. Lets bundles describe an "all-by-default" filter without
   * the user having to click every checkbox manually.
   */
  defaultAll: z.boolean().default(false),
  cacheTtlSeconds: z.number().int().nonnegative().optional(),
});
export type ApiFetchedParameter = z.infer<typeof ApiFetchedParameter>;

export const Parameter = z.discriminatedUnion('type', [
  StringParameter,
  NumberParameter,
  BooleanParameter,
  DateParameter,
  DateRangeParameter,
  EnumParameter,
  ApiFetchedParameter,
]);
export type Parameter = z.infer<typeof Parameter>;

/**
 * Resolve a parameter's raw value to the string that should be substituted
 * into a path or filename template. Most types pass through unchanged; the
 * boolean type selects `trueValue` or `falseValue` based on the raw value.
 */
export function paramSubstitution(parameter: Parameter, value: unknown): string {
  if (parameter.type === 'boolean') {
    const v = typeof value === 'boolean' ? value : parameter.default;
    return v ? parameter.trueValue : parameter.falseValue;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '';
    const itemTemplate = parameter.itemTemplate ?? '{value}';
    const rendered = value
      .filter((v): v is string | number | boolean => v != null && v !== '')
      .map((v) => itemTemplate.replace(/\{value\}/g, String(v)));
    if (rendered.length === 0) return '';
    const joined = rendered.join(parameter.joinSeparator);
    return parameter.template ? parameter.template.replace(/\{value\}/g, joined) : joined;
  }
  if (value == null || value === '') return '';
  const raw = String(value);
  if (parameter.template) return parameter.template.replace(/\{value\}/g, raw);
  return raw;
}
