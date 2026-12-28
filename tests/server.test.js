'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const E = require('../js/engine.js');

const ROOT = path.join(__dirname, '..');
const PORT = 4300 + Math.floor(Math.random() * 500);
let serverProc = null;

function waitHealth(timeoutMs) {
  const start = Date.now();
  return new Promise(function (resolve, reject) {
    const tick = async function () {
      try {
        const r = await fetch('http://127.0.0.1:' + PORT + '/health');
        if (r.ok) return resolve();
      } catch (e) { /* ainda subindo */ }
      if (Date.now() - start > timeoutMs) return reject(new Error('servidor não iniciou a tempo'));
      setTimeout(tick, 80);
    };
    tick();
  });
}

test.before(async function () {
  serverProc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT: String(PORT), CLAIM_MS: '300', MIN_TIME_CONTROL: '1' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitHealth(6000);
});

test.after(function () {
  if (serverProc) { try { serverProc.kill(); } catch (e) {} }
});

function connect(name) {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws');
    const queue = [];
    const waiters = [];
    const client = {
      name: name || 'cli',
      ws: ws,
      send: function (obj) { ws.send(JSON.stringify(obj)); },
      close: function () { try { ws.close(); } catch (e) {} },
      next: function (pred, timeoutMs) {
        const match = typeof pred === 'string' ? function (m) { return m.type === pred; } : pred;
        const idx = queue.findIndex(match);
        if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
        return new Promise(function (res, rej) {
          const w = { pred: match, resolve: res };
          w.timer = setTimeout(function () {
            const i = waiters.indexOf(w);
            if (i >= 0) waiters.splice(i, 1);
            rej(new Error('timeout aguardando mensagem em ' + client.name + '; fila=' + JSON.stringify(queue.slice(0, 5))));
          }, timeoutMs || 3000);
          waiters.push(w);
        });
      }
    };
    ws.addEventListener('message', function (ev) {
      const msg = JSON.parse(ev.data);
      const i = waiters.findIndex(function (w) { return w.pred(msg); });
      if (i >= 0) { const w = waiters.splice(i, 1)[0]; clearTimeout(w.timer); w.resolve(msg); }
      else queue.push(msg);
    });
    ws.addEventListener('open', function () { resolve(client); });
    ws.addEventListener('error', function () { reject(new Error('erro no WebSocket')); });
  });
}

function sendPath(client, from, to) {
  client.send({ type: 'move', path: [E.parseSquare(from), E.parseSquare(to)] });
}

test('HTTP: site estático, health check e bloqueio de arquivos internos', async function () {
  const r = await fetch('http://127.0.0.1:' + PORT + '/');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Damas Brasil/);
  const js = await fetch('http://127.0.0.1:' + PORT + '/js/engine.js');
  assert.equal(js.status, 200);
  const css = await fetch('http://127.0.0.1:' + PORT + '/css/styles.css');
  assert.equal(css.status, 200);
  const bad = await fetch('http://127.0.0.1:' + PORT + '/server.js');
  assert.equal(bad.status, 404);
  const post = await fetch('http://127.0.0.1:' + PORT + '/', { method: 'POST' });
  assert.equal(post.status, 405);
  const h = await (await fetch('http://127.0.0.1:' + PORT + '/health')).json();
  assert.equal(h.ok, true);
});

test('online: criar sala, entrar, jogar, desistir e revanche com troca de cores', async function () {
  const a = await connect();
  const b = await connect();
  a.send({ type: 'create', timeControl: 300 });
  const created = await a.next('room-created');
  assert.equal(created.code.length, 5);
  assert.equal(created.yourColor, 'w');
  assert.equal(created.timeControl, 300);
  assert.equal(created.clocks.timed, true);
  assert.equal(created.clocks.baseMs, 300000);

  b.send({ type: 'join', code: created.code });
  const starts = await Promise.all([a.next('start'), b.next('start')]);
  const startA = starts[0], startB = starts[1];
  assert.equal(startA.yourColor, 'w');
  assert.equal(startB.yourColor, 'b');
  assert.equal(startA.state.turn, 1);
  assert.equal(startA.state.board.filter(function (p) { return p === 1; }).length, 12);
  assert.equal(startA.round, 1);
  assert.equal(startA.token, created.token);
  assert.ok(startB.token && startB.token !== startA.token);

  // não é a vez das pretas
  sendPath(b, 'b6', 'a5');
  assert.equal((await b.next('error')).code, 'nao-e-sua-vez');

  // lance inválido
  sendPath(a, 'c3', 'c4');
  assert.equal((await a.next('error')).code, 'lance-invalido');

  // lance legal
  sendPath(a, 'c3', 'b4');
  const states = await Promise.all([a.next('state'), b.next('state')]);
  assert.equal(states[0].state.moves.length, 1);
  assert.equal(states[0].state.turn, -1);
  assert.equal(E.squareName(states[0].state.moves[0].from), 'c3');
  assert.equal(E.squareName(states[0].state.moves[0].to), 'b4');
  assert.deepEqual(states[0].state.board, states[1].state.board);

  // agora é das pretas: brancas não podem jogar
  sendPath(a, 'd2', 'c3');
  assert.equal((await a.next('error')).code, 'nao-e-sua-vez');

  // desistência das pretas
  b.send({ type: 'resign' });
  const fins = await Promise.all([a.next('state'), b.next('state')]);
  assert.equal(fins[0].state.status, 'finished');
  assert.equal(fins[0].state.result.winner, 1);
  assert.equal(fins[0].state.result.reason, 'desistencia');
  assert.equal(fins[0].finished, true);

  // lance após o fim é recusado
  sendPath(a, 'b4', 'a5');
  const errEnd = await a.next('error');
  assert.equal(errEnd.code, 'partida-encerrada');

  // revanche: precisa dos dois votos
  b.send({ type: 'rematch' });
  await b.next('rematch-waiting');
  const offer = await a.next('rematch-offer');
  assert.equal(offer.from, 'b');
  a.send({ type: 'rematch' });
  const restarts = await Promise.all([a.next('start'), b.next('start')]);
  assert.equal(restarts[0].rematch, true);
  assert.equal(restarts[0].yourColor, 'b');
  assert.equal(restarts[1].yourColor, 'w');
  assert.equal(restarts[0].round, 2);
  assert.equal(restarts[0].state.moves.length, 0);
  assert.equal(restarts[0].state.turn, 1);

  // b agora é brancas e joga
  sendPath(b, 'c3', 'b4');
  const afterRematch = await Promise.all([a.next('state'), b.next('state')]);
  assert.equal(afterRematch[0].state.moves.length, 1);
  assert.equal(afterRematch[0].state.turn, -1);

  a.close();
  b.close();
});

