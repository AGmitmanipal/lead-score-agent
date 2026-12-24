import { z } from "zod";

export const ScoringCriterionSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "Criterion id must be alphanumeric/underscore/hyphen"),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(400),
  weight: z.number().finite().positive().max(1000),
  required: z.boolean().optional().default(true),
});

export const CriteriaListSchema = z
  .array(ScoringCriterionSchema)
  .min(1, "At least one scoring criterion is required")
  .max(12, "Maximum of 12 scoring criteria allowed");

export const ColumnMappingSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  company: z.string().optional(),
  title: z.string().optional(),
  industry: z.string().optional(),
  companySize: z.string().optional(),
  website: z.string().optional(),
  notes: z.string().optional(),
});
