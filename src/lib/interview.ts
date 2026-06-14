export type Difficulty = "basic" | "intermediate" | "advanced";

export type PracticeQuestion = {
  id: string;
  category: string;
  prompt: string;
  modelAnswer: string;
  focus: string;
  targetWpm: number;
  variation: string;
};

export type PracticeContext = {
  cvText: string;
  jobText: string;
  difficulty: Difficulty;
};

export type AttemptScore = {
  wpm: number;
  targetWpm: number;
  speedScore: number;
  coverageScore: number;
  accuracyScore: number;
  overallScore: number;
  expectedWords: number;
  spokenWords: number;
  durationSeconds: number;
};

export type PronunciationEstimate = {
  level: "A1" | "A2" | "B1" | "B2" | "C1";
  label: string;
  confidence: number;
};

const STOP_WORDS = new Set([
  "a",
  "about",
  "after",
  "again",
  "all",
  "also",
  "am",
  "an",
  "and",
  "any",
  "are",
  "as",
  "at",
  "be",
  "because",
  "been",
  "before",
  "being",
  "but",
  "by",
  "can",
  "could",
  "did",
  "do",
  "does",
  "doing",
  "for",
  "from",
  "had",
  "has",
  "have",
  "he",
  "her",
  "here",
  "hers",
  "him",
  "his",
  "how",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "just",
  "me",
  "more",
  "my",
  "no",
  "not",
  "of",
  "on",
  "one",
  "or",
  "our",
  "out",
  "over",
  "own",
  "re",
  "s",
  "she",
  "so",
  "some",
  "such",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "to",
  "too",
  "up",
  "us",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "will",
  "with",
  "would",
  "you",
  "your",
  "about",
  "account",
  "address",
  "ais",
  "al",
  "aloi",
  "also",
  "area",
  "argentina",
  "at",
  "buenos",
  "cv",
  "diaz",
  "email",
  "engineer",
  "federico",
  "gmail",
  "hello",
  "hi",
  "http",
  "https",
  "inc",
  "info",
  "linkedin",
  "mail",
  "name",
  "platform",
  "power",
  "resume",
  "software",
  "stack",
  "team",
  "thanks",
  "work",
  "youre",
  "yo",
  "ya",
  "de",
  "del",
  "la",
  "el",
  "los",
  "las",
  "y",
  "o",
  "en",
  "para",
  "con",
  "por",
  "que",
  "qué",
  "como",
  "cómo",
  "una",
  "uno",
  "unos",
  "unas",
  "mi",
  "mis",
  "tu",
  "tus",
  "su",
  "sus",
]);

