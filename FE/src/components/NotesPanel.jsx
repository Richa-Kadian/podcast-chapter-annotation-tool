import React, { useCallback, useEffect, useState } from 'react';
import { Download, Trash2, Edit3, Check, X, Plus } from 'lucide-react';
import { api } from '../api/client';
import { fmtTime } from '../utils/format';
import { useToast } from '../context/ToastContext';

export default function NotesPanel({ lecture, currentTime, onSeek }) {
  const { showToast } = useToast();
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [noteText, setNoteText] = useState('');
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState('');

  const loadNotes = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.get(`/lectures/${lecture.id}/notes`);
      setNotes(data || []);
    } catch (err) {
      setError(err.message || 'Could not load notes.');
    } finally {
      setLoading(false);
    }
  }, [lecture.id]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  async function handleAddNote(e) {
    e.preventDefault();
    const clean = noteText.trim();
    if (!clean) return;

    const capturedTime = Math.max(0, Number(currentTime) || 0);
    setSaving(true);
    try {
      const created = await api.post(`/lectures/${lecture.id}/notes`, {
        text: clean,
        time: capturedTime
      });
      setNotes((prev) => [...prev, created]);
      setNoteText('');
      showToast(`Note saved at [${fmtTime(capturedTime)}]`);
    } catch (err) {
      showToast(err.message || 'Could not save note.', { err: true });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(noteId) {
    const clean = editingText.trim();
    if (!clean) return;
    try {
      const updated = await api.put(`/notes/${noteId}`, { text: clean });
      setNotes((prev) => prev.map((n) => (n.id === noteId ? updated : n)));
      setEditingId(null);
      showToast('Note updated.');
    } catch (err) {
      showToast(err.message || 'Could not update note.', { err: true });
    }
  }

  async function handleDeleteNote(noteId) {
    try {
      await api.del(`/notes/${noteId}`);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      showToast('Note deleted.');
    } catch (err) {
      showToast(err.message || 'Could not delete note.', { err: true });
    }
  }

  function handleExportMarkdown() {
    if (notes.length === 0) {
      showToast('No notes to export yet.', { err: true });
      return;
    }
    const lines = [`# Study Notes: ${lecture.title}`, ''];
    notes.forEach((n) => {
      lines.push(`- **[${fmtTime(n.time)}]**: ${n.text}`);
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(lecture.title || 'lecture').toLowerCase().replace(/[^a-z0-9]+/g, '_')}_notes.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Notes exported as Markdown.');
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 18 }}>Lecture Notes</h3>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={notes.length === 0}
          onClick={handleExportMarkdown}
        >
          <Download size={14} /> Export MD
        </button>
      </div>
      <p style={{ color: 'var(--mist)', fontSize: 13, margin: '0 0 14px' }}>
        Capture timestamped notes at <strong>[{fmtTime(currentTime)}]</strong>. Click any note to jump straight to that moment.
      </p>

      <form onSubmit={handleAddNote} className="notes-input-row">
        <input
          className="field"
          type="text"
          maxLength={2000}
          placeholder={`Add note at [${fmtTime(currentTime)}]…`}
          aria-label="New timestamped note"
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
        />
        <button type="submit" className="btn btn-amber btn-sm" disabled={saving || !noteText.trim()}>
          <Plus size={15} /> {saving ? 'Saving…' : 'Add'}
        </button>
      </form>

      {loading ? (
        <div className="state-banner">
          <p>Loading your notes…</p>
        </div>
      ) : error ? (
        <div className="state-banner error">
          <p>{error}</p>
          <button type="button" className="btn btn-ghost btn-xs" onClick={loadNotes}>
            Retry
          </button>
        </div>
      ) : notes.length === 0 ? (
        <div className="state-banner empty" style={{ padding: 26 }}>
          <h4>No notes yet</h4>
          <p>Add your first timestamped note above while watching or reading the transcript.</p>
        </div>
      ) : (
        <div className="notes-list">
          {notes.map((note) => (
            <div key={note.id} className="note-item">
              {editingId === note.id ? (
                <div style={{ display: 'flex', gap: 8, width: '100%', alignItems: 'center' }}>
                  <span className="note-ts">[{fmtTime(note.time)}]</span>
                  <input
                    className="field"
                    style={{ padding: '6px 10px', fontSize: 13 }}
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    aria-label="Edit note text"
                  />
                  <button
                    type="button"
                    className="btn btn-amber btn-xs"
                    aria-label="Save note edit"
                    onClick={() => handleSaveEdit(note.id)}
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    aria-label="Cancel note edit"
                    onClick={() => setEditingId(null)}
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="note-seek-btn"
                    onClick={() => onSeek(note.time)}
                  >
                    <span className="note-ts">[{fmtTime(note.time)}]</span>
                    <span>{note.text}</span>
                  </button>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      aria-label="Edit note"
                      style={{ border: 'none', padding: 4 }}
                      onClick={() => {
                        setEditingId(note.id);
                        setEditingText(note.text);
                      }}
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      aria-label="Delete note"
                      style={{ border: 'none', padding: 4, color: 'var(--danger)' }}
                      onClick={() => handleDeleteNote(note.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
