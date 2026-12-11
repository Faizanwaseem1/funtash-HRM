'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { MeetingRoom } from '@/app/types/hrm';
import { exportNotesToPdf } from '@/app/lib/meetingPdf';
import {
  Room,
  RoomEvent,
  Track,
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Participant,
  VideoPresets,
} from 'livekit-client';

interface SessionUser {
  role?: string;
  name?: string;
  email?: string;
  code?: string;
  designation?: string;
}

interface ChatMessage {
  id: string;
  sender: string;
  time: string;
  text: string;
  isSelf: boolean;
  fromPeerId?: string;
}

interface RemotePeer {
  peerId: string;
  name: string;
  stream: MediaStream | null;
  isSpeaking: boolean;
  hasHandRaised: boolean;
  isMicEnabled: boolean;
}

interface NativeWebRtcRoomProps {
  room: MeetingRoom;
  session?: SessionUser;
  onLeave: (durationSec: number, generatedMoM?: string) => void;
  flash: (msg: string) => void;
}

const LIVEKIT_URL = 'wss://hrm-tq5phf2h.livekit.cloud';

/* ============================================================
   ICONS
   ============================================================ */
const IconMic = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="22" />
  </svg>
);

const IconMicOff = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="2" y1="2" x2="22" y2="22" />
    <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
    <path d="M5 10v2a7 7 0 0 0 12 5" />
    <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
    <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
    <line x1="12" y1="19" x2="12" y2="22" />
  </svg>
);

const IconCamera = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m22 7-6 4v2l6 4V7Z" />
    <rect width="14" height="12" x="2" y="6" rx="2" />
  </svg>
);

const IconCameraOff = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="2" y1="2" x2="22" y2="22" />
    <path d="M7 7H4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 1.75-1.03" />
    <path d="M16 11.5 22 7v10l-2.5-1.67" />
    <path d="M10 6h6a2 2 0 0 1 2 2v4" />
  </svg>
);

const IconFlipCamera = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 16v-2a6 6 0 0 0-10.2-4.3L8 11" />
    <polyline points="8 7 8 11 12 11" />
    <path d="M4 8v2a6 6 0 0 0 10.2 4.3L16 13" />
    <polyline points="16 17 16 13 12 13" />
    <circle cx="12" cy="12" r="2" />
  </svg>
);

const IconScreen = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect width="20" height="14" x="2" y="3" rx="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </svg>
);

const IconSmile = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <path d="M8 14s1.5 2 4 2 4-2 4-2" />
    <line x1="9" y1="9" x2="9.01" y2="9" strokeWidth="3" />
    <line x1="15" y1="9" x2="15.01" y2="9" strokeWidth="3" />
  </svg>
);

const IconHand = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 11V6a2 2 0 0 0-4 0v5" />
    <path d="M14 10V4a2 2 0 0 0-4 0v7" />
    <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
  </svg>
);

const IconChat = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const IconSparkles = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m12 3 1.91 5.86a2 2 0 0 0 1.23 1.23L21 12l-5.86 1.91a2 2 0 0 0-1.23 1.23L12 21l-1.91-5.86a2 2 0 0 0-1.23-1.23L3 12l5.86-1.91a2 2 0 0 0 1.23-1.23L12 3z" />
  </svg>
);

const IconPhoneOff = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-6-6 19.8 19.8 0 0 1-3.12-8.69A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
    <line x1="2" y1="2" x2="22" y2="22" />
  </svg>
);