test('online: reconexão por token, sala cheia e encerramento por desconexão', async function () {
  const a = await connect('a');
  const b = await connect('b');
  const c = await connect('c');
  a.send({ type: 'create', timeControl: 0 });
  const created = await a.next('room-created');
  assert.equal(created.clocks.timed, false);
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);

  // terceiro não entra em sala cheia
  c.send({ type: 'join', code: created.code });
  assert.equal((await c.next('error')).code, 'sala-indisponivel');

  // a (brancas) joga e desconecta
  sendPath(a, 'c3', 'b4');
  await Promise.all([a.next('state'), b.next('state')]);
  a.close();
  const pres = await b.next(function (m) { return m.type === 'presence' && m.connected.w === false; });
  assert.equal(pres.roomStatus, 'playing');

  // volta com o token
  const a2 = await connect('a2');
  a2.send({ type: 'join', code: created.code, token: created.token });
  const rs = await a2.next('room-state');
  assert.equal(rs.yourColor, 'w');
  assert.equal(rs.state.moves.length, 1);
  assert.equal(rs.state.status, 'playing');
  assert.equal(rs.connected.w, true);
  await b.next(function (m) { return m.type === 'presence' && m.connected.w === true; });

  // token errado não toma a vaga
  c.send({ type: 'join', code: created.code, token: 'token-invalido' });
  assert.equal((await c.next('error')).code, 'sala-indisponivel');

  // b (pretas) joga
  sendPath(b, 'b6', 'a5');
  const st = await Promise.all([a2.next('state'), b.next('state')]);
  assert.equal(st[0].state.moves.length, 2);
  assert.equal(st[0].state.turn, 1);

  // b desconecta: a tenta encerrar cedo demais e depois consegue
  b.close();
  await a2.next(function (m) { return m.type === 'presence' && m.connected.b === false; });
  a2.send({ type: 'claim' });
  assert.equal((await a2.next('error')).code, 'aguarde');
  await new Promise(function (r) { setTimeout(r, 450); });
  a2.send({ type: 'claim' });
  const fin = await a2.next(function (m) { return m.type === 'state' && m.finished === true; });
  assert.equal(fin.state.status, 'finished');
  assert.equal(fin.state.result.reason, 'desconexao');
  assert.equal(fin.state.result.winner, 1);

  a2.close();
  c.close();
});

test('online: proposta de empate — recusa e acordo', async function () {
  const a = await connect();
  const b = await connect();
  a.send({ type: 'create', timeControl: 600 });
  const created = await a.next('room-created');
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);

  a.send({ type: 'offer-draw' });
  await a.next('draw-offer-sent');
  const offer = await b.next('draw-offer');
  assert.equal(offer.from, 'w');

  // quem propôs não pode responder a própria proposta
  a.send({ type: 'draw-response', accept: true });
  assert.equal((await a.next('error')).code, 'sem-proposta');

  b.send({ type: 'draw-response', accept: false });
  const declined = await Promise.all([a.next('draw-declined'), b.next('draw-declined-ack')]);
  assert.equal(declined[0].type, 'draw-declined');

  // agora b propõe e a aceita
  b.send({ type: 'offer-draw' });
  await b.next('draw-offer-sent');
  await a.next('draw-offer');
  a.send({ type: 'draw-response', accept: true });
  const fins = await Promise.all([
    a.next(function (m) { return m.type === 'state' && m.finished === true; }),
    b.next(function (m) { return m.type === 'state' && m.finished === true; })
  ]);
  assert.equal(fins[0].state.result.reason, 'acordo');
  assert.equal(fins[0].state.result.winner, 0);
  assert.equal(fins[1].state.status, 'finished');

  a.close();
  b.close();
});

test('online: estouro de tempo encerra a partida e dá vitória ao adversário', async function () {
  const a = await connect();
  const b = await connect();
  a.send({ type: 'create', timeControl: 1 });
  const created = await a.next('room-created');
  assert.equal(created.timeControl, 1);
  assert.equal(created.clocks.baseMs, 1000);
  b.send({ type: 'join', code: created.code });
  await Promise.all([a.next('start'), b.next('start')]);
  const fin = await a.next(function (m) { return m.type === 'state' && m.finished === true; }, 4500);
  assert.equal(fin.timeout, true);
  assert.equal(fin.state.result.reason, 'tempo');
  assert.equal(fin.state.result.winner, -1);
  const finB = await b.next(function (m) { return m.type === 'state' && m.finished === true; }, 2000);
  assert.equal(finB.state.result.winner, -1);
  a.close();
  b.close();
});