const QUESTION_BANK = [
  {
    category: "Warm up",
    variation: "direct",
    prompt: "Tell me about yourself.",
    buildAnswer: (ctx: ContextSummary) =>
      `I am a professional with experience in ${describeSkills(ctx.coreSkills)}. I have worked on practical delivery, clear communication, and taking ownership of tasks from start to finish. I am especially interested in roles where I can combine consistency, teamwork, and problem solving.`,
  },
  {
    category: "Motivation",
    variation: "concise",
    prompt: "Why are you interested in this role?",
    buildAnswer: (ctx: ContextSummary) =>
      `This role matches the work I enjoy most: ${describeSkills(ctx.jobKeywords.slice(0, 3))}. It also lets me use my background in a way that creates visible impact for the team.`,
  },
  {
    category: "Experience",
    variation: "STAR",
    prompt: "Describe a project or achievement you are proud of.",
    buildAnswer: () =>
      `One project I am proud of was improving a process or delivering a piece of work that made the team more efficient. The result was better organization, stronger communication, and a more reliable outcome. It taught me to stay structured and keep the end goal clear.`,
  },
  {
    category: "Pressure",
    variation: "follow-up",
    prompt: "How do you handle deadlines and pressure?",
    buildAnswer: () => {
      return `I handle pressure by breaking the work into smaller steps, prioritizing the most important tasks, and communicating early if something changes. In practice, that means I stay calm, use a simple plan, and focus on delivering the key outcome on time.`;
    },
  },
  {
    category: "Strengths",
    variation: "direct",
    prompt: "What strength would help you succeed in this position?",
    buildAnswer: () => {
      return `My main strength is that I learn quickly and communicate clearly. That helps me adapt to new tools, understand expectations, and keep moving even when the requirements are changing.`;
    },
  },
  {
    category: "Challenge",
    variation: "STAR",
    prompt: "Tell me about a challenge and how you solved it.",
    buildAnswer: () =>
      `A challenge I have faced was working through ambiguity while keeping quality high. I solved it by asking the right questions, organizing the information, and checking progress regularly. That approach reduced confusion and made the result more predictable.`,
  },
  {
    category: "Teamwork",
    variation: "paraphrase",
    prompt: "How do you work with teammates and stakeholders?",
    buildAnswer: (_ctx: ContextSummary) => {
      void _ctx;
      return `I like to keep communication simple and consistent. I share progress early, confirm expectations, and make sure the next step is clear for everyone involved. That usually prevents misunderstandings and keeps the team aligned.`;
    },
  },
  {
    category: "Role fit",
    variation: "focused",
    prompt: `How does your experience connect with ${ctxPlaceholder("the role")}?`,
    buildAnswer: (ctx: ContextSummary) => {
      return `My experience connects well with this role because it combines ${describeSkills(ctx.jobKeywords.slice(0, 3))}. I also bring a habit of learning fast and adapting to the needs of the team.`;
    },
  },
  {
    category: "English",
    variation: "self-awareness",
    prompt: "What are you doing to improve your English communication?",
    buildAnswer: (_ctx: ContextSummary) => {
      void _ctx;
      return `I am improving through structured practice, repeated exposure to real interview answers, and speaking with a focus on rhythm and clarity. I want to sound more natural, reduce hesitation, and build confidence in real conversations.`;
    },
  },
  {
    category: "Close",
    variation: "open-ended",
    prompt: "Is there anything else you would like to add?",
    buildAnswer: (_ctx: ContextSummary) => {
      void _ctx;
      return `Only that I would bring a practical mindset, a willingness to learn, and a strong focus on doing the work well. I would be glad to contribute and keep improving as I grow in the role.`;
    },
  },
] as const;

type ContextSummary = {
  highlights: string[];
  sharedKeywords: string[];
  jobKeywords: string[];
  coreSkills: string[];
};

function ctxPlaceholder(label: string) {
  return label;
}

