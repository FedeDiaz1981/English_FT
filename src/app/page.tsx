"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildPracticeSet,
  estimatePronunciationLevel,
  getPerformanceLabel,
  scoreAttempt,
  type Difficulty,
  type PronunciationEstimate,
  type PracticeQuestion,
} from "@/lib/interview";

type AttemptRecord = {
  id: string;
  questionId: string;
  question: string;
  answer: string;
  transcript: string;
  score: number;
  label: string;
  pronunciationLevel: string;
  pronunciationLabel: string;
  pronunciationConfidence: number;
  wpm: number;
  targetWpm: number;
  createdAt: string;
  difficulty: Difficulty;
};

type GeneratedQuestion = {
  id: string;
  category: string;
  prompt: string;
  modelAnswer: string;
  focus: string;
  targetWpm: number;
  variation: string;
};

type GenerateSetResponse = {
  source: "local" | "openai";
  questions: GeneratedQuestion[];
};

const STORAGE_KEYS = {
  cvText: "ingles-learning.cvText",
  jobText: "ingles-learning.jobText",
  difficulty: "ingles-learning.difficulty",
  history: "ingles-learning.history",
};

const DEFAULT_CV = `Full-stack developer focused on product delivery, automation, and clear communication.

- Built internal tools that reduced manual work and improved turnaround time.
- Collaborated with stakeholders to clarify requirements and ship measurable improvements.
- Comfortable working with JavaScript, TypeScript, APIs, and agile team environments.`;

const DEFAULT_JOB = `We are looking for a developer who can communicate clearly in English, explain decisions, collaborate with a team, and participate in interviews with confidence.

The ideal candidate should be able to discuss experience, handle follow-up questions, and present ideas in a structured way.`;

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  basic: "Básico",
  intermediate: "Intermedio",
  advanced: "Avanzado",
};

const DIFFICULTY_WPM: Record<Difficulty, number> = {
  basic: 95,
  intermediate: 125,
  advanced: 155,
};

type PdfTextItem = {
  str?: string;
};

type RecognitionResult = {
  isFinal: boolean;
  0: { transcript: string };
};

type RecognitionEvent = {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
};

type RecognitionInstance = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: null | (() => void);
  onresult: null | ((event: RecognitionEvent) => void);
  onerror: null | ((event: unknown) => void);
  onend: null | (() => void);
  start: () => void;
  stop: () => void;
};

type RecognitionCtor = new () => RecognitionInstance;

function loadStorageValue(key: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  return window.localStorage.getItem(key) ?? fallback;
}

function loadStorageList<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "[]") as T[];
  } catch {
    return [];
  }
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function supportsSpeechRecognition() {
  if (typeof window === "undefined") return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function speakText(text: string, rate: number) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = rate;
  utterance.pitch = 1;
  window.speechSynthesis.speak(utterance);
}

function stopSpeech() {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
}

function speakWord(word: string, rate = 1) {
  const cleanedWord = word.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, "").trim();
  if (!cleanedWord) return;
  speakText(cleanedWord, rate);
}

function parseFileContent(file: File) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".pdf")) {
    return file.arrayBuffer().then(async (buffer) => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const document = await pdfjs.getDocument({ data: buffer }).promise;
      const pages: string[] = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const items = textContent.items as PdfTextItem[];
        pages.push(items.map((item) => item.str ?? "").join(" "));
      }
      return pages.join("\n");
    });
  }

  if (lower.endsWith(".docx")) {
    return file.arrayBuffer().then(async (buffer) => {
      const mammoth = await import("mammoth/mammoth.browser");
      const result = await mammoth.extractRawText({ arrayBuffer: buffer });
      return result.value;
    });
  }

  return file.text();
}

function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-3xl border border-white/10 bg-white/7 p-4 shadow-[0_20px_80px_rgba(0,0,0,0.2)] backdrop-blur">
      <div className="text-xs uppercase tracking-[0.3em] text-white/55">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-white">{value}</div>
      <div className="mt-1 text-sm text-white/65">{hint}</div>
    </div>
  );
}

