/**
 * Brisa — Calendário e lembretes da nova aba (v1.0.6, lotes 8 e 9).
 *
 * Compromissos do dia e lembretes com horário, lidos de uma fonte LOCAL
 * que o usuário controla (planner.json no diretório de dados do perfil),
 * com tela para adicionar/remover no próprio Brisa (na nova aba).
 * Não exige login no Google Agenda — a integração com o Google Calendar
 * fica como opção futura (documentado no README).
 *
 * Compromisso = evento do dia (data + hora + título).
 * Lembrete = item com texto + horário + aviso (notificação do sistema na
 * hora marcada, enquanto o navegador estiver rodando).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

function uid(prefix) {
  return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
}

class PlannerStore {
  constructor(dir) {
    this.file = path.join(dir, 'planner.json');
    this._cache = null;
  }
  _load() {
    if (this._cache) return this._cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this._cache = {
        appointments: Array.isArray(raw.appointments) ? raw.appointments : [],
        reminders: Array.isArray(raw.reminders) ? raw.reminders : [],
      };
    } catch {
      this._cache = { appointments: [], reminders: [] };
    }
    return this._cache;
  }
  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this._cache, null, 2), 'utf8'); } catch { /* ignora */ }
  }
  // --- Compromissos ----------------------------------------------------------
  addAppointment({ date, time, title }) {
    if (!date || !title) return { ok: false, error: 'Informe a data e o título.' };
    const data = this._load();
    const item = { id: uid('apt'), date, time: time || '', title: String(title).trim(), createdAt: new Date().toISOString() };
    data.appointments.push(item);
    this._save();
    return { ok: true, item };
  }
  removeAppointment(id) {
    const data = this._load();
    data.appointments = data.appointments.filter((a) => a.id !== id);
    this._save();
    return { ok: true };
  }
  appointmentsFor(dateStr) {
    return this._load().appointments
      .filter((a) => a.date === dateStr)
      .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
  }
  upcomingAppointments(limit) {
    const today = new Date().toISOString().slice(0, 10);
    return this._load().appointments
      .filter((a) => a.date >= today)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
      .slice(0, limit || 10);
  }
  // --- Lembretes ---------------------------------------------------------------
  addReminder({ text, at }) {
    if (!text || !at) return { ok: false, error: 'Informe o texto e o horário do lembrete.' };
    const data = this._load();
    const item = { id: uid('rem'), text: String(text).trim(), at, done: false, notified: false, createdAt: new Date().toISOString() };
    data.reminders.push(item);
    this._save();
    return { ok: true, item };
  }
  completeReminder(id) {
    const data = this._load();
    const item = data.reminders.find((r) => r.id === id);
    if (item) { item.done = true; this._save(); }
    return { ok: true };
  }
  snoozeReminder(id, minutes) {
    const data = this._load();
    const item = data.reminders.find((r) => r.id === id);
    if (item) {
      item.at = new Date(Date.now() + (minutes || 10) * 60 * 1000).toISOString();
      item.notified = false;
      this._save();
    }
    return { ok: true };
  }
  removeReminder(id) {
    const data = this._load();
    data.reminders = data.reminders.filter((r) => r.id !== id);
    this._save();
    return { ok: true };
  }
  pendingReminders() {
    return this._load().reminders.filter((r) => !r.done)
      .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  }
  dueReminders(now) {
    const at = (now || new Date()).toISOString();
    return this._load().reminders.filter((r) => !r.done && !r.notified && r.at <= at);
  }
  markNotified(id) {
    const data = this._load();
    const item = data.reminders.find((r) => r.id === id);
    if (item) { item.notified = true; this._save(); }
    return { ok: true };
  }
}

module.exports = { PlannerStore };
