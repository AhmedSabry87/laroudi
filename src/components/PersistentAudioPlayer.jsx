import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Repeat,
  Repeat1,
  Shuffle,
  Download,
  Moon,
  X,
} from 'lucide-react';

function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const SLEEP_OPTIONS = [0, 15, 30, 45, 60];

export function PersistentAudioPlayer({
  queue = [],
  currentIndex = 0,
  isPlaying,
  onChangeIndex,
  onSetPlaying,
  onClose,
  lang,
  t,
}) {
  const audioRef = useRef(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [repeatMode, setRepeatMode] = useState('all'); // 'off' | 'all' | 'one'
  const [shuffle, setShuffle] = useState(false);
  const [sleepMinutes, setSleepMinutes] = useState(0);
  const sleepTimerRef = useRef(null);

  const track = queue[currentIndex] || null;

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !track?.url) return;
    el.playbackRate = speed;
    el.volume = muted ? 0 : volume;
    if (isPlaying) {
      el.play().catch(() => onSetPlaying(false));
    } else {
      el.pause();
    }
  }, [track?.url, isPlaying]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  useEffect(() => {
    if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
    if (sleepMinutes > 0) {
      sleepTimerRef.current = setTimeout(() => {
        onSetPlaying(false);
        setSleepMinutes(0);
      }, sleepMinutes * 60 * 1000);
    }
    return () => {
      if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
    };
  }, [sleepMinutes]);

  if (!track) return null;

  const handleNext = () => {
    if (queue.length <= 1) return;
    if (shuffle) {
      const next = Math.floor(Math.random() * queue.length);
      onChangeIndex(next);
    } else if (currentIndex < queue.length - 1) {
      onChangeIndex(currentIndex + 1);
    } else if (repeatMode === 'all') {
      onChangeIndex(0);
    }
  };

  const handlePrev = () => {
    if (currentTime > 4 && audioRef.current) {
      audioRef.current.currentTime = 0;
      return;
    }
    if (currentIndex > 0) onChangeIndex(currentIndex - 1);
    else onChangeIndex(queue.length - 1);
  };

  const handleEnded = () => {
    if (repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }
    if (repeatMode === 'all' || currentIndex < queue.length - 1) {
      handleNext();
    } else {
      onSetPlaying(false);
    }
  };

  const skipBy = (delta) => {
    const el = audioRef.current;
    if (!el || track.isLive) return;
    el.currentTime = Math.max(0, Math.min(duration || 0, el.currentTime + delta));
  };

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(speed);
    setSpeed(SPEEDS[(idx + 1) % SPEEDS.length]);
  };

  const cycleRepeat = () => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  };

  const cycleSleep = () => {
    const idx = SLEEP_OPTIONS.indexOf(sleepMinutes);
    setSleepMinutes(SLEEP_OPTIONS[(idx + 1) % SLEEP_OPTIONS.length]);
  };

  return (
    <div className="persistent-audio-bar" role="region" aria-label="Audio Player">
      <audio
        ref={audioRef}
        src={track.url}
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={handleEnded}
      />

      <div className="audio-bar-top">
        <div className="audio-track-meta">
          <div className="audio-track-title">{track.title}</div>
          <div className="audio-track-artist">
            {track.artist} • <span style={{ color: 'var(--emerald-bright)' }}>{track.source}</span>
          </div>
        </div>

        <div className="audio-bar-actions">
          {track.downloadUrl && !track.isLive && (
            <a
              href={track.downloadUrl}
              download={`${track.title}.mp3`}
              target="_blank"
              rel="noopener noreferrer"
              className="audio-icon-btn"
              title={t.downloadMp3}
              aria-label={t.downloadMp3}
            >
              <Download size={16} />
            </a>
          )}
          <button
            type="button"
            className={`audio-icon-btn ${sleepMinutes > 0 ? 'active' : ''}`}
            onClick={cycleSleep}
            title={lang === 'ar' ? 'مؤقت النوم' : 'Sleep timer'}
          >
            <Moon size={15} />
            {sleepMinutes > 0 && <span className="audio-mini-label">{sleepMinutes}m</span>}
          </button>
          <button
            type="button"
            className="audio-icon-btn"
            onClick={cycleSpeed}
            title={lang === 'ar' ? 'سرعة التشغيل' : 'Playback speed'}
          >
            <span className="audio-mini-label">{speed}x</span>
          </button>
          <button
            type="button"
            className="audio-icon-btn"
            onClick={onClose}
            aria-label="Close audio player"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="audio-bar-controls">
        <div className="audio-transport">
          <button
            type="button"
            className={`audio-icon-btn ${shuffle ? 'active' : ''}`}
            onClick={() => setShuffle((s) => !s)}
            title={lang === 'ar' ? 'تشغيل عشوائي' : 'Shuffle'}
          >
            <Shuffle size={15} />
          </button>
          <button type="button" className="audio-icon-btn" onClick={handlePrev} aria-label="Previous">
            <SkipBack size={16} />
          </button>
          {!track.isLive && (
            <button type="button" className="audio-icon-btn" onClick={() => skipBy(-15)} title="-15s">
              <RotateCcw size={15} />
            </button>
          )}
          <button
            type="button"
            className="audio-play-fab"
            onClick={() => onSetPlaying(!isPlaying)}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}
          </button>
          {!track.isLive && (
            <button type="button" className="audio-icon-btn" onClick={() => skipBy(15)} title="+15s">
              <RotateCw size={15} />
            </button>
          )}
          <button type="button" className="audio-icon-btn" onClick={handleNext} aria-label="Next">
            <SkipForward size={16} />
          </button>
          <button
            type="button"
            className={`audio-icon-btn ${repeatMode !== 'off' ? 'active' : ''}`}
            onClick={cycleRepeat}
            title={lang === 'ar' ? 'تكرار' : 'Repeat'}
          >
            {repeatMode === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>
        </div>

        {!track.isLive ? (
          <div className="audio-seek-row">
            <span className="audio-time">{fmtTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => {
                const v = Number(e.target.value);
                setCurrentTime(v);
                if (audioRef.current) audioRef.current.currentTime = v;
              }}
              className="audio-seek-slider"
              aria-label="Seek"
            />
            <span className="audio-time">{fmtTime(duration)}</span>
          </div>
        ) : (
          <div className="audio-live-pill">● {lang === 'ar' ? 'بث مباشر' : 'LIVE'}</div>
        )}

        <div className="audio-vol-row hide-mobile">
          <button
            type="button"
            className="audio-icon-btn"
            onClick={() => setMuted((m) => !m)}
            aria-label="Mute"
          >
            {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(e) => {
              setMuted(false);
              setVolume(Number(e.target.value));
            }}
            className="audio-vol-slider"
            aria-label="Volume"
          />
        </div>
      </div>
    </div>
  );
}
