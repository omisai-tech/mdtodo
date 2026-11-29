import { z } from "zod";
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const revision = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().min(1).max(100);
const wellFormed = (value: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(
    value,
  );
export const title = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine(
    (value) => !/[\r\n\u0000]/.test(value),
    "Use a single-line title.",
  )
  .refine(wellFormed, "Use valid Unicode text.");
export const createSchema = z
  .object({
    expectedRevision: revision,
    title,
    sectionId: id.optional(),
    parentId: id.optional(),
  })
  .strict();
export const createSectionSchema = z
  .object({ expectedRevision: revision, title })
  .strict();
export const patchSchema = z
  .object({
    expectedRevision: revision,
    title: title.optional(),
    completed: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => value.title !== undefined || value.completed !== undefined,
    "Provide title or completed.",
  );
export const deleteSchema = z
  .object({
    expectedRevision: revision,
    confirmChildren: z.boolean().optional(),
  })
  .strict();
export const moveSchema = z
  .object({
    expectedRevision: revision,
    taskId: id,
    sectionId: id,
    beforeTaskId: id.optional(),
    afterTaskId: id.optional(),
  })
  .strict()
  .refine(
    (value) => !(value.beforeTaskId && value.afterTaskId),
    "Choose beforeTaskId or afterTaskId.",
  );
export const rawSchema = z
  .object({
    expectedRevision: revision,
    raw: z
      .string()
      .max(MAX_FILE_BYTES)
      .refine(wellFormed, "Use valid Unicode text."),
  })
  .strict();
export const undoSchema = z
  .object({ expectedRevision: revision, token: z.string().uuid() })
  .strict();
export type CreateInput = z.infer<typeof createSchema>;
export type CreateSectionInput = z.infer<typeof createSectionSchema>;
export type PatchInput = z.infer<typeof patchSchema>;
export type MoveInput = z.infer<typeof moveSchema>;
