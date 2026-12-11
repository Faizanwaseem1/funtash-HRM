import { FEATURES, featureOff } from '@/app/lib/features';
import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';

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
    console.warn('Error ensuring meeting_notes table:', err);
  }
}

export async function GET(request: Request) {
  if (!FEATURES.videoMeetings) return featureOff();
  try {
    const url = new URL(request.url);
    const roomCode = url.searchParams.get('roomCode');

    if (!runtime.DB) {
      return NextResponse.json({ notes: [], source: 'memory-fallback' });
    }

    await ensureTable(runtime.DB);

    let query = `SELECT * FROM meeting_notes ORDER BY created_at DESC LIMIT 100`;
    let stmt = runtime.DB.prepare(query);

    if (roomCode) {
      query = `SELECT * FROM meeting_notes WHERE room_code = ? ORDER BY created_at DESC LIMIT 50`;
      stmt = runtime.DB.prepare(query).bind(roomCode);
    }

    const { results } = await stmt.all<any>();

    const formatted = (results || []).map((row: any) => ({
      id: row.id,
      roomCode: row.room_code,
      meetingTitle: row.meeting_title,
      organizer: row.organizer || 'Host',
      participants: (() => {
        try {
          return JSON.parse(row.participants);
        } catch {
          return [row.organizer || 'Host'];
        }
      })(),
      language: row.language || 'English',
      summary: row.summary || '',
      discussionTopics: (() => {
        try {
          const parsed = JSON.parse(row.discussion_topics || '[]');
          return Array.isArray(parsed)
            ? parsed.filter((t: any) => {
                const str = typeof t === 'string' ? t : t?.text || '';
                const lower = str.toLowerCase().trim();
                return (
                  !lower.startsWith('active verbal discussion recorded') &&
                  !lower.includes('active verbal discussion') &&
                  !lower.startsWith('meeting session started at')
                );
              })
            : [];
        } catch {
          return [];
        }
      })(),
      decisions: (() => {
        try {
          return JSON.parse(row.decisions || '[]');
        } catch {
          return [];
        }
      })(),
      actionItems: [],
      nextSteps: [],
      rawTranscript: row.raw_transcript || '',
      notes: (() => {
        const raw = row.formatted_mom || '';
        const cleaned = raw
          .replace(/##\s+(?:Action Items|تفویض کردہ کام|Next Steps|Next Step|آئندہ لائحہ عمل)[\s\S]*?(?=(?:##|$))/gi, '')
          .split('\n')
          .filter((line: string) => {
            const lower = line.toLowerCase().trim();
            return (
              !lower.startsWith('active verbal discussion recorded') &&
              !lower.includes('active verbal discussion') &&
              !lower.startsWith('meeting session started at')
            );
          })
          .join('\n')
          .trim();
        return cleaned || raw;
      })(),
      duration: row.duration || '00:00',
      createdAt: new Date(Number(row.created_at)).toISOString(),
      updatedAt: new Date(Number(row.updated_at)).toISOString(),
      date: new Date(Number(row.created_at)).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      time: new Date(Number(row.created_at)).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    }));

    return NextResponse.json({
      success: true,
      notes: formatted,
    });
  } catch (error: any) {
    console.error('Failed to get meeting notes:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch meeting notes', notes: [] },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!FEATURES.videoMeetings) return featureOff();
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Note ID is required' }, { status: 400 });
    }

    if (runtime.DB) {
      await ensureTable(runtime.DB);
      await runtime.DB.prepare('DELETE FROM meeting_notes WHERE id = ?').bind(id).run();
    }

    return NextResponse.json({ success: true, deletedId: id });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to delete meeting note' },
      { status: 500 }
    );
  }
}