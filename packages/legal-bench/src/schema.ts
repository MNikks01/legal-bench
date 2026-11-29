import { z } from "zod";

export const QuestionSchema = z.object({
  id: z.string(),
  category: z.string(),
  question: z.string(),
  answer: z.string(),
  citations: z.array(z.string()).min(1),
});

export const BenchmarkSchema = z.object({
  id: z.string(),
  version: z.string(),
  license: z.string(),
  description: z.string(),
  citationFormat: z.string(),
  acts: z.record(z.string(), z.string()),
  questions: z.array(QuestionSchema).min(1),
});

export const AnswerSchema = z.object({
  questionId: z.string().min(1).max(64),
  answer: z.string().max(4000),
  citations: z.array(z.string().min(1).max(200)).max(20),
});

export const SubmissionSchema = z.object({
  systemName: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[\w .()/-]+$/, "letters, digits, space and _ . ( ) / - only"),
  answers: z.array(AnswerSchema).max(1000),
});

export type Question = z.infer<typeof QuestionSchema>;
export type Benchmark = z.infer<typeof BenchmarkSchema>;
export type Answer = z.infer<typeof AnswerSchema>;
export type Submission = z.infer<typeof SubmissionSchema>;
