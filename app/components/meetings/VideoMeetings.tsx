'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MeetingRoom } from '@/app/types/hrm';
import { NativeWebRtcRoom } from '@/app/components/meetings/NativeWebRtcRoom';
import { exportNotesToPdf } from '@/app/lib/meetingPdf';
import { ErrorBoundary } from '@/app/components/common/ErrorBoundary';

interface SessionUser {
  role?: string;
  name?: string;
  email?: string;
  code?: string;
  designation?: string;
}

interface ScheduledMeeting {
  id: string;
  topic: string;
  timeStr: string;
  meetingCode: string;
  host: string;
  isToday?: boolean;
}

export interface CallRecord {
  id: string;
  name: string;
  roleOrPhone: string;
  avatarBg: string;
  type: 'incoming' | 'outgoing' | 'missed';
  time: string;
  date: string;
  duration?: string;
  roomCode: string;
}

export interface CompanyContact {
  id: string;
  code: string;
  name: string;
  username: string;
  email: string;
  role: string;
  department: string;
  company: string;
  phone?: string;
  status: 'Available' | 'In a meeting' | 'Busy';
  statusColor: string;
  avatarBg: string;
}

export const REAL_REGISTERED_EMPLOYEES: CompanyContact[] = [];

export interface StructuredItem {
  text: string;
  owner?: string | null;
  deadline?: string | null;
  priority?: string | null;
}

