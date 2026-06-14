import OpenAI from "openai";
import { NextResponse } from "next/server";
import { buildPracticeSet, type Difficulty } from "@/lib/interview";

type RequestBody = {
  cvText?: string;
  jobText?: string;
  difficulty?: Difficulty;
};

const MODEL = process.env.OPENAI_MODEL || "gpt-5.4-mini";

const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

const schema = {
  type: "object",
  additionalProperties: false,
  properties: {
    questions: {
      type: "array",
      minItems: 10,
      maxItems: 10,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          category: { type: "string" },
          prompt: { type: "string" },
          modelAnswer: { type: "string" },
          focus: { type: "string" },
          targetWpm: { type: "number" },
          variation: { type: "string" },
        },
        required: ["category", "prompt", "modelAnswer", "focus", "targetWpm", "variation"],
      },
    },
  },
  required: ["questions"],
} as const;

function sanitizeText(value: unknown, fallback: string) {
  if (typeof value !== "string") return fallback;
  return value.trim() || fallback;
}

function sanitizeDifficulty(value: unknown): Difficulty {
  if (value === "basic" || value === "intermediate" || value === "advanced") {
    return value;
  }
  return "intermediate";
}

function fallbackResponse(body: RequestBody) {
  return NextResponse.json({
    source: "local",
    questions: buildPracticeSet({
      cvText: sanitizeText(body.cvText, ""),
      jobText: sanitizeText(body.jobText, ""),
      difficulty: sanitizeDifficulty(body.difficulty),
    }),
  });
}

export async function POST(request: Request) {
  let body: RequestBody = {};

  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return fallbackResponse(body);
  }

  const cvText = sanitizeText(body.cvText, "");
  const jobText = sanitizeText(body.jobText, "");
  const difficulty = sanitizeDifficulty(body.difficulty);

  if (!openai) {
    return fallbackResponse({ cvText, jobText, difficulty });
  }

  try {
    const response = await openai.responses.create({
      model: MODEL,
      instructions:
        "You create English interview practice sets. Use the user CV and job ad to generate concise, natural interview prompts and strong model answers. Do not copy raw names, emails, URLs, or exact phrases from the CV. English only. Return only valid JSON matching the schema.",
      input: [
        {
          role: "system",
          content:
            "Generate 10 interview practice questions for English fluency training. Make the questions useful for a real interview, vary the style slightly, and keep model answers natural, concise, readable aloud, and fully in English. Never mix Spanish into the answers.",
        },
        {
          role: "user",
          content: `Difficulty: ${difficulty}\n\nCV:\n${cvText || "No CV provided."}\n\nJob ad:\n${jobText || "No job ad provided."}`,
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "interview_practice_set",
          schema,
          strict: true,
        },
      },
    });

    const raw = response.output_text.trim();
    const parsed = JSON.parse(raw) as { questions?: Array<Record<string, unknown>> };
    const questions = Array.isArray(parsed.questions)
      ? parsed.questions.slice(0, 10).map((item, index) => ({
          id: `${String(item.category ?? "question").toLowerCase().replace(/\s+/g, "-")}-${index + 1}`,
          category: String(item.category ?? "Interview"),
          prompt: String(item.prompt ?? ""),
          modelAnswer: String(item.modelAnswer ?? ""),
          focus: String(item.focus ?? "clear communication"),
          targetWpm: Number(item.targetWpm ?? 125),
          variation: String(item.variation ?? "direct"),
        }))
      : [];

    if (questions.length !== 10) {
      return fallbackResponse({ cvText, jobText, difficulty });
    }

    return NextResponse.json({
      source: "openai",
      questions,
    });
  } catch {
    return fallbackResponse({ cvText, jobText, difficulty });
  }
}
