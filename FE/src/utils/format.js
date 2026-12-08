export function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function extractYouTubeId(url) {
  try {
    const u = new URL(String(url || '').trim());
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const parts = u.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        return parts[1];
      }
    }
    if (host === 'youtu.be') {
      return u.pathname.split('/').filter(Boolean)[0] || null;
    }
  } catch {
    return null;
  }
  return null;
}

export function isDirectMediaUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    if (!['http:', 'https:'].includes(u.protocol)) return false;
    return /\.(mp4|webm|ogg|mov|mkv|avi|mp3|wav|m4a)(\?|$)/i.test(u.pathname);
  } catch {
    return false;
  }
}

// Binary search O(log n) to find the active transcript line at `time`
export function findActiveLineIndex(lines, time) {
  if (!Array.isArray(lines) || lines.length === 0) return -1;
  let low = 0;
  let high = lines.length - 1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const line = lines[mid];
    if (time >= line.start && time < line.end) {
      return mid;
    }
    if (time < line.start) {
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return -1;
}
