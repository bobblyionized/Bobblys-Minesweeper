import { AVATAR_COLORS, DROP_CHANCE, FLAG_SKINS, type FlagSkin } from '../render/palette';
import { BADGES, SKY_UNLOCKS, WIN_EFFECTS, skyUnlocked, type Profile, type Settings } from '../store';
import { SKIES } from '../three/sky';
import { flagPreview, skyPreview } from '../three/previews';
import { icon } from './icons';
import type { RoomListing } from '../net';

export interface ServersView {
  kind: 'solo' | 'online';
  room: string;
  region: string;
  players: number;
  age: number;
  theme: string;
  rooms: RoomListing[] | null;
  error: boolean;
}

export interface MenuHooks {
  profile(): Profile;
  save(): void;
  applySettings(): void;
  resetProgress(): void;
  servers(): ServersView;
  refreshServers(): void;
  joinRoom(id: string): void;
  quickPlay(): void;
  createPrivate(): void;
  joinCode(code: string): void;
  newPublic(): void;
  account(): { user: string | null; busy: boolean; message: string; lastSaved: number };
  signIn(kind: 'register' | 'login', username: string, password: string): void;
  signOut(): void;
  saveNow(): void;
  click(): void;
}

type Tab = 'Stats' | 'Settings' | 'Flags' | 'Customization' | 'Servers' | 'Account';
const TABS: Tab[] = ['Stats', 'Settings', 'Flags', 'Customization', 'Servers', 'Account'];
const SUBS: Record<Tab, string[]> = {
  Stats: ['Overview', 'Badges'],
  Settings: ['General', 'Camera', 'Graphics', 'Interface', 'Audio'],
  Flags: ['Common', 'Rare', 'Legendary', 'Special', 'Event'],
  Customization: ['Avatar', 'Skies', 'Win Effects'],
  Servers: [],
  Account: [],
};

type SettingDef =
  | { kind: 'toggle'; key: keyof Settings; label: string }
  | { kind: 'slider'; key: keyof Settings; label: string; min: number; max: number; step: number; fmt: (v: number) => string };

const SETTINGS: Record<string, SettingDef[]> = {
  General: [
    { kind: 'toggle', key: 'cameraLock', label: 'Cameralock' },
    { kind: 'toggle', key: 'clicksIgnoreFlags', label: 'Clicks Ignore Flags' },
    { kind: 'toggle', key: 'selectionBox', label: 'Cursor Selection Box' },
    { kind: 'slider', key: 'selectionHue', label: 'Cursor Selection Color', min: 0, max: 360, step: 1, fmt: v => String(Math.round(v)) },
    { kind: 'toggle', key: 'colorblind', label: 'Colour-blind Numbers' },
    { kind: 'toggle', key: 'chainExplosions', label: 'Chain Explosions' },
  ],
  Camera: [
    { kind: 'toggle', key: 'topDown', label: 'Top-down Mode' },
    { kind: 'toggle', key: 'shiftLockKey', label: 'Shift Lock (Shift)' },
    { kind: 'slider', key: 'sensitivity', label: 'Sensitivity', min: 0.3, max: 2.5, step: 0.1, fmt: v => v.toFixed(1) },
    { kind: 'toggle', key: 'invertY', label: 'Invert Camera Y' },
    { kind: 'slider', key: 'fov', label: 'Field of View', min: 50, max: 100, step: 1, fmt: v => String(v) },
    { kind: 'toggle', key: 'shake', label: 'Screen Shake' },
  ],
  Graphics: [
    { kind: 'slider', key: 'clockTime', label: 'Clock Time', min: 0, max: 24, step: 0.1, fmt: v => v.toFixed(1) },
    { kind: 'toggle', key: 'shadows', label: 'Shadows' },
    { kind: 'slider', key: 'pixelSize', label: 'Pixel Size', min: 1, max: 6, step: 1, fmt: v => v === 1 ? 'Sharp' : String(v) },
    { kind: 'toggle', key: 'particles', label: 'Particles' },
    { kind: 'toggle', key: 'showFps', label: 'Show FPS' },
  ],
  Interface: [
    { kind: 'toggle', key: 'showChat', label: 'Show Chat' },
    { kind: 'toggle', key: 'showPeople', label: 'Show People List' },
    { kind: 'toggle', key: 'showHotbar', label: 'Show Flag Slot' },
    { kind: 'toggle', key: 'showNames', label: 'Name Tags' },
  ],
  Audio: [
    { kind: 'slider', key: 'volume', label: 'Master Volume', min: 0, max: 1, step: 0.01, fmt: v => Math.round(v * 100) + '%' },
    { kind: 'slider', key: 'musicVolume', label: 'Music Volume', min: 0, max: 1, step: 0.01, fmt: v => Math.round(v * 100) + '%' },
    { kind: 'toggle', key: 'uiSounds', label: 'UI Sounds' },
  ],
};

