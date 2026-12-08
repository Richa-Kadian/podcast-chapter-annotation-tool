import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Check, Cpu, ShieldCheck, Zap, Mic, MessageSquare, Video,
  CheckSquare, Layers, PenTool, BookOpen, X
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const DEMO_SENTENCES = [
  { text: 'A closure gives you access to an outer function’s scope from an inner function.', start: 0, end: 7 },
  { text: 'In JavaScript, closures are created every single time a function is created.', start: 7, end: 15 },
  { text: 'To use a closure, define a function inside another function and expose it.', start: 15, end: 24 },
  { text: 'The inner function will have access to the variables in the outer function scope.', start: 24, end: 34 },
  { text: 'This is the fundamental mechanism behind data encapsulation in JavaScript.', start: 34, end: 42 }
];
const DEMO_LOOP_SECONDS = 42;
const DEMO_PLAYBACK_SPEED = 4;

const HUB_FEATURES = {
  transcript: {
    title: 'Synced Transcript Engine',
    desc: 'Real-time text tracking mapped directly to audio and video timestamps.',
    body: 'Google Gemini produces verbatim timestamped transcript segments. During playback, Momento highlights the active line in O(log n) using binary search and lets you click any sentence to seek instantly.',
    icon: MessageSquare,
    angle: '0deg'
  },
  video: {
    title: 'Smart Error Video Review',
    desc: 'Never get stuck on a missed question.',
    body: 'Whenever you select an incorrect quiz answer, Momento verifies it on the server and embeds an inline review player cued directly to the exact second that explains the concept.',
    icon: Video,
    angle: '60deg'
  },
  quiz: {
    title: 'Server-Graded Recall Quiz',
    desc: 'Questions generated from your actual recording and graded on the server.',
    body: 'Gemini generates 4-option conceptual questions linked to chapters and timestamps. Answers are stored in MongoDB and graded server-side to protect your study streak.',
    icon: CheckSquare,
    angle: '120deg'
  },
  flashcards: {
    title: '3D Interactive Flashcards',
    desc: 'Rapid concept drills with spaced-repetition piles.',
    body: 'Flip cards with keyboard or click, sort them into Known or To Review piles persisted in MongoDB, and jump back to the source timestamp whenever needed.',
    icon: Layers,
    angle: '180deg'
  },
  notes: {
    title: 'Timestamp-Linked Notes',
    desc: 'Write notes with live audio timecodes and Markdown export.',
    body: 'Every note captures your current playback timestamp. Click any note to jump straight back to that second, edit inline, or export your notes as Markdown.',
    icon: PenTool,
    angle: '240deg'
  },
  chapters: {
    title: 'AI Chapter Detection',
    desc: 'Automatic topic segmentation across the timeline.',
    body: 'Gemini segments your recording into meaningful conceptual chapters with timeline markers and quick-jump chapter pills.',
    icon: BookOpen,
    angle: '300deg'
  }
};

