import { mkdir, appendFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { consultationSchema } from "@/lib/consultation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (process.env.LOCAL_INBOX !== "true") {
    return NextResponse.json(
      {
        error:
          "Local inbox is disabled. Set LOCAL_INBOX=true only in a trusted local environment.",
      },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = consultationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 422 },
    );
  }

  try {
    const directory = path.join(process.cwd(), "data");
    await mkdir(directory, { recursive: true });
    await appendFile(
      path.join(directory, "consultations.jsonl"),
      `${JSON.stringify(parsed.data)}\n`,
      "utf8",
    );
    return NextResponse.json({ stored: true }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "The local inbox could not be written." },
      { status: 500 },
    );
  }
}
