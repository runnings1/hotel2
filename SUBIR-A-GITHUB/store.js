'use strict';

/*
 * Almacenamiento de datos.
 *
 * - Sin configuracion: guarda todo en data/data.json (ideal en un PC propio o
 *   en un servidor con disco persistente).
 * - Con la variable de entorno DATABASE_URL: guarda el mismo documento JSON en
 *   una base de datos PostgreSQL (necesario en hostings gratuitos, donde el
 *   disco se borra en cada reinicio).
 *
 * En ambos casos el resto de la aplicacion trabaja contra `store.doc`, un
 * objeto normal en memoria, y llama a `store.save()` tras cada cambio.
 */

const fs = require('node:fs');
const path = require('node:path');

const HOTELES_INICIALES = ['Hotel Liria', 'Hotel Puerta de la Serranía'];

const TAREAS_INICIALES = [
  'Televisión',
  'Cerraduras',
  'Microondas',
  'Baños / Fontanería',
  'Filtros / Climatización',
  'Electricidad / Iluminación',
  'Mobiliario',
  'Pintura / Albañilería',
  'Cerrajería exterior / Puertas',
  'Otros',
];

function documentoInicial() {
  return {
    version: 1,
    hotels: HOTELES_INICIALES.slice(),
    taskTypes: TAREAS_INICIALES.slice(),
    users: [],
    entries: [],
    tokens: {},
  };
}

/* Rellena claves que falten si el fichero viene de una version anterior. */
function normalizar(doc) {
  const base = documentoInicial();
  const out = Object.assign(base, doc || {});
  if (!Array.isArray(out.hotels) || out.hotels.length === 0) out.hotels = base.hotels;
  if (!Array.isArray(out.taskTypes) || out.taskTypes.length === 0) out.taskTypes = base.taskTypes;
  if (!Array.isArray(out.users)) out.users = [];
  if (!Array.isArray(out.entries)) out.entries = [];
  if (!out.tokens || typeof out.tokens !== 'object') out.tokens = {};
  return out;
}

function crearStoreFichero() {
  const dir = process.env.DATA_DIR || path.join(__dirname, 'data');
  const file = path.join(dir, 'data.json');
  const tmp = file + '.tmp';

  fs.mkdirSync(dir, { recursive: true });

  let doc = documentoInicial();
  if (fs.existsSync(file)) {
    try {
      doc = normalizar(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (err) {
      // Nunca perdemos datos en silencio: apartamos el fichero ilegible.
      const backup = file + '.corrupto-' + Date.now();
      fs.renameSync(file, backup);
      console.error('[datos] data.json ilegible, guardado como ' + backup);
    }
  }

  let pendiente = null;
  function escribir() {
    pendiente = null;
    // Escritura atomica: primero a un temporal, luego rename.
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  }

  return {
    doc,
    descripcion: 'fichero ' + file,
    save() {
      if (pendiente) return;
      pendiente = setTimeout(escribir, 150);
      if (pendiente.unref) pendiente.unref();
    },
    flush() {
      if (pendiente) clearTimeout(pendiente);
      escribir();
    },
  };
}

async function crearStorePostgres() {
  let Pool;
  try {
    ({ Pool } = require('pg'));
  } catch (err) {
    throw new Error(
      'DATABASE_URL esta configurada pero falta el paquete "pg". Ejecuta: npm install'
    );
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false },
    max: 3,
  });

  await pool.query(
    'CREATE TABLE IF NOT EXISTS app_state (id int PRIMARY KEY, doc jsonb NOT NULL)'
  );

  const res = await pool.query('SELECT doc FROM app_state WHERE id = 1');
  const doc = normalizar(res.rows[0] ? res.rows[0].doc : null);
  await pool.query(
    'INSERT INTO app_state (id, doc) VALUES (1, $1) ON CONFLICT (id) DO NOTHING',
    [JSON.stringify(doc)]
  );

  let pendiente = null;
  let guardando = false;
  let repetir = false;

  async function escribir() {
    pendiente = null;
    if (guardando) {
      repetir = true;
      return;
    }
    guardando = true;
    try {
      await pool.query('UPDATE app_state SET doc = $1 WHERE id = 1', [JSON.stringify(doc)]);
    } catch (err) {
      console.error('[datos] error guardando en PostgreSQL:', err.message);
    } finally {
      guardando = false;
      if (repetir) {
        repetir = false;
        escribir();
      }
    }
  }

  return {
    doc,
    descripcion: 'PostgreSQL',
    save() {
      if (pendiente) return;
      pendiente = setTimeout(escribir, 150);
      if (pendiente.unref) pendiente.unref();
    },
    async flush() {
      if (pendiente) clearTimeout(pendiente);
      await escribir();
    },
  };
}

async function createStore() {
  if (process.env.DATABASE_URL) return crearStorePostgres();
  return crearStoreFichero();
}

module.exports = { createStore, documentoInicial, HOTELES_INICIALES, TAREAS_INICIALES };
