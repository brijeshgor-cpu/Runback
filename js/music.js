// Comeback Playlist. The web beta stores playlist links you choose; a native build can add a
// MusicKit provider behind the same interface (subject to Apple Music permissions).
export const providers = {
  links: {
    id: 'links', label: 'Saved links',
    open(pl) { window.open(pl.url, '_blank', 'noopener'); },
  },
  // musickit: { id: 'musickit', ... } — native iOS only (future).
};
export function validPlaylistUrl(url) {
  try { const u = new URL(url); return u.protocol === 'https:' ? u.toString() : null; } catch { return null; }
}
export function playlists(app) { return app.kv.playlists || []; }
export function preRunPlaylist(app) { const p = playlists(app); return p.find((x) => x.preRun) || null; }
export function openPlaylist(pl) { if (pl) providers[pl.provider || 'links'].open(pl); }
