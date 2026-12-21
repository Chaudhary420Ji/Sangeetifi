import React, { useEffect, useState } from 'react';
import {
  DownloadCloud,
  Heart,
  Home,
  Library,
  ListMusic,
  Search,
  Settings,
} from 'lucide-react';
import { AddToPlaylistModal } from './components/AddToPlaylistModal';
import { NowPlayingModal } from './components/NowPlayingModal';
import { PlayerBar } from './components/PlayerBar';
import { SangeetifiLogo } from './components/SangeetifiLogo';
import { SettingsModal } from './components/SettingsModal';
import { SleepTimerModal } from './components/SleepTimerModal';
import { ToastContainer } from './components/ToastContainer';
import { usePlayer } from './context/PlayerContext';
import type { NavTab, Track } from './types';
import { HomeView } from './views/HomeView';
import { LibraryView } from './views/LibraryView';
import { SearchView } from './views/SearchView';

export const App: React.FC = () => {
  const {
    currentTrack,
    likedTracks,
    playlists,
    health,
    canInstallPwa,
    installPwa,
  } = usePlayer();

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [libraryView, setLibraryView] = useState<
    { type: 'root' } | { type: 'liked' } | { type: 'playlist'; id: string }
  >({ type: 'root' });
  const [pendingSearch, setPendingSearch] = useState<string | undefined>();
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [sleepTimerOpen, setSleepTimerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    if (tab === 'search' || tab === 'library' || tab === 'home') setActiveTab(tab);
  }, []);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Home', icon: <Home className="h-5 w-5" /> },
    { id: 'search', label: 'Search', icon: <Search className="h-5 w-5" /> },
    { id: 'library', label: 'Library', icon: <Library className="h-5 w-5" /> },
  ];

  const handleQuickSearch = (query: string) => {
    setPendingSearch(query);
    setActiveTab('search');
  };

  return (
    <div className="sg-ambient-canvas min-h-[100dvh] text-white">
      <ToastContainer />

      {/* Desktop Left Sidebar */}
      <aside className="fixed bottom-0 left-0 top-0 z-20 hidden w-60 flex-col border-r border-[#FACC15]/14 bg-[#141418]/92 px-3 py-5 backdrop-blur-xl md:flex lg:w-64">
        <div className="px-2 pb-6">
          <SangeetifiLogo size={36} />
        </div>

        <nav aria-label="Primary navigation" className="space-y-1.5">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id === 'library') setLibraryView({ type: 'root' });
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-bold transition ${
                  active
                    ? 'bg-gradient-to-r from-[#FACC15]/22 to-[#F59E0B]/8 text-[#FFE047] ring-1 ring-[#FACC15]/30'
                    : 'text-[#A1A1AA] hover:bg-[#1A1A1F] hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Quick Library Shortcuts */}
        <div className="mt-6 flex min-h-0 flex-1 flex-col border-t border-white/10 pt-5">
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.22em] text-[#71717A]">
            Your Library
          </p>
          <div className="flex-1 space-y-1 overflow-y-auto sg-scroll">
            <button
              type="button"
              onClick={() => {
                setActiveTab('library');
                setLibraryView({ type: 'liked' });
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                activeTab === 'library' && libraryView.type === 'liked'
                  ? 'bg-[#242429] text-[#FFE047]'
                  : 'text-[#A1A1AA] hover:bg-[#1A1A1F] hover:text-white'
              }`}
            >
              <Heart className="h-4 w-4 shrink-0 fill-[#FACC15] text-[#FACC15]" />
              <span className="truncate">Liked Songs</span>
              <span className="ml-auto text-[10px] text-[#71717A]">{likedTracks.length}</span>
            </button>

            {playlists.slice(0, 12).map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => {
                  setActiveTab('library');
                  setLibraryView({ type: 'playlist', id: pl.id });
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                  activeTab === 'library' && libraryView.type === 'playlist' && libraryView.id === pl.id
                    ? 'bg-[#242429] text-[#FFE047]'
                    : 'text-[#A1A1AA] hover:bg-[#1A1A1F] hover:text-white'
                }`}
              >
                <ListMusic className="h-4 w-4 shrink-0 text-[#71717A]" />
                <span className="truncate">{pl.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={`mt-3 space-y-1.5 border-t border-white/10 pt-3 ${currentTrack ? 'pb-20' : ''}`}>
          {canInstallPwa && (
            <button
              type="button"
              onClick={() => installPwa()}
              className="sg-glow-btn flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold"
            >
              <DownloadCloud className="h-4 w-4" />
              Install App
            </button>
          )}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#A1A1AA] transition hover:bg-[#1A1A1F] hover:text-white"
          >
            <Settings className="h-4 w-4" />
            <span>Settings</span>
            <span
              className={`ml-auto h-2 w-2 rounded-full ${health ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]' : 'bg-amber-400'}`}
              title={health ? 'Streaming engine connected' : 'Offline'}
            />
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="sg-glass sticky top-0 z-20 flex items-center justify-between border-b border-[#FACC15]/14 px-4 py-3 pt-safe md:hidden">
        <SangeetifiLogo size={32} />
        <div className="flex items-center gap-2">
          {canInstallPwa && (
            <button
              type="button"
              onClick={() => installPwa()}
              aria-label="Install Sangeetifi"
              className="sg-glow-btn inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold"
            >
              <DownloadCloud className="h-3.5 w-3.5" />
              Install
            </button>
          )}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings"
            className="relative flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#1A1A1F] text-[#A1A1AA] hover:text-white"
          >
            <Settings className="h-4 w-4" />
            <span
              className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${
                health ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
          </button>
        </div>
      </header>

      {/* Main Scrollable Content Area */}
      <main
        className={`mx-auto max-w-6xl px-4 pt-5 md:ml-60 md:px-8 md:pt-8 lg:ml-64 ${
          currentTrack ? 'pb-44 md:pb-32' : 'pb-24 md:pb-10'
        }`}
      >
        {activeTab === 'home' && (
          <HomeView
            onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
            onQuickSearch={handleQuickSearch}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
        {activeTab === 'search' && (
          <SearchView
            initialQuery={pendingSearch}
            onInitialQueryConsumed={() => setPendingSearch(undefined)}
            onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
          />
        )}
        {activeTab === 'library' && (
          <LibraryView
            selectedView={libraryView}
            onSelectView={setLibraryView}
            onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
            onSearchArtist={handleQuickSearch}
          />
        )}
      </main>

      <PlayerBar onOpenSleepTimer={() => setSleepTimerOpen(true)} />

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="sg-glass fixed bottom-0 left-0 right-0 z-20 flex border-t border-[#FACC15]/14 pb-safe md:hidden"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                if (item.id === 'library') setLibraryView({ type: 'root' });
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-bold transition ${
                active ? 'text-[#FFE047]' : 'text-[#A1A1AA]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <NowPlayingModal
        onOpenSleepTimer={() => setSleepTimerOpen(true)}
        onAddToPlaylist={() => currentTrack && setPlaylistModalTrack(currentTrack)}
      />

      <AddToPlaylistModal track={playlistModalTrack} onClose={() => setPlaylistModalTrack(null)} />
      <SleepTimerModal open={sleepTimerOpen} onClose={() => setSleepTimerOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};
