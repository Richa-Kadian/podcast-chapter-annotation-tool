import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export default function AccountInspector({ lectures, streak, quota }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="card" style={{ padding: 20, marginTop: 24 }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{
          background: 'transparent',
          border: 'none',
          color: 'var(--mist)',
          fontSize: 13,
          cursor: 'pointer',
          padding: 0,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          fontFamily: 'var(--ff-body)'
        }}
      >
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        Show what's saved in your MongoDB account right now (API inspector)
      </button>

      {open && (
        <div className="dev-grid">
          <div>
            <div className="field-label">GET /api/lectures</div>
            <pre className="dev-pre">{JSON.stringify(lectures, null, 2)}</pre>
          </div>
          <div>
            <div className="field-label">GET /api/progress &amp; /api/lectures/quota</div>
            <pre className="dev-pre">{JSON.stringify({ streak, quota }, null, 2)}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