export default function Home() {
  const [cvText, setCvText] = useState(DEFAULT_CV);
  const [jobText, setJobText] = useState(DEFAULT_JOB);
  const [difficulty, setDifficulty] = useState<Difficulty>("intermediate");
  const [questionSet, setQuestionSet] = useState<PracticeQuestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [history, setHistory] = useState<AttemptRecord[]>([]);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [recognitionSupported, setRecognitionSupported] = useState<boolean>(false);
  const [listening, setListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [finalTranscript, setFinalTranscript] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [latestScore, setLatestScore] = useState<ReturnType<typeof scoreAttempt> | null>(null);
  const [latestPronunciation, setLatestPronunciation] = useState<PronunciationEstimate | null>(null);
  const [practiceRate, setPracticeRate] = useState(0.94);
  const [manualTranscript, setManualTranscript] = useState("");
  const [statusMessage, setStatusMessage] = useState("Carga tu CV y el anuncio para generar preguntas.");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [reviewText, setReviewText] = useState("");
  const [karaokeMode, setKaraokeMode] = useState(true);

  const recognitionRef = useRef<RecognitionInstance | null>(null);
  const timerRef = useRef<number | null>(null);
  const countdownRef = useRef<number | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const mountedRef = useRef(false);
  const answerScrollRef = useRef<HTMLDivElement | null>(null);
  const wordRefs = useRef<Array<HTMLElement | null>>([]);

  const activeQuestion = questionSet[activeIndex];
  const activeWords = useMemo(() => {
    if (!activeQuestion) return [];
    return activeQuestion.modelAnswer.match(/\S+/g) ?? [];
  }, [activeQuestion]);

  const pacingState = useMemo(() => {
    if (!activeQuestion || activeWords.length === 0) return null;
    const targetDuration = (activeWords.length / Math.max(activeQuestion.targetWpm, 1)) * 60;
    const progress = Math.min(elapsedSeconds / Math.max(targetDuration, 1), 1);
    const currentIndex = Math.min(Math.floor(progress * activeWords.length), activeWords.length - 1);
    return {
      targetDuration,
      progress,
      currentIndex,
    };
  }, [activeQuestion, activeWords, elapsedSeconds]);

  useEffect(() => {
    if (!karaokeMode) return;
    const currentWord = pacingState ? wordRefs.current[pacingState.currentIndex] : null;
    if (!currentWord) return;

    const raf = window.requestAnimationFrame(() => {
      currentWord.scrollIntoView({
        behavior: listening ? "smooth" : "auto",
        block: "center",
        inline: "center",
      });
    });

    return () => window.cancelAnimationFrame(raf);
  }, [karaokeMode, pacingState, listening]);

  useEffect(() => {
    if (mountedRef.current) return;
    mountedRef.current = true;

    const timeoutId = window.setTimeout(() => {
      setCvText(loadStorageValue(STORAGE_KEYS.cvText, DEFAULT_CV));
      setJobText(loadStorageValue(STORAGE_KEYS.jobText, DEFAULT_JOB));
      setDifficulty((loadStorageValue(STORAGE_KEYS.difficulty, "intermediate") as Difficulty) || "intermediate");
      setHistory(loadStorageList<AttemptRecord>(STORAGE_KEYS.history));
      setRecognitionSupported(supportsSpeechRecognition());
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEYS.cvText, cvText);
  }, [cvText]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEYS.jobText, jobText);
  }, [jobText]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEYS.difficulty, difficulty);
  }, [difficulty]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    if (!countdown) return;
    countdownRef.current = window.setInterval(() => {
      setCountdown((current) => {
        if (!current || current <= 1) {
          if (countdownRef.current) {
            window.clearInterval(countdownRef.current);
            countdownRef.current = null;
          }
          return null;
        }
        return current - 1;
      });
    }, 1000);

    return () => {
      if (countdownRef.current) {
        window.clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
    };
  }, [countdown]);

  useEffect(() => {
    if (!listening) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    timerRef.current = window.setInterval(() => {
      if (startedAtRef.current) {
        setElapsedSeconds((Date.now() - startedAtRef.current) / 1000);
      }
    }, 200);

    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [listening]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
      }
      if (countdownRef.current) {
        window.clearInterval(countdownRef.current);
      }
    };
  }, []);

  const summary = useMemo(() => {
    const total = history.length;
    const average = total ? Math.round(history.reduce((acc, item) => acc + item.score, 0) / total) : 0;
    const best = total ? [...history].sort((a, b) => b.score - a.score)[0] : undefined;
    const averageWpm = total ? Math.round(history.reduce((acc, item) => acc + item.wpm, 0) / total) : 0;
    return { total, average, best, averageWpm };
  }, [history]);

  const generatedSet = useMemo(() => {
    if (!questionSet.length) return [];
    return questionSet;
  }, [questionSet]);

  async function persistAndGenerate() {
    setIsGenerating(true);
    setLatestScore(null);
    setLatestPronunciation(null);
    setFinalTranscript("");
    setManualTranscript("");
    setInterimTranscript("");
    setIsReviewOpen(false);

    try {
      const response = await fetch("/api/generate-set", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ cvText, jobText, difficulty }),
      });

      const data = (await response.json()) as GenerateSetResponse;
      const nextSet = data.questions.length
        ? data.questions
        : buildPracticeSet({ cvText, jobText, difficulty });

      setQuestionSet(nextSet);
      setActiveIndex(0);
      setStatusMessage(
        data.source === "openai"
          ? "Set generado con OpenAI. Empezá por la primera pregunta."
          : "Set generado localmente. Empezá por la primera pregunta.",
      );
    } catch {
      const nextSet = buildPracticeSet({ cvText, jobText, difficulty });
      setQuestionSet(nextSet);
      setActiveIndex(0);
      setStatusMessage("No se pudo usar OpenAI, así que generé el set localmente.");
    } finally {
      setIsGenerating(false);
    }
  }

  function stopRecognition() {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    setListening(false);
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  function finalizeAttempt(transcriptValue: string) {
    if (!activeQuestion) return;

    const transcript = transcriptValue.trim();
    const score = scoreAttempt({
      expectedText: activeQuestion.modelAnswer,
      transcript,
      durationSeconds: Math.max(elapsedSeconds, 1),
      targetWpm: activeQuestion.targetWpm,
    });
    const pronunciation = estimatePronunciationLevel(score);

    setLatestScore(score);
    setLatestPronunciation(pronunciation);
    setFinalTranscript(transcript);
    setListening(false);
    setInterimTranscript("");
    setStatusMessage(`Resultado guardado para ${activeQuestion.category}.`);

    const record: AttemptRecord = {
      id: crypto.randomUUID(),
      questionId: activeQuestion.id,
      question: activeQuestion.prompt,
      answer: activeQuestion.modelAnswer,
      transcript,
      score: score.overallScore,
      label: getPerformanceLabel(score.overallScore),
      pronunciationLevel: pronunciation.level,
      pronunciationLabel: pronunciation.label,
      pronunciationConfidence: pronunciation.confidence,
      wpm: score.wpm,
      targetWpm: score.targetWpm,
      createdAt: new Date().toISOString(),
      difficulty,
    };

    setHistory((current) => [record, ...current].slice(0, 60));
  }

  function beginListening() {
    if (!activeQuestion) return;
    const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setStatusMessage("Tu navegador no soporta Speech Recognition. Podés pegar la transcripción manualmente.");
      return;
    }

    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }

    const recognition = new (SpeechRecognitionCtor as RecognitionCtor)();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    let finalText = "";

    recognition.onstart = () => {
      startedAtRef.current = Date.now();
      setElapsedSeconds(0);
      setListening(true);
      setFinalTranscript("");
      setInterimTranscript("");
      setLatestScore(null);
      setStatusMessage("Escuchando tu lectura...");
    };

    recognition.onresult = (event: RecognitionEvent) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalText += `${transcript} `;
        } else {
          interim += transcript;
        }
      }

      setInterimTranscript(interim.trim());
      setFinalTranscript(finalText.trim());
    };

    recognition.onerror = () => {
      setStatusMessage("Hubo un problema capturando audio. Probá otra vez o usa la transcripción manual.");
      stopRecognition();
    };

    recognition.onend = () => {
      const combined = `${finalText} ${manualTranscript}`.trim();
      if (combined) {
        finalizeAttempt(combined);
      } else {
        setListening(false);
        setStatusMessage("No se detectó texto suficiente. Probá otra vez o escribe la respuesta manualmente.");
      }
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    recognition.start();
  }

  function startCountdownAndListen() {
    if (!activeQuestion) return;
    setCountdown(3);
    setTimeout(() => {
      setCountdown(null);
      beginListening();
    }, 3000);
  }

  function nextQuestion() {
    stopRecognition();
    setManualTranscript("");
    setInterimTranscript("");
    setFinalTranscript("");
    setLatestScore(null);
    setLatestPronunciation(null);
    setElapsedSeconds(0);
    setActiveIndex((current) => Math.min(current + 1, Math.max(questionSet.length - 1, 0)));
  }

  function resetHistory() {
    setHistory([]);
    setStatusMessage("Historial local borrado.");
  }

  function openReview() {
    if (!activeQuestion) return;
    setReviewText(activeQuestion.modelAnswer);
    setIsReviewOpen(true);
  }

  function saveReview() {
    if (!activeQuestion) return;
    const cleaned = reviewText.trim();
    if (!cleaned) return;

    setQuestionSet((current) =>
      current.map((question) =>
        question.id === activeQuestion.id ? { ...question, modelAnswer: cleaned } : question,
      ),
    );
    setLatestScore(null);
    setLatestPronunciation(null);
    setStatusMessage("Respuesta modelo actualizada para esta pregunta.");
    setIsReviewOpen(false);
  }

  function renderPacedAnswer() {
    if (!activeQuestion) return null;

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 text-xs uppercase tracking-[0.3em] text-slate-400">
          <span>{karaokeMode ? "Modo karaoke" : "Respuesta modelo"}</span>
          <span>{pacingState ? `${Math.round(pacingState.progress * 100)}% del ritmo` : "Listo para guiar lectura"}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-300 to-sky-400 transition-all duration-150"
            style={{ width: `${pacingState ? Math.max(pacingState.progress * 100, 6) : 6}%` }}
          />
        </div>
        <div
          ref={answerScrollRef}
          className="max-h-56 overflow-y-auto rounded-2xl border border-white/10 bg-black/20 p-4 text-[15px] leading-8 text-slate-200"
        >
          <div className="mb-4 flex items-center gap-2 text-xs uppercase tracking-[0.3em] text-slate-500">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Follow the beat
          </div>
          <div className="flex flex-wrap gap-x-1 gap-y-2">
            {activeWords.map((word, index) => {
              const isPast = pacingState ? index < pacingState.currentIndex : false;
              const isCurrent = pacingState ? index === pacingState.currentIndex : index === 0;
              const isFuture = pacingState ? index > pacingState.currentIndex : index > 0;

              return (
                <button
                  type="button"
                  key={`${word}-${index}`}
                  ref={(node) => {
                    wordRefs.current[index] = node;
                  }}
                  onClick={() => speakWord(word, practiceRate)}
                  title={`Escuchar "${word}"`}
                  aria-label={`Escuchar la palabra ${word}`}
                  className={[
                    "inline-block rounded-md px-1 py-0.5 text-left transition-all duration-150",
                    isPast ? "text-emerald-200" : "",
                    isCurrent ? "text-slate-950 bg-emerald-300 shadow-[0_0_0_1px_rgba(110,231,183,0.8)] scale-[1.02]" : "",
                    isFuture ? "text-slate-500" : "",
                    "hover:bg-emerald-300/20 hover:text-emerald-100 hover:scale-[1.03] focus:outline-none focus:ring-2 focus:ring-emerald-300/60",
                  ].join(" ")}
                >
                  {word}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-400">
          <span>Objetivo: {activeQuestion.targetWpm} WPM</span>
          <span>Duración estimada: {pacingState ? `${pacingState.targetDuration.toFixed(1)}s` : "--"}</span>
          <span>Palabras: {activeWords.length}</span>
        </div>
      </div>
    );
  }

  const sessionFinished = questionSet.length > 0 && activeIndex >= questionSet.length - 1 && latestScore !== null && history.filter((item) => item.difficulty === difficulty).length >= questionSet.length;

  return (
    <main className="min-h-screen overflow-hidden bg-[radial-gradient(circle_at_top,_rgba(69,59,255,0.18),_transparent_32%),linear-gradient(180deg,#07111f_0%,#081427_52%,#050816_100%)] text-white">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8">
        <section className="grid gap-6 lg:grid-cols-[1.35fr_0.85fr]">
          <div className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-white/6 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(94,92,230,0.26),transparent_40%),radial-gradient(circle_at_bottom_left,rgba(29,185,147,0.16),transparent_28%)]" />
            <div className="relative">
              <div className="inline-flex rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs uppercase tracking-[0.35em] text-emerald-200">
                local interview trainer
              </div>
              <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-6xl">
                Practicá entrevistas en inglés con lectura guiada y feedback local.
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300 sm:text-lg">
                Cargá tu CV y el anuncio, generá 10 preguntas, leé la respuesta en voz alta y guardá tu progreso sin depender de un backend.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={persistAndGenerate}
                  disabled={isGenerating}
                  className="rounded-full bg-emerald-400 px-5 py-3 font-medium text-slate-950 transition hover:bg-emerald-300"
                >
                  {isGenerating ? "Generando..." : "Generar set"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    speakText(activeQuestion?.modelAnswer || "Generate a set first.", 0.92);
                  }}
                  className="rounded-full border border-white/15 bg-white/7 px-5 py-3 font-medium text-white transition hover:bg-white/12"
                >
                  Escuchar respuesta
                </button>
                <button
                  type="button"
                  onClick={stopSpeech}
                  className="rounded-full border border-white/15 bg-white/7 px-5 py-3 font-medium text-white transition hover:bg-white/12"
                >
                  Detener modelo
                </button>
              </div>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                <StatCard label="Sets" value={String(summary.total)} hint="sesiones guardadas localmente" />
                <StatCard label="Promedio" value={`${summary.average || 0}`} hint="score global de tu historial" />
                <StatCard label="Ritmo" value={`${summary.averageWpm || 0} WPM`} hint="velocidad media medida" />
              </div>
            </div>
          </div>

          <div className="grid gap-4 rounded-[2rem] border border-white/10 bg-slate-950/60 p-6 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-[0.3em] text-slate-400">Difficulty</div>
                <div className="mt-1 text-xl font-semibold">{DIFFICULTY_LABELS[difficulty]}</div>
              </div>
              <div className="rounded-full border border-white/10 bg-white/7 px-4 py-2 text-sm text-slate-200">
                objetivo {DIFFICULTY_WPM[difficulty]} WPM
              </div>
            </div>
            <label className="grid gap-2 text-sm text-slate-300">
              Nivel
              <select
                value={difficulty}
                onChange={(event) => setDifficulty(event.target.value as Difficulty)}
                className="rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-white outline-none"
              >
                <option value="basic">Básico</option>
                <option value="intermediate">Intermedio</option>
                <option value="advanced">Avanzado</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm text-slate-300">
              Velocidad de lectura
              <input
                type="range"
                min="0.75"
                max="1.15"
                step="0.01"
                value={practiceRate}
                onChange={(event) => setPracticeRate(Number(event.target.value))}
              />
              <div className="text-xs text-slate-400">TTS rate: {practiceRate.toFixed(2)}x</div>
            </label>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-slate-300">
              <div className="font-medium text-white">Cómo funciona</div>
              <ul className="mt-2 space-y-2">
                <li>1. Pegá o cargá tu CV y el anuncio.</li>
                <li>2. Generá 10 preguntas con respuestas modelo.</li>
                <li>3. Leé la respuesta al micro y revisá tu score.</li>
                <li>4. El historial queda guardado en tu navegador.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="grid gap-4 rounded-[2rem] border border-white/10 bg-slate-950/55 p-6 shadow-2xl backdrop-blur-xl">
            <div>
              <h2 className="text-xl font-semibold">Contexto</h2>
              <p className="mt-1 text-sm text-slate-400">La app usa este texto para fabricar preguntas y respuestas más relevantes.</p>
            </div>

            <label className="grid gap-2 text-sm text-slate-300">
              CV
              <textarea
                value={cvText}
                onChange={(event) => setCvText(event.target.value)}
                className="min-h-44 rounded-3xl border border-white/10 bg-slate-900/80 p-4 text-sm leading-6 text-white outline-none"
                placeholder="Pega aquí tu CV"
              />
            </label>

            <label className="grid gap-2 text-sm text-slate-300">
              Anuncio
              <textarea
                value={jobText}
                onChange={(event) => setJobText(event.target.value)}
                className="min-h-44 rounded-3xl border border-white/10 bg-slate-900/80 p-4 text-sm leading-6 text-white outline-none"
                placeholder="Pega aquí el anuncio del trabajo"
              />
            </label>

            <label className="grid gap-2 text-sm text-slate-300">
              Cargar documento
              <input
                type="file"
                accept=".txt,.md,.pdf,.docx"
                className="rounded-2xl border border-dashed border-white/20 bg-slate-900/70 px-4 py-3 text-sm text-slate-300 file:mr-4 file:rounded-full file:border-0 file:bg-white file:px-4 file:py-2 file:text-sm file:font-medium file:text-slate-950"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setIsLoadingFile(true);
                  setStatusMessage(`Leyendo ${file.name}...`);
                  try {
                    const content = await parseFileContent(file);
                    setCvText((current) => `${current}\n\n${content}`.trim());
                    setStatusMessage(`Contenido de ${file.name} agregado al CV.`);
                  } catch {
                    setStatusMessage(`No se pudo leer ${file.name}. Probá con texto, PDF o DOCX simple.`);
                  } finally {
                    setIsLoadingFile(false);
                    event.target.value = "";
                  }
                }}
              />
            </label>

            <button
              type="button"
              onClick={persistAndGenerate}
              disabled={isLoadingFile}
              className="rounded-full bg-white px-5 py-3 font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoadingFile ? "Procesando..." : "Crear preguntas"}
            </button>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="text-slate-400">Soporte micrófono</div>
                <div className="mt-1 font-medium text-white">{recognitionSupported ? "Disponible" : "No disponible"}</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="text-slate-400">Historial</div>
                <div className="mt-1 font-medium text-white">{history.length} intentos</div>
              </div>
            </div>
          </div>

          <div className="grid gap-4 rounded-[2rem] border border-white/10 bg-slate-950/55 p-6 shadow-2xl backdrop-blur-xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Práctica</h2>
                <p className="mt-1 text-sm text-slate-400">Pregunta actual, respuesta modelo y evaluación en tiempo real.</p>
              </div>
              <button
                type="button"
                onClick={resetHistory}
                className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300 transition hover:bg-white/10"
              >
                Limpiar historial
              </button>
            </div>

            {!activeQuestion ? (
              <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-8 text-slate-300">
                Generá un set para empezar.
              </div>
            ) : (
              <>
                <div className="rounded-[1.75rem] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.03))] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm uppercase tracking-[0.25em] text-emerald-200/80">
                      {activeQuestion.category} · {activeIndex + 1}/10
                    </div>
                    <div className="rounded-full bg-emerald-400/10 px-3 py-1 text-sm text-emerald-200">
                      foco: {activeQuestion.focus}
                    </div>
                  </div>
                  <h3 className="mt-4 text-2xl font-semibold text-white">{activeQuestion.prompt}</h3>
                  <p className="mt-3 text-sm text-slate-300">
                    Variante: {activeQuestion.variation} · objetivo de lectura: {activeQuestion.targetWpm} WPM
                  </p>
                </div>

                <div className="grid gap-3 rounded-3xl border border-white/10 bg-slate-900/70 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs uppercase tracking-[0.3em] text-slate-400">
                    <span>Ritmo visual</span>
                    <button
                      type="button"
                      onClick={() => setKaraokeMode((current) => !current)}
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] tracking-[0.2em] text-slate-200 transition hover:bg-white/10"
                    >
                      {karaokeMode ? "Karaoke ON" : "Karaoke OFF"}
                    </button>
                  </div>
                  {renderPacedAnswer()}
                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => speakText(activeQuestion.modelAnswer, practiceRate)}
                      className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white transition hover:bg-white/10"
                    >
                      Escuchar modelo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setManualTranscript(activeQuestion.modelAnswer);
                        setStatusMessage("Texto copiado como borrador para practicar.");
                      }}
                      className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white transition hover:bg-white/10"
                    >
                      Usar como borrador
                    </button>
                    <button
                      type="button"
                      onClick={openReview}
                      className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white transition hover:bg-white/10"
                    >
                      Revisar respuesta
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 rounded-3xl border border-white/10 bg-white/5 p-5">
                  <div className="text-xs uppercase tracking-[0.3em] text-slate-400">Micrófono</div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={startCountdownAndListen}
                      disabled={listening}
                      className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {listening ? "Escuchando..." : "Empezar lectura"}
                    </button>
                    <button
                      type="button"
                      onClick={stopRecognition}
                      className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white transition hover:bg-white/10"
                    >
                      Detener
                    </button>
                    <button
                      type="button"
                      onClick={() => finalizeAttempt(manualTranscript || finalTranscript || activeQuestion.modelAnswer)}
                      className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white transition hover:bg-white/10"
                    >
                      Guardar intento
                    </button>
                    <button
                      type="button"
                      onClick={nextQuestion}
                      className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white transition hover:bg-white/10"
                    >
                      Siguiente
                    </button>
                  </div>
                  <div className="text-sm text-slate-300">
                    {countdown ? `Comenzando en ${countdown}...` : listening ? `Grabando durante ${elapsedSeconds.toFixed(1)}s` : "Listo para practicar."}
                  </div>
                  <label className="grid gap-2 text-sm text-slate-300">
                    Transcripción manual o corrección
                    <textarea
                      value={manualTranscript}
                      onChange={(event) => setManualTranscript(event.target.value)}
                      className="min-h-28 rounded-2xl border border-white/10 bg-slate-900/80 p-4 text-sm leading-6 text-white outline-none"
                      placeholder="Si tu navegador no soporta reconocimiento, pega o escribe aquí lo que dijiste."
                    />
                  </label>
                </div>

                <div className="grid gap-4 rounded-3xl border border-white/10 bg-slate-900/70 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs uppercase tracking-[0.3em] text-slate-400">Resultado</div>
                      <div className="mt-1 text-2xl font-semibold text-white">
                        {latestScore ? `${latestScore.overallScore}/100` : "Aún sin score"}
                      </div>
                    </div>
                    <div className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300">
                      {latestScore ? getPerformanceLabel(latestScore.overallScore) : "Esperando intento"}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-4">
                    <StatCard label="Velocidad" value={latestScore ? `${latestScore.wpm}` : "--"} hint={`meta ${activeQuestion.targetWpm} WPM`} />
                    <StatCard label="Cobertura" value={latestScore ? `${latestScore.coverageScore}` : "--"} hint="qué tanto del modelo reconoció" />
                    <StatCard label="Precisión" value={latestScore ? `${latestScore.accuracyScore}` : "--"} hint="solapamiento con el modelo" />
                    <StatCard label="Tiempo" value={latestScore ? `${latestScore.durationSeconds.toFixed(1)}s` : "--"} hint="duración capturada" />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <StatCard
                      label="Inglés detectado"
                      value={latestPronunciation ? latestPronunciation.level : "--"}
                      hint={latestPronunciation ? `${latestPronunciation.label} · confianza ${latestPronunciation.confidence}%` : "nivel estimado de pronunciación"}
                    />
                    <StatCard
                      label="Lectura estimada"
                      value={latestScore ? getPerformanceLabel(latestScore.overallScore) : "--"}
                      hint="fluidez general basada en tu intento"
                    />
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-black/20 p-4 text-sm leading-6 text-slate-300">
                    <div className="font-medium text-white">Texto detectado</div>
                    <div className="mt-2 whitespace-pre-wrap">{finalTranscript || interimTranscript || "Todavía no hay transcripción."}</div>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>

        <section className="grid gap-4 rounded-[2rem] border border-white/10 bg-slate-950/55 p-6 shadow-2xl backdrop-blur-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Historial local</h2>
              <p className="mt-1 text-sm text-slate-400">Resultados guardados en el navegador con detalle por pregunta.</p>
            </div>
            {generatedSet.length > 0 ? (
              <div className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300">
                {generatedSet.length} preguntas generadas
              </div>
            ) : null}
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-y-3 text-left text-sm">
              <thead className="text-slate-400">
                <tr>
                  <th className="px-4">Fecha</th>
                  <th className="px-4">Pregunta</th>
                  <th className="px-4">Score</th>
                  <th className="px-4">WPM</th>
                  <th className="px-4">Inglés</th>
                  <th className="px-4">Dificultad</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-slate-400">
                      Todavía no hay intentos guardados.
                    </td>
                  </tr>
                ) : (
                  history.map((item) => (
                    <tr key={item.id} className="rounded-2xl bg-white/5">
                      <td className="px-4 py-4 text-slate-300">{formatDateTime(item.createdAt)}</td>
                      <td className="px-4 py-4 text-white">{item.question}</td>
                      <td className="px-4 py-4 font-semibold text-emerald-200">
                        {item.score}/100
                        <div className="text-xs font-normal text-slate-400">{item.label}</div>
                      </td>
                      <td className="px-4 py-4 text-slate-300">
                        {item.wpm} / {item.targetWpm}
                      </td>
                      <td className="px-4 py-4 text-slate-300">
                        {item.pronunciationLevel}
                        <div className="text-xs text-slate-500">{item.pronunciationLabel}</div>
                      </td>
                      <td className="px-4 py-4 text-slate-300">{DIFFICULTY_LABELS[item.difficulty]}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="text-sm text-slate-400">{statusMessage}</div>
          {sessionFinished ? (
            <div className="rounded-3xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-emerald-100">
              Set terminado. Podés generar otro con más contexto, subir dificultad o repetir el mismo set para comparar progreso.
            </div>
          ) : null}
        </section>
      </div>

      {isReviewOpen && activeQuestion ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 px-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-[2rem] border border-white/10 bg-slate-950 p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-[0.3em] text-emerald-200/80">Revisión</div>
                <h3 className="mt-2 text-2xl font-semibold text-white">Editar respuesta modelo</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsReviewOpen(false)}
                className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white transition hover:bg-white/10"
              >
                Cerrar
              </button>
            </div>

            <p className="mt-4 text-sm text-slate-400">{activeQuestion.prompt}</p>

            <label className="mt-4 grid gap-2 text-sm text-slate-300">
              Respuesta corregida
              <textarea
                value={reviewText}
                onChange={(event) => setReviewText(event.target.value)}
                className="min-h-56 rounded-3xl border border-white/10 bg-slate-900/80 p-4 text-sm leading-6 text-white outline-none"
                placeholder="Editá aquí si algo quedó mal traducido o poco natural."
              />
            </label>

            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={saveReview}
                className="rounded-full bg-emerald-400 px-5 py-3 font-medium text-slate-950 transition hover:bg-emerald-300"
              >
                Guardar cambios
              </button>
              <button
                type="button"
                onClick={() => setIsReviewOpen(false)}
                className="rounded-full border border-white/10 bg-white/5 px-5 py-3 font-medium text-white transition hover:bg-white/10"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
