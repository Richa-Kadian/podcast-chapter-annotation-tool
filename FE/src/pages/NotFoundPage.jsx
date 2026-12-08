import React from 'react';
import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="wrap" style={{ padding: '90px 28px', textAlign: 'center' }}>
      <div className="eyebrow" style={{ justifyContent: 'center' }}>404</div>
      <h1 style={{ fontFamily: 'var(--ff-display)', fontSize: 40, margin: '0 0 12px' }}>
        Page not found
      </h1>
      <p style={{ color: 'var(--mist)', maxWidth: 460, margin: '0 auto 28px' }}>
        That route does not exist in Momento. Head back to the home page or open your Study Studio.
      </p>
      <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
        <Link to="/" className="btn btn-ghost">Back to Home</Link>
        <Link to="/app" className="btn btn-amber">Open Study Studio</Link>
      </div>
    </div>
  );
}