export interface MeetingNoteRecord {
  id: string;
  meetingTitle: string;
  roomCode: string;
  date: string;
  time: string;
  duration?: string;
  participants: string[];
  notes: string;
  language: 'English' | 'Urdu';
  summary?: string;
  discussionTopics?: (string | StructuredItem)[];
  decisions?: (string | StructuredItem)[];
  decisionTexts?: string[];
  actionItems?: (string | StructuredItem)[];
  actionTexts?: string[];
  nextSteps?: (string | StructuredItem)[];
  nextStepTexts?: string[];
  savedToDb?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export const DEFAULT_SAVED_NOTES: MeetingNoteRecord[] = [];

export function VideoMeetings({
  session,
  flash: externalFlash,
}: {
  session?: SessionUser;
  flash?: (msg: string) => void;
}) {
  const [navTab, setNavTab] = useState<'meetings' | 'scheduler' | 'calls' | 'notes'>('meetings');

  const [activeRoom, setActiveRoom] = useState<MeetingRoom | null>(null);
  const [callDuration, setCallDuration] = useState(0);
  const durationTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [joinInput, setJoinInput] = useState('');
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [createdShareLink, setCreatedShareLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [callsSearch, setCallsSearch] = useState('');
  const [callFilter, setCallFilter] = useState<'all' | 'missed'>('all');
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false);
  const searchDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (searchDropdownRef.current && !searchDropdownRef.current.contains(e.target as Node)) {
        setIsSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const meetingParam = params.get('meeting');
      if (meetingParam) {
        const clean = meetingParam.trim().toLowerCase();
        setActiveRoom({
          id: `param-${Date.now()}`,
          title: `Meeting: ${clean.toUpperCase()}`,
          roomCode: clean,
          department: 'Connected Call',
          hostName: session?.name || 'Participant',
          hostRole: 'employee',
          createdAt: new Date().toISOString().split('T')[0],
          _isCreator: false,
        });
      }
    }
  }, [session?.name]);

  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'audio' | 'video' | 'history'>('audio');

  const [audioInputDevices, setAudioInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoInputDevices, setVideoInputDevices] = useState<MediaDeviceInfo[]>([]);

  const [selectedMicrophone, setSelectedMicrophone] = useState<string>('');
  const [selectedSpeaker, setSelectedSpeaker] = useState<string>('');
  const [selectedCamera, setSelectedCamera] = useState<string>('');
  const [hasDevicePermission, setHasDevicePermission] = useState<boolean>(false);
  const [isTestingAudio, setIsTestingAudio] = useState<boolean>(false);
  const [micVolumeLevel, setMicVolumeLevel] = useState<number>(0);
  const [autoDeleteSetting, setAutoDeleteSetting] = useState<string>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return localStorage.getItem('funtash_meet_autodelete') || 'Never';
      }
    } catch {}
    return 'Never';
  });

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const [registeredContacts, setRegisteredContacts] = useState<CompanyContact[]>(REAL_REGISTERED_EMPLOYEES);
  const [selectedDialContact, setSelectedDialContact] = useState<CompanyContact | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function loadLiveEmployees() {
      try {
        const res = await fetch('/api/employees', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { employees?: any[] };
        if (data && Array.isArray(data.employees) && data.employees.length > 0) {
          const tones = ['#2563eb', '#8b5cf6', '#059669', '#ea580c', '#e11d48', '#0284c7', '#7c3aed'];
          const mapped: CompanyContact[] = data.employees.map((emp: any, idx: number) => {
            const isGrapes = (emp.company_name || '').toLowerCase().includes('grape');
            const isFuntash = (emp.company_name || '').toLowerCase().includes('funtash');
            const companyTitle = emp.company_name || 'Not configured';
            const domain = isGrapes
              ? 'grapetechnologies.co'
              : isFuntash
              ? 'funtashtech.com'
              : (emp.company_name || 'company').toLowerCase().replace(/[^a-z0-9]+/g, '') + '.local';
            const username = emp.working_email || emp.personal_email || `${emp.full_name.toLowerCase().replace(/\s+/g, '.')}@${domain}`;
            return {
              id: `emp-${emp.id || idx}`,
              code: emp.employee_code || (emp.id ? `EMP-${String(emp.id).padStart(4, '0')}` : `EMP-${String(idx + 1).padStart(4, '0')}`),
              name: emp.full_name,
              username: username,
              email: username,
              role: emp.designation || (isGrapes ? 'Product Specialist' : isFuntash ? 'Software Engineer' : 'Staff Member'),
              department: companyTitle,
              company: companyTitle,
              phone: emp.phone || '',
              status: emp.status === 'inactive' ? 'Busy' : 'Available',
              statusColor: emp.status === 'inactive' ? '#ef4444' : '#10b981',
              avatarBg: tones[idx % tones.length],
            };
          });
          if (isMounted && mapped.length > 0) {
            setRegisteredContacts(mapped);
          }
        }
      } catch {
        // use default registered employees
      }
    }
    loadLiveEmployees();
    return () => {
      isMounted = false;
    };
  }, []);

  const [callHistory, setCallHistory] = useState<CallRecord[]>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = localStorage.getItem('funtash_meet_call_history');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const sanitized = parsed.filter(
              c =>
                c.name !== 'Lead Architect' &&
                c.name !== 'HR Administrator' &&
                c.name !== 'Sarah Jenkins' &&
                c.name !== 'Alex Rivera' &&
                !['call-1', 'call-2', 'call-3', 'call-4'].includes(c.id)
            );
            return sanitized;
          }
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem('funtash_meet_call_history', JSON.stringify(callHistory));
      }
    } catch {}
  }, [callHistory]);

  const filteredCalls = useMemo(() => {
    return callHistory.filter(call => {
      if (callFilter === 'missed' && call.type !== 'missed') return false;
      if (callsSearch.trim()) {
        const q = callsSearch.toLowerCase();
        return (
          call.name.toLowerCase().includes(q) ||
          call.roleOrPhone.toLowerCase().includes(q) ||
          call.roomCode.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [callHistory, callFilter, callsSearch]);

  const filteredContacts = useMemo(() => {
    if (!callsSearch.trim()) return registeredContacts;
    const q = callsSearch.toLowerCase().trim();
    return registeredContacts.filter(
      c =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        (c.phone && c.phone.includes(q))
    );
  }, [registeredContacts, callsSearch]);

  const [meetingsList, setMeetingsList] = useState<ScheduledMeeting[]>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = localStorage.getItem('funtash_meet_scheduled_meetings');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const sanitized = parsed.filter(m => !['m-1', 'm-2'].includes(m.id));
            return sanitized;
          }
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem('funtash_meet_scheduled_meetings', JSON.stringify(meetingsList));
      }
    } catch {}
  }, [meetingsList]);

  const [showGeminiNotesCard, setShowGeminiNotesCard] = useState<boolean>(false);
  const [isTakingNotes, setIsTakingNotes] = useState<boolean>(false);
  const [notesLanguage, setNotesLanguage] = useState<'English' | 'Urdu'>('English');
  const [notesSentToHost, setNotesSentToHost] = useState<boolean>(true);
  const [showMoreNotesSettings, setShowMoreNotesSettings] = useState<boolean>(false);
  const [transcribedNotes, setTranscribedNotes] = useState<string[]>([]);
  const [currentLiveSpeech, setCurrentLiveSpeech] = useState<string>('');
  const [generatedMoM, setGeneratedMoM] = useState<string>('');
  const [showNotesSummaryModal, setShowNotesSummaryModal] = useState<boolean>(false);
  const [isGeneratingMoM, setIsGeneratingMoM] = useState<boolean>(false);
  const recognitionRef = useRef<any>(null);

  const [notesHistory, setNotesHistory] = useState<MeetingNoteRecord[]>([]);
  const [notesLoading, setNotesLoading] = useState(true);

  // Initial load: fetch all notes from D1 once on mount
  useEffect(() => {
    let isMounted = true;
    fetch('/api/meetings/notes')
      .then(res => res.json())
      .then((data: any) => {
        if (isMounted && data?.notes && Array.isArray(data.notes)) {
          setNotesHistory(data.notes);
        }
      })
      .catch(err => console.warn('Could not load meeting notes:', err))
      .finally(() => {
        if (isMounted) setNotesLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // FIX A — Refetch notes when the AI Notes tab becomes visible
  useEffect(() => {
    if (navTab !== 'notes') return;
    let mounted = true;
    fetch('/api/meetings/notes')
      .then(res => res.json())
      .then((data: any) => {
        if (mounted && data?.notes && Array.isArray(data.notes)) {
          setNotesHistory(data.notes);
        }
      })
      .catch(err => console.warn('Could not refresh meeting notes:', err));
    return () => {
      mounted = false;
    };
  }, [navTab]);

  // FIX B — Refresh notes when a live broadcast says new notes were saved
  useEffect(() => {
    const handleRefresh = () => {
      fetch('/api/meetings/notes')
        .then(res => res.json())
        .then((data: any) => {
          if (data?.notes && Array.isArray(data.notes)) {
            setNotesHistory(data.notes);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('funtash-notes-updated', handleRefresh);
    return () => window.removeEventListener('funtash-notes-updated', handleRefresh);
  }, []);

  const [notesSearch, setNotesSearch] = useState('');
  const [selectedNoteModal, setSelectedNoteModal] = useState<MeetingNoteRecord | null>(null);

  const filteredNotes = useMemo(() => {
    if (!notesSearch.trim()) return notesHistory;
    const q = notesSearch.toLowerCase();
    return notesHistory.filter(
      n =>
        n.meetingTitle.toLowerCase().includes(q) ||
        n.roomCode.toLowerCase().includes(q) ||
        n.notes.toLowerCase().includes(q) ||
        n.participants.some(p => p.toLowerCase().includes(q))
    );
  }, [notesHistory, notesSearch]);

  const [schedulerAttendees, setSchedulerAttendees] = useState<string[]>([]);
  const [scheduleDateStr, setScheduleDateStr] = useState<string>(() => new Date().toISOString().split('T')[0]);

  const [scheduleTopic, setScheduleTopic] = useState('');
  const [scheduleTime, setScheduleTime] = useState('14:00');
  const [scheduleDuration, setScheduleDuration] = useState('30 mins');

  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [showCalendarPopup, setShowCalendarPopup] = useState<boolean>(false);
  const [popupMonthOffset, setPopupMonthOffset] = useState<number>(0);

  const weekDays = useMemo(() => {
    const now = new Date();
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1);
    const baseMonday = new Date(now.getFullYear(), now.getMonth(), diff + weekOffset * 7);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(baseMonday.getFullYear(), baseMonday.getMonth(), baseMonday.getDate() + i);
      days.push({
        name: d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(),
        dateNum: d.getDate(),
        isToday: d.toDateString() === new Date().toDateString(),
        isSelected: d.toDateString() === selectedDate.toDateString(),
        fullDate: d,
      });
    }
    return days;
  }, [weekOffset, selectedDate]);

  const selectedDayName = selectedDate.toLocaleDateString('en-US', { weekday: 'short' });
  const selectedDayNum = selectedDate.getDate();
  const selectedMonthName = selectedDate.toLocaleDateString('en-US', { month: 'short' });

  const popupDate = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + popupMonthOffset);
    return d;
  }, [popupMonthOffset]);

  const popupMonthLabel = popupDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const popupCalendarDays = useMemo(() => {
    const year = popupDate.getFullYear();
    const month = popupDate.getMonth();

    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    let startDay = firstDayOfMonth.getDay() - 1;
    if (startDay === -1) startDay = 6;

    const days = [];

    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startDay - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      days.push({
        dateNum: d.getDate(),
        isCurrentMonth: false,
        fullDate: d,
        isSelected: d.toDateString() === selectedDate.toDateString(),
        isToday: d.toDateString() === new Date().toDateString(),
      });
    }

    for (let i = 1; i <= lastDayOfMonth.getDate(); i++) {
      const d = new Date(year, month, i);
      days.push({
        dateNum: i,
        isCurrentMonth: true,
        fullDate: d,
        isSelected: d.toDateString() === selectedDate.toDateString(),
        isToday: d.toDateString() === new Date().toDateString(),
      });
    }

    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const d = new Date(year, month + 1, i);
      days.push({
        dateNum: i,
        isCurrentMonth: false,
        fullDate: d,
        isSelected: d.toDateString() === selectedDate.toDateString(),
        isToday: d.toDateString() === new Date().toDateString(),
      });
    }

    return days;
  }, [popupDate, selectedDate]);

  const flash = (msg: string) => {
    if (externalFlash) externalFlash(msg);
  };

  const refreshDevices = async (requestPerm = false) => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return;
    try {
      if (requestPerm) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        setHasDevicePermission(true);
        stream.getTracks().forEach(t => t.stop());
      }

      const all = await navigator.mediaDevices.enumerateDevices();
      const audios = all.filter(d => d.kind === 'audioinput');
      const speakers = all.filter(d => d.kind === 'audiooutput');
      const videos = all.filter(d => d.kind === 'videoinput');

      setAudioInputDevices(audios);
      setAudioOutputDevices(speakers);
      setVideoInputDevices(videos);

      if (audios.some(a => a.label)) {
        setHasDevicePermission(true);
      }

      if (!selectedMicrophone && audios.length > 0) {
        setSelectedMicrophone(audios[0].deviceId);
      }
      if (!selectedSpeaker && speakers.length > 0) {
        setSelectedSpeaker(speakers[0].deviceId);
      }
      if (!selectedCamera && videos.length > 0) {
        setSelectedCamera(videos[0].deviceId);
      }
    } catch (err) {
      console.warn('Media devices error or permission prompt:', err);
    }
  };

  useEffect(() => {
    if (showSettingsModal) {
      refreshDevices();
    }
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
      const handleDeviceChange = () => refreshDevices();
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      return () => navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
    }
  }, [showSettingsModal]);

  useEffect(() => {
    if (showSettingsModal && settingsTab === 'audio' && hasDevicePermission) {
      let active = true;
      let stream: MediaStream | null = null;
      let ctx: AudioContext | null = null;

      const startMicMeter = async () => {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: selectedMicrophone ? { deviceId: { exact: selectedMicrophone } } : true,
            video: false,
          });
          micStreamRef.current = stream;
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (!AudioCtx) return;
          ctx = new AudioCtx();
          audioContextRef.current = ctx;

          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);

          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const update = () => {
            if (!active) return;
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i++) {
              sum += dataArray[i];
            }
            const avg = sum / dataArray.length;
            setMicVolumeLevel(Math.min(100, Math.round(avg * 1.8)));
            animFrameRef.current = requestAnimationFrame(update);
          };
          update();
        } catch (err) {
          console.warn('Mic meter start error:', err);
        }
      };

      startMicMeter();

      return () => {
        active = false;
        if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
        if (stream) stream.getTracks().forEach(t => t.stop());
        if (ctx && ctx.state !== 'closed') ctx.close();
      };
    }
  }, [showSettingsModal, settingsTab, hasDevicePermission, selectedMicrophone]);

  useEffect(() => {
    if (showSettingsModal && settingsTab === 'video' && hasDevicePermission) {
      let stream: MediaStream | null = null;
      const startCamPreview = async () => {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: selectedCamera ? { deviceId: { exact: selectedCamera } } : true,
            audio: false,
          });
          previewStreamRef.current = stream;
          if (previewVideoRef.current) {
            previewVideoRef.current.srcObject = stream;
          }
        } catch (err) {
          console.warn('Camera preview error:', err);
        }
      };

      startCamPreview();

      return () => {
        if (stream) stream.getTracks().forEach(t => t.stop());
        if (previewVideoRef.current) previewVideoRef.current.srcObject = null;
      };
    }
  }, [showSettingsModal, settingsTab, hasDevicePermission, selectedCamera]);

  const testSpeaker = () => {
    try {
      setIsTestingAudio(true);
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) {
        setIsTestingAudio(false);
        return;
      }
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523.25, now);
      osc1.frequency.setValueAtTime(659.25, now + 0.2);

      gainNode.gain.setValueAtTime(0.18, now);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

      osc1.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc1.start(now);
      osc1.stop(now + 0.65);

      setTimeout(() => {
        setIsTestingAudio(false);
        ctx.close();
      }, 800);
    } catch (err) {
      console.warn('Audio test failed:', err);
      setIsTestingAudio(false);
    }
  };

  const handleDeleteAllHistory = () => {
    if (window.confirm('Permanently delete everything in your call history? This cannot be undone.')) {
      setCallHistory([]);
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.removeItem('funtash_meet_call_history');
        }
      } catch {}
      flash('Call history permanently deleted');
    }
  };

  const handleExportHistory = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(callHistory, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `funtash_call_history_${new Date().toISOString().split('T')[0]}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    flash('Call history exported successfully!');
  };

  const handleAutoDeleteChange = (val: string) => {
    setAutoDeleteSetting(val);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem('funtash_meet_autodelete', val);
      }
    } catch {}
    flash(`Auto-delete call history set to "${val}"`);
  };

  useEffect(() => {
    if (activeRoom) {
      setCallDuration(0);
      durationTimerRef.current = setInterval(() => {
        setCallDuration(prev => prev + 1);
      }, 1000);
    } else {
      if (durationTimerRef.current) clearInterval(durationTimerRef.current);
    }
    return () => {
      if (durationTimerRef.current) clearInterval(durationTimerRef.current);
    };
  }, [activeRoom]);

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const fallbackCopy = (text: string, customMsg?: string) => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
      flash(customMsg || 'Copied to clipboard!');
    } catch {
      flash('Could not copy automatically. Please copy manually.');
    }
  };

  const copyToClipboard = (text: string, customMsg?: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
        flash(customMsg || 'Meeting link copied to clipboard!');
      }).catch(() => {
        fallbackCopy(text, customMsg);
      });
    } else {
      fallbackCopy(text, customMsg);
    }
  };

  const logNewCall = (name: string, roleOrPhone: string, roomCode: string, avatarBg = '#2563eb') => {
    const newCall: CallRecord = {
      id: `call-${Date.now()}`,
      name,
      roleOrPhone,
      avatarBg,
      type: 'outgoing',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      date: 'Today',
      duration: 'In progress',
      roomCode,
    };
    setCallHistory(prev => [newCall, ...prev]);
  };

  // Clean synchronous startScheduledCall (no Zoom lookup)
  const startScheduledCall = (meetingCode: string, topic: string) => {
    const room: MeetingRoom = {
      id: `scheduled-${Date.now()}`,
      title: topic || 'Scheduled Meeting',
      roomCode: meetingCode,
      department: 'Scheduled Meeting',
      hostName: session?.name || 'Organizer',
      hostRole: 'employee',
      createdAt: new Date().toISOString().split('T')[0],
      _isCreator: true,
    };
    logNewCall(topic, 'Scheduled Video Meeting', meetingCode, '#2563eb');
    setActiveRoom(room);
  };

  // Clean startInstantMeeting (no Zoom)
  const startInstantMeeting = () => {
    setNewMenuOpen(false);
    const randomSuffix = Math.random().toString(36).substring(2, 6);
    const code = `funtash-meet-${randomSuffix}`;
    const room: MeetingRoom = {
      id: `instant-${Date.now()}`,
      title: `${session?.name || 'Staff'}'s Instant Meeting`,
      roomCode: code,
      department: 'Live Conference',
      hostName: session?.name || 'Host',
      hostRole: 'admin',
      createdAt: new Date().toISOString().split('T')[0],
      _isCreator: true,
    };
    logNewCall('Instant Meeting', 'Ad-hoc Conference', code, '#2563eb');
    setActiveRoom(room);
  };

  const createMeetingForLater = () => {
    setNewMenuOpen(false);
    const randomSuffix = `${Math.floor(100 + Math.random() * 900)}-${Math.floor(100 + Math.random() * 900)}`;
    const code = `ftm-${randomSuffix}`;
    const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://sites-project.funtash.workers.dev';
    const link = `${baseUrl}/?meeting=${code}`;
    setCreatedShareLink(link);
    setShowLinkModal(true);
  };

  // Clean handleJoinByInput (no Zoom lookup)
  const handleJoinByInput = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    let clean = joinInput.trim();
    if (clean.includes('meeting=')) {
      clean = clean.split('meeting=')[1].split('&')[0];
    }
    clean = clean.replace(/https?:\/\/[^/]+\//, '').trim().toLowerCase();
    if (!clean) return;

    const room: MeetingRoom = {
      id: `join-${Date.now()}`,
      title: clean.toUpperCase(),
      roomCode: clean,
      department: 'Connected Call',
      hostName: session?.name || 'Participant',
      hostRole: 'employee',
      createdAt: new Date().toISOString().split('T')[0],
      _isCreator: false,
    };
    logNewCall(clean.toUpperCase(), 'Direct Join via Code', clean, '#0284c7');
    setActiveRoom(room);
    setJoinInput('');
  };

  const startDirectCall = (name: string, roleOrPhone: string, avatarBg = '#2563eb', customCode?: string) => {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const code = customCode || `funtash-${slug}-${Math.floor(100 + Math.random() * 900)}`;
    logNewCall(name, roleOrPhone, code, avatarBg);
    const room: MeetingRoom = {
      id: `call-${Date.now()}`,
      title: `Call with ${name}`,
      roomCode: code,
      department: 'Direct Video Call',
      hostName: session?.name || 'You',
      hostRole: 'admin',
      createdAt: new Date().toISOString().split('T')[0],
      _isCreator: true,
    };
    setActiveRoom(room);
  };

  const restartTimeoutRef = useRef<any>(null);

  const cleanupSpeechRecognition = () => {
    if (restartTimeoutRef.current) {
      clearTimeout(restartTimeoutRef.current);
      restartTimeoutRef.current = null;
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
  };

  const initSpeechRecognition = () => {
    if (typeof window === 'undefined') return;
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    cleanupSpeechRecognition();

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang = notesLanguage === 'Urdu' ? 'ur-PK' : 'en-US';

      recognition.onresult = (event: any) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const transcriptChunk = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            const cleaned = transcriptChunk.trim();
            if (cleaned) {
              setTranscribedNotes(prev => {
                if (prev.length > 0 && prev[prev.length - 1].toLowerCase() === cleaned.toLowerCase()) {
                  return prev;
                }
                return [...prev, cleaned];
              });
            }
            setCurrentLiveSpeech('');
          } else {
            interim += transcriptChunk;
          }
        }
        if (interim) {
          setCurrentLiveSpeech(interim);
        }
      };

      recognition.onerror = (err: any) => {
        console.warn('Speech recognition warning:', err?.error);
        if (err?.error !== 'not-allowed') {
          if (restartTimeoutRef.current) clearTimeout(restartTimeoutRef.current);
          restartTimeoutRef.current = setTimeout(() => {
            initSpeechRecognition();
          }, 250);
        }
      };

      recognition.onend = () => {
        if (restartTimeoutRef.current) clearTimeout(restartTimeoutRef.current);
        restartTimeoutRef.current = setTimeout(() => {
          initSpeechRecognition();
        }, 200);
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch (e) {
      console.warn('Speech recognition error:', e);
      if (restartTimeoutRef.current) clearTimeout(restartTimeoutRef.current);
      restartTimeoutRef.current = setTimeout(() => {
        initSpeechRecognition();
      }, 500);
    }
  };

  const startTakingNotes = () => {
    setIsTakingNotes(true);
    flash(`✨ AI Notes Voice Engine active (${notesLanguage})`);
    initSpeechRecognition();
  };

  const stopTakingNotesAndGenerate = async () => {
    setIsTakingNotes(false);
    cleanupSpeechRecognition();

    setIsGeneratingMoM(true);
    setShowNotesSummaryModal(true);

    try {
      const finalNotes = [...transcribedNotes];
      if (currentLiveSpeech.trim()) {
        finalNotes.push(currentLiveSpeech.trim());
        setTranscribedNotes(finalNotes);
        setCurrentLiveSpeech('');
      }

      const allText = finalNotes.join('\n');
      const customApiKey = typeof window !== 'undefined' ? localStorage.getItem('funtash_gemini_api_key') || undefined : undefined;
      const customGroqKey = typeof window !== 'undefined' ? localStorage.getItem('funtash_groq_api_key') || undefined : undefined;
      const customOpenAiKey = typeof window !== 'undefined' ? localStorage.getItem('funtash_openai_api_key') || undefined : undefined;
      const customDeepgramKey = typeof window !== 'undefined' ? localStorage.getItem('funtash_deepgram_api_key') || undefined : undefined;

      const res = await fetch('/api/meetings/ai-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingTitle: activeRoom?.title || 'Funtash Video Meeting',
          meetingCode: activeRoom?.roomCode || 'meet-room',
          language: notesLanguage,
          transcript: allText || 'Team discussion covering project deliverables, operational goals, and sprint updates.',
          participants: [session?.name || 'Host', 'Team'],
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
        const newRecord: MeetingNoteRecord = data.record || {
          id: `mom-${Date.now()}`,
          meetingTitle: activeRoom?.title || 'Funtash Video Meeting',
          roomCode: activeRoom?.roomCode || 'meet-room',
          date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          duration: formatTimer(callDuration),
          participants: [session?.name || 'Host', 'Team'],
          notes: data.notes,
          language: notesLanguage,
          createdAt: new Date().toISOString(),
        };
        setNotesHistory(prev => {
          const filtered = prev.filter(p => p.roomCode !== newRecord.roomCode);
          const updated = [newRecord, ...filtered];
          try {
            localStorage.setItem('funtash_meeting_notes_history', JSON.stringify(updated));
          } catch {}
          return updated;
        });
        flash('AI Notes and MOM saved successfully.');
      } else {
        setGeneratedMoM('No notes generated.');
      }
    } catch {
      setGeneratedMoM('Failed to connect to AI notes service.');
    } finally {
      setIsGeneratingMoM(false);
    }
  };

  const handleLeaveCall = () => {
    if (isTakingNotes) {
      stopTakingNotesAndGenerate();
    }
    if (activeRoom) {
      const dur = formatTimer(callDuration);
      if (callDuration > 0) {
        setCallHistory(prev => {
          if (prev.length === 0) return prev;
          const updated = [...prev];
          if (updated[0] && updated[0].roomCode === activeRoom.roomCode) {
            updated[0] = {
              ...updated[0],
              duration: dur,
            };
          }
          return updated;
        });
      }
    }
    setActiveRoom(null);
    flash('Meeting ended');
  };

  const deleteCall = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCallHistory(prev => prev.filter(c => c.id !== id));
    flash('Call removed from history');
  };

  const clearAllHistory = () => {
    if (window.confirm('Are you sure you want to clear all call history?')) {
      setCallHistory([]);
      flash('Call history cleared');
    }
  };

  const handleScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleTopic.trim()) return;

    const slug = scheduleTopic.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 18);
    const code = `funtash-${slug}-${Math.floor(100 + Math.random() * 900)}`;

    const newMeeting: ScheduledMeeting = {
      id: `m-${Date.now()}`,
      topic: scheduleTopic.trim(),
      timeStr: `${scheduleTime} (${scheduleDuration})`,
      meetingCode: code,
      host: session?.name || 'Organizer',
      isToday: true,
    };

    setMeetingsList(prev => [newMeeting, ...prev]);
    setShowScheduleModal(false);
    setScheduleTopic('');
    flash(`Meeting "${newMeeting.topic}" scheduled!`);
  };

  useEffect(() => {
    const handleOutside = () => {
      setNewMenuOpen(false);
      setShowCalendarPopup(false);
    };
    if (newMenuOpen || showCalendarPopup) {
      window.addEventListener('click', handleOutside);
    }
    return () => window.removeEventListener('click', handleOutside);
  }, [newMenuOpen, showCalendarPopup]);

  const renderNotesSummaryModal = () => {
    if (!showNotesSummaryModal) return null;
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(6px)',
          zIndex: 99999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
        }}
        onClick={() => setShowNotesSummaryModal(false)}
      >
        <div
          style={{
            background: '#1e1f20',
            color: '#e3e3e3',
            borderRadius: '24px',
            border: '1px solid #3c4043',
            width: '680px',
            maxWidth: '95vw',
            maxHeight: '85vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
          }}
          onClick={e => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px', borderBottom: '1px solid #3c4043' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '20px' }}>✨</span>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: '#ffffff' }}>
                Funtash AI Meeting Notes &amp; Summary
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowNotesSummaryModal(false)}
              style={{ background: 'transparent', border: 'none', color: '#9aa0a6', fontSize: '20px', cursor: 'pointer' }}
            >
              ✕
            </button>
          </div>

          <div className="custom-meet-scrollbar" style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
            {isGeneratingMoM ? (
              <div style={{ textAlign: 'center', padding: '40px 20px' }}>
                <div style={{ fontSize: '32px', marginBottom: '14px' }}>✨</div>
                <h4 style={{ color: '#8ab4f8', margin: '0 0 8px' }}>Funtash AI is synthesizing meeting notes...</h4>
                <p style={{ color: '#9aa0a6', fontSize: '13px', margin: 0 }}>
                  Extracting key discussions and decisions.
                </p>
              </div>
            ) : (
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, fontSize: '14px', color: '#e3e3e3', fontFamily: 'system-ui, sans-serif' }}>
                {generatedMoM}
              </div>
            )}
          </div>

          {!isGeneratingMoM && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderTop: '1px solid #3c4043', background: '#282a2c' }}>
              <span style={{ fontSize: '12px', color: '#9aa0a6' }}>
                {notesLanguage} • Auto-synced to Funtash HRM
              </span>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => {
                    copyToClipboard(generatedMoM, 'Notes copied to clipboard!');
                  }}
                  style={{
                    background: '#3c4043',
                    color: '#e3e3e3',
                    border: 'none',
                    borderRadius: '20px',
                    padding: '8px 18px',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  📋 Copy Notes
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!generatedMoM) {
                      flash('No notes available to export');
                      return;
                    }
                    exportNotesToPdf({
                      title: activeRoom?.title || 'Funtash Video Meeting',
                      roomCode: activeRoom?.roomCode || 'funtash',
                      notes: generatedMoM,
                      duration: formatTimer(callDuration),
                      participants: [session?.name || 'Meeting Host'].filter(Boolean),
                    });
                    flash('Meeting notes downloaded as PDF!');
                  }}
                  style={{
                    background: '#a8c7fa',
                    color: '#041e49',
                    border: 'none',
                    borderRadius: '20px',
                    padding: '8px 20px',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Download PDF
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  if (activeRoom) {
    return (
      <ErrorBoundary
        fallbackTitle="Video Meeting Notice"
        onReset={() => setActiveRoom(null)}
      >
        <NativeWebRtcRoom
          room={activeRoom}
          session={session}
          flash={flash}
          onLeave={(durationSec, finalMoM) => {
            const dur = formatTimer(durationSec);
            if (finalMoM) {
              setGeneratedMoM(finalMoM);
              const newRec: MeetingNoteRecord = {
                id: `mom-${Date.now()}`,
                meetingTitle: activeRoom.title || 'Funtash Video Meeting',
                roomCode: activeRoom.roomCode,
                date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                duration: dur,
                participants: [session?.name || 'Organizer', 'Team Participant'],
                notes: finalMoM,
                language: notesLanguage,
                createdAt: new Date().toISOString(),
              };
              setNotesHistory(prev => {
                const idx = prev.findIndex(p => p.roomCode === activeRoom.roomCode);
                if (idx >= 0) {
                  const copy = [...prev];
                  copy[idx] = newRec;
                  return copy;
                }
                return [newRec, ...prev];
              });
            }
            if (durationSec > 0) {
              setCallHistory(prev => {
                if (prev.length === 0) return prev;
                const updated = [...prev];
                if (updated[0] && updated[0].roomCode === activeRoom.roomCode) {
                  updated[0] = {
                    ...updated[0],
                    duration: dur,
                  };
                }
                return updated;
              });
            }
            setActiveRoom(null);
            flash('Meeting ended');
          }}
        />
      </ErrorBoundary>
    );
  }

  return (
    <div
      style={{
        background: '#ffffff',
        borderRadius: '16px',
        border: '1px solid #e5e7eb',
        minHeight: 'calc(100vh - 60px)',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 4px 24px rgba(0, 0, 0, 0.03)',
        overflow: 'hidden',
      }}
    >
      <header
        style={{
          height: '68px',
          borderBottom: '1px solid #edf2f7',
          padding: '0 28px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#ffffff',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 8px rgba(37, 99, 235, 0.12)',
              border: '1px solid #e2e8f0',
              overflow: 'hidden',
              padding: '4px',
              flexShrink: 0,
            }}
          >
            <img
              src="/funtash-logo.png"
              alt="Funtash Logo"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
          <span style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span>Funtash</span>
            <span style={{ color: '#2563eb', fontWeight: 600 }}>Meet</span>
          </span>
        </div>

        {navTab === 'meetings' || navTab === 'scheduler' ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <form
              onSubmit={handleJoinByInput}
              style={{
                display: 'flex',
                alignItems: 'center',
                background: '#f1f5f9',
                borderRadius: '28px',
                padding: '4px 6px 4px 16px',
                border: '1px solid #e2e8f0',
                width: '320px',
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#64748b"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ marginRight: '8px', flexShrink: 0 }}
              >
                <rect x="2" y="4" width="20" height="16" rx="2" ry="2" />
                <line x1="6" y1="8" x2="6.01" y2="8" />
                <line x1="10" y1="8" x2="10.01" y2="8" />
                <line x1="14" y1="8" x2="14.01" y2="8" />
                <line x1="18" y1="8" x2="18.01" y2="8" />
                <line x1="6" y1="12" x2="6.01" y2="12" />
                <line x1="10" y1="12" x2="10.01" y2="12" />
                <line x1="14" y1="12" x2="14.01" y2="12" />
                <line x1="18" y1="12" x2="18.01" y2="12" />
                <line x1="7" y1="16" x2="17" y2="16" />
              </svg>

              <input
                type="text"
                placeholder="Enter a code or link"
                value={joinInput}
                onChange={e => setJoinInput(e.target.value)}
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  fontSize: '13.5px',
                  color: '#0f172a',
                }}
              />
              <button
                type="submit"
                disabled={!joinInput.trim()}
                style={{
                  background: joinInput.trim() ? '#2563eb' : 'transparent',
                  color: joinInput.trim() ? '#ffffff' : '#94a3b8',
                  border: 'none',
                  borderRadius: '20px',
                  padding: '6px 14px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: joinInput.trim() ? 'pointer' : 'default',
                  transition: 'all 0.15s ease',
                }}
              >
                Join
              </button>
            </form>

            <div style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setNewMenuOpen(prev => !prev);
                }}
                style={{
                  background: '#2563eb',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '24px',
                  padding: '8px 18px',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)',
                  transition: 'all 0.15s ease',
                }}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="23 7 16 12 23 17 23 7" />
                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                </svg>
                <span>+ New</span>
              </button>

              {newMenuOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: '46px',
                    right: 0,
                    width: '260px',
                    background: '#ffffff',
                    borderRadius: '12px',
                    boxShadow: '0 12px 36px rgba(0, 0, 0, 0.15)',
                    border: '1px solid #e2e8f0',
                    padding: '6px',
                    zIndex: 100,
                  }}
                  onClick={e => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={createMeetingForLater}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      padding: '10px 14px',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: '#1e293b',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#eff6ff')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                    </svg>
                    <span>Create a meeting for later</span>
                  </button>

                  <button
                    type="button"
                    onClick={startInstantMeeting}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      padding: '10px 14px',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: '#1e293b',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#eff6ff')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                    </svg>
                    <span>Start an instant meeting</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setNewMenuOpen(false);
                      setShowScheduleModal(true);
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      padding: '10px 14px',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: '#1e293b',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#eff6ff')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                    <span>Schedule a meeting</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div />
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            title="Help & Info"
            onClick={() => flash('Funtash Meet uses WebRTC HD secure encrypted rooms.')}
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </button>

          <button
            type="button"
            title="Settings"
            onClick={() => setShowSettingsModal(true)}
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      <div style={{ display: 'flex', flex: 1 }}>
        <aside
          style={{
            width: '88px',
            borderRight: '1px solid #f1f5f9',
            padding: '20px 8px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '20px',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={() => setNavTab('meetings')}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '6px',
              width: '100%',
            }}
          >
            <div
              style={{
                width: '56px',
                height: '32px',
                borderRadius: '16px',
                background: navTab === 'meetings' ? '#c2e7ff' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease',
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={navTab === 'meetings' ? '#001d35' : '#444746'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
                <circle cx="12" cy="15" r="1.5" fill={navTab === 'meetings' ? '#001d35' : '#444746'} />
              </svg>
            </div>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: navTab === 'meetings' ? 700 : 500,
                color: navTab === 'meetings' ? '#001d35' : '#444746',
                letterSpacing: '0.01em',
              }}
            >
              Meetings
            </span>
          </button>

          <button
            type="button"
            onClick={() => setNavTab('scheduler')}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '6px',
              width: '100%',
            }}
          >
            <div
              style={{
                width: '56px',
                height: '32px',
                borderRadius: '16px',
                background: navTab === 'scheduler' ? '#c2e7ff' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease',
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={navTab === 'scheduler' ? '#001d35' : '#444746'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: navTab === 'scheduler' ? 700 : 500,
                color: navTab === 'scheduler' ? '#001d35' : '#444746',
                letterSpacing: '0.01em',
              }}
            >
              Scheduler
            </span>
          </button>

          <button
            type="button"
            onClick={() => setNavTab('calls')}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '6px',
              width: '100%',
            }}
          >
            <div
              style={{
                width: '56px',
                height: '32px',
                borderRadius: '16px',
                background: navTab === 'calls' ? '#c2e7ff' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease',
              }}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke={navTab === 'calls' ? '#001d35' : '#444746'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
            </div>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: navTab === 'calls' ? 700 : 500,
                color: navTab === 'calls' ? '#001d35' : '#444746',
                letterSpacing: '0.01em',
              }}
            >
              Calls
            </span>
          </button>

          <button
            type="button"
            onClick={() => setNavTab('notes')}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '6px',
              width: '100%',
              position: 'relative',
            }}
          >
            <div
              style={{
                width: '56px',
                height: '32px',
                borderRadius: '16px',
                background: navTab === 'notes' ? '#c2e7ff' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease',
              }}
            >
              <span style={{ fontSize: '17px' }}>✨</span>
            </div>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: navTab === 'notes' ? 700 : 500,
                color: navTab === 'notes' ? '#001d35' : '#444746',
                letterSpacing: '0.01em',
              }}
            >
              AI Notes
            </span>
            {notesHistory.length > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: '-2px',
                  right: '14px',
                  background: '#2563eb',
                  color: '#ffffff',
                  fontSize: '10px',
                  fontWeight: 700,
                  borderRadius: '10px',
                  padding: '1px 5px',
                }}
              >
                {notesHistory.length}
              </span>
            )}
          </button>
        </aside>

        <main style={{ flex: 1, padding: '24px 36px', overflowY: 'auto', position: 'relative' }}>
          {navTab === 'meetings' ? (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '20px',
                  flexWrap: 'wrap',
                  gap: '16px',
                  position: 'relative',
                }}
              >
                <div style={{ position: 'relative' }}>
                  <div
                    onClick={e => {
                      e.stopPropagation();
                      setShowCalendarPopup(prev => !prev);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      cursor: 'pointer',
                      padding: '4px 8px',
                      borderRadius: '8px',
                      transition: 'background 0.15s ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <h2 style={{ fontSize: '20px', fontWeight: 600, color: '#1e293b', margin: 0 }}>
                      {selectedDayName} {selectedDayNum} {selectedMonthName}
                    </h2>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#444746" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                  </div>

                  {showCalendarPopup && (
                    <div
                      onClick={e => e.stopPropagation()}
                      style={{
                        position: 'absolute',
                        top: '42px',
                        left: 0,
                        width: '320px',
                        background: '#f0f4f9',
                        borderRadius: '24px',
                        boxShadow: '0 8px 30px rgba(0, 0, 0, 0.16)',
                        border: '1px solid #e1e7ee',
                        padding: '20px 22px',
                        zIndex: 200,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                        <span style={{ fontSize: '15px', fontWeight: 700, color: '#1f1f1f' }}>
                          {popupMonthLabel}
                        </span>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => setPopupMonthOffset(prev => prev - 1)}
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '50%',
                              border: 'none',
                              background: 'transparent',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#444746',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = '#e3e8ef')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            onClick={() => setPopupMonthOffset(prev => prev + 1)}
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '50%',
                              border: 'none',
                              background: 'transparent',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#444746',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = '#e3e8ef')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                          >
                            ›
                          </button>
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(7, 1fr)',
                          textAlign: 'center',
                          fontSize: '12px',
                          fontWeight: 600,
                          color: '#444746',
                          marginBottom: '10px',
                        }}
                      >
                        <span>M</span>
                        <span>T</span>
                        <span>W</span>
                        <span>T</span>
                        <span>F</span>
                        <span>S</span>
                        <span>S</span>
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(7, 1fr)',
                          gap: '4px 0',
                          textAlign: 'center',
                        }}
                      >
                        {popupCalendarDays.map((d, idx) => {
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setSelectedDate(d.fullDate);
                                const now = new Date();
                                const oneDay = 24 * 60 * 60 * 1000;
                                const dayDiff = Math.round((d.fullDate.getTime() - now.getTime()) / oneDay);
                                setWeekOffset(Math.floor(dayDiff / 7));
                                setShowCalendarPopup(false);
                              }}
                              style={{
                                height: '36px',
                                background: 'transparent',
                                border: 'none',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: 0,
                              }}
                            >
                              <div
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '50%',
                                  background: d.isSelected ? '#0b57d0' : 'transparent',
                                  color: d.isSelected
                                    ? '#ffffff'
                                    : d.isCurrentMonth
                                    ? '#1f1f1f'
                                    : '#8e918f',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: '12.5px',
                                  fontWeight: d.isSelected ? 700 : d.isToday ? 700 : 500,
                                }}
                              >
                                {d.dateNum}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setWeekOffset(prev => prev - 1)}
                    title="Previous week"
                    style={{
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      cursor: 'pointer',
                      color: '#475569',
                      fontSize: '16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#eff6ff')}
                    onMouseLeave={e => (e.currentTarget.style.background = '#f8fafc')}
                  >
                    ‹
                  </button>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    {weekDays.map(d => {
                      return (
                        <button
                          key={d.name + d.dateNum + d.fullDate.toISOString()}
                          type="button"
                          onClick={() => setSelectedDate(d.fullDate)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                            padding: '4px 8px',
                          }}
                        >
                          <span style={{ fontSize: '10px', color: d.isSelected ? '#2563eb' : '#64748b', fontWeight: d.isSelected ? 700 : 600 }}>
                            {d.name}
                          </span>
                          <div
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '50%',
                              background: d.isSelected ? '#2563eb' : d.isToday ? '#eff6ff' : 'transparent',
                              color: d.isSelected ? '#ffffff' : d.isToday ? '#2563eb' : '#1e293b',
                              border: d.isToday && !d.isSelected ? '1.5px solid #93c5fd' : 'none',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '13px',
                              fontWeight: d.isSelected || d.isToday ? 800 : 500,
                              transition: 'all 0.15s ease',
                            }}
                          >
                            {d.dateNum}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setWeekOffset(prev => prev + 1)}
                    title="Next week"
                    style={{
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      cursor: 'pointer',
                      color: '#475569',
                      fontSize: '16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#eff6ff')}
                    onMouseLeave={e => (e.currentTarget.style.background = '#f8fafc')}
                  >
                    ›
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                  gap: '20px',
                  marginBottom: '28px',
                }}
              >
                <div
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #bfdbfe',
                    borderRadius: '18px',
                    padding: '24px',
                    boxShadow: '0 4px 20px rgba(37, 99, 235, 0.08)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                      <div
                        style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '10px',
                          background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '18px',
                          boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)',
                        }}
                      >
                        📹
                      </div>
                      <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                        Start a Meeting
                      </h2>
                    </div>
                    <p style={{ margin: '0 0 18px', fontSize: '13px', color: '#64748b', lineHeight: 1.5 }}>
                      Host an instant video meeting with HD camera, microphone, screen sharing & Funtash AI Notes.
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={startInstantMeeting}
                      style={{
                        flex: 1,
                        background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '24px',
                        padding: '12px 20px',
                        fontSize: '13.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.transform = 'translateY(-1px)')}
                      onMouseLeave={e => (e.currentTarget.style.transform = 'translateY(0)')}
                    >
                      <span>🚀 Start Instant Meeting</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowScheduleModal(true)}
                      style={{
                        background: '#f8fafc',
                        color: '#334155',
                        border: '1px solid #cbd5e1',
                        borderRadius: '24px',
                        padding: '12px 18px',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      📅 Schedule
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: '18px',
                    padding: '24px',
                    boxShadow: '0 4px 20px rgba(15, 23, 42, 0.05)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                      <div
                        style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '10px',
                          background: 'linear-gradient(135deg, #0284c7, #0369a1)',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '18px',
                          boxShadow: '0 4px 12px rgba(2, 132, 199, 0.3)',
                        }}
                      >
                        🔗
                      </div>
                      <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                        Join a Meeting
                      </h2>
                    </div>
                    <p style={{ margin: '0 0 18px', fontSize: '13px', color: '#64748b', lineHeight: 1.5 }}>
                      Enter the meeting code or link shared by your team member to join their call.
                    </p>
                  </div>

                  <form onSubmit={handleJoinByInput} style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      placeholder="e.g. funtash-meet-7hcv"
                      value={joinInput}
                      onChange={e => setJoinInput(e.target.value)}
                      style={{
                        flex: 1,
                        background: '#f8fafc',
                        border: '1px solid #cbd5e1',
                        borderRadius: '24px',
                        padding: '11px 16px',
                        fontSize: '13px',
                        color: '#0f172a',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="submit"
                      disabled={!joinInput.trim()}
                      style={{
                        background: joinInput.trim() ? '#0284c7' : '#94a3b8',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '24px',
                        padding: '11px 22px',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: joinInput.trim() ? 'pointer' : 'default',
                        boxShadow: joinInput.trim() ? '0 2px 10px rgba(2, 132, 199, 0.3)' : 'none',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      Join Meeting
                    </button>
                  </form>
                </div>
              </div>

              <div
                style={{
                  background: '#dbeafe',
                  borderRadius: '28px',
                  padding: '12px 24px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '40px',
                  border: '1px solid #bfdbfe',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      background: '#2563eb',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#ffffff',
                      flexShrink: 0,
                    }}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <rect x="9" y="11" width="6" height="5" rx="1" fill="currentColor" />
                      <path d="M10 11V9a2 2 0 1 1 4 0v2" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  </div>
                  <div>
                    <strong style={{ fontSize: '13.5px', color: '#1e3a8a', display: 'block' }}>
                      Your meeting is safe
                    </strong>
                    <span style={{ fontSize: '12px', color: '#3b82f6' }}>
                      No one can join a meeting unless invited or admitted by the host
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sites-project.funtash.workers.dev';
                    copyToClipboard(`${origin}/?meeting=ftm-${session?.name ? session.name.toLowerCase().replace(/[^a-z0-9]/g, '') : 'team'}`);
                  }}
                  style={{
                    background: 'rgba(255, 255, 255, 0.85)',
                    border: '1px solid #93c5fd',
                    borderRadius: '20px',
                    padding: '6px 16px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: '#1d4ed8',
                    cursor: 'pointer',
                  }}
                >
                  {copiedLink ? '✓ Link Copied' : 'Learn more'}
                </button>
              </div>

              {meetingsList.length > 0 ? (
                <div style={{ maxWidth: '680px', margin: '0 auto 40px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', margin: 0 }}>
                        Scheduled Meetings ({meetingsList.length})
                      </h3>
                      <span style={{ fontSize: '12px', background: '#eff6ff', color: '#2563eb', padding: '2px 8px', borderRadius: '12px', fontWeight: 700 }}>
                        Active
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setShowScheduleModal(true)}
                        style={{
                          background: '#eff6ff',
                          color: '#2563eb',
                          border: '1px solid #bfdbfe',
                          borderRadius: '16px',
                          padding: '4px 12px',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <span>+ Schedule New</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMeetingsList([])}
                        style={{
                          background: 'transparent',
                          color: '#64748b',
                          border: '1px solid #e2e8f0',
                          borderRadius: '16px',
                          padding: '4px 12px',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.color = '#dc2626')}
                        onMouseLeave={e => (e.currentTarget.style.color = '#64748b')}
                      >
                        Clear All
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {meetingsList.map(m => (
                      <div
                        key={m.id}
                        style={{
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          borderRadius: '14px',
                          padding: '14px 20px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.02)',
                          transition: 'all 0.15s ease',
                        }}
                        onMouseEnter={e => {
                          e.currentTarget.style.borderColor = '#93c5fd';
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(37,99,235,0.08)';
                        }}
                        onMouseLeave={e => {
                          e.currentTarget.style.borderColor = '#e2e8f0';
                          e.currentTarget.style.boxShadow = '0 1px 3px rgba(0, 0, 0, 0.02)';
                        }}
                      >
                        <div>
                          <strong style={{ fontSize: '14.5px', color: '#0f172a', display: 'block' }}>
                            {m.topic}
                          </strong>
                          <span style={{ fontSize: '12.5px', color: '#64748b', marginTop: '2px', display: 'block' }}>
                            ⏰ {m.timeStr} • Host: {m.host}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveRoom({
                                id: m.id,
                                title: m.topic,
                                roomCode: m.meetingCode,
                                department: 'Scheduled Meeting',
                                hostName: m.host,
                                hostRole: 'admin',
                                createdAt: new Date().toISOString().split('T')[0],
                                _isCreator: m.host === session?.name,
                              });
                            }}
                            style={{
                              background: '#2563eb',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: '20px',
                              padding: '8px 18px',
                              fontSize: '13px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)',
                            }}
                          >
                            Join Now
                          </button>
                          <button
                            type="button"
                            onClick={() => setMeetingsList(prev => prev.filter(item => item.id !== m.id))}
                            title="Delete meeting"
                            style={{
                              background: '#f8fafc',
                              color: '#94a3b8',
                              border: '1px solid #e2e8f0',
                              borderRadius: '50%',
                              width: '32px',
                              height: '32px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              fontSize: '14px',
                            }}
                            onMouseEnter={e => {
                              e.currentTarget.style.color = '#dc2626';
                              e.currentTarget.style.borderColor = '#fca5a5';
                              e.currentTarget.style.background = '#fef2f2';
                            }}
                            onMouseLeave={e => {
                              e.currentTarget.style.color = '#94a3b8';
                              e.currentTarget.style.borderColor = '#e2e8f0';
                              e.currentTarget.style.background = '#f8fafc';
                            }}
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '20px 0 60px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ marginBottom: '20px', display: 'flex', justifyContent: 'center' }}>
                    <img
                      src="/google-meet-meetings-art.png"
                      alt="Google Meet"
                      style={{ maxHeight: '135px', objectFit: 'contain' }}
                    />
                  </div>

                  <h1
                    style={{
                      fontSize: '24px',
                      fontWeight: 600,
                      color: '#1e293b',
                      margin: '0 0 8px',
                      letterSpacing: '-0.02em',
                    }}
                  >
                    No meetings scheduled for today
                  </h1>

                  <p style={{ margin: '0 0 24px', fontSize: '14px', color: '#64748b' }}>
                    Schedule a meeting or enjoy the free time
                  </p>

                  <button
                    type="button"
                    onClick={() => setShowScheduleModal(true)}
                    style={{
                      background: '#2563eb',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '24px',
                      padding: '10px 24px',
                      fontSize: '14px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      boxShadow: '0 4px 14px rgba(37, 99, 235, 0.28)',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.03)')}
                    onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                  >
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="23 7 16 12 23 17 23 7" />
                      <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                    </svg>
                    <span>+ New</span>
                  </button>
                </div>
              )}
            </>
          ) : navTab === 'scheduler' ? (
            <div style={{ maxWidth: '980px', margin: '0 auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '14px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <span style={{ fontSize: '22px' }}>🗓️</span>
                    <h1 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0 }}>
                      Meeting Scheduler
                    </h1>
                  </div>
                  <p style={{ margin: 0, fontSize: '13.5px', color: '#64748b' }}>
                    Plan team meetings, invite employees, and let Funtash AI Agent capture automated meeting notes.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowScheduleModal(true)}
                  style={{
                    background: '#2563eb',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '24px',
                    padding: '10px 22px',
                    fontSize: '13.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)',
                  }}
                >
                  <span>+</span>
                  <span>Schedule New Meeting</span>
                </button>
              </div>

              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '22px', marginBottom: '28px', boxShadow: '0 4px 16px rgba(0,0,0,0.03)' }}>
                <h3 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>⚡</span>
                  <span>Schedule Upcoming Meeting</span>
                </h3>
                <form onSubmit={handleScheduleSubmit}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '16px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                        Meeting Title / Topic *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Q4 Sprint Architecture & Review"
                        value={scheduleTopic}
                        onChange={e => setScheduleTopic(e.target.value)}
                        style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', outline: 'none' }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                        Start Time *
                      </label>
                      <input
                        type="time"
                        required
                        value={scheduleTime}
                        onChange={e => setScheduleTime(e.target.value)}
                        style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', outline: 'none' }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                        Duration
                      </label>
                      <select
                        value={scheduleDuration}
                        onChange={e => setScheduleDuration(e.target.value)}
                        style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#ffffff', outline: 'none' }}
                      >
                        <option value="15 mins">15 mins</option>
                        <option value="30 mins">30 mins</option>
                        <option value="45 mins">45 mins</option>
                        <option value="1 hour">1 hour</option>
                      </select>
                    </div>
                  </div>

                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>
                      Invite Employees ({schedulerAttendees.length} selected):
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {registeredContacts.length === 0 ? (
                        <span style={{ fontSize: '12px', color: '#94a3b8' }}>No registered employees to invite yet</span>
                      ) : (
                        registeredContacts.map(emp => {
                          const isSelected = schedulerAttendees.includes(emp.name);
                          return (
                            <button
                              key={emp.id}
                              type="button"
                              onClick={() => {
                                setSchedulerAttendees(prev =>
                                  isSelected ? prev.filter(n => n !== emp.name) : [...prev, emp.name]
                                );
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '5px 12px',
                                borderRadius: '20px',
                                background: isSelected ? '#dbeafe' : '#f8fafc',
                                border: isSelected ? '1px solid #3b82f6' : '1px solid #e2e8f0',
                                color: isSelected ? '#1e40af' : '#334155',
                                fontSize: '12px',
                                fontWeight: 500,
                                cursor: 'pointer',
                                transition: 'all 0.15s ease',
                              }}
                            >
                              <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: emp.avatarBg, color: '#fff', fontSize: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>
                                {emp.name.split(' ').map(p => p[0]).join('').substring(0, 2)}
                              </span>
                              <span>{emp.name}</span>
                              {isSelected && <span style={{ fontSize: '11px', fontWeight: 700 }}>✓</span>}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                    <button
                      type="submit"
                      style={{
                        background: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '8px',
                        padding: '9px 20px',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        boxShadow: '0 2px 8px rgba(37, 99, 235, 0.3)',
                      }}
                    >
                      <span>🗓️</span>
                      <span>Confirm & Schedule</span>
                    </button>
                  </div>
                </form>
              </div>

              <div style={{ marginBottom: '24px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1e293b' }}>
                    Upcoming Scheduled Meetings ({meetingsList.length})
                  </h3>
                  {meetingsList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm('Clear all scheduled meetings?')) {
                          setMeetingsList([]);
                          flash('Scheduled meetings cleared');
                        }
                      }}
                      style={{ background: 'transparent', border: 'none', color: '#ef4444', fontSize: '12px', cursor: 'pointer' }}
                    >
                      Clear All
                    </button>
                  )}
                </div>

                {meetingsList.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '48px 20px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px' }}>
                    <div style={{ fontSize: '32px', marginBottom: '10px' }}>📅</div>
                    <h4 style={{ margin: '0 0 6px', color: '#1e293b', fontSize: '16px' }}>No meetings scheduled</h4>
                    <p style={{ margin: '0 0 16px', color: '#64748b', fontSize: '13px' }}>Use the quick scheduler above to plan your next meeting.</p>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {meetingsList.map(m => (
                      <div
                        key={m.id}
                        style={{
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          borderRadius: '14px',
                          padding: '16px 20px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '16px',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                          <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px' }}>
                            🕒
                          </div>
                          <div>
                            <h4 style={{ margin: '0 0 4px', fontSize: '15px', fontWeight: 600, color: '#1e293b' }}>
                              {m.topic}
                            </h4>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12.5px', color: '#64748b' }}>
                              <span style={{ fontWeight: 600, color: '#2563eb' }}>{m.timeStr}</span>
                              <span>•</span>
                              <span>Host: {m.host}</span>
                              <span>•</span>
                              <code style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', color: '#334155' }}>
                                {m.meetingCode}
                              </code>
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              copyToClipboard(`${typeof window !== 'undefined' ? window.location.origin : ''}/?meeting=${m.meetingCode}`, 'Invitation link copied!');
                            }}
                            style={{
                              background: '#f8fafc',
                              border: '1px solid #cbd5e1',
                              borderRadius: '8px',
                              padding: '8px 12px',
                              fontSize: '12px',
                              fontWeight: 600,
                              color: '#334155',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <span>📋</span>
                            <span>Copy Invite</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              startScheduledCall(m.meetingCode, m.topic);
                            }}
                            style={{
                              background: '#2563eb',
                              border: 'none',
                              borderRadius: '8px',
                              padding: '8px 16px',
                              fontSize: '12.5px',
                              fontWeight: 600,
                              color: '#ffffff',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              boxShadow: '0 2px 8px rgba(37, 99, 235, 0.3)',
                            }}
                          >
                            <span>✨</span>
                            <span>Start with Funtash AI</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMeetingsList(prev => prev.filter(item => item.id !== m.id));
                              flash('Scheduled meeting cancelled');
                            }}
                            title="Cancel meeting"
                            style={{
                              background: 'transparent',
                              border: '1px solid #e2e8f0',
                              borderRadius: '8px',
                              padding: '8px 10px',
                              color: '#94a3b8',
                              cursor: 'pointer',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.color = '#ef4444')}
                            onMouseLeave={e => (e.currentTarget.style.color = '#94a3b8')}
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : navTab === 'calls' ? (
            <div>
              <div
                ref={searchDropdownRef}
                style={{
                  maxWidth: '560px',
                  margin: '0 auto 36px',
                  background: '#ffffff',
                  borderRadius: isSearchDropdownOpen || callsSearch.trim() || selectedDialContact ? '24px' : '28px',
                  border: '1px solid #dadce0',
                  boxShadow: isSearchDropdownOpen || callsSearch.trim() || selectedDialContact
                    ? '0 1px 3px rgba(60,64,67,0.3), 0 4px 12px rgba(60,64,67,0.15)'
                    : '0 1px 3px rgba(60,64,67,0.12)',
                  overflow: 'hidden',
                  transition: 'box-shadow 0.2s ease, border-radius 0.2s ease',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '12px 20px',
                    background: '#ffffff',
                    borderBottom: isSearchDropdownOpen || callsSearch.trim() || selectedDialContact ? '1px solid #f1f3f4' : 'none',
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5f6368" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '14px', flexShrink: 0 }}>
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <input
                    type="text"
                    placeholder="Search contacts or dial a number"
                    value={callsSearch}
                    onFocus={() => setIsSearchDropdownOpen(true)}
                    onClick={() => setIsSearchDropdownOpen(true)}
                    onChange={e => {
                      setCallsSearch(e.target.value);
                      setSelectedDialContact(null);
                      setIsSearchDropdownOpen(true);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (selectedDialContact) {
                          startDirectCall(selectedDialContact.name, `${selectedDialContact.code} • ${selectedDialContact.role}`, selectedDialContact.avatarBg);
                          setIsSearchDropdownOpen(false);
                        } else if (callsSearch.trim()) {
                          startDirectCall(callsSearch.trim(), 'Dialed Number / Contact', '#0b57d0');
                          setCallsSearch('');
                          setIsSearchDropdownOpen(false);
                        }
                      } else if (e.key === 'Escape') {
                        setIsSearchDropdownOpen(false);
                      }
                    }}
                    style={{
                      flex: 1,
                      border: 'none',
                      outline: 'none',
                      fontSize: '15px',
                      color: '#202124',
                      background: 'transparent',
                      fontFamily: 'inherit',
                    }}
                  />
                  {callsSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setCallsSearch('');
                        setSelectedDialContact(null);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#5f6368',
                        cursor: 'pointer',
                        padding: '4px 8px',
                        fontSize: '18px',
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>

                {(isSearchDropdownOpen || callsSearch.trim() || selectedDialContact) && (
                  <>
                    <div
                      className="custom-meet-scrollbar"
                      style={{
                        maxHeight: '260px',
                        overflowY: 'auto',
                        padding: '4px 0',
                        background: '#ffffff',
                      }}
                    >
                      {filteredContacts.map(contact => {
                        const isSelected = selectedDialContact?.code === contact.code;
                        return (
                          <div
                            key={contact.code}
                            onClick={() => setSelectedDialContact(contact)}
                            onDoubleClick={() => {
                              startDirectCall(contact.name, `${contact.code} • ${contact.role}`, contact.avatarBg);
                              setIsSearchDropdownOpen(false);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              padding: '10px 20px',
                              cursor: 'pointer',
                              background: isSelected ? '#d3e3fd' : 'transparent',
                              transition: 'background 0.12s ease',
                            }}
                            onMouseEnter={e => {
                              if (!isSelected) e.currentTarget.style.background = '#f1f3f4';
                            }}
                            onMouseLeave={e => {
                              if (!isSelected) e.currentTarget.style.background = 'transparent';
                            }}
                          >
                            <div
                              style={{
                                width: '40px',
                                height: '40px',
                                borderRadius: '50%',
                                background: contact.avatarBg,
                                color: '#ffffff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '16px',
                                fontWeight: 600,
                                flexShrink: 0,
                                marginRight: '16px',
                              }}
                            >
                              {contact.name.charAt(0).toLowerCase()}
                            </div>

                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: '14.5px', fontWeight: 500, color: '#1f1f1f', lineHeight: 1.3 }}>
                                {contact.name}
                              </div>
                              <div style={{ fontSize: '12.5px', color: '#5f6368', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                <span>{contact.username}</span>
                                <span style={{ margin: '0 6px' }}>•</span>
                                <span>{contact.code}</span>
                                <span style={{ margin: '0 6px' }}>•</span>
                                <span>{contact.company}</span>
                                <span style={{ margin: '0 6px' }}>•</span>
                                <span>{contact.role}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {filteredContacts.length === 0 && (
                        <div style={{ padding: '28px 20px', textAlign: 'center', color: '#5f6368', fontSize: '13.5px' }}>
                          {callsSearch.trim() ? (
                            <div>
                              <p style={{ margin: '0 0 12px', color: '#1f1f1f', fontWeight: 500 }}>
                                No registered employee matched &quot;{callsSearch}&quot;
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  startDirectCall(callsSearch.trim(), 'Dialed Number', '#0b57d0');
                                  setIsSearchDropdownOpen(false);
                                }}
                                style={{
                                  background: '#0b57d0',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: '24px',
                                  padding: '8px 20px',
                                  fontSize: '13.5px',
                                  fontWeight: 500,
                                  cursor: 'pointer',
                                }}
                              >
                                📞 Dial &quot;{callsSearch}&quot;
                              </button>
                            </div>
                          ) : (
                            'No contacts found.'
                          )}
                        </div>
                      )}
                    </div>

                    <div
                      style={{
                        padding: '12px 20px',
                        background: '#ffffff',
                        borderTop: '1px solid #f1f3f4',
                        display: 'flex',
                        justifyContent: 'flex-end',
                        alignItems: 'center',
                      }}
                    >
                      <button
                        type="button"
                        disabled={!selectedDialContact && !callsSearch.trim()}
                        onClick={() => {
                          if (selectedDialContact) {
                            startDirectCall(selectedDialContact.name, `${selectedDialContact.code} • ${selectedDialContact.role}`, selectedDialContact.avatarBg);
                            setIsSearchDropdownOpen(false);
                          } else if (callsSearch.trim()) {
                            startDirectCall(callsSearch.trim(), 'Dialed Number', '#0b57d0');
                            setIsSearchDropdownOpen(false);
                          }
                        }}
                        style={{
                          background: selectedDialContact || callsSearch.trim() ? '#0b57d0' : '#e0e2ec',
                          color: selectedDialContact || callsSearch.trim() ? '#ffffff' : '#8e9196',
                          border: 'none',
                          borderRadius: '24px',
                          padding: '8px 24px',
                          fontSize: '14px',
                          fontWeight: 500,
                          cursor: selectedDialContact || callsSearch.trim() ? 'pointer' : 'default',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          transition: 'all 0.15s ease',
                          fontFamily: 'Google Sans, Roboto, -apple-system, sans-serif',
                        }}
                      >
                        <span>Continue</span>
                        <span style={{ fontSize: '13px' }}>&gt;</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {callHistory.length > 0 ? (
                <div style={{ maxWidth: '820px', margin: '0 auto 36px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#1e293b', margin: 0 }}>
                        Recent Calls
                      </h3>
                      <span style={{ fontSize: '12px', background: '#eff6ff', color: '#2563eb', padding: '2px 8px', borderRadius: '12px', fontWeight: 700 }}>
                        {filteredCalls.length}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{ display: 'flex', background: '#f1f5f9', padding: '3px', borderRadius: '20px', border: '1px solid #e2e8f0' }}>
                        <button
                          type="button"
                          onClick={() => setCallFilter('all')}
                          style={{
                            background: callFilter === 'all' ? '#ffffff' : 'transparent',
                            color: callFilter === 'all' ? '#0f172a' : '#64748b',
                            border: 'none',
                            borderRadius: '16px',
                            padding: '4px 12px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            boxShadow: callFilter === 'all' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                          }}
                        >
                          All Calls
                        </button>
                        <button
                          type="button"
                          onClick={() => setCallFilter('missed')}
                          style={{
                            background: callFilter === 'missed' ? '#ffffff' : 'transparent',
                            color: callFilter === 'missed' ? '#dc2626' : '#64748b',
                            border: 'none',
                            borderRadius: '16px',
                            padding: '4px 12px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            boxShadow: callFilter === 'missed' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                          }}
                        >
                          Missed
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={clearAllHistory}
                        style={{
                          background: 'transparent',
                          color: '#64748b',
                          border: '1px solid #e2e8f0',
                          borderRadius: '16px',
                          padding: '4px 12px',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.color = '#dc2626')}
                        onMouseLeave={e => (e.currentTarget.style.color = '#64748b')}
                      >
                        <span>🗑️</span>
                        <span>Clear History</span>
                      </button>
                    </div>
                  </div>

                  {filteredCalls.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {filteredCalls.map(call => (
                        <div
                          key={call.id}
                          style={{
                            background: '#ffffff',
                            border: '1px solid #e2e8f0',
                            borderRadius: '16px',
                            padding: '14px 20px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            transition: 'all 0.15s ease',
                            boxShadow: '0 1px 3px rgba(0, 0, 0, 0.02)',
                          }}
                          onMouseEnter={e => {
                            e.currentTarget.style.borderColor = '#93c5fd';
                            e.currentTarget.style.boxShadow = '0 4px 14px rgba(37, 99, 235, 0.08)';
                          }}
                          onMouseLeave={e => {
                            e.currentTarget.style.borderColor = '#e2e8f0';
                            e.currentTarget.style.boxShadow = '0 1px 3px rgba(0, 0, 0, 0.02)';
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                            <div
                              style={{
                                width: '44px',
                                height: '44px',
                                borderRadius: '50%',
                                background: call.avatarBg,
                                color: '#ffffff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '16px',
                                fontWeight: 700,
                                flexShrink: 0,
                                boxShadow: '0 2px 6px rgba(0, 0, 0, 0.15)',
                              }}
                            >
                              {call.name.charAt(0).toUpperCase()}
                            </div>

                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>
                                  {call.name}
                                </span>
                                {call.type === 'outgoing' && (
                                  <span style={{ fontSize: '11px', color: '#2563eb', background: '#eff6ff', padding: '1px 6px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '2px', fontWeight: 600 }}>
                                    ↗ Outgoing
                                  </span>
                                )}
                                {call.type === 'incoming' && (
                                  <span style={{ fontSize: '11px', color: '#059669', background: '#ecfdf5', padding: '1px 6px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '2px', fontWeight: 600 }}>
                                    ✓ Incoming
                                  </span>
                                )}
                                {call.type === 'missed' && (
                                  <span style={{ fontSize: '11px', color: '#dc2626', background: '#fef2f2', padding: '1px 6px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '2px', fontWeight: 600 }}>
                                    ↙ Missed
                                  </span>
                                )}
                              </div>

                              <div style={{ fontSize: '12.5px', color: '#64748b', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span>{call.roleOrPhone}</span>
                                <span>•</span>
                                <span>{call.date}, {call.time}</span>
                                {call.duration && (
                                  <>
                                    <span>•</span>
                                    <span style={{ color: '#475569', fontWeight: 500 }}>Duration: {call.duration}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                              type="button"
                              onClick={() => startDirectCall(call.name, call.roleOrPhone, call.avatarBg, call.roomCode)}
                              style={{
                                background: '#eff6ff',
                                color: '#2563eb',
                                border: '1px solid #bfdbfe',
                                borderRadius: '20px',
                                padding: '7px 16px',
                                fontSize: '12.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                transition: 'all 0.15s ease',
                              }}
                              onMouseEnter={e => {
                                e.currentTarget.style.background = '#2563eb';
                                e.currentTarget.style.color = '#ffffff';
                              }}
                              onMouseLeave={e => {
                                e.currentTarget.style.background = '#eff6ff';
                                e.currentTarget.style.color = '#2563eb';
                              }}
                            >
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <polygon points="23 7 16 12 23 17 23 7" />
                                <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                              </svg>
                              <span>Video Call</span>
                            </button>

                            <button
                              type="button"
                              onClick={e => deleteCall(call.id, e)}
                              title="Remove from history"
                              style={{
                                width: '34px',
                                height: '34px',
                                borderRadius: '50%',
                                background: 'transparent',
                                border: 'none',
                                cursor: 'pointer',
                                color: '#94a3b8',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                              onMouseEnter={e => {
                                e.currentTarget.style.background = '#fee2e2';
                                e.currentTarget.style.color = '#dc2626';
                              }}
                              onMouseLeave={e => {
                                e.currentTarget.style.background = 'transparent';
                                e.currentTarget.style.color = '#94a3b8';
                              }}
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ textAlign: 'center', padding: '24px', background: '#f8fafc', borderRadius: '16px', border: '1px dashed #cbd5e1' }}>
                      <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
                        {callsSearch ? `No calls matched "${callsSearch}"` : 'No recent calls yet.'}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    textAlign: 'center',
                    padding: '10px 0 40px',
                  }}
                >
                  <img
                    src="/google-meet-calls-art.png"
                    alt="Google Meet Calls"
                    style={{ maxHeight: '130px', objectFit: 'contain', marginBottom: '20px' }}
                  />
                  <h2
                    style={{
                      fontSize: '24px',
                      fontWeight: 600,
                      color: '#1e293b',
                      margin: '0 0 8px',
                      letterSpacing: '-0.02em',
                    }}
                  >
                    Connect with someone you know
                  </h2>
                  <p style={{ margin: 0, fontSize: '14px', color: '#64748b' }}>
                    Connect, collaborate and celebrate from anywhere with Funtash Meet
                  </p>
                </div>
              )}

            </div>
          ) : (
            <div style={{ maxWidth: '1040px', margin: '0 auto' }}>
              <div
                style={{
                  background: 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 50%, #7c3aed 100%)',
                  borderRadius: '20px',
                  padding: '28px 32px',
                  color: '#ffffff',
                  marginBottom: '28px',
                  boxShadow: '0 10px 30px rgba(37, 99, 235, 0.25)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '20px',
                }}
              >
                <div style={{ maxWidth: '620px' }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      background: 'rgba(255, 255, 255, 0.2)',
                      backdropFilter: 'blur(8px)',
                      borderRadius: '16px',
                      padding: '4px 12px',
                      fontSize: '12px',
                      fontWeight: 700,
                      letterSpacing: '0.5px',
                      marginBottom: '10px',
                    }}
                  >
                    <span>🤖 FUNTASH AI NOTES AGENT</span>
                    <span>•</span>
                    <span>INTELLIGENCE ENGINE</span>
                  </div>
                  <h1 style={{ fontSize: '26px', fontWeight: 800, margin: '0 0 8px', letterSpacing: '-0.02em' }}>
                    Meeting Notes & Executive MoM Archive
                  </h1>
                  <p style={{ margin: 0, fontSize: '13.5px', color: '#e0e7ff', lineHeight: 1.5 }}>
                    Your autonomous meeting secretary transcribes discussions live, analyzes topics, and captures decisions with zero human overhead.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    startDirectCall('Funtash AI Notes Session', 'Automated AI Meeting', '#2563eb');
                  }}
                  style={{
                    background: '#ffffff',
                    color: '#1d4ed8',
                    border: 'none',
                    borderRadius: '24px',
                    padding: '12px 24px',
                    fontSize: '13.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.03)')}
                  onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                >
                  <span>✨</span>
                  <span>Start AI Meeting Now</span>
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px 20px', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600, marginBottom: '6px' }}>TOTAL MEETINGS SAVED</div>
                  <div style={{ fontSize: '26px', fontWeight: 800, color: '#0f172a' }}>{notesHistory.length}</div>
                </div>

                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px 20px', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600, marginBottom: '6px' }}>DECISIONS LOGGED</div>
                  <div style={{ fontSize: '26px', fontWeight: 800, color: '#10b981' }}>
                    {notesHistory.reduce((acc, curr) => acc + (curr.notes.includes('🎯') ? 2 : 1), 0)}
                  </div>
                </div>

                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px 20px', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600, marginBottom: '6px' }}>TOPICS ANALYZED</div>
                  <div style={{ fontSize: '26px', fontWeight: 800, color: '#2563eb' }}>
                    {notesHistory.reduce((acc, curr) => acc + (curr.discussionTopics?.length || 2), 0)}
                  </div>
                </div>

                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px 20px', boxShadow: '0 2px 6px rgba(0,0,0,0.02)' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600, marginBottom: '6px' }}>AI SECRETARY STATUS</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 700, color: '#10b981', marginTop: '6px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }} />
                    <span>Active & Synced</span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '14px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', width: '360px', maxWidth: '100%' }}>
                  <input
                    type="text"
                    placeholder="Search meeting notes, decisions, topics..."
                    value={notesSearch}
                    onChange={e => setNotesSearch(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 14px 10px 36px',
                      borderRadius: '24px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      outline: 'none',
                      background: '#ffffff',
                    }}
                  />
                  <span style={{ position: 'absolute', left: '12px', top: '10px', color: '#94a3b8', fontSize: '14px' }}>
                    🔍
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  {notesHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm('Clear all meeting notes history?')) {
                          setNotesHistory([]);
                          flash('Meeting notes history cleared');
                        }
                      }}
                      style={{
                        background: 'transparent',
                        border: '1px solid #fecaca',
                        color: '#dc2626',
                        borderRadius: '20px',
                        padding: '8px 14px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Clear History
                    </button>
                  )}
                </div>
              </div>

              {filteredNotes.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '60px 20px', background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '36px', marginBottom: '12px' }}>📝</div>
                  <h3 style={{ margin: '0 0 8px', color: '#1e293b', fontSize: '17px' }}>No meeting notes match your search</h3>
                  <p style={{ margin: '0 0 20px', color: '#64748b', fontSize: '13px' }}>Start or schedule a video meeting to generate structured Minutes of Meeting.</p>
                  <button
                    type="button"
                    onClick={() => setNotesSearch('')}
                    style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '8px 18px', borderRadius: '20px', fontSize: '12.5px', cursor: 'pointer', fontWeight: 600 }}
                  >
                    Reset Search Filter
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {filteredNotes.map(item => (
                    <div
                      key={item.id}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: '16px',
                        padding: '20px 24px',
                        boxShadow: '0 4px 14px rgba(0,0,0,0.02)',
                        transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
                            <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700, color: '#0f172a' }}>
                              {item.meetingTitle}
                            </h3>
                            <code style={{ background: '#f1f5f9', color: '#2563eb', padding: '2px 8px', borderRadius: '6px', fontSize: '11.5px', fontWeight: 600 }}>
                              {item.roomCode}
                            </code>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12.5px', color: '#64748b' }}>
                            <span>📅 {item.date} at {item.time}</span>
                            {item.duration && (
                              <>
                                <span>•</span>
                                <span>⏱️ {item.duration}</span>
                              </>
                            )}
                            <span>•</span>
                            <span>🌐 {item.language || 'English'}</span>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => setSelectedNoteModal(item)}
                            style={{
                              background: '#eff6ff',
                              color: '#1d4ed8',
                              border: '1px solid #bfdbfe',
                              borderRadius: '8px',
                              padding: '6px 14px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <span>👁️</span>
                            <span>View Full MoM</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => copyToClipboard(item.notes, 'Meeting notes copied to clipboard!')}
                            title="Copy markdown notes"
                            style={{
                              background: '#f8fafc',
                              color: '#334155',
                              border: '1px solid #cbd5e1',
                              borderRadius: '8px',
                              padding: '6px 10px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            📋 Copy
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              exportNotesToPdf({
                                title: item.meetingTitle,
                                roomCode: item.roomCode,
                                notes: item.notes,
                                date: item.date,
                                time: item.time,
                                participants: item.participants,
                              });
                              flash('Meeting notes downloaded as PDF!');
                            }}
                            title="Download PDF"
                            style={{
                              background: '#f8fafc',
                              color: '#334155',
                              border: '1px solid #cbd5e1',
                              borderRadius: '8px',
                              padding: '6px 10px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            PDF
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setNotesHistory(prev => prev.filter(n => n.id !== item.id));
                              fetch(`/api/meetings/notes?id=${encodeURIComponent(item.id)}`, { method: 'DELETE' }).catch(() => {});
                              flash('Meeting note removed');
                            }}
                            title="Delete note"
                            style={{
                              background: 'transparent',
                              color: '#94a3b8',
                              border: '1px solid #e2e8f0',
                              borderRadius: '8px',
                              padding: '6px 8px',
                              fontSize: '12px',
                              cursor: 'pointer',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.color = '#ef4444')}
                            onMouseLeave={e => (e.currentTarget.style.color = '#94a3b8')}
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      {item.participants && item.participants.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                          <span style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 600 }}>Attendees:</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {item.participants.map((name, pIdx) => (
                              <span
                                key={pIdx}
                                style={{
                                  background: '#f1f5f9',
                                  color: '#334155',
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  fontSize: '11px',
                                  fontWeight: 500,
                                }}
                              >
                                👤 {name}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '12px', marginTop: '12px' }}>
                        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px 14px' }}>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#475569', textTransform: 'uppercase', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <span>💬</span>
                            <span>Discussion Topics</span>
                          </div>
                          {item.discussionTopics && item.discussionTopics.length > 0 ? (
                            <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '12px', color: '#334155', lineHeight: 1.4 }}>
                              {item.discussionTopics.map((topic, tIdx) => (
                                <li key={tIdx} style={{ marginBottom: '3px' }}>
                                  {typeof topic === 'string' ? topic : topic.text}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div style={{ fontSize: '12px', color: '#94a3b8', fontStyle: 'italic' }}>No discussion topics recorded.</div>
                          )}
                        </div>

                        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '12px 14px' }}>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#166534', textTransform: 'uppercase', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <span>🎯</span>
                            <span>Decisions Made</span>
                          </div>
                          {item.decisions && item.decisions.length > 0 ? (
                            <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '12px', color: '#14532d', lineHeight: 1.4, fontWeight: 500 }}>
                              {item.decisions.map((dec, dIdx) => (
                                <li key={dIdx} style={{ marginBottom: '3px' }}>
                                  {typeof dec === 'string' ? dec : dec.text}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div style={{ fontSize: '12px', color: '#86efac', fontStyle: 'italic' }}>No decisions recorded.</div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {showLinkModal && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setShowLinkModal(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '460px', padding: '24px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: '0 0 8px' }}>
              Here's your joining info
            </h2>
            <p style={{ fontSize: '13px', color: '#64748b', margin: '0 0 16px', lineHeight: 1.5 }}>
              Send this link to people you want to meet with. Be sure to save it so you can use it later, too.
            </p>

            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '20px',
              }}
            >
              <span style={{ fontSize: '13px', color: '#1e293b', wordBreak: 'break-all', fontFamily: 'monospace' }}>
                {createdShareLink}
              </span>
              <button
                type="button"
                onClick={() => copyToClipboard(createdShareLink)}
                style={{
                  background: copiedLink ? '#10b981' : '#2563eb',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  marginLeft: '8px',
                  flexShrink: 0,
                }}
              >
                {copiedLink ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="secondary-btn" onClick={() => setShowLinkModal(false)}>
                Close
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  setShowLinkModal(false);
                  let code = createdShareLink;
                  if (code.includes('meeting=')) {
                    code = code.split('meeting=')[1].split('&')[0];
                  }
                  code = code.replace('https://meet.jit.si/', '').trim();
                  setActiveRoom({
                    id: `room-${Date.now()}`,
                    title: 'Scheduled Room',
                    roomCode: code,
                    department: 'Virtual Meeting',
                    hostName: session?.name || 'Host',
                    hostRole: 'admin',
                    createdAt: '2026-09-04',
                    _isCreator: true,
                  });
                }}
              >
                Join Now
              </button>
            </div>
          </div>
        </div>
      )}

      {showScheduleModal && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setShowScheduleModal(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">FUNTASH MEET</p>
                <h2>Schedule a Meeting</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setShowScheduleModal(false)}>
                ×
              </button>
            </div>

            <form onSubmit={handleScheduleSubmit} className="modal-body">
              <label className="field" style={{ marginBottom: '14px' }}>
                <span>Meeting Title / Topic *</span>
                <input
                  required
                  autoFocus
                  type="text"
                  placeholder="e.g. Design & UI Critique"
                  value={scheduleTopic}
                  onChange={e => setScheduleTopic(e.target.value)}
                />
              </label>

              <div className="two-col" style={{ gap: '14px', marginBottom: '18px' }}>
                <label className="field">
                  <span>Start Time *</span>
                  <input
                    required
                    type="time"
                    value={scheduleTime}
                    onChange={e => setScheduleTime(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>Duration</span>
                  <select value={scheduleDuration} onChange={e => setScheduleDuration(e.target.value)}>
                    <option value="15 mins">15 mins</option>
                    <option value="30 mins">30 mins</option>
                    <option value="45 mins">45 mins</option>
                    <option value="1 hour">1 hour</option>
                  </select>
                </label>
              </div>

              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => setShowScheduleModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="primary-btn">
                  Schedule Meeting
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showSettingsModal && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 9999, background: 'rgba(0, 0, 0, 0.45)', backdropFilter: 'blur(2px)' }}
          onMouseDown={e => {
            if (e.target === e.currentTarget) setShowSettingsModal(false);
          }}
        >
          <div
            style={{
              width: '760px',
              maxWidth: '95vw',
              minHeight: '460px',
              maxHeight: '88vh',
              background: '#ffffff',
              borderRadius: '24px',
              boxShadow: '0 24px 64px rgba(0, 0, 0, 0.22)',
              display: 'flex',
              overflow: 'hidden',
              position: 'relative',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div
              style={{
                width: '210px',
                borderRight: '1px solid #e2e8f0',
                padding: '24px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                flexShrink: 0,
                background: '#ffffff',
              }}
            >
              <h2 style={{ fontSize: '22px', fontWeight: 600, color: '#1f1f1f', margin: '0 0 16px 8px', letterSpacing: '-0.01em' }}>
                Settings
              </h2>

              <button
                type="button"
                onClick={() => setSettingsTab('audio')}
                style={{
                  background: settingsTab === 'audio' ? '#d3e3fd' : 'transparent',
                  color: settingsTab === 'audio' ? '#041e49' : '#444746',
                  border: 'none',
                  borderRadius: '24px',
                  padding: '10px 16px',
                  fontSize: '14px',
                  fontWeight: settingsTab === 'audio' ? 700 : 500,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  width: '100%',
                  textAlign: 'left',
                  transition: 'all 0.15s ease',
                }}
              >
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" />
                </svg>
                <span>Audio</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsTab('video')}
                style={{
                  background: settingsTab === 'video' ? '#d3e3fd' : 'transparent',
                  color: settingsTab === 'video' ? '#041e49' : '#444746',
                  border: 'none',
                  borderRadius: '24px',
                  padding: '10px 16px',
                  fontSize: '14px',
                  fontWeight: settingsTab === 'video' ? 700 : 500,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  width: '100%',
                  textAlign: 'left',
                  transition: 'all 0.15s ease',
                }}
              >
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="23 7 16 12 23 17 23 7" />
                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                </svg>
                <span>Video</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsTab('history')}
                style={{
                  background: settingsTab === 'history' ? '#d3e3fd' : 'transparent',
                  color: settingsTab === 'history' ? '#041e49' : '#444746',
                  border: 'none',
                  borderRadius: '24px',
                  padding: '10px 16px',
                  fontSize: '14px',
                  fontWeight: settingsTab === 'history' ? 700 : 500,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  width: '100%',
                  textAlign: 'left',
                  transition: 'all 0.15s ease',
                }}
              >
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                <span>Call history</span>
              </button>
            </div>

            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '16px 20px 8px', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#444746',
                    fontSize: '18px',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  ✕
                </button>
              </div>

              <div className="custom-meet-scrollbar" style={{ flex: 1, overflowY: 'auto', padding: '0 36px 32px' }}>

              {settingsTab === 'audio' && (
                <div style={{ maxWidth: '440px' }}>
                  <div style={{ marginBottom: '26px' }}>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#0b57d0', marginBottom: '8px' }}>
                      Microphone
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div
                        style={{
                          flex: 1,
                          display: 'flex',
                          alignItems: 'center',
                          border: '1px solid #747775',
                          borderRadius: '8px',
                          padding: '10px 14px',
                          gap: '10px',
                          background: '#ffffff',
                        }}
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5f6368" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                          <line x1="12" y1="19" x2="12" y2="23" />
                          <line x1="8" y1="23" x2="16" y2="23" />
                        </svg>

                        {hasDevicePermission && audioInputDevices.length > 0 ? (
                          <select
                            value={selectedMicrophone}
                            onChange={e => setSelectedMicrophone(e.target.value)}
                            style={{
                              flex: 1,
                              border: 'none',
                              outline: 'none',
                              background: 'transparent',
                              fontSize: '13.5px',
                              color: '#1f1f1f',
                              cursor: 'pointer',
                            }}
                          >
                            {audioInputDevices.map((d, i) => (
                              <option key={d.deviceId || i} value={d.deviceId}>
                                {d.label || `Microphone ${i + 1}`}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <button
                            type="button"
                            onClick={() => refreshDevices(true)}
                            style={{
                              flex: 1,
                              textAlign: 'left',
                              background: 'transparent',
                              border: 'none',
                              color: '#444746',
                              fontSize: '13.5px',
                              cursor: 'pointer',
                            }}
                          >
                            Permission needed (Click to allow)
                          </button>
                        )}
                      </div>

                      <div
                        title={`Live Mic Level: ${micVolumeLevel}%`}
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '50%',
                          background: '#0b57d0',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '3px',
                          flexShrink: 0,
                          boxShadow: micVolumeLevel > 15 ? '0 0 10px rgba(11, 87, 208, 0.6)' : 'none',
                          transform: `scale(${1 + (micVolumeLevel / 100) * 0.2})`,
                          transition: 'transform 0.08s ease',
                        }}
                      >
                        <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: '#ffffff', opacity: micVolumeLevel > 10 ? 1 : 0.6 }} />
                        <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: '#ffffff', opacity: micVolumeLevel > 30 ? 1 : 0.6 }} />
                        <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: '#ffffff', opacity: micVolumeLevel > 60 ? 1 : 0.6 }} />
                      </div>
                    </div>
                  </div>

                  <div style={{ marginBottom: '26px' }}>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#0b57d0', marginBottom: '8px' }}>
                      Speaker
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div
                        style={{
                          flex: 1,
                          display: 'flex',
                          alignItems: 'center',
                          border: '1px solid #747775',
                          borderRadius: '8px',
                          padding: '10px 14px',
                          gap: '10px',
                          background: '#ffffff',
                        }}
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5f6368" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                        </svg>

                        {hasDevicePermission && audioOutputDevices.length > 0 ? (
                          <select
                            value={selectedSpeaker}
                            onChange={e => setSelectedSpeaker(e.target.value)}
                            style={{
                              flex: 1,
                              border: 'none',
                              outline: 'none',
                              background: 'transparent',
                              fontSize: '13.5px',
                              color: '#1f1f1f',
                              cursor: 'pointer',
                            }}
                          >
                            {audioOutputDevices.map((d, i) => (
                              <option key={d.deviceId || i} value={d.deviceId}>
                                {d.label || `Speaker ${i + 1}`}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <button
                            type="button"
                            onClick={() => refreshDevices(true)}
                            style={{
                              flex: 1,
                              textAlign: 'left',
                              background: 'transparent',
                              border: 'none',
                              color: '#444746',
                              fontSize: '13.5px',
                              cursor: 'pointer',
                            }}
                          >
                            Default Speaker (System Audio)
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={testSpeaker}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#0b57d0',
                          fontSize: '14px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          flexShrink: 0,
                        }}
                        onMouseEnter={e => (e.currentTarget.style.background = '#f0f4f9')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                      >
                        {isTestingAudio ? 'Playing...' : 'Test'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {settingsTab === 'video' && (
                <div style={{ maxWidth: '460px' }}>
                  <div style={{ marginBottom: '20px' }}>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#0b57d0', marginBottom: '8px' }}>
                      Camera
                    </label>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        border: '1px solid #747775',
                        borderRadius: '8px',
                        padding: '10px 14px',
                        gap: '10px',
                        background: '#ffffff',
                      }}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5f6368" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="23 7 16 12 23 17 23 7" />
                        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                      </svg>

                      {hasDevicePermission && videoInputDevices.length > 0 ? (
                        <select
                          value={selectedCamera}
                          onChange={e => setSelectedCamera(e.target.value)}
                          style={{
                            flex: 1,
                            border: 'none',
                            outline: 'none',
                            background: 'transparent',
                            fontSize: '13.5px',
                            color: '#1f1f1f',
                            cursor: 'pointer',
                          }}
                        >
                          {videoInputDevices.map((d, i) => (
                            <option key={d.deviceId || i} value={d.deviceId}>
                              {d.label || `Camera ${i + 1}`}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <button
                          type="button"
                          onClick={() => refreshDevices(true)}
                          style={{
                            flex: 1,
                            textAlign: 'left',
                            background: 'transparent',
                            border: 'none',
                            color: '#444746',
                            fontSize: '13.5px',
                            cursor: 'pointer',
                          }}
                        >
                          Permission needed (Click to allow camera)
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      width: '100%',
                      height: '240px',
                      background: '#1a1a1a',
                      borderRadius: '12px',
                      overflow: 'hidden',
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '1px solid #3c4043',
                    }}
                  >
                    <video
                      ref={previewVideoRef}
                      autoPlay
                      playsInline
                      muted
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        transform: 'scaleX(-1)',
                      }}
                    />
                    {!hasDevicePermission && (
                      <div style={{ position: 'absolute', textAlign: 'center', padding: '20px' }}>
                        <p style={{ color: '#9aa0a6', fontSize: '13px', margin: '0 0 10px' }}>
                          Camera preview will appear here
                        </p>
                        <button
                          type="button"
                          onClick={() => refreshDevices(true)}
                          style={{
                            background: '#0b57d0',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '18px',
                            padding: '6px 16px',
                            fontSize: '12.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Allow Camera Access
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {settingsTab === 'history' && (
                <div style={{ maxWidth: '480px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '28px', gap: '16px' }}>
                    <div>
                      <h4 style={{ fontSize: '14.5px', fontWeight: 600, color: '#1f1f1f', margin: '0 0 4px' }}>
                        Delete call history
                      </h4>
                      <p style={{ fontSize: '13px', color: '#444746', margin: 0, lineHeight: 1.4 }}>
                        Permanently delete everything in your call history
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDeleteAllHistory}
                      style={{
                        background: 'transparent',
                        border: '1px solid #747775',
                        borderRadius: '20px',
                        padding: '8px 20px',
                        fontSize: '13px',
                        fontWeight: 600,
                        color: '#0b57d0',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.background = '#f8fafc';
                        e.currentTarget.style.borderColor = '#0b57d0';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.borderColor = '#747775';
                      }}
                    >
                      Delete your history
                    </button>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '28px', gap: '16px' }}>
                    <div>
                      <h4 style={{ fontSize: '14.5px', fontWeight: 600, color: '#1f1f1f', margin: '0 0 4px' }}>
                        Export call history
                      </h4>
                      <p style={{ fontSize: '13px', color: '#444746', margin: 0, lineHeight: 1.4 }}>
                        You can export your call history as a structured JSON file
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportHistory}
                      style={{
                        background: 'transparent',
                        border: '1px solid #747775',
                        borderRadius: '20px',
                        padding: '8px 20px',
                        fontSize: '13px',
                        fontWeight: 600,
                        color: '#0b57d0',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.background = '#f8fafc';
                        e.currentTarget.style.borderColor = '#0b57d0';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.borderColor = '#747775';
                      }}
                    >
                      Export your history
                    </button>
                  </div>

                  <div>
                    <h4 style={{ fontSize: '14.5px', fontWeight: 600, color: '#1f1f1f', margin: '0 0 10px' }}>
                      Auto-delete call history
                    </h4>
                    <div style={{ position: 'relative', width: '280px' }}>
                      <select
                        value={autoDeleteSetting}
                        onChange={e => handleAutoDeleteChange(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '12px 14px',
                          border: '2px solid #0b57d0',
                          borderRadius: '8px',
                          fontSize: '14px',
                          color: '#1f1f1f',
                          background: '#ffffff',
                          outline: 'none',
                          cursor: 'pointer',
                          fontWeight: 500,
                        }}
                      >
                        <option value="Never">Never</option>
                        <option value="3 months">3 months</option>
                        <option value="18 months">18 months</option>
                        <option value="36 months">36 months</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}
              </div>
            </div>
          </div>
        </div>
      )}

      {renderNotesSummaryModal()}

      {selectedNoteModal && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 99999, background: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(6px)' }}
          onMouseDown={e => {
            if (e.target === e.currentTarget) setSelectedNoteModal(null);
          }}
        >
          <div
            style={{
              width: '780px',
              maxWidth: '94vw',
              maxHeight: '88vh',
              background: '#1e1f23',
              borderRadius: '20px',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 60px rgba(0, 0, 0, 0.5)',
              border: '1px solid #3c4043',
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 24px', borderBottom: '1px solid #2d2f34', background: '#25262a' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '2px' }}>
                  <span style={{ fontSize: '18px' }}>✨</span>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#ffffff' }}>
                    {selectedNoteModal.meetingTitle}
                  </h3>
                </div>
                <div style={{ fontSize: '12px', color: '#9aa0a6' }}>
                  Room: <code>{selectedNoteModal.roomCode}</code> • {selectedNoteModal.date} ({selectedNoteModal.time})
                  {selectedNoteModal.duration && ` • Duration: ${selectedNoteModal.duration}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNoteModal(null)}
                style={{ background: 'transparent', border: 'none', color: '#9aa0a6', fontSize: '20px', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div className="custom-meet-scrollbar" style={{ flex: 1, overflowY: 'auto', padding: '24px', color: '#e3e3e3', fontSize: '13.5px', lineHeight: 1.6, whiteSpace: 'pre-wrap', background: '#121214', fontFamily: 'system-ui, sans-serif' }}>
              {selectedNoteModal.notes}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 24px', borderTop: '1px solid #2d2f34', background: '#1e1f23' }}>
              <span style={{ fontSize: '12px', color: '#9aa0a6' }}>
                Generated by Funtash AI • Saved to Funtash HRM
              </span>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => copyToClipboard(selectedNoteModal.notes, 'MoM copied to clipboard!')}
                  style={{
                    background: '#3c4043',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '16px',
                    padding: '8px 16px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  📋 Copy Full MoM
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportNotesToPdf({
                      title: selectedNoteModal.meetingTitle,
                      roomCode: selectedNoteModal.roomCode,
                      notes: selectedNoteModal.notes,
                      date: selectedNoteModal.date,
                      time: selectedNoteModal.time,
                      participants: selectedNoteModal.participants,
                    });
                    flash('Meeting notes downloaded as PDF!');
                  }}
                  style={{
                    background: '#2563eb',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '16px',
                    padding: '8px 18px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Download PDF
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}