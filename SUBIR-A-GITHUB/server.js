'use strict';

/*
 * Control de mantenimiento - Hotel Liria / Hotel Puerta de la Serrania
 *
 * Servidor HTTP sin dependencias obligatorias. Arranca con:  node server.js
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createStore } = require('./store');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DIAS_SESION = 60; // el token del movil dura 60 dias
const MAX_BODY = 512 * 1024;

let store;

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function ahora() {
  return new Date().toISOString();
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

class ErrorApi extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    const trozos = [];
    let total = 0;
    req.on('data', (t) => {
      total += t.length;
      if (total > MAX_BODY) {
        reject(new ErrorApi(413, 'Datos demasiado grandes.'));
        req.destroy();
        return;
      }
      trozos.push(t);
    });
    req.on('end', () => {
      if (total === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(trozos).toString('utf8')));
      } catch (err) {
        reject(new ErrorApi(400, 'JSON no válido.'));
      }
    });
    req.on('error', reject);
  });
}

function texto(valor, maxLongitud) {
  if (typeof valor !== 'string') return '';
  return valor.trim().slice(0, maxLongitud || 2000);
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return 'scrypt$' + salt + '$' + hash;
}

function comprobarPin(pin, guardado) {
  if (typeof guardado !== 'string') return false;
  const partes = guardado.split('$');
  if (partes.length !== 3 || partes[0] !== 'scrypt') return false;
  const esperado = Buffer.from(partes[2], 'hex');
  let calculado;
  try {
    calculado = crypto.scryptSync(String(pin), partes[1], esperado.length);
  } catch (err) {
    return false;
  }
  return crypto.timingSafeEqual(esperado, calculado);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function pinValido(pin) {
  return typeof pin === 'string' && /^[0-9]{4,6}$/.test(pin);
}

function usuarioPublico(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role, active: u.active !== false };
}

/* ------------------------------------------------------------------ */
/* Autenticacion                                                       */
/* ------------------------------------------------------------------ */

const intentos = new Map(); // usuario -> { n, hasta }

function registrarIntentoFallido(username) {
  const reg = intentos.get(username) || { n: 0, hasta: 0 };
  reg.n += 1;
  if (reg.n >= 8) reg.hasta = Date.now() + 10 * 60 * 1000;
  intentos.set(username, reg);
}

function bloqueado(username) {
  const reg = intentos.get(username);
  if (!reg) return false;
  if (reg.hasta > Date.now()) return true;
  if (reg.hasta && reg.hasta <= Date.now()) intentos.delete(username);
  return false;
}

function usuarioDeLaPeticion(req) {
  const cabecera = req.headers['authorization'] || '';
  const token = cabecera.startsWith('Bearer ') ? cabecera.slice(7).trim() : '';
  if (!token) return null;

  const registro = store.doc.tokens[hashToken(token)];
  if (!registro) return null;
  if (new Date(registro.expiresAt).getTime() < Date.now()) {
    delete store.doc.tokens[hashToken(token)];
    store.save();
    return null;
  }
  const usuario = store.doc.users.find((u) => u.id === registro.userId);
  if (!usuario || usuario.active === false) return null;
  return usuario;
}

function exigirUsuario(req) {
  const u = usuarioDeLaPeticion(req);
  if (!u) throw new ErrorApi(401, 'Sesión caducada. Vuelve a entrar.');
  return u;
}

function exigirAdmin(req) {
  const u = exigirUsuario(req);
  if (u.role !== 'admin') throw new ErrorApi(403, 'Solo el administrador puede hacer esto.');
  return u;
}

function limpiarTokensCaducados() {
  const t = store.doc.tokens;
  const hoy = Date.now();
  let cambios = false;
  for (const clave of Object.keys(t)) {
    if (new Date(t[clave].expiresAt).getTime() < hoy) {
      delete t[clave];
      cambios = true;
    }
  }
  if (cambios) store.save();
}

/* ------------------------------------------------------------------ */
/* Logica de negocio                                                   */
/* ------------------------------------------------------------------ */

function partesDe(userId) {
  return store.doc.entries.filter((e) => e.userId === userId);
}

function parteAbiertoDe(userId) {
  return partesDe(userId).find((e) => !e.endAt) || null;
}

function conNombre(entrada) {
  const u = store.doc.users.find((x) => x.id === entrada.userId);
  return Object.assign({}, entrada, { userName: u ? u.name : '(usuario borrado)' });
}

function ordenarPorInicioDesc(lista) {
  return lista.slice().sort((a, b) => (a.startAt < b.startAt ? 1 : -1));
}

