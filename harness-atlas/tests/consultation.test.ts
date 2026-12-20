import { describe, expect, it } from "vitest";
import { consultationSchema } from "@/lib/consultation";

const valid = {
  name: "Ada Engineer",
  email: "ada@example.com",
  company: "Mobility Lab",
  application: "Electric vehicles",
  temperature: "180°C continuous",
  requirements:
    "Battery perimeter route with vibration, salt exposure, and a thermal barrier requirement.",
  products: ["revitex-vsc25"],
  createdAt: new Date().toISOString(),
};

describe("consultation validation", () => {
  it("accepts a complete structured draft", () => {
    expect(consultationSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects invalid email and vague requirements", () => {
    const result = consultationSchema.safeParse({
      ...valid,
      email: "invalid",
      requirements: "Need sleeve",
    });
    expect(result.success).toBe(false);
  });

  it("rejects more than six selected products", () => {
    const result = consultationSchema.safeParse({
      ...valid,
      products: Array.from({ length: 7 }, (_, index) => `product-${index}`),
    });
    expect(result.success).toBe(false);
  });
});
