import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';

const runtime = getRuntimeEnv() as unknown as {
  DB?: DbClient;
  GROQ_API_KEY?: string;
  NOTES_HELPER_SECRET?: string;
};

async function ensureTable(db: DbClient) {
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS capture_sessions (
        id VARCHAR(191) PRIMARY KEY,
        meeting_name VARCHAR(255) NOT NULL,
        running_transcript LONGTEXT NOT NULL,
        started_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )
    `).run();
  } catch (err) {
    console.warn('Error ensuring capture_sessions table:', err);
  }
}

async function transcribeChunk(audioBlob: Blob, groqKey: string): Promise<string> {
  if (!groqKey) return '';
  try {
    const form = new FormData();
    form.append('file', audioBlob, 'chunk.webm');
    form.append('model', 'whisper-large-v3');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: form,
    });

    if (!res.ok) {
      console.warn('Groq transcription failed for chunk:', await res.text().catch(() => ''));
      return '';
    }
    const data = (await res.json()) as { text?: string };
    return (data.text || '').trim();
  } catch (err) {
    console.warn('Chunk transcription error:', err);
    return '';
  }
}

export async function POST(request: Request) {
  // Same bearer-token pattern already used for the biometric device connector.
  const secret = runtime.NOTES_HELPER_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'Notes helper is not configured on this server.' }, { status: 503 });
  }
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Invalid credentials.' }, { status: 401 });
  }

  if (!runtime.DB) {
    return NextResponse.json({ error: 'Database not configured.' }, { status: 503 });
  }
  await ensureTable(runtime.DB);

  try {
    const form = await request.formData();
    const sessionId = String(form.get('sessionId') || '').trim();
    const meetingName = String(form.get('meetingName') || 'Untitled meeting').trim();
    const isFinal = String(form.get('isFinal') || '0') === '1';
    const audioFile = form.get('audio');

    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId is required.' }, { status: 400 });
    }

    const now = Date.now();

    // Make sure a row exists for this session (first chunk creates it).
    const existing = await runtime.DB.prepare(
      'SELECT running_transcript FROM capture_sessions WHERE id = ?'
    ).bind(sessionId).first<{ running_transcript: string }>();

    if (!existing) {
      await runtime.DB.prepare(`
        INSERT INTO capture_sessions (id, meeting_name, running_transcript, started_at, updated_at)
        VALUES (?, ?, '', ?, ?)
      `).bind(sessionId, meetingName, now, now).run();
    }

    // Transcribe this chunk (if any audio came with this request) and
    // append it to the running transcript.
    if (audioFile && audioFile instanceof Blob && audioFile.size > 0) {
      const chunkText = await transcribeChunk(audioFile, runtime.GROQ_API_KEY || '');
      if (chunkText) {
        await runtime.DB.prepare(`
          UPDATE capture_sessions
          SET running_transcript = running_transcript || ' ' || ?, updated_at = ?
          WHERE id = ?
        `).bind(chunkText, now, sessionId).run();
      }
    }

    if (!isFinal) {
      return NextResponse.json({ success: true, status: 'chunk-received' });
    }

    // Final signal: pull the accumulated transcript and hand it to the
    // EXISTING, already-working AI notes pipeline — same logic your
    // in-app LiveKit meetings already use, reused here rather than
    // duplicated.
    const finalRow = await runtime.DB.prepare(
      'SELECT meeting_name, running_transcript, started_at FROM capture_sessions WHERE id = ?'
    ).bind(sessionId).first<{ meeting_name: string; running_transcript: string; started_at: number }>();

    if (!finalRow || !finalRow.running_transcript.trim()) {
      return NextResponse.json(
        { error: 'No audio was captured for this session — nothing to summarize.' },
        { status: 400 }
      );
    }

    const durationMs = now - finalRow.started_at;
    const durationMinutes = Math.floor(durationMs / 60000);
    const durationSeconds = Math.floor((durationMs % 60000) / 1000);
    const durationStr = `${String(durationMinutes).padStart(2, '0')}:${String(durationSeconds).padStart(2, '0')}`;

    const origin = new URL(request.url).origin;
    const notesRes = await fetch(`${origin}/api/meetings/ai-notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        meetingTitle: finalRow.meeting_name,
        meetingCode: sessionId,
        transcript: finalRow.running_transcript.trim(),
        participants: ['You'],
        language: 'English',
        duration: durationStr,
      }),
    });

    const notesData = await notesRes.json().catch(() => ({}));

    // Clean up — this session's data now lives in meeting_notes instead.
    await runtime.DB.prepare('DELETE FROM capture_sessions WHERE id = ?').bind(sessionId).run();

    if (!notesRes.ok) {
      return NextResponse.json(
        { error: (notesData as any)?.error || 'Failed to generate final notes.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, status: 'complete', notes: notesData });
  } catch (error: any) {
    console.error('[notes-helper] Failed:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to process audio chunk.' },
      { status: 500 }
    );
  }
}