function validarFecha(valor, campo) {
  const d = new Date(valor);
  if (!valor || Number.isNaN(d.getTime())) throw new ErrorApi(400, 'Fecha no válida en ' + campo + '.');
  return d.toISOString();
}

function limpiarTareas(valor) {
  if (!Array.isArray(valor)) return [];
  return valor
    .map((t) => texto(t, 80))
    .filter((t) => t.length > 0)
    .slice(0, 20);
}

/* ------------------------------------------------------------------ */
/* Rutas de la API                                                     */
/* ------------------------------------------------------------------ */

async function manejarApi(req, res, url) {
  const partes = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const ruta = partes.slice(1);
  const metodo = req.method;
  const cuerpo = metodo === 'GET' || metodo === 'DELETE' ? {} : await leerCuerpo(req);

  /* ---- Sesion ---- */

  if (metodo === 'POST' && ruta[0] === 'login') {
    const username = texto(cuerpo.username, 40).toLowerCase();
    const pin = texto(cuerpo.pin, 10);
    if (!username || !pin) throw new ErrorApi(400, 'Indica usuario y PIN.');
    if (bloqueado(username)) {
      throw new ErrorApi(429, 'Demasiados intentos fallidos. Espera 10 minutos.');
    }
    const usuario = store.doc.users.find((u) => u.username === username);
    if (!usuario || usuario.active === false || !comprobarPin(pin, usuario.pinHash)) {
      registrarIntentoFallido(username);
      throw new ErrorApi(401, 'Usuario o PIN incorrectos.');
    }
    intentos.delete(username);

    const token = crypto.randomBytes(24).toString('hex');
    store.doc.tokens[hashToken(token)] = {
      userId: usuario.id,
      createdAt: ahora(),
      expiresAt: new Date(Date.now() + DIAS_SESION * 864e5).toISOString(),
    };
    store.save();
    return json(res, 200, { token, user: usuarioPublico(usuario) });
  }

  if (metodo === 'POST' && ruta[0] === 'logout') {
    const cabecera = req.headers['authorization'] || '';
    const token = cabecera.startsWith('Bearer ') ? cabecera.slice(7).trim() : '';
    if (token) {
      delete store.doc.tokens[hashToken(token)];
      store.save();
    }
    return json(res, 200, { ok: true });
  }

  /* ---- Datos iniciales de la pantalla del trabajador ---- */

  if (metodo === 'GET' && ruta[0] === 'bootstrap') {
    const usuario = exigirUsuario(req);
    const mios = ordenarPorInicioDesc(partesDe(usuario.id)).slice(0, 30);
    return json(res, 200, {
      user: usuarioPublico(usuario),
      hotels: store.doc.hotels,
      taskTypes: store.doc.taskTypes,
      activeEntry: parteAbiertoDe(usuario.id),
      myEntries: mios,
      serverTime: ahora(),
    });
  }

  /* ---- Fichar ---- */

  if (metodo === 'POST' && ruta[0] === 'entries' && ruta[1] === 'start') {
    const usuario = exigirUsuario(req);
    const abierto = parteAbiertoDe(usuario.id);
    if (abierto) return json(res, 200, { entry: abierto, yaAbierto: true });

    const hotel = texto(cuerpo.hotel, 100);
    if (!store.doc.hotels.includes(hotel)) throw new ErrorApi(400, 'Elige un hotel de la lista.');

    const entrada = {
      id: crypto.randomUUID(),
      userId: usuario.id,
      hotel,
      startAt: ahora(),
      endAt: null,
      tasks: [],
      location: '',
      notes: '',
      createdBy: usuario.id,
    };
    store.doc.entries.push(entrada);
    store.save();
    return json(res, 201, { entry: entrada });
  }

  if (metodo === 'POST' && ruta[0] === 'entries' && ruta[2] === 'finish') {
    const usuario = exigirUsuario(req);
    const entrada = store.doc.entries.find((e) => e.id === ruta[1]);
    if (!entrada) throw new ErrorApi(404, 'Ese parte ya no existe.');
    if (entrada.userId !== usuario.id && usuario.role !== 'admin') {
      throw new ErrorApi(403, 'Ese parte no es tuyo.');
    }
    if (entrada.endAt) throw new ErrorApi(409, 'Ese parte ya estaba cerrado.');

    const notes = texto(cuerpo.notes, 4000);
    if (notes.length < 3) throw new ErrorApi(400, 'Escribe qué trabajo has hecho.');

    entrada.tasks = limpiarTareas(cuerpo.tasks);
    entrada.location = texto(cuerpo.location, 120);
    entrada.notes = notes;
    entrada.endAt = ahora();
    entrada.closedBy = usuario.id;
    store.save();
    return json(res, 200, { entry: entrada });
  }

  /* ---- Cancelar un fichaje abierto por error (solo el propio) ---- */

  if (metodo === 'POST' && ruta[0] === 'entries' && ruta[2] === 'cancel') {
    const usuario = exigirUsuario(req);
    const i = store.doc.entries.findIndex((e) => e.id === ruta[1]);
    if (i === -1) throw new ErrorApi(404, 'Ese parte ya no existe.');
    const entrada = store.doc.entries[i];
    if (entrada.userId !== usuario.id && usuario.role !== 'admin') {
      throw new ErrorApi(403, 'Ese parte no es tuyo.');
    }
    if (entrada.endAt) throw new ErrorApi(409, 'Ese parte ya está cerrado, avisa al administrador.');
    store.doc.entries.splice(i, 1);
    store.save();
    return json(res, 200, { ok: true });
  }

  /* ---- Cambiar el propio PIN ---- */

  if (metodo === 'POST' && ruta[0] === 'pin') {
    const usuario = exigirUsuario(req);
    if (!comprobarPin(texto(cuerpo.actual, 10), usuario.pinHash)) {
      throw new ErrorApi(400, 'El PIN actual no es correcto.');
    }
    const nuevo = texto(cuerpo.nuevo, 10);
    if (!pinValido(nuevo)) throw new ErrorApi(400, 'El PIN nuevo debe tener de 4 a 6 dígitos.');
    usuario.pinHash = hashPin(nuevo);
    store.save();
    return json(res, 200, { ok: true });
  }

  /* ---- Administracion: partes ---- */

  if (metodo === 'GET' && ruta[0] === 'admin' && ruta[1] === 'entries') {
    exigirAdmin(req);
    const p = url.searchParams;
    const desde = p.get('from');
    const hasta = p.get('to');
    const userId = p.get('userId');
    const hotel = p.get('hotel');

    let lista = store.doc.entries;
    if (desde) lista = lista.filter((e) => e.startAt >= desde + 'T00:00:00.000Z');
    if (hasta) lista = lista.filter((e) => e.startAt <= hasta + 'T23:59:59.999Z');
    if (userId) lista = lista.filter((e) => e.userId === userId);
    if (hotel) lista = lista.filter((e) => e.hotel === hotel);

    return json(res, 200, {
      entries: ordenarPorInicioDesc(lista).map(conNombre),
      openNow: ordenarPorInicioDesc(store.doc.entries.filter((e) => !e.endAt)).map(conNombre),
      users: store.doc.users.map(usuarioPublico),
      hotels: store.doc.hotels,
      taskTypes: store.doc.taskTypes,
      serverTime: ahora(),
    });
  }

  if (metodo === 'POST' && ruta[0] === 'admin' && ruta[1] === 'entries') {
    const admin = exigirAdmin(req);
    const usuario = store.doc.users.find((u) => u.id === texto(cuerpo.userId, 60));
    if (!usuario) throw new ErrorApi(400, 'Elige un trabajador.');
    const hotel = texto(cuerpo.hotel, 100);
    if (!store.doc.hotels.includes(hotel)) throw new ErrorApi(400, 'Elige un hotel de la lista.');

    const startAt = validarFecha(cuerpo.startAt, 'la hora de entrada');
    const endAt = cuerpo.endAt ? validarFecha(cuerpo.endAt, 'la hora de salida') : null;
    if (endAt && endAt <= startAt) throw new ErrorApi(400, 'La salida debe ser posterior a la entrada.');

    const entrada = {
      id: crypto.randomUUID(),
      userId: usuario.id,
      hotel,
      startAt,
      endAt,
      tasks: limpiarTareas(cuerpo.tasks),
      location: texto(cuerpo.location, 120),
      notes: texto(cuerpo.notes, 4000),
      createdBy: admin.id,
      manual: true,
    };
    store.doc.entries.push(entrada);
    store.save();
    return json(res, 201, { entry: conNombre(entrada) });
  }

  if (metodo === 'PATCH' && ruta[0] === 'admin' && ruta[1] === 'entries' && ruta[2]) {
    const admin = exigirAdmin(req);
    const entrada = store.doc.entries.find((e) => e.id === ruta[2]);
    if (!entrada) throw new ErrorApi(404, 'Ese parte no existe.');

    if (cuerpo.hotel !== undefined) {
      const hotel = texto(cuerpo.hotel, 100);
      if (!store.doc.hotels.includes(hotel)) throw new ErrorApi(400, 'Elige un hotel de la lista.');
      entrada.hotel = hotel;
    }
    if (cuerpo.startAt !== undefined) entrada.startAt = validarFecha(cuerpo.startAt, 'la hora de entrada');
    if (cuerpo.endAt !== undefined) {
      entrada.endAt = cuerpo.endAt ? validarFecha(cuerpo.endAt, 'la hora de salida') : null;
    }
    if (entrada.endAt && entrada.endAt <= entrada.startAt) {
      throw new ErrorApi(400, 'La salida debe ser posterior a la entrada.');
    }
    if (cuerpo.tasks !== undefined) entrada.tasks = limpiarTareas(cuerpo.tasks);
    if (cuerpo.location !== undefined) entrada.location = texto(cuerpo.location, 120);
    if (cuerpo.notes !== undefined) entrada.notes = texto(cuerpo.notes, 4000);

    entrada.editedBy = admin.id;
    entrada.editedAt = ahora();
    store.save();
    return json(res, 200, { entry: conNombre(entrada) });
  }

  if (metodo === 'DELETE' && ruta[0] === 'admin' && ruta[1] === 'entries' && ruta[2]) {
    exigirAdmin(req);
    const i = store.doc.entries.findIndex((e) => e.id === ruta[2]);
    if (i === -1) throw new ErrorApi(404, 'Ese parte no existe.');
    store.doc.entries.splice(i, 1);
    store.save();
    return json(res, 200, { ok: true });
  }

  /* ---- Administracion: trabajadores ---- */

  if (metodo === 'GET' && ruta[0] === 'admin' && ruta[1] === 'users') {
    exigirAdmin(req);
    return json(res, 200, { users: store.doc.users.map(usuarioPublico) });
  }

  if (metodo === 'POST' && ruta[0] === 'admin' && ruta[1] === 'users') {
    exigirAdmin(req);
    const name = texto(cuerpo.name, 80);
    const username = texto(cuerpo.username, 40).toLowerCase().replace(/\s+/g, '');
    const pin = texto(cuerpo.pin, 10);
    const role = cuerpo.role === 'admin' ? 'admin' : 'worker';

    if (name.length < 2) throw new ErrorApi(400, 'Escribe el nombre del trabajador.');
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      throw new ErrorApi(400, 'El usuario debe tener 3 o más letras/números, sin espacios ni acentos.');
    }
    if (store.doc.users.some((u) => u.username === username)) {
      throw new ErrorApi(409, 'Ese nombre de usuario ya existe.');
    }
    if (!pinValido(pin)) throw new ErrorApi(400, 'El PIN debe tener de 4 a 6 dígitos.');

    const usuario = {
      id: crypto.randomUUID(),
      username,
      name,
      role,
      pinHash: hashPin(pin),
      active: true,
      createdAt: ahora(),
    };
    store.doc.users.push(usuario);
    store.save();
    return json(res, 201, { user: usuarioPublico(usuario) });
  }

  if (metodo === 'PATCH' && ruta[0] === 'admin' && ruta[1] === 'users' && ruta[2]) {
    const admin = exigirAdmin(req);
    const usuario = store.doc.users.find((u) => u.id === ruta[2]);
    if (!usuario) throw new ErrorApi(404, 'Ese trabajador no existe.');

    if (cuerpo.name !== undefined) {
      const name = texto(cuerpo.name, 80);
      if (name.length < 2) throw new ErrorApi(400, 'Escribe el nombre del trabajador.');
      usuario.name = name;
    }
    if (cuerpo.pin !== undefined && cuerpo.pin !== '') {
      if (!pinValido(texto(cuerpo.pin, 10))) throw new ErrorApi(400, 'El PIN debe tener de 4 a 6 dígitos.');
      usuario.pinHash = hashPin(texto(cuerpo.pin, 10));
      cerrarSesionesDe(usuario.id);
    }
    if (cuerpo.role !== undefined) {
      const role = cuerpo.role === 'admin' ? 'admin' : 'worker';
      if (usuario.id === admin.id && role !== 'admin') {
        throw new ErrorApi(400, 'No puedes quitarte a ti mismo el rol de administrador.');
      }
      usuario.role = role;
    }
    if (cuerpo.active !== undefined) {
      const active = cuerpo.active !== false;
      if (usuario.id === admin.id && !active) {
        throw new ErrorApi(400, 'No puedes desactivar tu propio usuario.');
      }
      usuario.active = active;
      if (!active) cerrarSesionesDe(usuario.id);
    }
    store.save();
    return json(res, 200, { user: usuarioPublico(usuario) });
  }

  /* ---- Administracion: ajustes ---- */

  if (metodo === 'PUT' && ruta[0] === 'admin' && ruta[1] === 'settings') {
    exigirAdmin(req);
    if (Array.isArray(cuerpo.hotels)) {
      const hotels = cuerpo.hotels.map((h) => texto(h, 100)).filter(Boolean).slice(0, 30);
      if (hotels.length === 0) throw new ErrorApi(400, 'Debe haber al menos un hotel.');
      store.doc.hotels = hotels;
    }
    if (Array.isArray(cuerpo.taskTypes)) {
      const tipos = cuerpo.taskTypes.map((t) => texto(t, 80)).filter(Boolean).slice(0, 60);
      if (tipos.length === 0) throw new ErrorApi(400, 'Debe haber al menos un tipo de tarea.');
      store.doc.taskTypes = tipos;
    }
    store.save();
    return json(res, 200, { hotels: store.doc.hotels, taskTypes: store.doc.taskTypes });
  }

  throw new ErrorApi(404, 'Ruta no encontrada.');
}

