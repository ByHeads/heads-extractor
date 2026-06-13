import { z } from 'zod';

/**
 * Mapped type body — JSON describing how to transform an API response. The
 * production resolver lives in CommerceOS; this schema validates only the
 * outer structure (single object or array pipeline ending with optional
 * `"$first"` sentinel). Selector strings themselves are not parsed here.
 */
const MappedTypeSelector = z.unknown(); // any of: string, number, object, array, nested mapping

const MappedTypeObjectBody = z.record(MappedTypeSelector);

const MappedTypePipelineBody = z.array(z.union([z.literal('$first'), MappedTypeObjectBody])).min(1);

export const MappedTypeBody = z.union([MappedTypeObjectBody, MappedTypePipelineBody]);

export const MappedTypeDocument = z.object({
  identifiers: z.object({ mappedTypeName: z.string().min(1) }),
  active: z.boolean().optional(),
  body: MappedTypeBody,
});
export type MappedTypeDocument = z.infer<typeof MappedTypeDocument>;
