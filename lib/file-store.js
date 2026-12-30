/*
 * Armazenamento de contas em arquivo JSON, usado por "npm start" e pelos testes.
 * Na Netlify, quem cumpre este mesmo papel é lib/db-store.mjs (Netlify Database).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const MAX_SESSIONS_PER_USER = 20;
const hasOwn = function (obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); };

function createFileStore(file) {
  const accounts = { users: {}, sessions: {} };

  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data === 'object') {
      if (data.users && typeof data.users === 'object') accounts.users = data.users;
      if (data.sessions && typeof data.sessions === 'object') accounts.sessions = data.sessions;
    }
  } catch (e) { /* arquivo ainda não existe: começa sem contas */ }

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(accounts, null, 2), 'utf8');
      fs.renameSync(tmp, file);
    } catch (e) {
      console.error('Não foi possível salvar as contas:', e.message);
    }
  }

  return {
    async getUser(key) {
      return hasOwn(accounts.users, key) ? accounts.users[key] : null;
    },
    // Devolve false se o apelido já existir.
    async createUser(key, user) {
      if (hasOwn(accounts.users, key)) return false;
      accounts.users[key] = { nickname: user.nickname, salt: user.salt, hash: user.hash, createdAt: Date.now() };
      save();
      return true;
    },
    async addSession(token, key) {
      accounts.sessions[token] = { nick: key, createdAt: Date.now() };
      const mine = Object.keys(accounts.sessions).filter(function (t) { return accounts.sessions[t].nick === key; });
      if (mine.length > MAX_SESSIONS_PER_USER) {
        mine.sort(function (a, b) { return accounts.sessions[a].createdAt - accounts.sessions[b].createdAt; });
        mine.slice(0, mine.length - MAX_SESSIONS_PER_USER).forEach(function (t) { delete accounts.sessions[t]; });
      }
      save();
    },
    // Apelido dono da sessão, ou null.
    async getSessionNickname(token) {
      if (!hasOwn(accounts.sessions, token)) return null;
      const nick = accounts.sessions[token].nick;
      return hasOwn(accounts.users, nick) ? accounts.users[nick].nickname : null;
    },
    async deleteSession(token) {
      if (!hasOwn(accounts.sessions, token)) return;
      delete accounts.sessions[token];
      save();
    },
    // Com "npm start" as salas vivem só na memória do processo.
    async saveRooms() {},
    async takeRoom() { return null; }
  };
}

module.exports = { createFileStore: createFileStore };