const RARITY_TAB: Record<string, FlagSkin['rarity'][]> = {
  Common: ['common'], Rare: ['rare'], Legendary: ['legendary'], Special: ['special', 'milestone'], Event: ['event'],
};
const OBTAINED: Record<string, string> = {
  Common: `Obtained: ${DROP_CHANCE.common * 100}% at win`,
  Rare: `Obtained: ${DROP_CHANCE.rare * 100}% at win`,
  Legendary: `Obtained: ${DROP_CHANCE.legendary * 100}% at win`,
  Special: 'Obtained: badges and milestones',
  Event: 'Obtained: secrets',
};

export class Menu {
  readonly el: HTMLElement;
  private tab: Tab = 'Stats';
  private sub: Record<string, string> = {};
  isOpen = false;

  constructor(root: HTMLElement, private h: MenuHooks) {
    this.el = document.createElement('div');
    this.el.className = 'menu';
    this.el.style.display = 'none';
    root.appendChild(this.el);
    this.el.addEventListener('click', e => this.onClick(e));
    this.el.addEventListener('input', e => this.onInput(e));
    this.el.addEventListener('keydown', e => e.stopPropagation());
  }

  open(tab?: Tab, sub?: string) {
    if (tab) this.tab = tab;
    if (sub) this.sub[this.tab] = sub;
    this.isOpen = true;
    this.el.style.display = '';
    this.render();
    if (this.tab === 'Servers') this.h.refreshServers();
  }

