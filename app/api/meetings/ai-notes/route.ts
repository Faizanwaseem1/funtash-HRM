import { FEATURES, featureOff } from '@/app/lib/features';
import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';

/* Retry Gemini up to 3 times on transient errors (503 / 429 / 500) */
async function fetchGeminiWithRetry(url: string, body: any): Promise<Response> {
  let lastRes: Response | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timeout);
      if (err?.name === 'AbortError') {
        console.warn(`[ai-notes] Gemini timeout on attempt ${attempt}/3 (25s)`);
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 800 * attempt));
          continue;
        }
        // Return a synthetic 503 so callers handle it uniformly (no throw)
        return new Response(
          JSON.stringify({ error: { code: 503, message: 'Timed out after 3 attempts' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
    if (res.status !== 503 && res.status !== 429 && res.status !== 500) {
      return res;
    }
    console.warn(`[ai-notes] Gemini ${res.status} on attempt ${attempt}/3, retrying...`);
    lastRes = res;
    await new Promise((r) => setTimeout(r, 800 * attempt));
  }
  return lastRes!;
}

const runtime = env as unknown as {
  DB?: D1Database;
};

async function ensureTable(db: D1Database) {
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS meeting_notes (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        meeting_title TEXT NOT NULL,
        organizer TEXT NOT NULL DEFAULT 'Host',
        participants TEXT NOT NULL DEFAULT '[]',
        language TEXT NOT NULL DEFAULT 'English',
        summary TEXT,
        discussion_topics TEXT,
        decisions TEXT,
        action_items TEXT,
        next_steps TEXT,
        raw_transcript TEXT,
        formatted_mom TEXT NOT NULL,
        duration TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `).run();

    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_meeting_notes_room ON meeting_notes(room_code)`
    ).run();

    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_meeting_notes_created ON meeting_notes(created_at)`
    ).run();
  } catch (err) {
    console.warn('Error ensuring meeting_notes table in D1:', err);
  }
}

interface StructuredItem {
  text: string;
  owner?: string | null;
  deadline?: string | null;
  priority?: string | null;
}

interface StructuredExtraction {
  summary: string;
  discussionTopics: string[];
  decisions: StructuredItem[];
  actionItems: StructuredItem[];
  nextSteps: StructuredItem[];
}

function cleanItemText(raw: any): string {
  if (!raw) return '';
  if (typeof raw === 'string') {
    return raw.replace(/^[-*•]\s*(?:\[[ x]\]\s*)?/, '').trim();
  }
  if (typeof raw === 'object' && raw.text) {
    return String(raw.text).replace(/^[-*•]\s*(?:\[[ x]\]\s*)?/, '').trim();
  }
  return String(raw).trim();
}

function isInvalidDecisionPlaceholder(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower === 'none' ||
    lower === 'none recorded' ||
    lower === 'no formal decisions recorded' ||
    lower === 'no formal decision recorded' ||
    lower === 'none recorded.' ||
    lower === 'no decisions recorded.' ||
    lower === 'کوئی فیصلہ ریکارڈ نہیں ہوا' ||
    lower === 'دوران اجلاس کوئی حتمی فیصلہ ریکارڈ نہیں ہوا' ||
    lower.startsWith('no formal decision')
  );
}

function isInvalidActionPlaceholder(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower === 'none' ||
    lower === 'none assigned' ||
    lower === 'none assigned.' ||
    lower === 'no specific action items assigned.' ||
    lower === 'no action items assigned' ||
    lower === 'کوئی نیا کام تفویض نہیں کیا گیا' ||
    lower.startsWith('no specific action')
  );
}

function parseGeneratedMomSemantics(
  momContent: string,
  rawLines: string[],
  meetingTitle: string,
  participants: string[],
  language: string
): StructuredExtraction {
  const isUrdu = language === 'Urdu';
  const sections = momContent.split(/^##\s+/m);

  let summary = '';
  const discussionTopics: string[] = [];
  const decisions: StructuredItem[] = [];

  const decisionRegex = /(?:decid(?:ed|e|ing)|faisla\s+(?:hua|kiya|kia|ye\s+hua|hai|kar\s+liya|bhi\s+hua)|agreed|muttafiq|ittefaq|approv(?:ed|e|al)|approve\s+(?:ho\s+gaya|kar\s+diya|kar\s+di)|final(?:ized|ize|)\s+(?:ho\s+gaya|kar\s+diya|hai)?|final\s+hai|resolved|settled|concluded|hamara\s+faisla|mera\s+decision|decision\s+(?:is|was|ye\s+hai)|kal\s+se\s+(?:office|timing|hum|sab)|ab\s+se\s+(?:sab|office|hum)|aaj\s+se\s+(?:sab|office|hum)|timing\s+(?:hogi|change|set)|lights?\s+(?:off|on)|policy\s+hai|rule\s+(?:hai|hoga|hogi)|we\s+will\s+(?:use|stick\s+to|go\s+with|implement)|hum\s+(?:use\s+karenge|select\s+kar\s+rahe|chalaenge)|selected|chose|chosen|pass\s+ho\s+gaya|theek\s+hai\s+done|done\s+(?:samjhein|hai|ho\s+gaya)|pakka\s+hai|lock\s+(?:kar\s+diya|karo|ho\s+gaya)|locked|confirm\s+(?:ho\s+gaya|hai)|confirmed|sign(?:ed)?\s*off|faisla|فیصلہ|طے\s+(?:پایا|ہوا)|منظور|منظوری|اتفاق|متفق|لازمی|حتمی)/i;

  if (sections.length > 1) {
    sections.forEach((sec) => {
      const lines = sec.trim().split('\n');
      const header = (lines[0] || '').toLowerCase();
      const bodyLines = lines
        .slice(1)
        .map(l => cleanItemText(l))
        .filter(
          l =>
            l.length > 2 &&
            !l.toLowerCase().startsWith('active verbal discussion recorded') &&
            !l.toLowerCase().includes('active verbal discussion') &&
            !l.toLowerCase().startsWith('meeting session started at')
        );

      if (header.includes('summary') || header.includes('خلاصہ')) {
        summary = bodyLines.join(' ');
      } else if (header.includes('discussion') || header.includes('مباحث')) {
        bodyLines.forEach(line => {
          if (!isInvalidDecisionPlaceholder(line)) {
            discussionTopics.push(line);
          }
        });
      } else if (header.includes('decision') || header.includes('فیصلے')) {
        bodyLines.forEach(line => {
          if (!isInvalidDecisionPlaceholder(line)) {
            decisions.push({ text: line, owner: null, deadline: null });
          }
        });
      }
    });
  }

  if (decisions.length === 0) {
    const allMomSentences = momContent
      .split(/\r?\n|[.!?\u06D4]+(?:\s+|$)/)
      .map(s => cleanItemText(s))
      .filter(
        s =>
          s.length > 3 &&
          !s.startsWith('##') &&
          !s.toLowerCase().startsWith('active verbal discussion recorded') &&
          !s.toLowerCase().includes('active verbal discussion')
      );

    allMomSentences.forEach((sentence) => {
      if (decisionRegex.test(sentence) && !isInvalidDecisionPlaceholder(sentence)) {
        decisions.push({ text: sentence, owner: null, deadline: null });
      } else if (sentence.length > 5) {
        discussionTopics.push(sentence);
      }
    });
  }

  if (!summary) {
    summary = isUrdu
      ? `اجلاس "${meetingTitle}" کے اہم فیصلے اور مباحثے ریکارڈ کر لیے گئے۔`
      : `Meeting "${meetingTitle}" was conducted with active team participation (${participants.join(', ') || 'Team Members'}). Key operational updates and decisive resolutions were formally documented.`;
  }

  return {
    summary,
    discussionTopics: Array.from(new Set(discussionTopics)),
    decisions,
    actionItems: [],
    nextSteps: [],
  };
}

export async function POST(request: Request) {
  if (!FEATURES.videoMeetings) return featureOff();
  try {
    const body = (await request.json().catch(() => ({}))) as {
      meetingTitle?: string;
      meetingCode?: string;
      language?: string;
      transcript?: string;
      participants?: string[];
      audioBase64?: string;
      audioMimeType?: string;
      geminiApiKey?: string;
      groqApiKey?: string;
      openaiApiKey?: string;
      duration?: string;
      noteId?: string;
    };

    console.log('[ai-notes] HIT', {
      transcriptLen: body.transcript?.length ?? 0,
      hasAudio: !!body.audioBase64,
      audioLen: body.audioBase64?.length ?? 0,
      meetingCode: body.meetingCode,
      geminiKey: !!process.env.GEMINI_API_KEY,
      groqKey: !!process.env.GROQ_API_KEY,
    });

    const {
      meetingTitle = 'Team Meeting',
      meetingCode = `room-${Date.now()}`,
      language = 'English',
      transcript = '',
      participants = ['Host'],
      audioBase64 = '',
      audioMimeType = 'audio/webm',
      geminiApiKey = '',
      groqApiKey = '',
      openaiApiKey = '',
      duration = '00:00',
    } = body;

    let rawTranscript = (transcript || '').trim();
    const apiKey = geminiApiKey || process.env.GEMINI_API_KEY || '';
    const groqKey = groqApiKey || process.env.GROQ_API_KEY || '';
    const openaiKey = openaiApiKey || process.env.OPENAI_API_KEY || '';

    // =========================================================================
    // STAGE 0: WHISPER SPEECH-TO-TEXT AUDIO TRANSCRIPTION
    // =========================================================================
    let whisperTranscript = '';
    let whisperSource = 'none';

    if (audioBase64 && audioBase64.length > 500) {
      try {
        const binaryStr = atob(audioBase64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        console.log('[ai-notes] stage0: audio bytes decoded', { bytes: bytes.length });

        // 1. Try Groq Whisper Large v3 first
        if (groqKey && !whisperTranscript) {
          try {
            const formData = new FormData();
            const audioBlob = new Blob([bytes], { type: audioMimeType });
            formData.append('file', audioBlob, 'meeting-audio.webm');
            formData.append('model', 'whisper-large-v3');
            formData.append('temperature', '0.0');
            formData.append(
              'prompt',
              'Pakistani corporate meeting dialogue. Bilingual English, Urdu, and Roman Urdu code-switching.'
            );
            if (language === 'Urdu' || language === 'ur') {
              formData.append('language', 'ur');
            }

            const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
              method: 'POST',
              headers: { Authorization: `Bearer ${groqKey}` },
              body: formData,
            });

            console.log('[ai-notes] stage0 Groq Whisper status:', groqRes.status);

            if (groqRes.ok) {
              const gData = (await groqRes.json()) as any;
              if (gData?.text && gData.text.trim()) {
                whisperTranscript = gData.text.trim();
                whisperSource = 'groq-whisper';
              }
            } else {
              const errText = await groqRes.text();
              console.warn('[ai-notes] Groq Whisper non-OK body:', errText.slice(0, 300));
            }
          } catch (gErr) {
            console.warn('Groq Whisper in AI notes warning:', gErr);
          }
        }

        // 2. Try OpenAI Whisper API
        if (openaiKey && !whisperTranscript) {
          try {
            const formData = new FormData();
            const audioBlob = new Blob([bytes], { type: audioMimeType });
            formData.append('file', audioBlob, 'meeting-audio.webm');
            formData.append('model', 'whisper-1');
            formData.append('temperature', '0.0');

            const oaiRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
              method: 'POST',
              headers: { Authorization: `Bearer ${openaiKey}` },
              body: formData,
            });

            console.log('[ai-notes] stage0 OpenAI Whisper status:', oaiRes.status);

            if (oaiRes.ok) {
              const oData = (await oaiRes.json()) as any;
              if (oData?.text && oData.text.trim()) {
                whisperTranscript = oData.text.trim();
                whisperSource = 'openai-whisper';
              }
            }
          } catch (oErr) {
            console.warn('OpenAI Whisper in AI notes warning:', oErr);
          }
        }
      } catch (audioPrepErr) {
        console.warn('Audio decoding warning:', audioPrepErr);
      }
    }

    console.log('[ai-notes] stage0 result', {
      whisperSource,
      whisperLen: whisperTranscript.length,
      whisperPreview: whisperTranscript.slice(0, 120),
    });

    if (whisperTranscript) {
      if (rawTranscript) {
        rawTranscript = `${whisperTranscript}\n${rawTranscript}`;
      } else {
        rawTranscript = whisperTranscript;
      }
    }

    const rawSentences = rawTranscript
      .split(/\r?\n|[.!?\u06D4]+(?:\s+|$)/)
      .map((s: string) => s.trim())
      .filter((s: string) => {
        if (!s) return false;
        const lower = s.toLowerCase();
        if (lower.startsWith('meeting session started at')) return false;
        if (lower.startsWith('active verbal discussion recorded') || lower.includes('active verbal discussion')) return false;
        return s.length >= 2;
      });

    const realLines: string[] = [];
    for (const line of rawSentences) {
      if (realLines.length === 0 || realLines[realLines.length - 1].toLowerCase() !== line.toLowerCase()) {
        realLines.push(line);
      }
    }

    const hasRealTranscript = realLines.length > 0;
    const hasAudio = Boolean(audioBase64 && audioBase64.length > 500);
    const isUrdu = language === 'Urdu';

    console.log('[ai-notes] pipeline state', {
      hasRealTranscript,
      realLines: realLines.length,
      hasAudio,
      groqKeyPresent: !!groqKey,
      geminiKeyPresent: !!apiKey,
    });

    // =========================================================================
    // STAGE 1: GENERATE COMPLETE FINAL MOM NOTES (LLAMA 3.3 70B / GEMINI)
    // =========================================================================
    let finalGeneratedMoM = '';
    let stage1Success = false;
    let stage1Source = 'none';

    const stage1SystemPrompt = `You are Funtash AI Executive Meeting Secretary, chief AI intelligence agent for Funtash Technologies and Grape Technologies.
You specialize in deep analytical extraction from corporate meetings conducted in English, Urdu (اردو), Roman Urdu (Urdu written in English script), and bilingual code-switching (Urdish).

YOUR MISSION & DEEP DECISION REASONING:
1. BEFORE WRITING, DEEPLY ANALYZE the full conversation flow and categorize statements:
   - DECISIONS MADE (CRITICAL HIGH PRIORITY):
     Capture ANY and ALL definitive agreements, finalized policies, approved timings, architectural selections, management resolutions, and consensus.
     * Explicit decision indicators: "faisla ye hua hai", "faisla kar liya", "decided", "finalized", "approve ho gaya", "agreed", "done samjhein", "pakka hai", "lock kar diya", "confirm ho gaya".
     * Implicit policy, schedule & timing directives: "kal se office 9 baje start hoga", "Friday ko WFH / remote work allowed hoga", "ab se communication Slack par hogi", "daily standup 10:30 AM par hogi", "lights / AC band karne ka rule".
     * Technology & architecture choices: "hum Next.js and PostgreSQL use karenge", "auth ke liye Firebase select kiya hai", "feature X phase 2 mein shift karenge", "Figma design approve ho gaya".
     * Formal approvals & administrative sign-offs: "budget approve ho gaya", "leave approve kar di gayi", "vendor shortlist ho gaya".
     * Consensus & agreements: "theek hai ye done samjhein", "sab is par agree karte hain", "all agreed", "let's lock this".
     * CRITICAL: EVERY SINGLE DECISION, rule, consensus, or selection MUST be clearly and formally documented under "## Decisions Made". DO NOT leave it in discussion topics.
   - DISCUSSION TOPICS: General context, status updates, debates, or questions that did not conclude in a finalized decision.

2. Accurately interpret colloquial Pakistani corporate phrasing (e.g., "bhai", "yaar", "masla resolve ho gaya", "kal tak deploy karna hai", "lights off hongi", "kal se office 9 baje start hoga", "faisla ye hua hai", "theek hai done samjhein", "hum Next.js use karenge").
3. Translate and synthesize Urdu/Roman Urdu discussion points into crisp, executive-grade corporate English (unless the meeting language is explicitly requested as Urdu).
4. Output a clean, high-clarity Minutes of Meeting (MoM) report strictly adhering to the standard template below containing ONLY these 3 sections.

STRICT FORMATTING TEMPLATE:
## Executive Summary
(2-3 high-level executive sentences summarizing the meeting purpose, key milestones achieved, and strategic outcomes)

## Discussion Topics
- (Clear, bulleted breakdown of general topics discussed without repeating decisions)

## Decisions Made
- (Definitive decisions reached, consensus agreed upon, policies/timings established, tech stack selected, or approvals granted. If genuinely no decision was made, write '- No formal decisions were finalized during this discussion.')

CRITICAL RULES:
- Output ONLY the 3 sections above: ## Executive Summary, ## Discussion Topics, and ## Decisions Made.
- Do NOT output 'Action Items', 'Next Steps', or 'Active Verbal Discussion Recorded' sections.
- Deeply analyze all statements for explicit AND implicit decisions. Never drop decisions into discussion topics.
- Never hallucinate topics that were not discussed.
- Do NOT include emojis in headings.
- Always output clean, polished Markdown.`;

    // 1. Try Meta Llama 3.3 70B (Groq) — only if we have a real transcript
    //    (Llama is a text model; it cannot process raw audio)
    if (groqKey && hasRealTranscript) {
      try {
        console.log('[ai-notes] calling Groq Llama stage1', {
          model: 'llama-3.3-70b-versatile',
          lines: realLines.length,
        });

        const groqMoMRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${groqKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'llama-3.3-70b-versatile',
            messages: [
              { role: 'system', content: stage1SystemPrompt },
              {
                role: 'user',
                content: `Meeting Title: ${meetingTitle}\nMeeting Code: ${meetingCode}\nParticipants: ${participants.join(', ') || 'Team'}\nLanguage Preference: ${language}\n\nSpoken Meeting Dialogue:\n"""\n${realLines.join('\n')}\n"""\n\nGenerate Complete Executive MoM:`,
              },
            ],
            temperature: 0.1,
            max_tokens: 2048,
          }),
        });

        console.log('[ai-notes] Groq Llama stage1 status:', groqMoMRes.status);

        if (groqMoMRes.ok) {
          const gMoMData = (await groqMoMRes.json()) as any;
          const text = gMoMData.choices?.[0]?.message?.content?.trim();
          if (text && text.includes('## ')) {
            finalGeneratedMoM = text;
            stage1Success = true;
            stage1Source = 'groq-llama';
          }
        }
      } catch (llamaErr) {
        console.error('[ai-notes] llama failed:', llamaErr);
      }
    }

    // 2. Try Gemini if Groq Llama did not complete (Gemini CAN process audio directly)
    if (!stage1Success && apiKey && (hasRealTranscript || hasAudio)) {
      try {
        console.log('[ai-notes] calling Gemini stage1', {
          model: 'gemini-flash-latest',
          apiKeyLen: apiKey?.length ?? 0,
          apiKeyPrefix: apiKey?.slice(0, 6),
          hasAudio: !!audioBase64,
          audioLen: audioBase64?.length ?? 0,
          transcriptLen: (transcript ?? '').length,
        });

        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;

        const contentsParts: any[] = [];
        if (hasAudio) {
          contentsParts.push({
            inlineData: {
              mimeType: audioMimeType || 'audio/webm',
              data: audioBase64,
            },
          });
        }
        contentsParts.push({
          text: `${stage1SystemPrompt}\n\nMeeting Title: ${meetingTitle}\nMeeting Code: ${meetingCode}\nParticipants: ${participants.join(', ') || 'Team'}\nLanguage Preference: ${language}\n\nRaw Spoken Discussion Transcript:\n"""\n${realLines.join('\n') || 'Audio dialogue provided.'}\n"""\n\nGenerate Complete Executive MoM:`,
        });

        const stage1Body = {
          contents: [{ role: 'user', parts: contentsParts }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 2048,
          },
        };
        const stage1Res = await fetchGeminiWithRetry(apiUrl, stage1Body);
        const stage1Raw = await stage1Res.clone().text();
        console.log('[ai-notes] Gemini stage1 raw status:', stage1Res.status);
        console.log('[ai-notes] Gemini stage1 raw body:', stage1Raw.slice(0, 500));

        if (stage1Res.ok) {
          const result = (await stage1Res.json()) as any;
          const generatedText = result.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (generatedText && generatedText.includes('## ')) {
            finalGeneratedMoM = generatedText;
            stage1Success = true;
            stage1Source = 'gemini';
          }
        }
      } catch (stage1Err) {
        console.error('[ai-notes] stage1 Gemini failed:', stage1Err);
      }
    }

    // Local Stage 1 Generator if cloud AI unavailable
    if (!stage1Success || !finalGeneratedMoM) {
      stage1Source = 'local-nlp';
      const parsedLocal = parseGeneratedMomSemantics(
        realLines.join('\n'),
        realLines,
        meetingTitle,
        participants,
        language
      );

      if (isUrdu) {
        finalGeneratedMoM = `## خلاصہ اجلاس (Executive Summary)
${parsedLocal.summary}

## اہم مباحث (Discussion Topics)
${parsedLocal.discussionTopics.length > 0 ? parsedLocal.discussionTopics.map(t => `- ${t}`).join('\n') : '- پیش کردہ امور پر تبادلہ خیال کیا گیا۔'}

## طے شدہ فیصلے (Decisions Made)
${parsedLocal.decisions.length > 0 ? parsedLocal.decisions.map(d => `- ${d.text}`).join('\n') : '- دوران اجلاس کوئی حتمی فیصلہ ریکارڈ نہیں ہوا۔'}`;
      } else {
        finalGeneratedMoM = `## Executive Summary
${parsedLocal.summary}

## Discussion Topics
${parsedLocal.discussionTopics.length > 0 ? parsedLocal.discussionTopics.map(t => `- ${t}`).join('\n') : (realLines.length > 0 ? realLines.map(l => `- ${l}`).join('\n') : '- Operational agenda items reviewed with participants.')}

## Decisions Made
${parsedLocal.decisions.length > 0 ? parsedLocal.decisions.map(d => `- ${d.text}`).join('\n') : '- No decisions recorded.'}`;
      }
    }

    // =========================================================================
    // STAGE 2: SECOND EXTRACTION PASS (SOURCE OF TRUTH = FINAL GENERATED MOM)
    // =========================================================================
    let structuredExtraction: StructuredExtraction = {
      summary: '',
      discussionTopics: [],
      decisions: [],
      actionItems: [],
      nextSteps: [],
    };
    let stage2Success = false;
    let stage2Source = 'none';

    const stage2SystemPrompt = `You are an expert meeting-minutes information extraction and decision intelligence system.
Analyze the complete generated MOM and meeting context below.
Extract ONLY information explicitly supported by the MOM.

Deeply Identify & Categorize:
1. Summary: 2-3 executive sentences summarizing the meeting purpose and strategic outcomes.
2. Discussion Topics: General background or context discussed that is not a decision.
3. Decisions Made (CRITICAL HIGH PRIORITY): ALL agreed-upon conclusions, finalized policies, timing changes, technical selections, approvals, rules, and consensus.

CRITICAL RULES:
- Do NOT require the exact English word "decision". Understand semantic intent across English and Roman Urdu.
- Do NOT return placeholders like "None recorded". If none exist, return an empty array [].
- Return ONLY valid, parseable JSON:
{
  "summary": "string",
  "discussionTopics": ["string"],
  "decisions": [{"text": "string", "owner": null, "deadline": null}],
  "actionItems": [],
  "nextSteps": []
}`;

    // 1. Try Llama 3.3 70B JSON Extraction first (fast, reliable)
    if (groqKey && finalGeneratedMoM) {
      try {
        console.log('[ai-notes] calling Groq Llama stage2');

        const groqJsonRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${groqKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'llama-3.3-70b-versatile',
            messages: [
              { role: 'system', content: stage2SystemPrompt },
              {
                role: 'user',
                content: `COMPLETE GENERATED MOM (SOURCE OF TRUTH):\n"""\n${finalGeneratedMoM}\n"""\n\nReturn strict JSON extraction:`,
              },
            ],
            response_format: { type: 'json_object' },
            temperature: 0.1,
          }),
        });

        console.log('[ai-notes] Groq Llama stage2 status:', groqJsonRes.status);

        if (groqJsonRes.ok) {
          const gJsonData = (await groqJsonRes.json()) as any;
          const jsonText = gJsonData.choices?.[0]?.message?.content?.trim();
          if (jsonText) {
            const parsedJson = JSON.parse(jsonText);

            const cleanDecisions: StructuredItem[] = (Array.isArray(parsedJson.decisions) ? parsedJson.decisions : [])
              .map((d: any) => ({
                text: cleanItemText(d),
                owner: d?.owner || null,
                deadline: d?.deadline || null,
              }))
              .filter((d: StructuredItem) => d.text && !isInvalidDecisionPlaceholder(d.text));

            const cleanActions: StructuredItem[] = (Array.isArray(parsedJson.actionItems) ? parsedJson.actionItems : [])
              .map((a: any) => ({
                text: cleanItemText(a),
                owner: a?.owner || null,
                deadline: a?.deadline || null,
                priority: a?.priority || null,
              }))
              .filter((a: StructuredItem) => a.text && !isInvalidActionPlaceholder(a.text));

            const cleanNext: StructuredItem[] = (Array.isArray(parsedJson.nextSteps) ? parsedJson.nextSteps : [])
              .map((n: any) => ({
                text: cleanItemText(n),
                owner: n?.owner || null,
                deadline: n?.deadline || null,
              }))
              .filter((n: StructuredItem) => n.text && !isInvalidActionPlaceholder(n.text));

            const cleanTopics: string[] = (Array.isArray(parsedJson.discussionTopics) ? parsedJson.discussionTopics : [])
              .map((t: any) => cleanItemText(t))
              .filter((t: string) => t && !isInvalidActionPlaceholder(t) && !isInvalidDecisionPlaceholder(t));

            structuredExtraction = {
              summary: parsedJson.summary || `Executive overview of ${meetingTitle}`,
              discussionTopics: cleanTopics,
              decisions: cleanDecisions,
              actionItems: cleanActions,
              nextSteps: cleanNext,
            };
            stage2Success = true;
            stage2Source = 'groq-llama';
          }
        }
      } catch (llamaJsonErr) {
        console.error('[ai-notes] llama json failed:', llamaJsonErr);
      }
    }

    // 2. Try Gemini JSON Extraction if Groq Llama did not complete
    if (!stage2Success && apiKey && finalGeneratedMoM) {
      try {
        console.log('[ai-notes] calling Gemini stage2');

        const stage2ApiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;

        const stage2Body = {
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `${stage2SystemPrompt}\n\nCOMPLETE GENERATED MOM (SOURCE OF TRUTH):\n"""\n${finalGeneratedMoM}\n"""\n\nReturn strict JSON extraction:`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
            maxOutputTokens: 2048,
          },
        };
        const stage2Res = await fetchGeminiWithRetry(stage2ApiUrl, stage2Body);

        console.log('[ai-notes] Gemini stage2 status:', stage2Res.status);

        if (stage2Res.ok) {
          const result = (await stage2Res.json()) as any;
          const jsonText = result.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (jsonText) {
            const parsedJson = JSON.parse(jsonText);

            const cleanDecisions: StructuredItem[] = (Array.isArray(parsedJson.decisions) ? parsedJson.decisions : [])
              .map((d: any) => ({
                text: cleanItemText(d),
                owner: d?.owner || null,
                deadline: d?.deadline || null,
              }))
              .filter((d: StructuredItem) => d.text && !isInvalidDecisionPlaceholder(d.text));

            const cleanActions: StructuredItem[] = (Array.isArray(parsedJson.actionItems) ? parsedJson.actionItems : [])
              .map((a: any) => ({
                text: cleanItemText(a),
                owner: a?.owner || null,
                deadline: a?.deadline || null,
                priority: a?.priority || null,
              }))
              .filter((a: StructuredItem) => a.text && !isInvalidActionPlaceholder(a.text));

            const cleanNext: StructuredItem[] = (Array.isArray(parsedJson.nextSteps) ? parsedJson.nextSteps : [])
              .map((n: any) => ({
                text: cleanItemText(n),
                owner: n?.owner || null,
                deadline: n?.deadline || null,
              }))
              .filter((n: StructuredItem) => n.text && !isInvalidActionPlaceholder(n.text));

            const cleanTopics: string[] = (Array.isArray(parsedJson.discussionTopics) ? parsedJson.discussionTopics : [])
              .map((t: any) => cleanItemText(t))
              .filter((t: string) => t && !isInvalidActionPlaceholder(t) && !isInvalidDecisionPlaceholder(t));

            structuredExtraction = {
              summary: parsedJson.summary || `Executive overview of ${meetingTitle}`,
              discussionTopics: cleanTopics,
              decisions: cleanDecisions,
              actionItems: cleanActions,
              nextSteps: cleanNext,
            };
            stage2Success = true;
            stage2Source = 'gemini';
          }
        }
      } catch (stage2Err) {
        console.error('[ai-notes] stage2 Gemini failed:', stage2Err);
      }
    }

    // Local Stage 2 Fallback Parser
    if (!stage2Success) {
      stage2Source = 'local-nlp';
      structuredExtraction = parseGeneratedMomSemantics(
        finalGeneratedMoM,
        realLines,
        meetingTitle,
        participants,
        language
      );
    }

    console.log('[ai-notes] pipeline complete', {
      stage1Source,
      stage2Source,
      finalMoMLen: finalGeneratedMoM.length,
      decisionsCount: structuredExtraction.decisions.length,
    });

    // =========================================================================
    // STAGE 3: SAVE STRUCTURED DATA & ORIGINAL MOM TO CLOUDFLARE D1 DATABASE
    // =========================================================================
    const noteId = body.noteId || `mom-${meetingCode}-${Date.now()}`;
    const nowMs = Date.now();
    let savedToDb = false;

    if (runtime.DB) {
      try {
        await ensureTable(runtime.DB);
        await runtime.DB.prepare(`
          INSERT INTO meeting_notes (
            id, room_code, meeting_title, organizer, participants, language,
            summary, discussion_topics, decisions, action_items, next_steps,
            raw_transcript, formatted_mom, duration, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            formatted_mom = excluded.formatted_mom,
            summary = excluded.summary,
            discussion_topics = excluded.discussion_topics,
            decisions = excluded.decisions,
            action_items = excluded.action_items,
            next_steps = excluded.next_steps,
            updated_at = excluded.updated_at
        `).bind(
          noteId,
          meetingCode,
          meetingTitle,
          participants[0] || 'Host',
          JSON.stringify(participants),
          language,
          structuredExtraction.summary,
          JSON.stringify(structuredExtraction.discussionTopics),
          JSON.stringify(structuredExtraction.decisions),
          JSON.stringify(structuredExtraction.actionItems),
          JSON.stringify(structuredExtraction.nextSteps),
          rawTranscript,
          finalGeneratedMoM,
          duration,
          nowMs,
          nowMs
        ).run();
        savedToDb = true;
      } catch (dbErr) {
        console.error('Failed to insert meeting notes into D1:', dbErr);
      }
    }

    const decisionTexts = structuredExtraction.decisions.map(d => d.text);
    const actionTexts = structuredExtraction.actionItems.map(a =>
      a.owner ? `[${a.owner}]: ${a.text}${a.deadline ? ` (${a.deadline})` : ''}` : a.text
    );
    const nextStepTexts = structuredExtraction.nextSteps.map(n => n.text);

    const noteRecord = {
      id: noteId,
      roomCode: meetingCode,
      meetingTitle,
      organizer: participants[0] || 'Host',
      participants,
      language,
      summary: structuredExtraction.summary,
      discussionTopics: structuredExtraction.discussionTopics,
      decisions: structuredExtraction.decisions,
      decisionTexts,
      actionItems: structuredExtraction.actionItems,
      actionTexts,
      nextSteps: structuredExtraction.nextSteps,
      nextStepTexts,
      notes: finalGeneratedMoM,
      duration,
      savedToDb,
      createdAt: new Date(nowMs).toISOString(),
      date: new Date(nowMs).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      time: new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    return NextResponse.json({
      success: true,
      savedToDb,
      source: `${stage1Source}+${stage2Source}`,
      notes: finalGeneratedMoM,
      structured: structuredExtraction,
      record: noteRecord,
      meetingTitle,
      timestamp: new Date(nowMs).toISOString(),
    });
  } catch (error: any) {
    console.error('AI Notes 2-stage processing error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to process AI notes.', success: false, savedToDb: false },
      { status: 500 }
    );
  }
}