function cerrarSesionesDe(userId) {
  const t = store.doc.tokens;
  for (const clave of Object.keys(t)) {
    if (t[clave].userId === userId) delete t[clave];
  }
}

/* ------------------------------------------------------------------ */
/* Ficheros estaticos                                                  */
/* ------------------------------------------------------------------ */

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function servirEstatico(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';

  const destino = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!destino.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Prohibido');
    return;
  }

  fs.readFile(destino, (err, datos) => {
    if (err) {
      // Cualquier ruta desconocida devuelve la app (navegacion de una sola pagina).
      fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, html) => {
        if (err2) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado');
          return;
        }
        res.writeHead(200, { 'Content-Type': TIPOS['.html'], 'Cache-Control': 'no-store' });
        res.end(html);
      });
      return;
    }
    const tipo = TIPOS[path.extname(destino).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
    res.end(datos);
  });
}

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

async function crearAdminSiHaceFalta() {
  if (store.doc.users.length > 0) return null;
  const pin = process.env.ADMIN_PIN && pinValido(process.env.ADMIN_PIN)
    ? process.env.ADMIN_PIN
    : '1234';
  store.doc.users.push({
    id: crypto.randomUUID(),
    username: 'admin',
    name: 'Administración',
    role: 'admin',
    pinHash: hashPin(pin),
    active: true,
    createdAt: ahora(),
  });
  await store.flush();
  return pin;
}

