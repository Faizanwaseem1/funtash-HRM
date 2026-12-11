import { FEATURES, featureOff } from '@/app/lib/features';
import { NextResponse } from 'next/server';
import { AccessToken } from 'livekit-server-sdk';

const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || 'devkey';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || 'secret';

export async function POST(request: Request) {
  if (!FEATURES.videoMeetings) return featureOff();
  try {
    const body = (await request.json().catch(() => ({}))) as {
      roomName?: string;
      participantIdentity?: string;
      participantName?: string;
    };

    const roomName = (body.roomName || '').trim();
    if (!roomName) {
      return NextResponse.json({ error: 'roomName required' }, { status: 400 });
    }

    const identity = (body.participantIdentity || `user-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`).trim();
    const displayName = (body.participantName || identity).trim();

    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,
      name: displayName,
      ttl: '4h',
    });

    at.addGrant({
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const token = await at.toJwt();

    return NextResponse.json({ token, roomName, identity, displayName });
  } catch (err: any) {
    console.error('[livekit/token]', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to create token' },
      { status: 500 }
    );
  }
}