const IconUsers = ({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const IconLink = ({ size = 16, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);

const IconCheck = ({ size = 16, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const IconCopy = ({ size = 14, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect width="14" height="14" x="8" y="8" rx="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </svg>
);

const IconSend = ({ size = 16, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="22" y1="2" x2="11" y2="13" />
    <polygon points="22 2 15 22 11 13 2 9 22 2" />
  </svg>
);

const IconDownload = ({ size = 14, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

const IconVolume = ({ size = 16, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
);

export function NativeWebRtcRoom({ room, session, onLeave, flash }: NativeWebRtcRoomProps) {
  const myDisplayName = session?.name || 'Participant';
  const myInitials = (
    myDisplayName.trim()
      ? myDisplayName.trim().split(/\s+/).map(p => p[0] || '').join('')
      : 'ME'
  ).substring(0, 2).toUpperCase() || 'ME';

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const [remotePeers, setRemotePeers] = useState<RemotePeer[]>([]);
  const remotePeersRef = useRef<Map<string, RemotePeer>>(new Map());

  const [connectionStatus, setConnectionStatus] = useState<string>('Initializing...');
  const [audioAutoplayBlocked, setAudioAutoplayBlocked] = useState(false);

  const [micAudioLevel, setMicAudioLevel] = useState<number>(0);
  const [isLocalSpeaking, setIsLocalSpeaking] = useState<boolean>(false);
  const isLocalSpeakingRef = useRef<boolean>(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCamOff, setIsCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const [isFlippingCam, setIsFlippingCam] = useState(false);
  const [availableVideoDevices, setAvailableVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeCameraDeviceId, setActiveCameraDeviceId] = useState<string>('');
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const screenStreamRef = useRef<MediaStream | null>(null);

  // ---- Remote screen share ----
  const [screenShareStream, setScreenShareStream] = useState<MediaStream | null>(null);
  const [screenSharerName, setScreenSharerName] = useState<string>('');

  const [callDuration, setCallDuration] = useState(0);

  const [activeSidePanel, setActiveSidePanel] = useState<'none' | 'chat' | 'participants' | 'notes'>('none');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [reactions, setReactions] = useState<{ id: string; emoji: string; sender: string; left: number }[]>([]);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const [isTakingNotes, setIsTakingNotes] = useState(false);
  const isTakingNotesRef = useRef(false);
  const [notesLanguage, setNotesLanguage] = useState<'English' | 'Urdu'>('English');
  const [currentLiveSpeech, setCurrentLiveSpeech] = useState('');
  const [transcribedNotes, setTranscribedNotes] = useState<string[]>([]);
  const [manualNoteInput, setManualNoteInput] = useState('');
  const [speechApiStatus, setSpeechApiStatus] = useState<string>('');
  const [isGeneratingMoM, setIsGeneratingMoM] = useState(false);
  const [generatedMoM, setGeneratedMoM] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const currentInterimSpeechRef = useRef<string>('');
  const broadcastPayloadRef = useRef<((payload: any) => void) | null>(null);

  const lkRoomRef = useRef<Room | null>(null);
  const lkIdentityRef = useRef<string>('');

  const isRemoteConnected = remotePeers.length > 0;

  // ---------- Host is whoever created the room ----------
  const isActualHost = room._isCreator === true;

  const formatTimer = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const syncRemotePeers = useCallback(() => {
    setRemotePeers(Array.from(remotePeersRef.current.values()));
  }, []);

  useEffect(() => {
    const interval = setInterval(() => setCallDuration(prev => prev + 1), 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      const p = localVideoRef.current.play();
      if (p && typeof p.catch === 'function') {
        p.catch(err => console.warn('Local video autoplay prevented:', err));
      }
    }
  }, [localStream, isCamOff, isScreenSharing]);

  const safeCloseAudioContext = useCallback((ctx: AudioContext | null) => {
    if (!ctx) return;
    if (ctx.state === 'closed') return;
    ctx.close().catch(() => {});
  }, []);

  const setupAudioMeter = useCallback((stream: MediaStream) => {
    try {
      if (audioContextRef.current) safeCloseAudioContext(audioContextRef.current);
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const audioCtx = new AudioCtx();
      audioContextRef.current = audioCtx;
      if (!stream.getAudioTracks().length) return;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);
      analyserRef.current = analyser;
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const checkLevel = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
        const average = sum / dataArray.length;
        const normalized = Math.min(100, Math.round((average / 45) * 100));
        setMicAudioLevel(normalized);
        animFrameRef.current = requestAnimationFrame(checkLevel);
      };
      checkLevel();
    } catch (e) {
      console.warn('AudioContext meter error:', e);
    }
  }, [safeCloseAudioContext]);

  const flashRef = useRef(flash);
  const onLeaveRef = useRef(onLeave);
  const callDurationRef = useRef(callDuration);
  const setupAudioMeterRef = useRef(setupAudioMeter);
  const syncRemotePeersRef = useRef(syncRemotePeers);

  useEffect(() => { flashRef.current = flash; }, [flash]);
  useEffect(() => { onLeaveRef.current = onLeave; }, [onLeave]);
  useEffect(() => { callDurationRef.current = callDuration; }, [callDuration]);
  useEffect(() => { setupAudioMeterRef.current = setupAudioMeter; }, [setupAudioMeter]);
  useEffect(() => { syncRemotePeersRef.current = syncRemotePeers; }, [syncRemotePeers]);

  // ============================================================
  // MAIN LIVEKIT CONNECTION EFFECT
  // ============================================================
  useEffect(() => {
    let isCancelled = false;
    let localMediaStream: MediaStream | null = null;

    const cleanRoomCode = (room.roomCode || 'meeting')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

    if (!lkIdentityRef.current) {
      lkIdentityRef.current = session?.code
        ? `emp-${session.code}`
        : `${(session?.name || 'user').toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Math.random().toString(36).substring(2, 6)}`;
    }
    const identity = lkIdentityRef.current;

    // Prevent upsertPeer from downgrading real names to placeholder/identity
    const upsertPeer = (peerId: string, patch: Partial<RemotePeer>) => {
      const existing = remotePeersRef.current.get(peerId) || {
        peerId,
        name: 'Participant',
        stream: null,
        isSpeaking: false,
        hasHandRaised: false,
        isMicEnabled: true,
      };
      const next = { ...existing, ...patch };

      // Never downgrade a real name back to the placeholder or to the raw identity
      if (
        existing.name &&
        existing.name !== 'Participant' &&
        existing.name !== existing.peerId &&
        (!patch.name || patch.name === 'Participant' || patch.name === existing.peerId)
      ) {
        next.name = existing.name;
      }

      remotePeersRef.current.set(peerId, next);
      syncRemotePeersRef.current();
    };

    const removePeer = (peerId: string) => {
      remotePeersRef.current.delete(peerId);
      syncRemotePeersRef.current();
    };

    const handleIncomingPayload = (payload: any, fromPeerId?: string) => {
      if (!payload) return;

      if (payload.type === 'chat') {
        setChatMessages(prev => [...prev, { ...payload.message, isSelf: false, fromPeerId }]);
        setActiveSidePanel(curr => {
          if (curr !== 'chat') {
            setUnreadChatCount(c => c + 1);
            flashRef.current(`💬 ${payload.message.sender}: ${payload.message.text.substring(0, 30)}`);
          }
          return curr;
        });
        setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
      } else if (payload.type === 'reaction') {
        const rx = {
          id: `rx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          emoji: payload.emoji,
          sender: payload.sender || 'Participant',
          left: Math.floor(Math.random() * 50) + 25,
        };
        setReactions(prev => [...prev.slice(-12), rx]);
        setTimeout(() => setReactions(prev => prev.filter(r => r.id !== rx.id)), 3200);
      } else if (payload.type === 'new_note_entry' && payload.text) {
        setTranscribedNotes(prev => {
          if (prev.some((p: string) => p.trim().toLowerCase() === payload.text.trim().toLowerCase())) return prev;
          return [...prev, payload.text];
        });
      } else if (payload.type === 'notes_update' && Array.isArray(payload.notes)) {
        setTranscribedNotes(prev => {
          const set = new Set(prev.map((p: string) => p.trim().toLowerCase()));
          const newEntries = payload.notes.filter((n: string) => n && !set.has(n.trim().toLowerCase()));
          return newEntries.length > 0 ? [...prev, ...newEntries] : prev;
        });
      } else if (payload.type === 'live_speech') {
        setCurrentLiveSpeech(payload.speech || '');
      } else if (payload.type === 'mom_generated' && payload.mom) {
        setGeneratedMoM(payload.mom);
        saveNoteToHistory(payload.mom, payload.record);
        flashRef.current('📄 Minutes of Meeting received & saved to Notes History!');
      } else if (payload.type === 'raise_hand' && fromPeerId) {
        const p = remotePeersRef.current.get(fromPeerId);
        if (p) upsertPeer(fromPeerId, { hasHandRaised: !!payload.raised });
      } else if (payload.type === 'host_ended_call') {
        flashRef.current('The host has ended the meeting for everyone.');
        const lkRoom = lkRoomRef.current;
        if (lkRoom) { try { lkRoom.disconnect(); } catch {} }
        if (localStreamRef.current) localStreamRef.current.getTracks().forEach(t => t.stop());
        setTimeout(() => onLeaveRef.current(callDurationRef.current, undefined), 500);
      }
    };

    broadcastPayloadRef.current = (payload: any) => {
      const lkRoom = lkRoomRef.current;
      if (!lkRoom) return;
      try {
        const encoded = new TextEncoder().encode(JSON.stringify(payload));
        lkRoom.localParticipant.publishData(encoded, { reliable: true });
      } catch (e) {
        console.warn('Broadcast error:', e);
      }
    };

    const connect = async () => {
      try {
        setConnectionStatus('Requesting camera & microphone...');

        try {
          localMediaStream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
        } catch (mediaErr) {
          console.warn('Full AV failed, trying audio-only:', mediaErr);
          try {
            localMediaStream = await navigator.mediaDevices.getUserMedia({
              video: false,
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
            setIsCamOff(true);
          } catch (audioErr) {
            console.warn('Mic access denied:', audioErr);
            flashRef.current('Microphone permission required');
          }
        }

        if (isCancelled) {
          localMediaStream?.getTracks().forEach(t => t.stop());
          return;
        }

        if (localMediaStream) {
          setLocalStream(localMediaStream);
          localStreamRef.current = localMediaStream;
          setupAudioMeterRef.current(localMediaStream);
        }

        setConnectionStatus('Fetching access token...');

        const tokenRes = await fetch('/api/livekit/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomName: cleanRoomCode,
            participantIdentity: identity,
            participantName: session?.name || 'Participant',
          }),
        });

        if (!tokenRes.ok) {
          throw new Error('Token endpoint failed: ' + (await tokenRes.text()).slice(0, 200));
        }
        const { token } = (await tokenRes.json()) as { token: string };

        if (isCancelled) return;

        setConnectionStatus('Connecting to room...');

        const lkRoom = new Room({
          adaptiveStream: true,
          dynacast: true,
        });
        lkRoomRef.current = lkRoom;

        lkRoom
          .on(RoomEvent.ParticipantConnected, (participant: RemoteParticipant) => {
            upsertPeer(participant.identity, {
              name: participant.name || participant.identity,
              isMicEnabled: participant.isMicrophoneEnabled,
            });
          })
          .on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
            removePeer(participant.identity);
          })
          .on(
            RoomEvent.TrackSubscribed,
            (track: RemoteTrack, pub: RemoteTrackPublication, participant: RemoteParticipant) => {
              // ---- Screen share goes to its own dedicated stream ----
              if (pub.source === Track.Source.ScreenShare) {
                const ss = new MediaStream([track.mediaStreamTrack]);
                setScreenShareStream(ss);
                setScreenSharerName(participant.name || participant.identity);
                return;
              }
              const existing = remotePeersRef.current.get(participant.identity);
              const mediaStream =
                existing?.stream instanceof MediaStream ? existing.stream : new MediaStream();
              try {
                mediaStream.addTrack(track.mediaStreamTrack);
              } catch {}
              upsertPeer(participant.identity, {
                stream: mediaStream,
                name: participant.name || participant.identity,
                isMicEnabled: participant.isMicrophoneEnabled,
              });
            }
          )
          .on(
            RoomEvent.TrackUnsubscribed,
            (track: RemoteTrack, pub: RemoteTrackPublication, participant: RemoteParticipant) => {
              // ---- Screen share cleared ----
              if (pub.source === Track.Source.ScreenShare) {
                setScreenShareStream(null);
                setScreenSharerName('');
                return;
              }
              const existing = remotePeersRef.current.get(participant.identity);
              if (existing?.stream) {
                try { existing.stream.removeTrack(track.mediaStreamTrack); } catch {}
              }
            }
          )
          .on(RoomEvent.TrackMuted, (pub: any, participant?: any) => {
            if (!participant) return;
            if (pub?.source === Track.Source.Microphone) {
              upsertPeer(participant.identity, { isMicEnabled: false });
            }
          })
          .on(RoomEvent.TrackUnmuted, (pub: any, participant?: any) => {
            if (!participant) return;
            if (pub?.source === Track.Source.Microphone) {
              upsertPeer(participant.identity, { isMicEnabled: true });
            }
          })
          .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
            const speakingIds = new Set(speakers.map(s => s.identity));
            const localSpeaking = speakingIds.has(lkRoom.localParticipant.identity);
            if (localSpeaking !== isLocalSpeakingRef.current) {
              isLocalSpeakingRef.current = localSpeaking;
              setIsLocalSpeaking(localSpeaking);
            }
            remotePeersRef.current.forEach((peer, id) => {
              const speaking = speakingIds.has(id);
              if (peer.isSpeaking !== speaking) upsertPeer(id, { isSpeaking: speaking });
            });
          })
          .on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: RemoteParticipant) => {
            try {
              const text = new TextDecoder().decode(payload);
              const data = JSON.parse(text);
              handleIncomingPayload(data, participant?.identity);
            } catch (e) {
              console.warn('Data decode error:', e);
            }
          })
          .on(RoomEvent.Disconnected, () => {
            setConnectionStatus('Disconnected');
          });

        await lkRoom.connect(LIVEKIT_URL, token);

        if (isCancelled) {
          lkRoom.disconnect();
          return;
        }

        if (localMediaStream) {
          for (const track of localMediaStream.getAudioTracks()) {
            try {
              await lkRoom.localParticipant.publishTrack(track, { source: Track.Source.Microphone });
            } catch (e) { console.warn('publish audio failed:', e); }
          }
          for (const track of localMediaStream.getVideoTracks()) {
            try {
              await lkRoom.localParticipant.publishTrack(track, {
                source: Track.Source.Camera,
                simulcast: true,
                videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
                videoCodec: 'vp8',
              });
            } catch (e) { console.warn('publish video failed:', e); }
          }
        }

        lkRoom.remoteParticipants.forEach((participant) => {
          upsertPeer(participant.identity, {
            name: participant.name || participant.identity,
            isMicEnabled: participant.isMicrophoneEnabled,
          });
        });

        setConnectionStatus('Connected');
      } catch (err: any) {
        console.error('LiveKit connect error:', err);
        setConnectionStatus('Connection failed: ' + (err?.message || 'Unknown error'));
      }
    };

    connect();

    return () => {
      isCancelled = true;
      const lkRoom = lkRoomRef.current;
      if (lkRoom) {
        try { lkRoom.disconnect(); } catch {}
        lkRoomRef.current = null;
      }
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (audioContextRef.current) safeCloseAudioContext(audioContextRef.current);
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach(t => t.stop());
      if (screenStreamRef.current) screenStreamRef.current.getTracks().forEach(t => t.stop());
      remotePeersRef.current.clear();
    };
  }, [room.roomCode, room.hostName, session?.name, session?.code, room.title, safeCloseAudioContext]);

  // ============================================================
  // Handlers
  // ============================================================
  const toggleMic = () => {
    const lkRoom = lkRoomRef.current;
    const nextMuted = !isMicMuted;
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach(t => (t.enabled = !nextMuted));
    }
    if (lkRoom) {
      try { lkRoom.localParticipant.setMicrophoneEnabled(!nextMuted); } catch {}
    }
    setIsMicMuted(nextMuted);
    flash(nextMuted ? 'Microphone muted' : 'Microphone unmuted');
  };

  const toggleCam = async () => {
    const lkRoom = lkRoomRef.current;
    const stream = localStreamRef.current || localStream;
    if (!stream) return;
    const videoTracks = stream.getVideoTracks();

    if (videoTracks.length > 0) {
      const nextState = !videoTracks[0].enabled;
      videoTracks.forEach(t => (t.enabled = nextState));
      if (lkRoom) {
        try { await lkRoom.localParticipant.setCameraEnabled(nextState); } catch {}
      }
      setIsCamOff(!nextState);
      flash(nextState ? 'Camera turned on' : 'Camera turned off');
    } else {
      try {
        const newCamStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: { ideal: facingModeRef.current } },
        });
        const newTrack = newCamStream.getVideoTracks()[0];
        stream.addTrack(newTrack);
        setLocalStream(stream);
        setIsCamOff(false);
        if (lkRoom) {
          try {
            await lkRoom.localParticipant.publishTrack(newTrack, {
              source: Track.Source.Camera,
              simulcast: true,
              videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
              videoCodec: 'vp8',
            });
          } catch {}
        }
        flash('Camera turned on');
      } catch {
        flash('Camera permission denied or device busy');
      }
    }
  };

  const flipCamera = async () => {
    if (isFlippingCam) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      flash('Camera switching not supported');
      return;
    }
    setIsFlippingCam(true);
    const targetMode: 'user' | 'environment' = facingModeRef.current === 'user' ? 'environment' : 'user';
    const stream = localStreamRef.current || localStream;
    const oldVideoTracks = stream ? stream.getVideoTracks() : [];
    const lkRoom = lkRoomRef.current;

    try {
      if (lkRoom) {
        try {
          for (const pub of Array.from(lkRoom.localParticipant.trackPublications.values())) {
            if (pub.source === Track.Source.Camera && pub.track) {
              await lkRoom.localParticipant.unpublishTrack(pub.track);
            }
          }
        } catch {}
      }

      oldVideoTracks.forEach(t => { try { t.stop(); } catch {} });

      let newCamStream: MediaStream | null = null;
      try {
        newCamStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: targetMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        newCamStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: targetMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      }
      if (!newCamStream) throw new Error('No stream');
      const newVideoTrack = newCamStream.getVideoTracks()[0];
      if (!newVideoTrack) throw new Error('No video track');

      if (stream) {
        oldVideoTracks.forEach(t => { try { stream.removeTrack(t); } catch {} });
        stream.addTrack(newVideoTrack);
        localStreamRef.current = stream;
        setLocalStream(stream);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }
      }

      if (lkRoom) {
        try {
          await lkRoom.localParticipant.publishTrack(newVideoTrack, {
            source: Track.Source.Camera,
            simulcast: true,
            videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
            videoCodec: 'vp8',
          });
        } catch {}
      }

      facingModeRef.current = targetMode;
      setFacingMode(targetMode);
      setIsCamOff(false);
      flash(targetMode === 'environment' ? '📷 Back camera' : '🤳 Front camera');
    } catch (err) {
      console.warn('Flip camera error:', err);
      flash('Could not switch camera');
    } finally {
      setIsFlippingCam(false);
    }
  };

  const toggleScreenShare = async () => {
    const lkRoom = lkRoomRef.current;

    if (isScreenSharing) {
      // STOP sharing
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach(t => t.stop());
        screenStreamRef.current = null;
      }
      if (lkRoom) {
        try { await lkRoom.localParticipant.setScreenShareEnabled(false); } catch {}
      }
      setScreenShareStream(null);
      setScreenSharerName('');
      setIsScreenSharing(false);
      flash('Screen sharing stopped');
      return;
    }

    // START sharing
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = screenStream;
      setIsScreenSharing(true);

      // Show it on the sharer's own screen too
      setScreenShareStream(screenStream);
      setScreenSharerName(myDisplayName);

      // Publish to LiveKit so others see it
      if (lkRoom) {
        try {
          const screenTrack = screenStream.getVideoTracks()[0];
          await lkRoom.localParticipant.publishTrack(screenTrack, {
            source: Track.Source.ScreenShare,
          });
        } catch (e) {
          console.warn('screen share publish failed:', e);
        }
      }

      // Handle user clicking browser's native "Stop sharing" button
      screenStream.getVideoTracks()[0].onended = () => {
        if (lkRoom) {
          try { lkRoom.localParticipant.setScreenShareEnabled(false); } catch {}
        }
        setScreenShareStream(null);
        setScreenSharerName('');
        setIsScreenSharing(false);
        flash('Screen sharing stopped');
      };

      flash('Screen sharing started');
    } catch {
      flash('Screen share cancelled');
    }
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    const newMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: session?.name || 'You',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text,
      isSelf: true,
    };
    setChatMessages(prev => [...prev, newMsg]);
    setChatInput('');
    if (broadcastPayloadRef.current) {
      broadcastPayloadRef.current({ type: 'chat', message: newMsg });
    }
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const triggerReaction = (emoji: string) => {
    const rx = {
      id: `rx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      emoji,
      sender: myDisplayName,
      left: Math.floor(Math.random() * 50) + 25,
    };
    setReactions(prev => [...prev.slice(-12), rx]);
    setTimeout(() => setReactions(prev => prev.filter(r => r.id !== rx.id)), 3200);
    if (broadcastPayloadRef.current) {
      broadcastPayloadRef.current({ type: 'reaction', emoji, sender: myDisplayName });
    }
  };

  const toggleRaiseHand = () => {
    const next = !isHandRaised;
    setIsHandRaised(next);
    flash(next ? 'You raised your hand' : 'Hand lowered');
    if (broadcastPayloadRef.current) {
      broadcastPayloadRef.current({ type: 'raise_hand', raised: next, sender: myDisplayName });
    }
  };

  // ============================================================
  // Speech recognition
  // ============================================================
  const restartRecognitionTimeoutRef = useRef<any>(null);

  const cleanupRecognition = useCallback(() => {
    if (restartRecognitionTimeoutRef.current) {
      clearTimeout(restartRecognitionTimeoutRef.current);
      restartRecognitionTimeoutRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onstart = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }
  }, []);

  const initAndStartRecognition = useCallback(() => {
    if (!isTakingNotesRef.current || typeof window === 'undefined') return;
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSpeechApiStatus('Audio Recording Active.');
      return;
    }
    cleanupRecognition();
    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang = notesLanguage === 'Urdu' ? 'ur-PK' : 'en-US';
      recognition.onstart = () => setSpeechApiStatus(`Listening live (${notesLanguage})...`);
      recognition.onresult = (event: any) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const res = event.results[i];
          const chunk = res[0]?.transcript || '';
          if (res.isFinal) {
            const cleaned = chunk.trim();
            if (cleaned && cleaned.length > 1) {
              const formatted = `${myDisplayName}: ${cleaned}`;
              setTranscribedNotes(prev => {
                if (prev.length > 0 && prev[prev.length - 1].toLowerCase() === formatted.toLowerCase()) return prev;
                const updated = [...prev, formatted];
                if (broadcastPayloadRef.current) {
                  broadcastPayloadRef.current({ type: 'new_note_entry', text: formatted });
                  broadcastPayloadRef.current({ type: 'notes_update', notes: updated });
                }
                return updated;
              });
            }
            currentInterimSpeechRef.current = '';
            setCurrentLiveSpeech('');
            if (broadcastPayloadRef.current) broadcastPayloadRef.current({ type: 'live_speech', speech: '' });
          } else {
            interim += chunk;
          }
        }
        if (interim) {
          currentInterimSpeechRef.current = interim;
          setCurrentLiveSpeech(interim);
          if (broadcastPayloadRef.current) broadcastPayloadRef.current({ type: 'live_speech', speech: `${myDisplayName}: ${interim}` });
        }
      };
      recognition.onerror = (err: any) => {
        if (err?.error === 'not-allowed') {
          setSpeechApiStatus('Mic permission denied.');
          return;
        }
        if (isTakingNotesRef.current) {
          if (restartRecognitionTimeoutRef.current) clearTimeout(restartRecognitionTimeoutRef.current);
          restartRecognitionTimeoutRef.current = setTimeout(() => {
            if (isTakingNotesRef.current) initAndStartRecognition();
          }, 150);
        }
      };
      recognition.onend = () => {
        if (isTakingNotesRef.current) {
          if (restartRecognitionTimeoutRef.current) clearTimeout(restartRecognitionTimeoutRef.current);
          restartRecognitionTimeoutRef.current = setTimeout(() => {
            if (isTakingNotesRef.current) initAndStartRecognition();
          }, 120);
        }
      };
      recognition.start();
      recognitionRef.current = recognition;
    } catch (e) {
      console.warn('Speech recognition init error:', e);
    }
  }, [cleanupRecognition, notesLanguage, myDisplayName]);

  const startTakingNotes = useCallback(() => {
    setIsTakingNotes(true);
    isTakingNotesRef.current = true;
    setActiveSidePanel('notes');
    flash(`✨ AI Notes Voice Engine active (${notesLanguage})`);
    setTranscribedNotes(prev => {
      if (prev.length === 0) {
        const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        return [`Meeting session started at ${t} (${myDisplayName})`];
      }
      return prev;
    });
    try {
      if (typeof window !== 'undefined' && (window as any).MediaRecorder) {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          try { mediaRecorderRef.current.stop(); } catch {}
        }
        const audioTracks: MediaStreamTrack[] = [];
        const localSrc = localStreamRef.current || localStream;
        if (localSrc) localSrc.getAudioTracks().forEach(t => { if (t.readyState === 'live') audioTracks.push(t); });
        remotePeersRef.current.forEach(p => {
          if (p.stream) {
            p.stream.getAudioTracks().forEach(t => { if (t.readyState === 'live') audioTracks.push(t); });
          }
        });
        if (audioTracks.length === 0) {
          console.warn('[notes] No live audio tracks');
          setSpeechApiStatus('No live microphone track.');
        } else {
          const recordStream = new MediaStream(audioTracks);
          const supportedTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', ''];
          const chosenMime = supportedTypes.find(t => !t || MediaRecorder.isTypeSupported(t)) || '';
          const recorder = chosenMime ? new MediaRecorder(recordStream, { mimeType: chosenMime }) : new MediaRecorder(recordStream);
          audioChunksRef.current = [];
          const startedAt = Date.now();
          (window as any).__recStart = startedAt;
          recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data); };
          recorder.start(1000);
          mediaRecorderRef.current = recorder;
          console.log('[notes] recorder STARTED', { mimeType: recorder.mimeType, tracks: audioTracks.length });
        }
      }
    } catch (recErr) {
      console.warn('MediaRecorder init error:', recErr);
    }
    initAndStartRecognition();
  }, [flash, notesLanguage, localStream, myDisplayName, initAndStartRecognition]);

  const stopTakingNotes = useCallback(() => {
    setIsTakingNotes(false);
    isTakingNotesRef.current = false;
    cleanupRecognition();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { mediaRecorderRef.current.stop(); } catch {}
    }
    setSpeechApiStatus('Voice recording paused.');
    flash('Voice recording paused');
  }, [cleanupRecognition, flash]);

  useEffect(() => {
    if (isTakingNotesRef.current) initAndStartRecognition();
  }, [notesLanguage, initAndStartRecognition]);

  useEffect(() => {
    return () => {
      cleanupRecognition();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop(); } catch {}
      }
    };
  }, [cleanupRecognition]);

  const saveNoteToHistory = (notesContent: string, noteRecord?: any) => {
    if (typeof window === 'undefined' || !notesContent) return;
    try {
      const existing = JSON.parse(localStorage.getItem('funtash_meeting_notes_history') || '[]');

      const newRecord = noteRecord || {
        id: `mom-${Date.now()}`,
        meetingTitle: room.title || 'Funtash Video Meeting',
        roomCode: room.roomCode,
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        duration: formatTimer(callDuration),
        participants: [myDisplayName, ...remotePeers.map(p => p.name)].filter(Boolean),
        notes: notesContent,
        language: notesLanguage,
        createdAt: new Date().toISOString(),
      };
      const index = existing.findIndex((r: any) => r.roomCode === room.roomCode);
      if (index >= 0) existing[index] = newRecord;
      else existing.unshift(newRecord);
      localStorage.setItem('funtash_meeting_notes_history', JSON.stringify(existing));

      // NEW: notify parent (VideoMeetings) to refetch notes from D1
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('funtash-notes-updated'));
      }
    } catch (e) {
      console.error('Failed to save notes history:', e);
    }
  };

  const generateMoMNow = async () => {
    setActiveSidePanel('notes');
    const finalNotes = [...transcribedNotes];
    if (currentLiveSpeech.trim()) {
      finalNotes.push(currentLiveSpeech.trim());
      setTranscribedNotes(finalNotes);
      setCurrentLiveSpeech('');
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try { mediaRecorderRef.current.requestData(); } catch {}
      await new Promise(r => setTimeout(r, 250));
    }
    const chatTexts = chatMessages.map(m => `${m.sender}: ${m.text}`);
    const realTranscribed = finalNotes.filter(n => {
      const lower = n.toLowerCase().trim();
      return !lower.startsWith('meeting session started at') && !lower.startsWith('active verbal discussion recorded') && !lower.includes('active verbal discussion');
    });
    const allText = [...realTranscribed, ...chatTexts].join('\n').trim();
    const hasAudio = audioChunksRef.current.length > 0;
    const totalBytes = audioChunksRef.current.reduce((a, b) => a + b.size, 0);
    const startedAt = (window as any).__recStart as number | undefined;
    const elapsedSec = startedAt ? (Date.now() - startedAt) / 1000 : 0;

    console.log('[notes] BEFORE generate:', {
      chunks: audioChunksRef.current.length, totalBytes, elapsedSec: elapsedSec.toFixed(1),
      recorderState: mediaRecorderRef.current?.state, transcriptLen: allText.length,
    });

    if (!allText && !hasAudio && realTranscribed.length === 0 && chatTexts.length === 0) {
      flash('Please speak into your microphone or add discussion points first.');
      return;
    }
    setIsGeneratingMoM(true);
    try {
      let audioBase64: string | undefined;
      let audioMimeType: string | undefined;
      if (audioChunksRef.current.length > 0) {
        try {
          const mime = mediaRecorderRef.current?.mimeType || 'audio/webm';
          const blob = new Blob(audioChunksRef.current, { type: mime });
          if (blob.size > 0 && blob.size < 18 * 1024 * 1024) {
            audioMimeType = mime;
            audioBase64 = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => {
                const res = (reader.result as string) || '';
                resolve(res.split(',')[1] || '');
              };
              reader.onerror = () => resolve('');
              reader.readAsDataURL(blob);
            });
          }
        } catch (e) { console.warn('Audio base64 error:', e); }
      }
      const customApiKey = typeof window !== 'undefined' ? localStorage.getItem('funtash_gemini_api_key') || undefined : undefined;
      const customGroqKey = typeof window !== 'undefined' ? localStorage.getItem('funtash_groq_api_key') || undefined : undefined;
      const customOpenAiKey = typeof window !== 'undefined' ? localStorage.getItem('funtash_openai_api_key') || undefined : undefined;
      const customDeepgramKey = typeof window !== 'undefined' ? localStorage.getItem('funtash_deepgram_api_key') || undefined : undefined;

      const res = await fetch('/api/meetings/ai-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingTitle: room.title || 'Funtash Video Meeting',
          meetingCode: room.roomCode,
          language: notesLanguage,
          transcript: allText || undefined,
          participants: [myDisplayName, ...remotePeers.map(p => p.name)].filter(Boolean),
          audioBase64: audioBase64 || undefined,
          audioMimeType: audioBase64 ? audioMimeType : undefined,
          geminiApiKey: customApiKey,
          groqApiKey: customGroqKey,
          openaiApiKey: customOpenAiKey,
          deepgramApiKey: customDeepgramKey,
          duration: formatTimer(callDuration),
        }),
      });
      const data = (await res.json()) as any;
      if (data?.notes) {
        setGeneratedMoM(data.notes);
        saveNoteToHistory(data.notes, data.record);
        if (broadcastPayloadRef.current) {
          broadcastPayloadRef.current({ type: 'mom_generated', mom: data.notes, record: data.record });
        }
        flash('AI Notes and MOM saved successfully.');
      } else {
        setGeneratedMoM('No notes generated. Please speak clearly or add discussion points.');
      }
    } catch {
      flash('Unable to generate MoM. Please try again.');
      setGeneratedMoM('Unable to generate notes. Please check connection and try again.');
    } finally {
      setIsGeneratingMoM(false);
    }
  };

  const addManualPoint = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = manualNoteInput.trim();
    if (!text) return;
    setTranscribedNotes(prev => [...prev, text]);
    setManualNoteInput('');
    flash('Discussion point added');
  };

  const addPresetTopic = (topic: string) => {
    setTranscribedNotes(prev => [...prev, topic]);
    flash(`Added topic: ${topic}`);
  };

  const removePoint = (index: number) => {
    setTranscribedNotes(prev => prev.filter((_, i) => i !== index));
  };

  const handleLeaveCall = () => {
    if (isTakingNotes) stopTakingNotes();
    if (generatedMoM) saveNoteToHistory(generatedMoM);

    if (isActualHost) {
      if (broadcastPayloadRef.current) {
        try { broadcastPayloadRef.current({ type: 'host_ended_call' }); } catch {}
      }
      flash('Ending meeting for all participants...');
      setTimeout(() => {
        const lkRoom = lkRoomRef.current;
        if (lkRoom) { try { lkRoom.disconnect(); } catch {} }
        if (localStreamRef.current) localStreamRef.current.getTracks().forEach(t => t.stop());
        if (screenStreamRef.current) screenStreamRef.current.getTracks().forEach(t => t.stop());
        onLeave(callDuration, generatedMoM || undefined);
      }, 700);
      return;
    }

    const lkRoom = lkRoomRef.current;
    if (lkRoom) { try { lkRoom.disconnect(); } catch {} }
    if (localStreamRef.current) localStreamRef.current.getTracks().forEach(t => t.stop());
    if (screenStreamRef.current) screenStreamRef.current.getTracks().forEach(t => t.stop());
    onLeave(callDuration, generatedMoM || undefined);
  };

  const copyJoiningLink = () => {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sites-project.funtash.workers.dev';
      const shareUrl = `${origin}/?meeting=${room?.roomCode || ''}`;
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      flash('Meeting link copied!');
      setTimeout(() => setCopiedLink(false), 2500);
    } catch { flash('Failed to copy link'); }
  };

  const copyRoomCode = () => {
    try {
      if (room?.roomCode && navigator.clipboard?.writeText) navigator.clipboard.writeText(room.roomCode);
      setCopiedCode(true);
      flash('Meeting code copied!');
      setTimeout(() => setCopiedCode(false), 2500);
    } catch { flash('Failed to copy code'); }
  };

  // Compute visible remote peers (filter out ghost tiles) and use it everywhere
  const visibleRemotePeers = remotePeers.filter(
    p =>
      !(
        p.name === 'Participant' &&
        !p.stream &&
        !p.isSpeaking &&
        !p.hasHandRaised
      )
  );

  const totalTiles = 1 + visibleRemotePeers.length;
  const gridCols = totalTiles <= 1 ? '1fr' : totalTiles <= 4 ? '1fr 1fr' : '1fr 1fr 1fr';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 36px)', minHeight: '620px', background: '#121212', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 25px 65px rgba(0,0,0,0.6)', border: '1px solid #2d2f34', position: 'relative' }}>
      {/* Header */}
      <div style={{ height: '54px', background: '#1f1f23', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px', color: '#fff', borderBottom: '1px solid #2d2f34', flexShrink: 0, zIndex: 30 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <img src="/funtash-logo.png" alt="Funtash" style={{ height: '26px', objectFit: 'contain' }} />
          <span style={{ fontSize: '14px', fontWeight: 600 }}>{room.title}</span>
          <span style={{ color: '#5f6368' }}>|</span>
          <button type="button" onClick={copyRoomCode} style={{ fontSize: '12px', color: '#8ab4f8', background: '#282a2d', padding: '4px 8px', borderRadius: '6px', cursor: 'pointer', border: '1px solid #3c4043', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span>{room.roomCode}</span>
            {copiedCode ? <IconCheck size={13} color="#10b981" /> : <IconCopy size={13} color="#8ab4f8" />}
          </button>
          <span style={{ fontSize: '11px', color: '#9aa0a6' }}>
            {totalTiles} {totalTiles === 1 ? 'person' : 'people'}
            {isActualHost && <span style={{ color: '#8ab4f8', marginLeft: '6px' }}>· HOST</span>}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button type="button" onClick={copyJoiningLink} style={{ background: copiedLink ? '#137333' : '#282a2d', color: copiedLink ? '#e6f4ea' : '#e8eaed', border: '1px solid #444746', borderRadius: '6px', padding: '6px 14px', fontSize: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
            {copiedLink ? <IconCheck size={14} color="#e6f4ea" /> : <IconLink size={14} />}
            <span>{copiedLink ? 'Copied' : 'Share Link'}</span>
          </button>
        </div>
      </div>

      {/* Main area */}
      <div style={{ flex: 1, display: 'flex', position: 'relative', overflow: 'hidden', background: '#0d0e11' }}>
        <style>{`
          @keyframes floatReaction { 0% { transform: translateY(0) scale(0.5); opacity: 0; } 15% { transform: translateY(-30px) scale(1.3); opacity: 1; } 75% { transform: translateY(-170px) scale(1); opacity: 0.95; } 100% { transform: translateY(-250px) scale(0.75); opacity: 0; } }
          @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
        `}</style>

        {reactions.map(rx => (
          <div key={rx.id} style={{ position: 'absolute', bottom: '90px', left: `${rx.left}%`, pointerEvents: 'none', zIndex: 60, display: 'flex', flexDirection: 'column', alignItems: 'center', animation: 'floatReaction 3.2s cubic-bezier(0.2, 0.8, 0.2, 1) forwards' }}>
            <span style={{ fontSize: '44px', filter: 'drop-shadow(0 6px 14px rgba(0,0,0,0.6))' }}>{rx.emoji}</span>
            <span style={{ fontSize: '11px', color: '#fff', background: 'rgba(15,17,23,0.85)', padding: '2px 8px', borderRadius: '12px', marginTop: '2px', fontWeight: 600 }}>{rx.sender}</span>
          </div>
        ))}

        {/* ---------- GRID WRAPPER (flex column, screen share on top) ---------- */}
        <div style={{ flex: 1, padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', overflow: 'auto' }}>
          {screenShareStream && (
            <div style={{ position: 'relative', width: '100%', flex: '1 0 auto', minHeight: '320px', maxHeight: '60vh', background: '#1a1b1e', borderRadius: '12px', overflow: 'hidden', border: '2px solid #2563eb' }}>
              <div style={{ position: 'absolute', top: '12px', left: '12px', background: 'rgba(37,99,235,0.95)', color: '#fff', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, zIndex: 10 }}>
                ● {screenSharerName || 'Someone'} is sharing their screen
              </div>
              <ScreenShareTile stream={screenShareStream} />
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: gridCols, gap: '12px', flex: '1 1 auto', alignContent: 'center', justifyContent: 'center', position: 'relative' }}>
            {/* On click, actually retry .play() on all remote video elements */}
            {audioAutoplayBlocked && (
              <div
                onClick={async () => {
                  const videos = Array.from(document.querySelectorAll<HTMLVideoElement>('video'));
                  let allPlayed = true;
                  for (const v of videos) {
                    if (v.muted) continue;
                    try {
                      await v.play();
                    } catch (err) {
                      allPlayed = false;
                      console.warn('play() retry failed:', err);
                    }
                  }
                  if (allPlayed) {
                    setAudioAutoplayBlocked(false);
                    flash('Audio enabled');
                  } else {
                    flash('Browser blocked audio. Tap the video tile directly.');
                  }
                }}
                style={{
                  position: 'absolute',
                  top: '20px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: '#2563eb',
                  color: '#fff',
                  padding: '10px 20px',
                  borderRadius: '30px',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  zIndex: 50,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 6px 20px rgba(37,99,235,0.6)',
                }}
              >
                <IconVolume size={18} color="#fff" />
                <span>Click to enable audio</span>
              </div>
            )}

            {/* Local tile */}
            <div style={{ position: 'relative', minHeight: '200px', width: '100%', height: '100%', background: '#1a1b1e', borderRadius: '12px', overflow: 'hidden', border: isLocalSpeaking ? '2.5px solid #10b981' : '1px solid #2d2f34', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {isLocalSpeaking && (
                <div style={{ position: 'absolute', top: '12px', left: '12px', background: 'rgba(16,185,129,0.95)', color: '#fff', padding: '3px 9px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, zIndex: 26 }}>● Speaking</div>
              )}
              <video ref={localVideoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', display: isCamOff ? 'none' : 'block', transform: isScreenSharing || facingMode === 'environment' ? 'none' : 'scaleX(-1)' }} />
              {isCamOff && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: '72px', height: '72px', borderRadius: '50%', background: 'linear-gradient(135deg,#2563eb,#7c3aed)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', fontWeight: 700 }}>{myInitials}</div>
                  <span style={{ fontSize: '13px', color: '#e3e3e3', fontWeight: 600 }}>{myDisplayName}</span>
                </div>
              )}
              <div style={{ position: 'absolute', bottom: '12px', left: '12px', background: 'rgba(15,17,23,0.85)', padding: '5px 10px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '6px', color: '#fff', fontSize: '12px', fontWeight: 600, zIndex: 10 }}>
                <span>{myDisplayName} (You){isActualHost ? ' · Host' : ''}</span>
                {isMicMuted ? <IconMicOff size={13} color="#ea4335" /> : <IconMic size={13} color="#34a853" />}
              </div>
              {isHandRaised && (
                <div style={{ position: 'absolute', top: '12px', right: '12px', background: '#f59e0b', color: '#000', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <IconHand size={12} color="#000" /> Hand Raised
                </div>
              )}
              {!isCamOff && !isScreenSharing && (
                <button type="button" onClick={flipCamera} disabled={isFlippingCam} style={{ position: 'absolute', bottom: '12px', right: '12px', background: facingMode === 'environment' ? 'rgba(5,150,105,0.9)' : 'rgba(15,17,23,0.85)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '20px', padding: '5px 10px', color: '#fff', fontSize: '11px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px', cursor: isFlippingCam ? 'wait' : 'pointer' }}>
                  <IconFlipCamera size={13} />
                  <span>Flip</span>
                </button>
              )}
            </div>

            {/* only render visible (non-ghost) remote peers */}
            {visibleRemotePeers.map(peer => (
              <RemoteTile key={peer.peerId} peer={peer} onPlayBlocked={() => setAudioAutoplayBlocked(true)} />
            ))}

            {visibleRemotePeers.length === 0 && (
              <div style={{ position: 'absolute', top: '24px', right: '24px', width: '300px', background: 'rgba(30,31,35,0.95)', backdropFilter: 'blur(12px)', borderRadius: '14px', padding: '16px', border: '1px solid #3c4043', color: '#e3e3e3' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#10b981' }} />
                  <h4 style={{ margin: 0, fontSize: '13px', fontWeight: 600, color: '#fff' }}>Meeting is live</h4>
                </div>
                <div style={{ fontSize: '11px', color: '#8ab4f8', marginBottom: '8px' }}>{connectionStatus}</div>
                <p style={{ margin: '0 0 10px', fontSize: '11.5px', color: '#9aa0a6' }}>Share this room code with anyone — up to 100+ people.</p>
                <div style={{ background: '#141517', border: '1px dashed #5f6368', borderRadius: '8px', padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#8ab4f8' }}>{room.roomCode}</span>
                  <button type="button" onClick={copyRoomCode} style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: '4px', padding: '4px 10px', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}>Copy</button>
                </div>
              </div>
            )}
          </div>
        </div>

        {activeSidePanel !== 'none' && (
          <div style={{ width: '360px', background: '#1e1f23', borderLeft: '1px solid #2d2f34', display: 'flex', flexDirection: 'column', zIndex: 35 }}>
            <div style={{ height: '52px', padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #2d2f34', color: '#fff' }}>
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                {activeSidePanel === 'chat' && (<><IconChat size={17} /><span>Chat</span></>)}
                {activeSidePanel === 'participants' && (<><IconUsers size={17} /><span>Participants ({1 + visibleRemotePeers.length})</span></>)}
                {activeSidePanel === 'notes' && (<><IconSparkles size={17} /><span>AI Notes</span></>)}
              </h3>
              <button type="button" onClick={() => setActiveSidePanel('none')} style={{ background: 'transparent', border: 'none', color: '#9aa0a6', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>

            {activeSidePanel === 'chat' && (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {chatMessages.length === 0 ? (
                    <div style={{ textAlign: 'center', color: '#9aa0a6', fontSize: '12.5px', marginTop: '40px' }}>Messages are visible to everyone in the call.</div>
                  ) : (
                    chatMessages.map(msg => (
                      <div key={msg.id} style={{ alignSelf: msg.isSelf ? 'flex-end' : 'flex-start', maxWidth: '82%', background: msg.isSelf ? '#2563eb' : '#2d2f34', color: '#fff', borderRadius: '12px', padding: '8px 12px', fontSize: '13px' }}>
                        <div style={{ fontSize: '10.5px', color: msg.isSelf ? '#bfdbfe' : '#9aa0a6', marginBottom: '2px', fontWeight: 600 }}>{msg.sender} • {msg.time}</div>
                        <div style={{ wordBreak: 'break-word' }}>{msg.text}</div>
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} />
                </div>
                <form onSubmit={handleSendMessage} style={{ padding: '12px 16px', borderTop: '1px solid #2d2f34', display: 'flex', gap: '8px' }}>
                  <input type="text" value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder="Send a message..." style={{ flex: 1, background: '#121214', border: '1px solid #3c4043', borderRadius: '20px', padding: '8px 14px', color: '#fff', fontSize: '13px', outline: 'none' }} />
                  <button type="submit" style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: '50%', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                    <IconSend size={15} color="#fff" />
                  </button>
                </form>
              </div>
            )}

            {activeSidePanel === 'participants' && (
              <div style={{ flex: 1, padding: '16px', overflowY: 'auto' }}>
                <div style={{ fontSize: '12px', color: '#9aa0a6', marginBottom: '12px', fontWeight: 600 }}>IN CALL ({1 + visibleRemotePeers.length})</div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #282a2d' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ width: '34px', height: '34px', borderRadius: '50%', background: '#2563eb', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: '13px' }}>{myInitials}</div>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#e8eaed' }}>{myDisplayName} (You)</div>
                      <div style={{ fontSize: '11px', color: isActualHost ? '#8ab4f8' : '#9aa0a6' }}>{isActualHost ? 'Host' : 'Participant'}</div>
                    </div>
                  </div>
                  {isMicMuted ? <IconMicOff size={15} color="#ea4335" /> : <IconMic size={15} color="#34a853" />}
                </div>
                {visibleRemotePeers.map(p => (
                  <div key={p.peerId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #282a2d' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ width: '34px', height: '34px', borderRadius: '50%', background: '#059669', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: '13px' }}>
                        {p.name.substring(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: '#e8eaed' }}>{p.name}</div>
                        <div style={{ fontSize: '11px', color: '#10b981' }}>{p.stream ? 'Connected' : 'Connecting...'}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {p.hasHandRaised && <IconHand size={15} color="#f59e0b" />}
                      {p.isMicEnabled ? <IconMic size={15} color="#34a853" /> : <IconMicOff size={15} color="#ea4335" />}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeSidePanel === 'notes' && (
              <div style={{ flex: 1, padding: '16px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                <div style={{ marginBottom: '14px' }}>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button type="button" onClick={() => setNotesLanguage('English')} style={{ flex: 1, background: notesLanguage === 'English' ? '#2563eb' : '#282a2d', color: '#fff', border: notesLanguage === 'English' ? '1px solid #60a5fa' : '1px solid #3c4043', borderRadius: '6px', padding: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>English</button>
                    <button type="button" onClick={() => setNotesLanguage('Urdu')} style={{ flex: 1, background: notesLanguage === 'Urdu' ? '#2563eb' : '#282a2d', color: '#fff', border: notesLanguage === 'Urdu' ? '1px solid #60a5fa' : '1px solid #3c4043', borderRadius: '6px', padding: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>اردو</button>
                  </div>
                </div>

                <div style={{ background: isTakingNotes ? 'rgba(37,99,235,0.15)' : '#18191c', border: isTakingNotes ? '1px solid #3b82f6' : '1px solid #3c4043', borderRadius: '10px', padding: '10px 12px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: isTakingNotes ? '#10b981' : '#64748b' }} />
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#e8eaed' }}>{isTakingNotes ? 'Live Recording' : 'Recording Idle'}</span>
                    </div>
                    <button type="button" onClick={isTakingNotes ? stopTakingNotes : startTakingNotes} style={{ background: isTakingNotes ? '#ea4335' : '#2563eb', color: '#fff', border: 'none', borderRadius: '20px', padding: '6px 14px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                      {isTakingNotes ? '⏸ Pause' : '▶ Start'}
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: '12px' }}>
                  <div style={{ fontSize: '11.5px', color: '#9aa0a6', marginBottom: '6px', fontWeight: 600 }}>Quick Topics:</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {['Roadmap & Goals', 'Key Decisions', 'Strategic Priorities', 'Bug Fixes', 'Task Delegation', 'Timeline'].map(preset => (
                      <button key={preset} type="button" onClick={() => addPresetTopic(preset)} style={{ background: '#25262a', border: '1px solid #3c4043', borderRadius: '12px', padding: '4px 10px', color: '#e2e8f0', fontSize: '11px', cursor: 'pointer' }}>+ {preset}</button>
                    ))}
                  </div>
                </div>

                <form onSubmit={addManualPoint} style={{ display: 'flex', gap: '6px', marginBottom: '12px' }}>
                  <input type="text" value={manualNoteInput} onChange={e => setManualNoteInput(e.target.value)} placeholder="Add a point..." style={{ flex: 1, background: '#141518', border: '1px solid #3c4043', borderRadius: '8px', padding: '8px 12px', color: '#fff', fontSize: '12px', outline: 'none' }} />
                  <button type="submit" style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: '8px', padding: '8px 14px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>+ Add</button>
                </form>

                <div style={{ marginBottom: '12px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#e8eaed', marginBottom: '6px' }}>Captured Points ({transcribedNotes.length})</div>
                  <div style={{ maxHeight: '140px', overflowY: 'auto', background: '#141518', borderRadius: '8px', border: '1px solid #2d2f34', padding: '8px 10px' }}>
                    {transcribedNotes.length === 0 ? (
                      <div style={{ fontSize: '11.5px', color: '#80868b', fontStyle: 'italic' }}>No points yet.</div>
                    ) : transcribedNotes.map((pt, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '12px', color: '#e3e3e3', paddingBottom: '4px', borderBottom: i < transcribedNotes.length - 1 ? '1px solid #282a2d' : 'none' }}>
                        <span>• {pt}</span>
                        <button type="button" onClick={() => removePoint(i)} style={{ background: 'transparent', border: 'none', color: '#9aa0a6', fontSize: '11px', cursor: 'pointer' }}>✕</button>
                      </div>
                    ))}
                  </div>
                </div>

                <button type="button" onClick={generateMoMNow} disabled={isGeneratingMoM} style={{ background: isGeneratingMoM ? '#5f6368' : '#2563eb', color: '#fff', border: 'none', borderRadius: '24px', padding: '11px 20px', fontSize: '13px', fontWeight: 600, cursor: isGeneratingMoM ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginBottom: '16px' }}>
                  <IconSparkles size={16} />
                  <span>{isGeneratingMoM ? 'Generating...' : 'Generate MoM'}</span>
                </button>

                {generatedMoM && (
                  <div style={{ background: '#141517', borderRadius: '12px', padding: '14px', border: '1px solid #3c4043' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <strong style={{ fontSize: '13px', color: '#8ab4f8' }}>Generated MoM</strong>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button type="button" onClick={() => { navigator.clipboard.writeText(generatedMoM); flash('Copied!'); }} style={{ background: '#25262a', border: '1px solid #444746', borderRadius: '6px', padding: '4px 8px', color: '#e8eaed', fontSize: '11px', cursor: 'pointer' }}>Copy</button>
                        <button type="button" onClick={() => exportNotesToPdf({ title: room.title || 'Meeting', roomCode: room.roomCode, notes: generatedMoM, participants: [myDisplayName, ...remotePeers.map(p => p.name)] })} style={{ background: '#25262a', border: '1px solid #444746', borderRadius: '6px', padding: '4px 8px', color: '#e8eaed', fontSize: '11px', cursor: 'pointer' }}>PDF</button>
                      </div>
                    </div>
                    <div style={{ fontSize: '12px', color: '#e3e3e3', lineHeight: 1.5, maxHeight: '300px', overflowY: 'auto', whiteSpace: 'pre-wrap', background: '#0d0e11', padding: '10px', borderRadius: '8px' }}>{generatedMoM}</div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom dock */}
      <div style={{ height: '76px', background: '#1a1b1e', borderTop: '1px solid #2d2f34', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px', flexShrink: 0, zIndex: 40, position: 'relative' }}>
        {showEmojiPicker && (
          <div style={{ position: 'absolute', bottom: '86px', left: '50%', transform: 'translateX(-50%)', background: 'rgba(28,29,33,0.96)', border: '1px solid #3c4043', borderRadius: '32px', padding: '8px 14px', display: 'flex', alignItems: 'center', gap: '8px', zIndex: 60 }}>
            {['💖','👍','👏','😂','🎉','😮','🔥','💯'].map(emoji => (
              <button key={emoji} type="button" onClick={() => { triggerReaction(emoji); setShowEmojiPicker(false); }} style={{ background: 'transparent', border: 'none', fontSize: '24px', cursor: 'pointer', padding: '4px' }}>{emoji}</button>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px' }}>
          <span style={{ fontSize: '13px', fontWeight: 600, color: '#f1f3f4' }}>{formatTimer(callDuration)}</span>
          <span style={{ color: '#5f6368' }}>|</span>
          <span style={{ fontSize: '11.5px', color: '#8ab4f8', background: '#282a2d', padding: '3px 8px', borderRadius: '6px' }}>{room.roomCode}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button type="button" onClick={toggleMic} style={{ width: '44px', height: '44px', borderRadius: '50%', background: isMicMuted ? '#ea4335' : '#3c4043', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {isMicMuted ? <IconMicOff size={19} /> : <IconMic size={19} />}
          </button>
          <button type="button" onClick={toggleCam} style={{ width: '44px', height: '44px', borderRadius: '50%', background: isCamOff ? '#ea4335' : '#3c4043', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {isCamOff ? <IconCameraOff size={19} /> : <IconCamera size={19} />}
          </button>
          <button type="button" onClick={flipCamera} disabled={isFlippingCam} style={{ width: '44px', height: '44px', borderRadius: '50%', background: facingMode === 'environment' ? '#059669' : '#3c4043', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <IconFlipCamera size={19} />
          </button>
          <button type="button" onClick={toggleScreenShare} style={{ width: '44px', height: '44px', borderRadius: '50%', background: isScreenSharing ? '#2563eb' : '#3c4043', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <IconScreen size={19} />
          </button>
          <button type="button" onClick={() => setShowEmojiPicker(prev => !prev)} style={{ width: '44px', height: '44px', borderRadius: '50%', background: showEmojiPicker ? '#2563eb' : '#3c4043', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <IconSmile size={19} />
          </button>
          <button type="button" onClick={toggleRaiseHand} style={{ width: '44px', height: '44px', borderRadius: '50%', background: isHandRaised ? '#f59e0b' : '#3c4043', color: isHandRaised ? '#000' : '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <IconHand size={19} color={isHandRaised ? '#000' : '#fff'} />
          </button>
          <button type="button" onClick={() => { setActiveSidePanel(prev => prev === 'chat' ? 'none' : 'chat'); setUnreadChatCount(0); }} style={{ height: '44px', padding: '0 14px', borderRadius: '22px', background: activeSidePanel === 'chat' ? '#2563eb' : '#3c4043', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, position: 'relative' }}>
            <IconChat size={17} /><span>Chat</span>
            {unreadChatCount > 0 && <span style={{ background: '#ef4444', color: '#fff', fontSize: '10px', fontWeight: 700, borderRadius: '10px', padding: '1px 5px' }}>{unreadChatCount}</span>}
          </button>
          <button type="button" onClick={() => setActiveSidePanel(prev => prev === 'notes' ? 'none' : 'notes')} style={{ height: '44px', padding: '0 14px', borderRadius: '22px', background: activeSidePanel === 'notes' ? '#2563eb' : isTakingNotes ? 'rgba(37,99,235,0.25)' : '#3c4043', border: isTakingNotes ? '1px solid #3b82f6' : 'none', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
            <IconSparkles size={17} /><span>{isTakingNotes ? 'Recording' : 'AI Notes'}</span>
          </button>
          <button
            type="button"
            onClick={handleLeaveCall}
            title={isActualHost ? 'End meeting for everyone' : 'Leave the meeting'}
            style={{
              height: '44px',
              padding: '0 18px',
              borderRadius: '22px',
              background: '#ea4335',
              color: '#fff',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '13px',
              fontWeight: 700,
            }}
          >
            <IconPhoneOff size={17} /><span>{isActualHost ? 'End for All' : 'Leave'}</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '180px', justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => setActiveSidePanel(prev => prev === 'participants' ? 'none' : 'participants')} style={{ height: '38px', padding: '0 12px', borderRadius: '19px', background: activeSidePanel === 'participants' ? '#2563eb' : '#282a2d', border: '1px solid #3c4043', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600 }}>
            <IconUsers size={16} /><span>People ({1 + visibleRemotePeers.length})</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function RemoteTile({ peer, onPlayBlocked }: { peer: RemotePeer; onPlayBlocked: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Video — safe to hide when there's no live video track
  useEffect(() => {
    if (!videoRef.current || !peer.stream) return;
    videoRef.current.srcObject = peer.stream;
    const p = videoRef.current.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }, [peer.stream]);

  // Audio — ALWAYS mounted, NEVER display:none, decoupled entirely from video visibility.
  // Fixes: Chrome suspends audio on a <video> element that gets display:none, which was
  // happening whenever hasVideo was false and killing remote audio.
  useEffect(() => {
    if (!audioRef.current || !peer.stream) return;
    audioRef.current.srcObject = peer.stream; // <audio> ignores video tracks automatically

    const hasAudio = peer.stream.getAudioTracks().some(t => t.readyState === 'live');
    if (!hasAudio) return;

    const p = audioRef.current.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        // NotAllowedError = autoplay blocked. Other errors are unrelated.
        if (err?.name === 'NotAllowedError') {
          onPlayBlocked();
        } else {
          console.warn('Remote audio play error (not autoplay):', err);
        }
      });
    }
  }, [peer.stream, onPlayBlocked]);

  const initials = peer.name
    .trim()
    .split(/\s+/)
    .map(p => p[0] || '')
    .join('')
    .substring(0, 2)
    .toUpperCase() || '??';

  const hasVideo = peer.stream?.getVideoTracks().some(t => t.enabled && t.readyState === 'live');

  return (
    <div
      style={{
        position: 'relative',
        minHeight: '200px',
        width: '100%',
        height: '100%',
        background: '#1a1b1e',
        borderRadius: '12px',
        overflow: 'hidden',
        border: peer.isSpeaking ? '2.5px solid #10b981' : '1px solid #2d2f34',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {peer.isSpeaking && (
        <div style={{ position: 'absolute', top: '12px', left: '12px', background: 'rgba(16,185,129,0.95)', color: '#fff', padding: '3px 9px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, zIndex: 26 }}>
          ● {peer.name} Speaking
        </div>
      )}
      <video ref={videoRef} autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', display: hasVideo ? 'block' : 'none' }} />
      <audio ref={audioRef} autoPlay style={{ display: 'none' }} />
      {!hasVideo && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
          <div style={{ width: '72px', height: '72px', borderRadius: '50%', background: 'linear-gradient(135deg,#059669,#7c3aed)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', fontWeight: 700 }}>{initials}</div>
          <span style={{ fontSize: '13px', color: '#e3e3e3', fontWeight: 600 }}>{peer.name}</span>
        </div>
      )}
      <div style={{ position: 'absolute', bottom: '12px', left: '12px', background: 'rgba(15,17,23,0.85)', padding: '5px 10px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '6px', color: '#fff', fontSize: '12px', fontWeight: 600, zIndex: 10 }}>
        <span>{peer.name}</span>
        {peer.isMicEnabled ? (
          <IconMic size={13} color="#34a853" />
        ) : (
          <IconMicOff size={13} color="#ea4335" />
        )}
      </div>
      {peer.hasHandRaised && (
        <div style={{ position: 'absolute', top: '12px', right: '12px', background: '#f59e0b', color: '#000', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700 }}>
          ✋ {peer.name}
        </div>
      )}
    </div>
  );
}

function ScreenShareTile({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    ref.current.play().catch(() => {});
  }, [stream]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000' }}
    />
  );
}