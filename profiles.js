/**
 * Brisa — Perfis (v1.0.5).
 *
 * Cada perfil tem nome, cor e avatar (emoji), com seus próprios
 * favoritos, histórico, configurações, senhas, grupos de abas e
 * extensões — e sua própria sessão do Chromium (partição persistente),
 * então cookies e logins de sites também são separados.
 *
 * O perfil padrão ("default") é o que já existia: os dados atuais do
 * usuário (settings.json, bookmarks.json, ...) VIRAM o perfil padrão,
 * sem migração — o diretório de dados dele é o próprio userData e a
 * sessão dele é a defaultSession. Os outros perfis vivem em
 * userData/profiles/<id>/ e usam a partição "persist:brisa-<id>".
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PROFILE_COLORS = ['#7c5cff', '#0891b2', '#34a853', '#f59e0b', '#ef4444', '#ec4899', '#64748b', '#0ea5e9'];
const PROFILE_AVATARS = ['👤', '🦊', '🐼', '🦁', '🐸', '🦄', '🐳', '🌟', '🎨', '⚡'];

function newProfileId() {
  return 'perfil-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function defaultProfile() {
  return { id: 'default', name: 'Padrão', color: '#7c5cff', avatar: '👤', partition: '', createdAt: new Date().toISOString() };
}

function profilePartition(id) {
  return 'persist:brisa-' + id;
}

function profileDataDir(userData, profile) {
  if (!profile || profile.id === 'default') return userData;
  return path.join(userData, 'profiles', profile.id);
}

class ProfileStore {
  constructor(userData) {
    this.userData = userData;
    this.file = path.join(userData, 'profiles.json');
    this.profiles = [defaultProfile()];
    this.activeId = 'default';
    this.load();
  }

  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(data.profiles) && data.profiles.length > 0) {
        this.profiles = data.profiles.map((p) => ({
          id: String(p.id || newProfileId()),
          name: String(p.name || 'Perfil').slice(0, 30),
          color: PROFILE_COLORS.includes(p.color) ? p.color : PROFILE_COLORS[0],
          avatar: String(p.avatar || '👤').slice(0, 4),
          partition: p.id === 'default' ? '' : profilePartition(String(p.id)),
          createdAt: p.createdAt || new Date().toISOString(),
        }));
      }
      if (typeof data.activeId === 'string' && this.profiles.some((p) => p.id === data.activeId)) {
        this.activeId = data.activeId;
      }
    } catch {
      // Sem arquivo: só o perfil padrão.
    }
    if (!this.profiles.some((p) => p.id === 'default')) this.profiles.unshift(defaultProfile());
    if (!this.profiles.some((p) => p.id === this.activeId)) this.activeId = 'default';
    return this;
  }

  save() {
    try {
      fs.mkdirSync(this.userData, { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ profiles: this.profiles, activeId: this.activeId }, null, 2), 'utf8');
      return true;
    } catch {
      return false;
    }
  }

  list() {
    return this.profiles.map((p) => ({ ...p }));
  }

  active() {
    return this.profiles.find((p) => p.id === this.activeId) || this.profiles[0];
  }

  get(id) {
    return this.profiles.find((p) => p.id === id) || null;
  }

  create(name, color, avatar) {
    const profile = {
      id: newProfileId(),
      name: String(name || 'Novo perfil').trim().slice(0, 30) || 'Novo perfil',
      color: PROFILE_COLORS.includes(color) ? color : PROFILE_COLORS[this.profiles.length % PROFILE_COLORS.length],
      avatar: PROFILE_AVATARS.includes(avatar) ? avatar : PROFILE_AVATARS[this.profiles.length % PROFILE_AVATARS.length],
      partition: '',
      createdAt: new Date().toISOString(),
    };
    profile.partition = profilePartition(profile.id);
    this.profiles.push(profile);
    this.save();
    return { ...profile };
  }

  update(id, patch) {
    const p = this.get(id);
    if (!p) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) p.name = patch.name.trim().slice(0, 30);
    if (PROFILE_COLORS.includes(patch.color)) p.color = patch.color;
    if (PROFILE_AVATARS.includes(patch.avatar)) p.avatar = patch.avatar;
    this.save();
    return { ...p };
  }

  remove(id) {
    if (id === 'default') return { ok: false, error: 'O perfil padrão não pode ser excluído.' };
    this.profiles = this.profiles.filter((p) => p.id !== id);
    if (this.activeId === id) this.activeId = 'default';
    this.save();
    // Apaga os dados do perfil (favoritos, histórico, senhas...).
    try { fs.rmSync(path.join(this.userData, 'profiles', id), { recursive: true, force: true }); } catch { /* ignora */ }
    return { ok: true };
  }

  setActive(id) {
    if (!this.get(id)) return false;
    this.activeId = id;
    this.save();
    return true;
  }
}

module.exports = { ProfileStore, PROFILE_COLORS, PROFILE_AVATARS, defaultProfile, profilePartition, profileDataDir, newProfileId };