function highlightDemoKeywords(text) {
  const parts = text.split(/(closure|scope|function|variables|encapsulation)/gi);
  return parts.map((part, idx) =>
    /^(closure|scope|function|variables|encapsulation)$/i.test(part) ? (
      <span key={idx} className="hl">{part}</span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export default function HomePage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  // Hero demo strip animation
  const [simTime, setSimTime] = useState(0);
  const rafRef = useRef(null);
  const startRef = useRef(null);
  const pausedTimeRef = useRef(0);

  useEffect(() => {
    function tick(now) {
      if (startRef.current === null) startRef.current = now;
      const elapsed = (now - startRef.current) / 1000;
      const next = (pausedTimeRef.current + elapsed * DEMO_PLAYBACK_SPEED) % DEMO_LOOP_SECONDS;
      setSimTime(next);
      rafRef.current = requestAnimationFrame(tick);
    }

    function onVisibilityChange() {
      if (document.hidden) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        if (startRef.current !== null) {
          const elapsed = (performance.now() - startRef.current) / 1000;
          pausedTimeRef.current = (pausedTimeRef.current + elapsed * DEMO_PLAYBACK_SPEED) % DEMO_LOOP_SECONDS;
        }
        startRef.current = null;
      } else {
        rafRef.current = requestAnimationFrame(tick);
      }
    }

    rafRef.current = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Signed-in library count
  const [libraryCount, setLibraryCount] = useState(null);
  useEffect(() => {
    if (!user) {
      setLibraryCount(null);
      return;
    }
    let cancelled = false;
    api.get('/lectures')
      .then((items) => {
        if (!cancelled && Array.isArray(items)) setLibraryCount(items.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Interactive Hub state
  const [hubActive, setHubActive] = useState(false);
  const [gain, setGain] = useState(75);
  const [speed, setSpeed] = useState('1.25x');
  const [stereo, setStereo] = useState('L-R');
  const [latency, setLatency] = useState('12 ms');
  const [deckState, setDeckState] = useState('READY');
  const [activeFeatureModal, setActiveFeatureModal] = useState(null);
  const [useCaseTab, setUseCaseTab] = useState('students');

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape' && activeFeatureModal) setActiveFeatureModal(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeFeatureModal]);

  const activeSentence =
    DEMO_SENTENCES.find((s) => simTime >= s.start && simTime < s.end) || DEMO_SENTENCES[0];
  const pct = (simTime / DEMO_LOOP_SECONDS) * 100;

  return (
    <section className="hero wrap">
      <div className="eyebrow">AI-assisted study companion</div>
      <h1 className="headline">
        Every lecture has <em>one second</em>
        <br />
        that actually explains it.
      </h1>
      <p className="sub">
        Upload a recording or paste a YouTube link. Google Gemini transcribes it, detects every topic shift, and turns
        it into an active-recall quiz — where every wrong answer sends you straight back to the moment that clears it up.
      </p>

      <div className="hero-cta">
        <Link to="/app" className="btn btn-amber">
          Open Study Studio ↓
        </Link>
        <Link to="/how" className="btn btn-ghost">
          See how the pipeline works
        </Link>
      </div>

      <div className="hero-note">
        {libraryCount !== null && libraryCount > 0 ? (
          <>
            <strong>{libraryCount}</strong> study session{libraryCount === 1 ? '' : 's'} saved in your account.{' '}
            <Link to="/app" style={{ color: 'var(--amber)', textDecoration: 'underline' }}>
              Open your library →
            </Link>
          </>
        ) : (
          'Generate once, study forever — transcripts, summaries, flashcards, and quizzes are saved in MongoDB.'
        )}
      </div>

      {/* Live Synced Demo Strip */}
      <div className="demo-strip" aria-hidden="true">
        <div className="demo-line">{highlightDemoKeywords(activeSentence.text)}</div>
        <div className="demo-track">
          <div className="demo-fill" style={{ width: `${pct}%` }} />
          <div className="demo-cursor" style={{ left: `${pct}%` }} />
        </div>
        <div className="demo-caps">
          <span>00:00</span>
          <span>a transcript line syncing to playback, live</span>
          <span>00:42</span>
        </div>
      </div>

      {/* Quick Navigation Cards */}
      <div className="home-links">
        <Link className="home-link-card" to="/how">
          <div className="k">01</div>
          <h4>How it works →</h4>
          <p>See how client-side audio compression, Google Gemini, and MongoDB power the closed-loop study flow.</p>
        </Link>
        <Link className="home-link-card" to="/app">
          <div className="k">02</div>
          <h4>Open the tool →</h4>
          <p>Upload a video/audio file or paste a YouTube/direct link to build your AI study workspace.</p>
        </Link>
        <Link className="home-link-card" to="/compare">
          <div className="k">03</div>
          <h4>Why Momento? →</h4>
          <p>Compare Momento's timestamp-linked active recall loop against one-off transcript generators.</p>
        </Link>
      </div>

      {/* Stats Bar */}
      <div className="stats-bar">
        <div className="stat">
          <Check size={24} className="stat-icon" />
          <div className="stat-text">
            <b>Synced to your account</b>
            <span>Express 5 + MongoDB Atlas</span>
          </div>
        </div>
        <div className="stat">
          <Cpu size={24} className="stat-icon" />
          <div className="stat-text">
            <b>Google Gemini Flash</b>
            <span>Real AI transcripts &amp; JSON kits</span>
          </div>
        </div>
        <div className="stat">
          <Zap size={24} className="stat-icon" />
          <div className="stat-text">
            <b>On-device video</b>
            <span>Only compressed audio uploads</span>
          </div>
        </div>
        <div className="stat">
          <ShieldCheck size={24} className="stat-icon" />
          <div className="stat-text">
            <b>Server-graded quizzes</b>
            <span>Protected streaks &amp; scores</span>
          </div>
        </div>
      </div>

      {/* Interactive Podcast Feature Hub */}
      <div className="hub-section">
        <div className="cap-head" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div className="eyebrow">Interactive Feature Hub</div>
          <h2>Explore the Lecture Sync Deck</h2>
          <p>Click the central deck to toggle live visualizer sync, or inspect any node around the ring.</p>
        </div>

        <div className="hub-container">
          <div className="hub-ring ring-1" />
          <div className="hub-ring ring-2" />

          <button
            type="button"
            className="hub-core"
            aria-expanded={hubActive}
            aria-label="Toggle lecture sync deck"
            onClick={() => {
              const next = !hubActive;
              setHubActive(next);
              showToast(next ? 'Lecture Sync Deck Active!' : 'Lecture Sync Deck Paused.');
            }}
          >
            <Mic size={26} color="var(--amber)" />
            <div className="hub-core-text">{hubActive ? 'SYNCING' : 'TAP TO SYNC'}</div>
            {hubActive && (
              <div className="hub-visualizer" aria-hidden="true">
                <span /><span /><span /><span /><span />
              </div>
            )}
          </button>

          {Object.entries(HUB_FEATURES).map(([key, feat]) => {
            const Icon = feat.icon;
            return (
              <button
                key={key}
                type="button"
                className="hub-node"
                style={{ '--angle': feat.angle, '--dist': '172px' }}
                aria-label={feat.title}
                onClick={() => setActiveFeatureModal(feat)}
              >
                <Icon size={19} />
                <span className="hub-node-lbl">{feat.title.split(' ').slice(0, 2).join(' ')}</span>
              </button>
            );
          })}

          <div className="hub-hud-panel hud-left">
            <button
              type="button"
              className="hud-stat"
              onClick={() => {
                const next = gain >= 100 ? 50 : gain + 25;
                setGain(next);
                showToast(`Audio Gain: ${next}%`);
              }}
            >
              <span>GAIN</span>
              <div className="hud-bar">
                <span style={{ width: `${gain}%` }} />
              </div>
            </button>
            <button
              type="button"
              className="hud-stat"
              onClick={() => {
                const speeds = ['1.0x', '1.25x', '1.5x', '2.0x'];
                const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
                setSpeed(next);
                showToast(`Playback Speed: ${next}`);
              }}
            >
              <span>SPEED</span>
              <strong>{speed}</strong>
            </button>
            <button
              type="button"
              className="hud-stat"
              onClick={() => {
                const next = stereo === 'L-R' ? 'MONO 16k' : 'L-R';
                setStereo(next);
                showToast(`Audio Mode: ${next}`);
              }}
            >
              <span>CHANNEL</span>
              <span className="hud-badge">{stereo}</span>
            </button>
          </div>

          <div className="hub-hud-panel hud-right">
            <div className="hud-stat" style={{ cursor: 'default' }}>
              <span>SAMPLE RATE</span>
              <strong>16.0 kHz</strong>
            </div>
            <button
              type="button"
              className="hud-stat"
              onClick={() => {
                const next = `${Math.floor(Math.random() * 8 + 9)} ms`;
                setLatency(next);
                showToast(`Sync Latency: ${next}`);
              }}
            >
              <span>SYNC</span>
              <strong>{latency}</strong>
            </button>
            <button
              type="button"
              className="hud-stat"
              onClick={() => {
                const next = deckState === 'READY' ? 'SYNCED' : 'READY';
                setDeckState(next);
                showToast(`Deck State: ${next}`);
              }}
            >
              <span>STATE</span>
              <span className="hud-badge">{deckState}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Core Capabilities */}
      <div className="cap-head">
        <div className="eyebrow">What Momento actually does</div>
        <h2>One pipeline, wired together properly.</h2>
        <p>Every piece feeds the next — no disconnected utilities, no throwaway wall of text.</p>
      </div>

      <div className="cap-grid">
        <Link to="/app" className="cap-card">
          <div className="cap-icon"><MessageSquare size={18} /></div>
          <h4>Synced transcript</h4>
          <p>Every line highlights itself in real time as audio plays, synced via O(log n) binary search.</p>
        </Link>
        <Link to="/app" className="cap-card amber">
          <div className="cap-icon"><BookOpen size={18} /></div>
          <h4>AI chapters &amp; summary</h4>
          <p>Structured chapters, executive insights, and pivotal quotes generated from your actual lecture.</p>
        </Link>
        <Link to="/app" className="cap-card">
          <div className="cap-icon"><CheckSquare size={18} /></div>
          <h4>Timestamp-linked quiz</h4>
          <p>Server-graded MCQs tied to their exact timestamp — missed answers embed the video moment inline.</p>
        </Link>
      </div>

      {/* Use Cases */}
      <div className="use-cases-section">
        <div className="cap-head" style={{ marginTop: 0 }}>
          <div className="eyebrow">Designed for your workflow</div>
          <h2>Who uses Momento?</h2>
          <p>Whether you're preparing for exams, reviewing research talks, or structuring tutorials.</p>
        </div>

        <div className="uc-tabs" role="tablist">
          {[
            ['students', 'For Students'],
            ['researchers', 'For Researchers'],
            ['creators', 'For Content Creators']
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={useCaseTab === id}
              className={`uc-tab ${useCaseTab === id ? 'active' : ''}`}
              onClick={() => setUseCaseTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {useCaseTab === 'students' && (
          <div className="uc-content">
            <div className="uc-text">
              <h3>Ace your finals with zero wasted time</h3>
              <p>
                Stop re-watching two-hour lectures. Take a Gemini-generated recall quiz, spot weak concepts immediately,
                and jump straight to the exact second that explains it.
              </p>
              <p><strong>Key benefit:</strong> 10-second reviews instead of scrubbing timelines.</p>
            </div>
            <div className="uc-graphic">
              <span className="uc-badge">Active Recall Loop</span>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 12, color: 'var(--mist)', lineHeight: 1.7 }}>
                Question: Why does backpropagation use the chain rule?
                <br />
                Wrong answer clicked → Server returns explanation
                <br />
                Player jumps straight to [12:45] where the derivation happens.
              </div>
            </div>
          </div>
        )}

        {useCaseTab === 'researchers' && (
          <div className="uc-content">
            <div className="uc-text">
              <h3>Index and search recorded seminars</h3>
              <p>
                Analyze talks, panels, and technical interviews. Search transcripts to jump directly to definitions, and
                export structured timestamped notes as Markdown.
              </p>
              <p><strong>Key benefit:</strong> Instant search-into-playback across your library.</p>
            </div>
            <div className="uc-graphic">
              <span className="uc-badge">Smart Notes Export</span>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 12, color: 'var(--mist)', lineHeight: 1.7 }}>
                [04:12] — Discussed multi-head attention scaling
                <br />
                [18:40] — Empirical ablation results on long context
                <br />
                Exported clean Markdown notes with timestamps!
              </div>
            </div>
          </div>
        )}

        {useCaseTab === 'creators' && (
          <div className="uc-content">
            <div className="uc-text">
              <h3>Turn recordings into structured lessons</h3>
              <p>
                Drop an MP4 or YouTube URL and get automatic chapter breakdowns, flashcards, and check-your-understanding
                quizzes in one asynchronous pipeline.
              </p>
              <p><strong>Key benefit:</strong> Generate once, persist in MongoDB forever.</p>
            </div>
            <div className="uc-graphic">
              <span className="uc-badge">Chapter Segmenter</span>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 12, color: 'var(--mist)', lineHeight: 1.7 }}>
                Chapter 1: Problem Framing (0:00 - 3:20)
                <br />
                Chapter 2: Core Architecture (3:20 - 11:05)
                <br />
                Chapter 3: Failure Modes &amp; Benchmarks (11:05 - 18:40)
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Testimonials */}
      <div className="testimonial-section">
        <div className="cap-head" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div className="eyebrow">Built for deep study</div>
          <h2>What learners love</h2>
        </div>

        <div className="testimonial-track-wrap">
          <div className="testimonial-track">
            {[
              { init: 'AS', name: 'Aditi Sharma', org: 'Stanford University', quote: '"The wrong answer jump is magic. Instead of wasting 15 minutes finding the slide, I just click and listen for 10 seconds."' },
              { init: 'RK', name: 'Rohan Kurup', org: 'MIT CS', quote: '"Compressed audio uploads in seconds while my 1080p lecture video plays smoothly right from my laptop."' },
              { init: 'MP', name: 'Maria Perez', org: 'UCSF Medicine', quote: '"Chapters, flashcards, and timestamped notes stay synced in my account across study sessions."' },
              { init: 'DK', name: 'David Kim', org: 'IIT Bombay', quote: '"Binary-search transcript sync and search-to-playback save hours every exam week."' },
              { init: 'AS', name: 'Aditi Sharma', org: 'Stanford University', quote: '"The wrong answer jump is magic. Instead of wasting 15 minutes finding the slide, I just click and listen for 10 seconds."' },
              { init: 'RK', name: 'Rohan Kurup', org: 'MIT CS', quote: '"Compressed audio uploads in seconds while my 1080p lecture video plays smoothly right from my laptop."' }
            ].map((t, idx) => (
              <div key={idx} className="t-card">
                <div className="t-author">
                  <div className="t-avatar">{t.init}</div>
                  <div className="t-info">
                    <h5>{t.name}</h5>
                    <span>{t.org}</span>
                  </div>
                </div>
                <p>{t.quote}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Feature Preview Modal */}
      {activeFeatureModal && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label={activeFeatureModal.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveFeatureModal(null);
          }}
        >
          <div className="quiz-card" style={{ maxWidth: 540 }}>
            <button
              type="button"
              className="quiz-close"
              aria-label="Close feature preview"
              onClick={() => setActiveFeatureModal(null)}
            >
              <X size={18} />
            </button>
            <div className="summary-badge" style={{ color: 'var(--teal)' }}>
              Momento Feature Preview
            </div>
            <h3 style={{ fontFamily: 'var(--ff-display)', fontSize: 24, margin: '8px 0 6px' }}>
              {activeFeatureModal.title}
            </h3>
            <p style={{ color: 'var(--mist)', fontSize: 14, margin: '0 0 18px' }}>
              {activeFeatureModal.desc}
            </p>
            <div
              style={{
                background: 'var(--ink-2)',
                border: '1px solid var(--line)',
                borderRadius: 8,
                padding: 16,
                fontFamily: 'var(--ff-mono)',
                fontSize: 13,
                lineHeight: 1.6,
                marginBottom: 22
              }}
            >
              {activeFeatureModal.body}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActiveFeatureModal(null)}>
                Close
              </button>
              <button
                type="button"
                className="btn btn-amber btn-sm"
                onClick={() => {
                  setActiveFeatureModal(null);
                  navigate('/app');
                }}
              >
                Open Study Studio ↗
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
