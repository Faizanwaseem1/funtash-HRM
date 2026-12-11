import { FEATURES, featureOff } from '@/app/lib/features';
import { NextResponse } from 'next/server';

interface TranscribePayload {
  audioBase64?: string;
  audioMimeType?: string;
  language?: string;
  participants?: string[];
  deepgramApiKey?: string;
  groqApiKey?: string;
  openaiApiKey?: string;
  geminiApiKey?: string;
}

export async function POST(request: Request) {
  if (!FEATURES.videoMeetings) return featureOff();
  try {
    const body = (await request.json().catch(() => ({}))) as TranscribePayload;
    const {
      audioBase64,
      audioMimeType = 'audio/webm',
      language = 'en',
      participants = ['Host', 'Participant'],
      deepgramApiKey,
      groqApiKey,
      openaiApiKey,
      geminiApiKey,
    } = body;

    if (!audioBase64 || audioBase64.length < 100) {
      return NextResponse.json(
        { error: 'No audio data provided.', transcript: '' },
        { status: 400 }
      );
    }

    const deepgramKey = deepgramApiKey || process.env.DEEPGRAM_API_KEY || '';
    const groqKey = groqApiKey || process.env.GROQ_API_KEY || '';
    const openaiKey = openaiApiKey || process.env.OPENAI_API_KEY || '';
    const geminiKey = geminiApiKey || process.env.GEMINI_API_KEY || '';

    // Convert base64 to binary buffer
    const binaryStr = atob(audioBase64);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    // -----------------------------------------------------------------------
    // Method 1: Deepgram Nova-2 (Live Audio Diarization with Speaker Attribution)
    // -----------------------------------------------------------------------
    if (deepgramKey) {
      try {
        const queryParams = new URLSearchParams({
          model: 'nova-2',
          smart_format: 'true',
          punctuate: 'true',
          diarize: 'true',
          utterances: 'true',
        });

        const dgRes = await fetch(`https://api.deepgram.com/v1/listen?${queryParams.toString()}`, {
          method: 'POST',
          headers: {
            Authorization: `Token ${deepgramKey}`,
            'Content-Type': audioMimeType || 'audio/webm',
          },
          body: bytes,
        });

        if (dgRes.ok) {
          const dgData = (await dgRes.json()) as any;
          const utterances = dgData.results?.utterances;

          if (Array.isArray(utterances) && utterances.length > 0) {
            const lines: string[] = [];
            for (const u of utterances) {
              const speakerIdx = typeof u.speaker === 'number' ? u.speaker : 0;
              const speakerName = participants[speakerIdx] || `Speaker ${speakerIdx + 1}`;
              const text = (u.transcript || '').trim();
              if (text) {
                lines.push(`${speakerName}: ${text}`);
              }
            }
            if (lines.length > 0) {
              return NextResponse.json({
                success: true,
                engine: 'funtash-ai-voice-nova',
                transcript: lines.join('\n'),
              });
            }
          }

          // Fallback to standard transcript if utterances not available
          const plainText = dgData.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim();
          if (plainText) {
            return NextResponse.json({
              success: true,
              engine: 'funtash-ai-voice-nova',
              transcript: plainText,
            });
          }
        }
      } catch (dgErr) {
        console.warn('Deepgram Nova-2 execution warning:', dgErr);
      }
    }

    // -----------------------------------------------------------------------
    // Method 2: Groq Whisper Large v3 (Blazing fast, 99% accuracy)
    // -----------------------------------------------------------------------
    if (groqKey) {
      try {
        const formData = new FormData();
        const audioBlob = new Blob([bytes], { type: audioMimeType });
        formData.append('file', audioBlob, 'meeting-audio.webm');
        formData.append('model', 'whisper-large-v3');
        formData.append('temperature', '0.0');
        formData.append(
          'prompt',
          'Pakistani corporate meeting dialogue. Bilingual English, Urdu, and Roman Urdu code-switching. Key terms: faisla, action item, submit karna hai, deploy, meeting, notes.'
        );
        if (language === 'ur' || language === 'Urdu') {
          formData.append('language', 'ur');
        }

        const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${groqKey}`,
          },
          body: formData,
        });

        if (groqRes.ok) {
          const data = (await groqRes.json()) as any;
          if (data?.text && data.text.trim()) {
            return NextResponse.json({
              success: true,
              engine: 'funtash-ai-voice-core',
              transcript: data.text.trim(),
            });
          }
        }
      } catch (groqErr) {
        console.warn('Groq Whisper execution error:', groqErr);
      }
    }

    // -----------------------------------------------------------------------
    // Method 3: OpenAI Whisper API (whisper-1)
    // -----------------------------------------------------------------------
    if (openaiKey) {
      try {
        const formData = new FormData();
        const audioBlob = new Blob([bytes], { type: audioMimeType });
        formData.append('file', audioBlob, 'meeting-audio.webm');
        formData.append('model', 'whisper-1');
        formData.append('temperature', '0.0');
        formData.append(
          'prompt',
          'Pakistani corporate meeting dialogue. Bilingual English, Urdu, and Roman Urdu code-switching.'
        );

        const openaiRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${openaiKey}`,
          },
          body: formData,
        });

        if (openaiRes.ok) {
          const data = (await openaiRes.json()) as any;
          if (data?.text && data.text.trim()) {
            return NextResponse.json({
              success: true,
              engine: 'funtash-ai-voice-core',
              transcript: data.text.trim(),
            });
          }
        }
      } catch (openAiErr) {
        console.warn('OpenAI Whisper execution error:', openAiErr);
      }
    }

    // -----------------------------------------------------------------------
    // Method 4: Funtash AI Multimodal Audio Transcriber (Universal Fallback)
    // -----------------------------------------------------------------------
    if (geminiKey) {
      try {
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiKey}`;

        const prompt = `You are Funtash AI Speech Intelligence Engine.
Transcribe the exact spoken dialogue in the provided audio file word-for-word.
The speakers may speak in English, Urdu (اردو), Roman Urdu, or a mix of both.
Retain spoken sentences verbatim, preserve speaker intents, and do NOT summarize.
Return ONLY the raw spoken transcript without any preambles or headers.`;

        const geminiRes = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: audioMimeType || 'audio/webm',
                      data: audioBase64,
                    },
                  },
                  { text: prompt },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.0,
              maxOutputTokens: 4096,
            },
          }),
        });

        if (geminiRes.ok) {
          const data = (await geminiRes.json()) as any;
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (text) {
            return NextResponse.json({
              success: true,
              engine: 'funtash-ai-voice-core',
              transcript: text,
            });
          }
        }
      } catch (geminiAudioErr) {
        console.warn('Gemini Audio transcription error:', geminiAudioErr);
      }
    }

    return NextResponse.json({
      success: false,
      engine: 'none',
      transcript: '',
      message: 'No active Funtash AI voice transcription key configured.',
    });
  } catch (err: any) {
    console.error('Funtash AI transcribe route error:', err);
    return NextResponse.json(
      { error: err?.message || 'Transcription error occurred.', transcript: '' },
      { status: 500 }
    );
  }
}