async function main() {
  store = await createStore();
  const pinInicial = await crearAdminSiHaceFalta();
  limpiarTokensCaducados();

  const servidor = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));

    if (url.pathname.startsWith('/api/')) {
      manejarApi(req, res, url).catch((err) => {
        const status = err.status || 500;
        if (status >= 500) console.error('[error]', err);
        json(res, status, { error: err.message || 'Error del servidor.' });
      });
      return;
    }
    servirEstatico(req, res, url);
  });

  servidor.listen(PORT, () => {
    console.log('');
    console.log('  Control de mantenimiento en marcha');
    console.log('  ---------------------------------');
    console.log('  Local:   http://localhost:' + PORT);
    for (const ip of ipsLocales()) console.log('  En red:  http://' + ip + ':' + PORT);
    console.log('  Datos:   ' + store.descripcion);
    if (pinInicial) {
      console.log('');
      console.log('  Usuario administrador creado ->  usuario: admin   PIN: ' + pinInicial);
      console.log('  Cambia el PIN desde Ajustes en cuanto entres.');
    }
    console.log('');
  });

  for (const senal of ['SIGINT', 'SIGTERM']) {
    process.on(senal, async () => {
      try {
        await store.flush();
      } catch (err) {
        console.error('[datos] error al guardar antes de cerrar:', err.message);
      }
      process.exit(0);
    });
  }
}

function ipsLocales() {
  const os = require('node:os');
  const salida = [];
  const redes = os.networkInterfaces();
  for (const nombre of Object.keys(redes)) {
    for (const red of redes[nombre] || []) {
      if (red.family === 'IPv4' && !red.internal) salida.push(red.address);
    }
  }
  return salida;
}

main().catch((err) => {
  console.error('No se pudo arrancar:', err);
  process.exit(1);
});
