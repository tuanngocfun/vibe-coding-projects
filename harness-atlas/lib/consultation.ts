import { z } from "zod";

export const consultationSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(80),
  email: z.email("Enter a valid email address."),
  company: z.string().trim().max(120).optional().default(""),
  application: z.string().min(1, "Select an application."),
  temperature: z
    .string()
    .trim()
    .min(1, "Enter the maximum operating temperature.")
    .max(20),
  requirements: z
    .string()
    .trim()
    .min(20, "Describe the route and protection need in at least 20 characters.")
    .max(2000),
  products: z.array(z.string()).max(6).default([]),
  createdAt: z.string().datetime(),
});

export type Consultation = z.infer<typeof consultationSchema>;