function describeSkills(skills: string[]) {
  const cleaned = skills.filter((skill) => skill.length >= 3 && !STOP_WORDS.has(skill));
  if (cleaned.length === 0) return "delivering value through focused work";
  if (cleaned.length === 1) return cleaned[0];
  if (cleaned.length === 2) return `${cleaned[0]} and ${cleaned[1]}`;
  return `${cleaned[0]}, ${cleaned[1]}, and ${cleaned[2]}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalizeText(text: string) {
  return text.replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();
}

function splitSentences(text: string) {
  return normalizeText(text)
    .split(/[.!?\n]+/g)
    .map((line) => line.trim())
    .filter(Boolean);
}

function tokenize(text: string) {
  return normalizeText(text)
    .toLowerCase()
    .match(/[a-z0-9]+(?:'[a-z0-9]+)?/g)
    ?.filter((word) => word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word)) ?? [];
}

function topKeywords(text: string, limit: number) {
  const counts = new Map<string, number>();
  for (const word of tokenize(text)) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([word]) => word)
    .slice(0, limit);
}

function pickHighlights(cvText: string) {
  const sentences = splitSentences(cvText);
  const preferred = sentences.filter((sentence) => {
    const text = sentence.toLowerCase();
    return /\b(led|managed|built|designed|improved|delivered|launched|created|implemented|coordinated|owned|achieved)\b/.test(text) || sentence.length > 80;
  });

  return [...preferred, ...sentences].filter((sentence, index, arr) => arr.indexOf(sentence) === index).slice(0, 4);
}

function targetWpmFor(difficulty: Difficulty) {
  if (difficulty === "basic") return 95;
  if (difficulty === "advanced") return 155;
  return 125;
}

function expectedPaceAdjust(difficulty: Difficulty) {
  if (difficulty === "basic") return 0.9;
  if (difficulty === "advanced") return 1.1;
  return 1;
}

function buildSummary(cvText: string, jobText: string): ContextSummary {
  const cvKeywords = topKeywords(cvText, 16);
  const jobKeywords = topKeywords(jobText, 16);
  const sharedKeywords = cvKeywords.filter((keyword) => jobKeywords.includes(keyword)).slice(0, 6);
  const highlights = pickHighlights(cvText);

  return {
    highlights,
    sharedKeywords,
    jobKeywords,
    coreSkills: sharedKeywords.length > 0 ? sharedKeywords : cvKeywords.slice(0, 4),
  };
}

export function buildPracticeSet(context: PracticeContext): PracticeQuestion[] {
  const summary = buildSummary(context.cvText, context.jobText);
  const targetWpm = Math.round(targetWpmFor(context.difficulty) * expectedPaceAdjust(context.difficulty));

  return QUESTION_BANK.map((item, index) => ({
    id: `${item.category.toLowerCase().replace(/\s+/g, "-")}-${index + 1}`,
    category: item.category,
    prompt: item.prompt,
    modelAnswer: item.buildAnswer(summary),
    focus: summary.jobKeywords[index] || summary.sharedKeywords[index] || summary.coreSkills[index] || "clear communication",
    targetWpm,
    variation: item.variation,
  }));
}

export function scoreAttempt(params: {
  expectedText: string;
  transcript: string;
  durationSeconds: number;
  targetWpm: number;
}): AttemptScore {
  const expectedTokens = tokenize(params.expectedText);
  const spokenTokens = tokenize(params.transcript);
  const expectedSet = new Set(expectedTokens);
  const spokenSet = new Set(spokenTokens);
  const overlap = [...expectedSet].filter((token) => spokenSet.has(token)).length;
  const expectedWords = Math.max(expectedTokens.length, 1);
  const spokenWords = Math.max(spokenTokens.length, 0);
  const durationSeconds = Math.max(params.durationSeconds, 1);
  const wpm = (spokenWords / durationSeconds) * 60;
  const speedScore = clamp(100 - (Math.abs(wpm - params.targetWpm) / Math.max(params.targetWpm, 1)) * 120, 0, 100);
  const coverageScore = clamp((overlap / expectedWords) * 100, 0, 100);
  const accuracyScore = clamp((overlap / Math.max(spokenWords, 1)) * 100, 0, 100);
  const overallScore = Math.round(speedScore * 0.35 + coverageScore * 0.4 + accuracyScore * 0.25);

  return {
    wpm: Math.round(wpm),
    targetWpm: params.targetWpm,
    speedScore: Math.round(speedScore),
    coverageScore: Math.round(coverageScore),
    accuracyScore: Math.round(accuracyScore),
    overallScore,
    expectedWords,
    spokenWords,
    durationSeconds: Number(durationSeconds.toFixed(1)),
  };
}

export function getPerformanceLabel(score: number) {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Strong";
  if (score >= 70) return "Good";
  if (score >= 60) return "Building";
  return "Needs work";
}

export function estimatePronunciationLevel(score: AttemptScore): PronunciationEstimate {
  const blended = Math.round(
    score.accuracyScore * 0.5 +
      score.coverageScore * 0.2 +
      score.speedScore * 0.2 +
      Math.min(score.overallScore, 100) * 0.1,
  );

  if (blended >= 88) {
    return { level: "C1", label: "Advanced fluency", confidence: blended };
  }
  if (blended >= 75) {
    return { level: "B2", label: "Upper-intermediate", confidence: blended };
  }
  if (blended >= 60) {
    return { level: "B1", label: "Intermediate", confidence: blended };
  }
  if (blended >= 45) {
    return { level: "A2", label: "Basic control", confidence: blended };
  }
  return { level: "A1", label: "Beginner", confidence: blended };
}
