"use client";

import {
  ArrowUpRightSquareIcon,
  AlarmClockIcon,
  XCircleIcon,
  CheckCircleIcon,
  MicIcon,
  Loader2Icon,
} from "lucide-react";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { Card, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { useResponses } from "@/contexts/responses.context";
import Image from "next/image";
import MiniLoader from "../loaders/mini-loader/miniLoader";
import { toast } from "sonner";
import { isLightColor, testEmail } from "@/lib/utils";
import { ResponseService } from "@/services/responses.service";
import { Interview } from "@/types/interview";
import { FeedbackData } from "@/types/response";
import { FeedbackService } from "@/services/feedback.service";
import { FeedbackForm } from "@/components/call/feedbackForm";
import {
  TabSwitchWarning,
  useTabSwitchPrevention,
} from "./tabSwitchPrevention";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { InterviewerService } from "@/services/interviewers.service";
import { RETELL_AGENT_GENERAL_PROMPT } from "@/lib/constants";

type InterviewProps = { interview: Interview };
type Message = { role: "agent" | "user"; content: string };
type TurnState = "idle" | "speaking" | "listening" | "processing";

export default function Call({ interview }: InterviewProps) {
  const { createResponse } = useResponses();

  const [lastInterviewerResponse, setLastInterviewerResponse] = useState("");
  const [lastUserResponse, setLastUserResponse] = useState("");
  const [turnState, setTurnState] = useState<TurnState>("idle");
  const [Loading, setLoading] = useState(false);
  const [isStarted, setIsStarted] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [isCalling, setIsCalling] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [isValidEmail, setIsValidEmail] = useState(false);
  const [isOldUser, setIsOldUser] = useState(false);
  const [callId, setCallId] = useState("");
  const { tabSwitchCount } = useTabSwitchPrevention();
  const [isFeedbackSubmitted, setIsFeedbackSubmitted] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [interviewerImg, setInterviewerImg] = useState("");
  const [interviewTimeDuration, setInterviewTimeDuration] = useState("1");
  const [time, setTime] = useState(0);
  const [currentTimeDuration, setCurrentTimeDuration] = useState("0");

  const isEndedRef = useRef(false);
  const callIdRef = useRef("");
  const callStartTimeRef = useRef(0);
  const nameRef = useRef("");
  const emailRef = useRef("");
  const conversationHistoryRef = useRef<Message[]>([]);
  const recognitionRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const interimTranscriptRef = useRef("");
  const lastUserResponseRef = useRef<HTMLDivElement | null>(null);
  // stable ref to speakText so startListening closure doesn't go stale
  const speakTextRef = useRef<(text: string) => Promise<void>>(async () => {});

  useEffect(() => { nameRef.current = name; }, [name]);
  useEffect(() => { emailRef.current = email; }, [email]);

  useEffect(() => {
    if (lastUserResponseRef.current) {
      lastUserResponseRef.current.scrollTop =
        lastUserResponseRef.current.scrollHeight;
    }
  }, [lastUserResponse]);

  useEffect(() => {
    let id: any;
    if (isCalling) id = setInterval(() => setTime((t) => t + 1), 10);
    return () => clearInterval(id);
  }, [isCalling]);

  useEffect(() => {
    setCurrentTimeDuration(String(Math.floor(time / 100)));
    if (
      isCalling &&
      Number(Math.floor(time / 100)) >= Number(interviewTimeDuration) * 60
    ) {
      handleCallEnd();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [time]);

  useEffect(() => {
    if (testEmail(email)) setIsValidEmail(true);
  }, [email]);

  useEffect(() => {
    if (interview?.time_duration) setInterviewTimeDuration(interview.time_duration);
  }, [interview]);

  useEffect(() => {
    const fetchInterviewer = async () => {
      if (!interview.interviewer_id) return;
      const interviewer = await InterviewerService.getInterviewer(
        interview.interviewer_id,
      );
      if (interviewer?.image) setInterviewerImg(interviewer.image);
    };
    fetchInterviewer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interview.interviewer_id]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      audioRef.current?.pause();
    };
  }, []);

  // Trigger Chrome to start loading speech voices early so they're ready
  // by the time the user hits Start Interview.
  useEffect(() => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    }
  }, []);

  const buildSystemPrompt = () =>
    RETELL_AGENT_GENERAL_PROMPT.replace("{{mins}}", interview?.time_duration || "5")
      .replace("{{name}}", nameRef.current || "the candidate")
      .replace("{{objective}}", interview?.objective || "")
      .replace(
        "{{questions}}",
        (interview?.questions || []).map((q: any) => q.question).join("\n"),
      );

  const finishCall = async () => {
    if (isEndedRef.current) return;
    isEndedRef.current = true;

    recognitionRef.current?.abort();
    audioRef.current?.pause();

    setIsCalling(false);
    setIsEnded(true);
    setTurnState("idle");

    const endTime = Date.now();
    const duration = Math.round((endTime - callStartTimeRef.current) / 1000);

    const transcriptString = conversationHistoryRef.current
      .map((m) => `${m.role === "agent" ? "Agent" : "User"}: ${m.content}`)
      .join("\n");

    const transcriptObject = conversationHistoryRef.current.map((m) => ({
      role: m.role === "agent" ? "agent" : "user",
      content: m.content,
    }));

    await ResponseService.saveResponse(
      {
        is_ended: true,
        tab_switch_count: tabSwitchCount,
        duration,
        details: {
          transcript: transcriptString,
          transcript_object: transcriptObject,
          start_timestamp: callStartTimeRef.current,
          end_timestamp: endTime,
        },
      },
      callIdRef.current,
    );
  };

  // ─── TTS via Qwen3-TTS backend ───────────────────────────────────────────
  const speakText = useCallback(
    async (text: string) => {
      if (isEndedRef.current || !text.trim()) return;
      setTurnState("speaking");
      setLastInterviewerResponse(text);

      // stop any ongoing audio
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }

      try {
        // 10 s timeout — fail fast and hand off to browser speech if the API is slow/down
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000);

        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
          signal: controller.signal,
        }).finally(() => clearTimeout(timeout));

        if (!res.ok) {
          // TTS failed — fall back to browser SpeechSynthesis
          console.warn("[TTS] API failed, using browser synthesis");
          await speakWithBrowser(text);
          return;
        }

        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;

        await new Promise<void>((resolve) => {
          audio.onended = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.onerror = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.play().catch(() => resolve());
        });
      } catch (err) {
        console.error("[TTS] error:", err);
        await speakWithBrowser(text);
      }

      if (!isEndedRef.current) startListening();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // keep ref in sync so startListening closure always has the latest speakText
  useEffect(() => { speakTextRef.current = speakText; }, [speakText]);

  const speakWithBrowser = (text: string): Promise<void> =>
    new Promise((resolve) => {
      if (typeof window === "undefined" || !window.speechSynthesis) {
        resolve();
        return;
      }
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.rate = 1;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      utt.onend = done;
      utt.onerror = done;
      // Speak immediately — Chrome's getVoices() is racy and the engine
      // accepts speak() with an empty voice list (uses the default voice).
      window.speechSynthesis.speak(utt);
      // Hard ceiling so we never block the turn loop forever.
      setTimeout(done, Math.max(4_000, text.length * 90));
    });

  // ─── STT via Web Speech API ───────────────────────────────────────────────
  const startListening = useCallback(() => {
    if (isEndedRef.current) return;
    setTurnState("listening");
    setLastUserResponse("");
    interimTranscriptRef.current = "";

    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      toast.error("Speech recognition is not supported in this browser. Use Chrome.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    recognitionRef.current = recognition;

    recognition.onresult = (event: any) => {
      let interim = "";
      let final = "";
      for (const result of event.results) {
        if (result.isFinal) final += result[0].transcript;
        else interim += result[0].transcript;
      }
      const current = (final || interim).trim();
      setLastUserResponse(current);
      interimTranscriptRef.current = current;
    };

    recognition.onend = () => {
      const transcript = interimTranscriptRef.current.trim();
      if (transcript && !isEndedRef.current) {
        processUserInput(transcript);
      } else if (!isEndedRef.current) {
        // no input detected — restart listening
        setTimeout(startListening, 300);
      }
    };

    recognition.onerror = (event: any) => {
      if (event.error === "no-speech" && !isEndedRef.current) {
        setTimeout(startListening, 300);
      } else if (event.error !== "aborted") {
        console.error("[STT] error:", event.error);
      }
    };

    try {
      recognition.start();
    } catch {
      // recognition already started
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── LLM via Ollama ───────────────────────────────────────────────────────
  const processUserInput = useCallback(
    async (userText: string) => {
      if (isEndedRef.current) return;
      setTurnState("processing");
      conversationHistoryRef.current.push({ role: "user", content: userText });

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: conversationHistoryRef.current.map((m) => ({
              role: m.role === "agent" ? "assistant" : "user",
              content: m.content,
            })),
            systemPrompt: buildSystemPrompt(),
          }),
        });

        if (!res.ok || !res.body) throw new Error("Chat API failed");

        // Stream the response
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let full = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          full += decoder.decode(value, { stream: true });
        }

        full = full.trim();
        if (!full) {
          if (!isEndedRef.current) startListening();
          return;
        }

        conversationHistoryRef.current.push({ role: "agent", content: full });
        await speakTextRef.current(full);
      } catch (err) {
        console.error("[LLM] error:", err);
        toast.error("Failed to get response. Retrying...");
        if (!isEndedRef.current) setTimeout(startListening, 1000);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ─── Start / End ──────────────────────────────────────────────────────────
  const handleCallEnd = async () => {
    if (isEndedRef.current) return;
    recognitionRef.current?.abort();
    audioRef.current?.pause();
    await finishCall();
  };

  const onEndCallClick = async () => {
    if (isStarted) {
      setLoading(true);
      await handleCallEnd();
      setLoading(false);
    } else {
      isEndedRef.current = true;
      setIsEnded(true);
    }
  };

  const startConversation = async () => {
    // Prime the browser speech engine while the user gesture is still fresh.
    // Chrome silently drops the first speak() call if it happens after several
    // awaits (mic permission, network), so we kick a near-silent utterance
    // synchronously here to unlock the engine for later real calls.
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
        const primer = new SpeechSynthesisUtterance(" ");
        primer.volume = 0;
        window.speechSynthesis.speak(primer);
      } catch {
        // ignore — non-fatal
      }
    }

    setLoading(true);

    const oldUserEmails: string[] = (
      await ResponseService.getAllEmails(interview.id)
    ).map((item) => item.email);

    const OldUser =
      oldUserEmails.includes(email) ||
      (interview?.respondents && !interview?.respondents.includes(email));

    if (OldUser) {
      setIsOldUser(true);
      setLoading(false);
      return;
    }

    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });

      const id = crypto.randomUUID();
      callIdRef.current = id;
      callStartTimeRef.current = Date.now();
      setCallId(id);
      setIsCalling(true);
      setIsStarted(true);
      setLoading(false);

      await createResponse({
        interview_id: interview.id,
        call_id: id,
        email: emailRef.current,
        name: nameRef.current,
      });

      // Kick off with the AI's opening message
      const greeting = `Hello${nameRef.current ? ` ${nameRef.current}` : ""}! I'm your interviewer today. Let's begin.`;
      conversationHistoryRef.current.push({ role: "agent", content: greeting });
      await speakText(greeting);
    } catch (error: any) {
      console.error("Failed to start call:", error);
      toast.error(error?.message || "Failed to start the interview. Please try again.");
      setLoading(false);
    }
  };

  const handleFeedbackSubmit = async (
    formData: Omit<FeedbackData, "interview_id">,
  ) => {
    try {
      const result = await FeedbackService.submitFeedback({
        ...formData,
        interview_id: interview.id,
      });
      if (result) {
        toast.success("Thank you for your feedback!");
        setIsFeedbackSubmitted(true);
        setIsDialogOpen(false);
      } else {
        toast.error("Failed to submit feedback. Please try again.");
      }
    } catch {
      toast.error("An error occurred. Please try again later.");
    }
  };

  const activeTurn =
    turnState === "speaking"
      ? "agent"
      : turnState === "listening"
      ? "user"
      : "";

  const isListening = turnState === "listening";

  return (
    <div className="flex justify-center items-center min-h-screen bg-gray-100">
      {isStarted && <TabSwitchWarning />}
      <div className="bg-white rounded-md md:w-[80%] w-[90%]">
        <Card className="h-[88vh] rounded-lg border-2 border-b-4 border-r-4 border-black text-xl font-bold transition-all md:block dark:border-white">
          <div>
            <div className="m-4 h-[15px] rounded-lg border-[1px] border-black">
              <div
                className="bg-indigo-600 h-[15px] rounded-lg"
                style={{
                  width: isEnded
                    ? "100%"
                    : `${
                        (Number(currentTimeDuration) /
                          (Number(interviewTimeDuration) * 60)) *
                        100
                      }%`,
                }}
              />
            </div>
            <CardHeader className="items-center p-1">
              {!isEnded && (
                <CardTitle className="flex flex-row items-center text-lg md:text-xl font-bold mb-2">
                  {interview?.name}
                </CardTitle>
              )}
              {!isEnded && (
                <div className="flex mt-2 flex-row">
                  <AlarmClockIcon
                    className="text-indigo-600 h-[1rem] w-[1rem] rotate-0 scale-100 dark:-rotate-90 dark:scale-0 mr-2 font-bold"
                    style={{ color: interview.theme_color }}
                  />
                  <div className="text-sm font-normal">
                    Expected duration:{" "}
                    <span className="font-bold" style={{ color: interview.theme_color }}>
                      {interviewTimeDuration} mins{" "}
                    </span>
                    or less
                  </div>
                </div>
              )}
            </CardHeader>

            {/* Pre-interview form */}
            {!isStarted && !isEnded && !isOldUser && (
              <div className="w-fit min-w-[400px] max-w-[400px] mx-auto mt-2 border border-indigo-200 rounded-md p-2 m-2 bg-slate-50">
                <div>
                  {interview?.logo_url && (
                    <div className="p-1 flex justify-center">
                      <Image
                        src={interview?.logo_url}
                        alt="Logo"
                        className="h-10 w-auto"
                        width={100}
                        height={100}
                      />
                    </div>
                  )}
                  <div className="p-2 font-normal text-sm mb-4 whitespace-pre-line">
                    {interview?.description}
                    <p className="font-bold text-sm">
                      {"\n"}Ensure your volume is up and grant microphone access
                      when prompted.
                      {"\n\n"}Note: Tab switching will be recorded.
                    </p>
                  </div>
                  {!interview?.is_anonymous && (
                    <div className="flex flex-col gap-2 justify-center">
                      <div className="flex justify-center">
                        <input
                          value={email}
                          className="h-fit mx-auto py-2 border-2 rounded-md w-[75%] self-center px-2 border-gray-400 text-sm font-normal"
                          placeholder="Enter your email address"
                          onChange={(e) => setEmail(e.target.value)}
                        />
                      </div>
                      <div className="flex justify-center">
                        <input
                          value={name}
                          className="h-fit mb-4 mx-auto py-2 border-2 rounded-md w-[75%] self-center px-2 border-gray-400 text-sm font-normal"
                          placeholder="Enter your first name"
                          onChange={(e) => setName(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
                <div className="w-[80%] flex flex-row mx-auto justify-center items-center align-middle">
                  <Button
                    className="min-w-20 h-10 rounded-lg flex flex-row justify-center mb-8"
                    style={{
                      backgroundColor: interview.theme_color ?? "#4F46E5",
                      color: isLightColor(interview.theme_color ?? "#4F46E5")
                        ? "black"
                        : "white",
                    }}
                    disabled={
                      Loading ||
                      (!interview?.is_anonymous && (!isValidEmail || !name))
                    }
                    onClick={startConversation}
                  >
                    {!Loading ? "Start Interview" : <MiniLoader />}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        className="bg-white border ml-2 text-black min-w-15 h-10 rounded-lg flex flex-row justify-center mb-8"
                        style={{ borderColor: interview.theme_color }}
                        disabled={Loading}
                      >
                        Exit
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-indigo-600 hover:bg-indigo-800"
                          onClick={async () => await onEndCallClick()}
                        >
                          Continue
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            )}

            {/* Active interview */}
            {isStarted && !isEnded && !isOldUser && (
              <div className="flex flex-row p-2 grow">
                {/* Agent panel */}
                <div className="border-x-2 border-grey w-[50%] my-auto min-h-[70%]">
                  <div className="flex flex-col justify-evenly">
                    <div className="text-[22px] w-[80%] md:text-[26px] mt-4 min-h-[250px] mx-auto px-6">
                      {turnState === "processing" ? (
                        <span className="text-gray-400 text-base flex items-center gap-2">
                          <Loader2Icon className="h-4 w-4 animate-spin" /> Thinking...
                        </span>
                      ) : (
                        lastInterviewerResponse
                      )}
                    </div>
                    <div className="flex flex-col mx-auto justify-center items-center align-middle">
                      {interviewerImg && (
                        <Image
                          src={interviewerImg}
                          alt="Image of the interviewer"
                          width={120}
                          height={120}
                          className={`object-cover object-center mx-auto my-auto ${
                            activeTurn === "agent"
                              ? "border-4 border-indigo-500 rounded-full"
                              : ""
                          }`}
                        />
                      )}
                      <div className="font-semibold">Interviewer</div>
                    </div>
                  </div>
                </div>

                {/* User panel */}
                <div className="flex flex-col justify-evenly w-[50%]">
                  <div
                    ref={lastUserResponseRef}
                    className="text-[22px] w-[80%] md:text-[26px] mt-4 mx-auto h-[250px] px-6 overflow-y-auto"
                  >
                    {lastUserResponse}
                  </div>
                  <div className="flex flex-col mx-auto justify-center items-center align-middle">
                    <Image
                      src="/user-icon.png"
                      alt="Picture of the user"
                      width={120}
                      height={120}
                      className={`object-cover object-center mx-auto my-auto ${
                        activeTurn === "user"
                          ? "border-4 border-indigo-500 rounded-full"
                          : ""
                      }`}
                    />
                    <div className="font-semibold flex items-center gap-2">
                      You
                      {isListening && (
                        <MicIcon className="h-4 w-4 text-indigo-500 animate-pulse" />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {isStarted && !isEnded && !isOldUser && (
              <div className="items-center p-2">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      className="w-full bg-white text-black border border-indigo-600 h-10 mx-auto flex flex-row justify-center mb-8"
                      disabled={Loading}
                    >
                      End Interview{" "}
                      <XCircleIcon className="h-[1.5rem] ml-2 w-[1.5rem]" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This action cannot be undone. This action will end the call.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-indigo-600 hover:bg-indigo-800"
                        onClick={async () => await onEndCallClick()}
                      >
                        Continue
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}

            {isEnded && !isOldUser && (
              <div className="w-fit min-w-[400px] max-w-[400px] mx-auto mt-2 border border-indigo-200 rounded-md p-2 m-2 bg-slate-50 absolute -translate-x-1/2 -translate-y-1/2 top-1/2 left-1/2">
                <div>
                  <div className="p-2 font-normal text-base mb-4 whitespace-pre-line">
                    <CheckCircleIcon className="h-[2rem] w-[2rem] mx-auto my-4 text-indigo-500" />
                    <p className="text-lg font-semibold text-center">
                      {isStarted
                        ? "Thank you for taking the time to participate in this interview"
                        : "Thank you very much for considering."}
                    </p>
                    <p className="text-center">{"\n"}You can close this tab now.</p>
                  </div>
                  {!isFeedbackSubmitted && (
                    <AlertDialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                      <AlertDialogTrigger asChild>
                        <Button
                          className="w-full bg-indigo-600 text-white h-10 mt-4 mb-4"
                          onClick={() => setIsDialogOpen(true)}
                        >
                          Provide Feedback
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <FeedbackForm email={email} onSubmit={handleFeedbackSubmit} />
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              </div>
            )}

            {isOldUser && (
              <div className="w-fit min-w-[400px] max-w-[400px] mx-auto mt-2 border border-indigo-200 rounded-md p-2 m-2 bg-slate-50 absolute -translate-x-1/2 -translate-y-1/2 top-1/2 left-1/2">
                <div className="p-2 font-normal text-base mb-4 whitespace-pre-line">
                  <CheckCircleIcon className="h-[2rem] w-[2rem] mx-auto my-4 text-indigo-500" />
                  <p className="text-lg font-semibold text-center">
                    You have already responded in this interview or you are not eligible to respond. Thank you!
                  </p>
                  <p className="text-center">{"\n"}You can close this tab now.</p>
                </div>
              </div>
            )}
          </div>
        </Card>
        <a
          className="flex flex-row justify-center align-middle mt-3"
          href="https://hireoquick.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          <div className="text-center text-md font-semibold mr-2">
            Powered by <span className="font-bold">Hireoquick</span>
          </div>
          <ArrowUpRightSquareIcon className="h-[1.5rem] w-[1.5rem] text-indigo-500" />
        </a>
      </div>
    </div>
  );
}