  close() {
    this.isOpen = false;
    this.el.style.display = 'none';
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  private curSub(): string { return this.sub[this.tab] ?? SUBS[this.tab][0] ?? ''; }

  render() {
    if (!this.isOpen) return;
    const subs = SUBS[this.tab];
    const cur = this.curSub();
    const subColor = this.tab === 'Flags';
    this.el.innerHTML = `
      <div class="m-tabs">${TABS.map(t => `<button class="m-tab ${t === this.tab ? 'on' : ''}" data-tab="${t}">${t}</button>`).join('')}
        <button class="m-close" data-close aria-label="Close">${icon.close(20)}</button></div>
      ${subs.length ? `<div class="m-subs">${subs.map(s => `<button class="m-sub ${s === cur ? 'on' : ''} ${subColor ? 'r-' + s.toLowerCase() : ''}" data-sub="${s}">${s}</button>`).join('')}</div>` : ''}
      <div class="m-body">${this.body(cur)}</div>
      ${this.tab === 'Flags' ? this.flagFooter(cur) : ''}`;
  }

  private body(sub: string): string {
    const p = this.h.profile();
    switch (this.tab) {
      case 'Stats': return sub === 'Badges' ? this.badgesBody(p) : this.statsBody(p);
      case 'Settings': return this.settingsBody(p, sub);
      case 'Flags': return this.flagsBody(p, sub);
      case 'Customization': return sub === 'Skies' ? this.skiesBody(p) : sub === 'Win Effects' ? this.effectsBody(p) : this.avatarBody(p);
      case 'Servers': return this.serversBody();
      case 'Account': return this.accountBody();
    }
  }

  private statsBody(p: Profile) {
    const mins = Math.floor(p.timePlayed / 60);
    const best = p.bestTimes.standard;
    return `<div class="m-stats">
      <div>Rounds Played: ${p.rounds.toLocaleString()}</div>
      <div>Time Played: ${mins.toLocaleString()} Minutes (${Math.floor(mins / 60)} Hours)</div>
      <div>Tiles Revealed: ${p.tilesTotal.toLocaleString()}</div>
      <div>Wins: ${p.wins.toLocaleString()}</div>
      <div>Duplicates Obtained: <span class="c-common">${p.dupes.common}</span> / <span class="c-rare">${p.dupes.rare}</span> / <span class="c-legendary">${p.dupes.legendary}</span></div>
      <div>Won as MVP: ${p.mvpWins.toLocaleString()}</div>
      <div>Fastest Win: ${best ? best.toFixed(2) + 's' : '--'}</div>
      <div>Deaths: ${p.deaths.toLocaleString()}</div>
    </div>`;
  }

  private badgesBody(p: Profile) {
    return `<div class="m-grid badge-grid">${BADGES.map(b => {
      const have = p.badges.includes(b.id);
      return `<div class="m-card badge ${have ? 'have' : ''}">${have ? icon.trophy(26) : icon.lock(26)}<div><div class="big">${b.name}</div><div class="small">${b.desc}</div></div></div>`;
    }).join('')}</div>`;
  }

  private settingsBody(p: Profile, sub: string) {
    const st = p.settings;
    const rows = (SETTINGS[sub] ?? []).map(d => {
      if (d.kind === 'toggle') {
        const on = !!st[d.key];
        return `<div class="m-row set"><span class="lbl">${d.label}:</span><span class="val">${on ? 'On' : 'Off'}</span>
          <button class="m-check ${on ? 'on' : ''}" data-toggle="${d.key}" aria-label="${d.label}">${on ? icon.check(30) : ''}</button></div>`;
      }
      const v = st[d.key] as number;
      return this.sliderRow(d.label, 's-' + d.key, d.min, d.max, d.step, v, d.fmt(v));
    }).join('');
    const reset = sub === 'General' ? `<div class="m-end"><button class="m-btn danger" data-reset>Reset all progress</button></div>` : '';
    const help = sub === 'Camera' ? `<p class="m-note">Hold right mouse or use the arrow keys to turn and tilt the camera. Shift turns on shift lock (the mouse turns the camera, aim with the crosshair). Scroll to zoom. Top-down mode looks straight down with north up.</p>` : '';
    return rows + help + reset;
  }

  private sliderRow(label: string, key: string, min: number, max: number, step: number, v: number, shown: string) {
    return `<div class="m-row slide"><span class="lbl">${label}</span>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-range="${key}"><span class="val" data-show="${key}">${shown}</span></div>`;
  }

  private flagsBody(p: Profile, sub: string) {
    const list = FLAG_SKINS.filter(f => RARITY_TAB[sub].includes(f.rarity));
    return `<div class="m-grid flag-grid">${list.map(f => {
      const have = p.flags.includes(f.id);
      return `<button class="m-card flag ${have ? '' : 'locked'} ${p.flagSkin === f.id ? 'on' : ''}" data-flag="${f.id}" title="${have ? f.name : f.unlock}">
        <img src="${flagPreview(f, !have)}" alt=""><div class="name">${have ? f.name : '???'}</div></button>`;
    }).join('')}</div>`;
  }

  private flagFooter(sub: string) {
    const p = this.h.profile();
    const list = FLAG_SKINS.filter(f => RARITY_TAB[sub].includes(f.rarity));
    const have = list.filter(f => p.flags.includes(f.id)).length;
    return `<div class="m-foot r-${sub.toLowerCase()}"><span>${OBTAINED[sub]}</span><span>${have} / ${list.length}</span></div>`;
  }

  private avatarBody(p: Profile) {
    return `
      <div class="m-row set"><span class="lbl">Name:</span><input class="m-text" maxlength="16" value="${esc(p.name)}" data-name></div>
      <div class="m-row"><span class="lbl">Cube Colour</span></div>
      <div class="swatches">${AVATAR_COLORS.map(c => `<button class="swatch ${c === p.color ? 'on' : ''}" style="--c:${c}" data-color="${c}" aria-label="colour"></button>`).join('')}</div>`;
  }

  private skiesBody(p: Profile) {
    const groups = ['Default', 'Tiles', 'Playtime', 'MVPs'] as const;
    return `<div class="sky-rows">${groups.map(g => `
      <div class="sky-row"><div class="sky-group">${g}</div><div class="sky-items">${SKIES.filter(s => SKY_UNLOCKS[s.id]?.group === g).map(s => {
        const ok = skyUnlocked(p, s.id);
        const u = SKY_UNLOCKS[s.id];
        return `<button class="sky-card ${ok ? '' : 'locked'} ${p.sky === s.id ? 'on' : ''}" data-sky="${s.id}" ${ok ? '' : 'disabled'} title="${s.name}">
          <img src="${skyPreview(s.id)}" alt=""><span class="${ok ? '' : 'need'}">${ok ? s.name : u.label}</span></button>`;
      }).join('')}</div></div>`).join('')}</div>`;
  }

  private effectsBody(p: Profile) {
    return `<div class="m-grid fx-grid">${WIN_EFFECTS.map(e => {
      const ok = p.wins >= e.wins;
      return `<button class="m-card fx ${ok ? '' : 'locked'} ${p.winEffect === e.id ? 'on' : ''}" data-effect="${e.id}" ${ok ? '' : 'disabled'}>
        <div class="big">${e.name}</div><div class="small">${ok ? (p.winEffect === e.id ? 'Equipped' : 'Click to equip') : `Win ${e.wins} rounds`}</div></button>`;
    }).join('')}</div>`;
  }

  private accountBody() {
    const a = this.h.account();
    const msg = a.message ? `<p class="m-note acct-msg">${esc(a.message)}</p>` : '';
    if (a.user) {
      const when = a.lastSaved ? new Date(a.lastSaved).toLocaleTimeString() : 'not yet this session';
      return `<div class="m-stats"><div>Signed in as ${esc(a.user)}</div></div>
        <p class="m-note">Your progress saves to the cloud after every round and once a minute. Last cloud save: ${when}.</p>
        <div class="m-end srv-actions"><button class="m-btn" data-savenow ${a.busy ? 'disabled' : ''}>Save now</button><button class="m-btn danger" data-signout>Log out</button></div>${msg}`;
    }
    return `<p class="m-note">Sign in to keep your wins, flags and skies on any device. There is no email, so pick a password you will remember: a forgotten password can't be recovered.</p>
      <div class="m-row set"><span class="lbl">Username:</span><input class="m-text" maxlength="16" data-acct-user autocomplete="username" spellcheck="false"></div>
      <div class="m-row set"><span class="lbl">Password:</span><input class="m-text" type="password" maxlength="200" data-acct-pass autocomplete="current-password"></div>
      <div class="m-end srv-actions"><button class="m-btn" data-signup ${a.busy ? 'disabled' : ''}>Sign up</button><button class="m-btn" data-login ${a.busy ? 'disabled' : ''}>Log in</button></div>${msg}`;
  }

  private serversBody() {
    const s = this.h.servers();
    const cur = s.kind === 'solo' ? 'Sky Island (Solo)' : s.room.startsWith('p-') ? `Private server (code ${esc(s.room.slice(2))})` : `Server ${esc(s.room.slice(2))}`;
    const list = s.rooms === null
      ? `<p class="m-note">${s.error ? 'Could not reach the online servers.' : 'Looking for servers...'}</p>`
      : s.rooms.length === 0 ? '<p class="m-note">No public servers are running. Quick Play starts a new one.</p>'
      : s.rooms.map(r => `<div class="m-row srv"><span>Server ${esc(r.id.slice(2))}</span><span>${r.n} / 6</span><span>${r.phase === 'round' ? 'In a round' : 'Lobby'}${r.region ? ' &middot; ' + esc(r.region) : ''}</span>
          ${r.id === s.room ? '<span class="here">You are here</span>' : `<button class="m-btn" data-join="${esc(r.id)}" ${r.n >= 6 ? 'disabled' : ''}>${r.n >= 6 ? 'Full' : 'Join'}</button>`}</div>`).join('');
    return `
      <div class="m-row head"><span>You are on</span><span>Players</span><span>Info</span><span></span></div>
      <div class="m-row srv"><span>${cur}</span><span>${s.players} / ${s.kind === 'solo' ? 1 : 6}</span><span>${esc(s.region || '--')} &middot; ${fmtAge(s.age)}</span><span class="here">Here</span></div>
      <div class="m-end srv-actions">
        <button class="m-btn" data-quick>Quick Play</button>
        <button class="m-btn" data-private>New Private Server</button>
        <button class="m-btn" data-newpublic>New Public Server</button>
      </div>
      <div class="m-row code-row"><span class="lbl">Join with a code:</span><input class="m-text" maxlength="10" data-codebox spellcheck="false"><button class="m-btn" data-code>Join</button></div>
      <div class="m-row head"><span>Public servers</span><span>Players</span><span>Status</span><span><button class="m-btn small-btn" data-refresh>Refresh</button></span></div>
      ${list}
      <p class="m-note">Up to 6 players per server. Opening the game joins the busiest public server with room. Wins in private servers still count. Theme: ${esc(s.theme)}.</p>`;
  }
  private onClick(e: Event) {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!t || t.disabled) return;
    const p = this.h.profile();
    const d = t.dataset;
    if (p.settings.uiSounds) this.h.click();
    if (d.tab) { this.tab = d.tab as Tab; this.render(); if (this.tab === 'Servers') this.h.refreshServers(); return; }
    if (d.join) { this.close(); this.h.joinRoom(d.join); return; }
    if ('quick' in d) { this.close(); this.h.quickPlay(); return; }
    if ('private' in d) { this.close(); this.h.createPrivate(); return; }
    if ('newpublic' in d) { this.close(); this.h.newPublic(); return; }
    if ('signup' in d || 'login' in d) {
      const u = (this.el.querySelector('[data-acct-user]') as HTMLInputElement | null)?.value ?? '';
      const pw = (this.el.querySelector('[data-acct-pass]') as HTMLInputElement | null)?.value ?? '';
      this.h.signIn('signup' in d ? 'register' : 'login', u, pw);
      return;
    }
    if ('signout' in d) { this.h.signOut(); return; }
    if ('savenow' in d) { this.h.saveNow(); return; }
    if ('refresh' in d) { this.h.refreshServers(); return; }
    if ('code' in d) {
      const v = (this.el.querySelector('[data-codebox]') as HTMLInputElement | null)?.value.trim() ?? '';
      if (v) { this.close(); this.h.joinCode(v); }
      return;
    }
    if (d.sub) { this.sub[this.tab] = d.sub; this.render(); return; }
    if ('close' in d) { this.close(); return; }
    if (d.toggle) {
      const k = d.toggle as keyof Settings;
      (p.settings as unknown as Record<string, unknown>)[k] = !p.settings[k];
      this.h.applySettings(); this.h.save(); this.render(); return;
    }
    if ('reset' in d) {
      if (confirm('Reset all wins, stats, badges and flags?')) { this.h.resetProgress(); this.render(); }
      return;
    }
    if (d.flag) { if (p.flags.includes(d.flag)) { p.flagSkin = d.flag; this.h.save(); this.render(); } return; }
    if (d.color) { p.color = d.color; this.h.save(); this.h.applySettings(); this.render(); return; }
    if (d.sky) { p.sky = d.sky; this.h.save(); this.h.applySettings(); this.render(); return; }
    if (d.effect) { p.winEffect = d.effect; this.h.save(); this.render(); return; }
  }

  private onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    const p = this.h.profile();
    if ('name' in t.dataset) {
      p.name = t.value.trim().slice(0, 16) || 'Player';
      this.h.save(); this.h.applySettings();
      return;
    }
    const key = t.dataset.range;
    if (!key) return;
    const v = Number(t.value);
    const show = this.el.querySelector<HTMLElement>(`[data-show="${key}"]`);
    const sk = key.slice(2) as keyof Settings;
    (p.settings as unknown as Record<string, unknown>)[sk] = v;
    const def = Object.values(SETTINGS).flat().find(x => x.key === sk);
    if (show && def && def.kind === 'slider') show.textContent = def.fmt(v);
    this.h.applySettings();
    this.h.save();
  }
}

function fmtAge(s: number) {
  const m = Math.floor(s / 60);
  return m < 1 ? `${Math.floor(s)}s` : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
