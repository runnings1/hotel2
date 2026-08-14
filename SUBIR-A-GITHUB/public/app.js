'use strict';

/* ================================================================
   Control de mantenimiento - interfaz
   ================================================================ */

var estado = {
  token: localStorage.getItem('token') || '',
  user: null,
  hotels: [],
  taskTypes: [],
  activeEntry: null,
  myEntries: [],
  vista: 'trabajador',   // 'trabajador' | 'admin'
  pestana: 'curso',      // pestana del panel de administracion
  admin: null,           // datos cargados del panel
  filtros: { from: '', to: '', userId: '', hotel: '' },
  cargando: false,
};

var app = document.getElementById('app');
var cajaAviso = document.getElementById('aviso');
var temporizador = null;

/* ---------------- utilidades ---------------- */

function h(tag, props) {
  var el = document.createElement(tag);
  if (props) {
    for (var k in props) {
      var v = props[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (var i = 2; i < arguments.length; i++) {
    var hijo = arguments[i];
    if (hijo === null || hijo === undefined || hijo === false) continue;
    if (Array.isArray(hijo)) {
      hijo.forEach(function (x) { if (x) el.appendChild(x); });
    } else if (typeof hijo === 'string' || typeof hijo === 'number') {
      el.appendChild(document.createTextNode(String(hijo)));
    } else {
      el.appendChild(hijo);
    }
  }
  return el;
}

function avisar(mensaje, esError) {
  cajaAviso.textContent = mensaje;
  cajaAviso.className = 'aviso' + (esError ? ' error' : '');
  cajaAviso.hidden = false;
  clearTimeout(avisar._t);
  avisar._t = setTimeout(function () { cajaAviso.hidden = true; }, esError ? 5200 : 2800);
}

function api(ruta, opciones) {
  opciones = opciones || {};
  var cab = { 'Content-Type': 'application/json' };
  if (estado.token) cab['Authorization'] = 'Bearer ' + estado.token;
  return fetch('/api/' + ruta, {
    method: opciones.method || 'GET',
    headers: cab,
    body: opciones.body ? JSON.stringify(opciones.body) : undefined,
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (datos) {
      if (!r.ok) {
        if (r.status === 401 && estado.user) cerrarSesionLocal();
        throw new Error(datos.error || 'Error de conexión.');
      }
      return datos;
    });
  }, function () {
    throw new Error('Sin conexión. Comprueba la cobertura e inténtalo otra vez.');
  });
}

var F_FECHA = { day: '2-digit', month: '2-digit', year: 'numeric' };
var F_HORA = { hour: '2-digit', minute: '2-digit' };

function fFecha(iso) { return new Date(iso).toLocaleDateString('es-ES', F_FECHA); }
function fHora(iso) { return new Date(iso).toLocaleTimeString('es-ES', F_HORA); }
function fFechaHora(iso) { return fFecha(iso) + ' · ' + fHora(iso); }

function duracionMs(entrada, hasta) {
  var fin = entrada.endAt ? new Date(entrada.endAt).getTime() : (hasta || Date.now());
  return Math.max(0, fin - new Date(entrada.startAt).getTime());
}

function reloj(ms) {
  var s = Math.floor(ms / 1000);
  var hh = Math.floor(s / 3600);
  var mm = Math.floor((s % 3600) / 60);
  var ss = s % 60;
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss;
}

function horasBonito(ms) {
  var min = Math.round(ms / 60000);
  var hh = Math.floor(min / 60);
  var mm = min % 60;
  if (hh === 0) return mm + ' min';
  return hh + ' h ' + (mm < 10 ? '0' : '') + mm + ' min';
}

function horasDecimal(ms) { return (ms / 3600000).toFixed(2).replace('.', ','); }

function aInputLocal(iso) {
  var d = iso ? new Date(iso) : new Date();
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
    'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function deInputLocal(valor) {
  if (!valor) return null;
  var d = new Date(valor);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function hoyISO() { return aInputLocal(new Date().toISOString()).slice(0, 10); }

/* ---------------- sesion ---------------- */

function cerrarSesionLocal() {
  estado.token = '';
  estado.user = null;
  estado.admin = null;
  localStorage.removeItem('token');
  pintar();
}

function entrar(username, pin) {
  return api('login', { method: 'POST', body: { username: username, pin: pin } })
    .then(function (datos) {
      estado.token = datos.token;
      localStorage.setItem('token', datos.token);
      estado.user = datos.user;
      estado.vista = datos.user.role === 'admin' ? 'admin' : 'trabajador';
      return cargarInicio();
    });
}

function salir() {
  api('logout', { method: 'POST' }).catch(function () {});
  cerrarSesionLocal();
}

function cargarInicio() {
  return api('bootstrap').then(function (d) {
    estado.user = d.user;
    if (d.user.role !== 'admin') estado.vista = 'trabajador';
    else estado.vista = localStorage.getItem('vista') || 'admin';
    estado.hotels = d.hotels;
    estado.taskTypes = d.taskTypes;
    estado.activeEntry = d.activeEntry;
    estado.myEntries = d.myEntries;
    pintar();
  });
}

function cargarAdmin() {
  var q = [];
  var f = estado.filtros;
  if (f.from) q.push('from=' + f.from);
  if (f.to) q.push('to=' + f.to);
  if (f.userId) q.push('userId=' + encodeURIComponent(f.userId));
  if (f.hotel) q.push('hotel=' + encodeURIComponent(f.hotel));
  return api('admin/entries' + (q.length ? '?' + q.join('&') : '')).then(function (d) {
    estado.admin = d;
    estado.hotels = d.hotels;
    estado.taskTypes = d.taskTypes;
    pintar();
  });
}

/* ================================================================
   Pantalla de acceso
   ================================================================ */

function vistaLogin() {
  var usuario = h('input', { type: 'text', id: 'u', autocapitalize: 'none', autocorrect: 'off',
    autocomplete: 'username', placeholder: 'tu usuario' });
  var pin = h('input', { type: 'password', id: 'p', class: 'pin', inputmode: 'numeric',
    autocomplete: 'current-password', maxlength: '6', placeholder: '····' });
  var error = h('div', { class: 'error-linea', hidden: true });
  var boton = h('button', { class: 'ancho', type: 'submit', text: 'Entrar' });

  var form = h('form', {
    onsubmit: function (ev) {
      ev.preventDefault();
      error.hidden = true;
      boton.disabled = true;
      boton.textContent = 'Entrando…';
      entrar(usuario.value.trim(), pin.value.trim()).catch(function (err) {
        error.textContent = err.message;
        error.hidden = false;
        boton.disabled = false;
        boton.textContent = 'Entrar';
        pin.value = '';
        pin.focus();
      });
    }
  },
    error,
    h('label', { for: 'u', text: 'Usuario' }), usuario,
    h('label', { for: 'p', text: 'PIN' }), pin,
    h('div', { style: 'height:16px' }),
    boton
  );

  return h('div', { class: 'contenido', style: 'max-width:420px;padding-top:12vh' },
    h('div', { style: 'text-align:center;margin-bottom:22px' },
      h('div', { style: 'font-size:40px' , text: '🛠️' }),
      h('h1', { style: 'margin:8px 0 2px;font-size:22px', text: 'Control de mantenimiento' }),
      h('p', { class: 'sub', style: 'margin:0', text: 'Hotel Liria · Hotel Puerta de la Serranía' })
    ),
    h('div', { class: 'tarjeta' }, form),
    h('p', { class: 'pie', text: 'Si no recuerdas tu PIN, pídeselo a administración.' })
  );
}

/* ================================================================
   Pantalla del trabajador
   ================================================================ */

function vistaTrabajador() {
  var cont = h('div', { class: 'contenido' });

  if (estado.activeEntry) {
    cont.appendChild(tarjetaEnCurso(estado.activeEntry));
  } else {
    cont.appendChild(tarjetaEmpezar());
  }

  cont.appendChild(h('h3', { style: 'margin:22px 4px 10px;font-size:15px', text: 'Mis últimos partes' }));

  if (estado.myEntries.length === 0) {
    cont.appendChild(h('div', { class: 'vacio', text: 'Todavía no has registrado ningún trabajo.' }));
  } else {
    estado.myEntries.forEach(function (e) {
      cont.appendChild(tarjetaParte(e, false));
    });
  }

  return cont;
}

function tarjetaEmpezar() {
  var elegido = localStorage.getItem('ultimoHotel') || '';
  if (estado.hotels.indexOf(elegido) === -1) elegido = estado.hotels.length === 1 ? estado.hotels[0] : '';

  var botones = [];
  var boton = h('button', {
    class: 'boton-gigante',
    disabled: !elegido,
    onclick: function () {
      if (!elegido) return;
      boton.disabled = true;
      boton.textContent = 'Registrando…';
      api('entries/start', { method: 'POST', body: { hotel: elegido } })
        .then(function (d) {
          localStorage.setItem('ultimoHotel', elegido);
          estado.activeEntry = d.entry;
          avisar('Entrada registrada a las ' + fHora(d.entry.startAt));
          pintar();
        })
        .catch(function (err) {
          avisar(err.message, true);
          pintar();
        });
    }
  }, h('span', { text: '▶  ENTRAR' }), h('small', { text: 'Empezar el turno' }));

  function refrescar() {
    botones.forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.hotel === elegido ? 'true' : 'false'); });
    boton.disabled = !elegido;
  }

  var lista = h('div', { class: 'hoteles' });
  estado.hotels.forEach(function (nombre) {
    var b = h('button', {
      class: 'hotel-op', type: 'button', 'aria-pressed': 'false',
      onclick: function () { elegido = nombre; refrescar(); }
    }, h('span', { class: 'punto' }), h('span', { text: nombre }));
    b.dataset.hotel = nombre;
    botones.push(b);
    lista.appendChild(b);
  });
  refrescar();

  return h('div', { class: 'tarjeta' },
    h('h2', { text: 'Hola, ' + estado.user.name.split(' ')[0] }),
    h('p', { class: 'sub', text: '¿En qué hotel vas a trabajar?' }),
    lista,
    h('div', { style: 'height:18px' }),
    boton
  );
}

function tarjetaEnCurso(entrada) {
  var tiempo = h('div', { class: 'tiempo', text: reloj(duracionMs(entrada)) });

  clearInterval(temporizador);
  temporizador = setInterval(function () {
    if (!document.body.contains(tiempo)) { clearInterval(temporizador); return; }
    tiempo.textContent = reloj(duracionMs(entrada));
  }, 1000);

  var parar = h('button', {
    class: 'boton-gigante parar',
    onclick: function () { modalFinalizar(entrada); }
  }, h('span', { text: '■  FINALIZAR' }), h('small', { text: 'Y anotar el trabajo hecho' }));

  return h('div', { class: 'tarjeta' },
    h('div', { style: 'text-align:center' }, h('span', { class: 'pulso' }, h('i'), 'Turno en curso')),
    h('div', { class: 'crono' },
      tiempo,
      h('div', { class: 'desde', text: entrada.hotel + ' · desde las ' + fHora(entrada.startAt) })
    ),
    h('div', { style: 'height:16px' }),
    parar,
    h('div', { style: 'text-align:center;margin-top:6px' },
      h('button', {
        class: 'texto', text: 'He fichado por error, anular',
        onclick: function () {
          if (!confirm('¿Anular esta entrada? No se guardará ningún parte.')) return;
          api('entries/' + entrada.id + '/cancel', { method: 'POST' })
            .then(function () {
              estado.activeEntry = null;
              avisar('Entrada anulada.');
              pintar();
            })
            .catch(function (err) { avisar(err.message, true); });
        }
      })
    )
  );
}

/* ---------------- modal: finalizar turno ---------------- */

function modalFinalizar(entrada) {
  var seleccionadas = [];
  var chips = h('div', { class: 'chips' });
  estado.taskTypes.forEach(function (t) {
    var c = h('button', {
      type: 'button', class: 'chip', 'aria-pressed': 'false', text: t,
      onclick: function () {
        var i = seleccionadas.indexOf(t);
        if (i === -1) { seleccionadas.push(t); c.setAttribute('aria-pressed', 'true'); }
        else { seleccionadas.splice(i, 1); c.setAttribute('aria-pressed', 'false'); }
      }
    });
    chips.appendChild(c);
  });

  var lugar = h('input', { type: 'text', placeholder: 'Ej.: hab. 204, cocina, pasillo 2ª planta' });
  var notas = h('textarea', { placeholder: 'Explica qué has hecho: avería, solución, material usado, si queda algo pendiente…' });
  var error = h('div', { class: 'error-linea', hidden: true });

  var guardar = h('button', { class: 'ancho', text: 'Guardar parte y salir' });
  guardar.addEventListener('click', function () {
    var texto = notas.value.trim();
    if (texto.length < 3) {
      error.textContent = 'Escribe qué trabajo has hecho antes de guardar.';
      error.hidden = false;
      notas.focus();
      return;
    }
    error.hidden = true;
    guardar.disabled = true;
    guardar.textContent = 'Guardando…';
    api('entries/' + entrada.id + '/finish', {
      method: 'POST',
      body: { tasks: seleccionadas, location: lugar.value.trim(), notes: texto }
    })
      .then(function () {
        cerrarModal();
        avisar('Parte guardado. ¡Buen trabajo!');
        return cargarInicio();
      })
      .catch(function (err) {
        error.textContent = err.message;
        error.hidden = false;
        guardar.disabled = false;
        guardar.textContent = 'Guardar parte y salir';
      });
  });

  abrirModal(
    h('div', null,
      h('h2', { text: 'Parte de trabajo' }),
      h('p', { class: 'sub', text: entrada.hotel + ' · ' + fHora(entrada.startAt) + ' → ' + fHora(new Date().toISOString()) + ' (' + horasBonito(duracionMs(entrada)) + ')' }),
      error,
      h('label', { text: '¿Qué has tocado? (puedes marcar varios)' }), chips,
      h('label', { text: 'Habitación o zona' }), lugar,
      h('label', { text: 'Describe el trabajo realizado *' }), notas,
      h('div', { style: 'height:18px' }),
      guardar,
      h('div', { style: 'height:8px' }),
      h('button', { class: 'ancho secundario', text: 'Seguir trabajando', onclick: cerrarModal })
    )
  );
  setTimeout(function () { notas.focus(); }, 120);
}

/* ================================================================
   Panel de administracion
   ================================================================ */

function vistaAdmin() {
  var cont = h('div', { class: 'contenido' });
  if (!estado.admin) {
    cont.appendChild(h('div', { class: 'vacio', text: 'Cargando datos…' }));
    cargarAdmin().catch(function (err) { avisar(err.message, true); });
    return cont;
  }
  if (estado.pestana === 'curso') pestanaEnCurso(cont);
  else if (estado.pestana === 'partes') pestanaPartes(cont);
  else if (estado.pestana === 'equipo') pestanaEquipo(cont);
  else pestanaAjustes(cont);
  return cont;
}

/* ---------------- en curso ---------------- */

function pestanaEnCurso(cont) {
  var abiertos = estado.admin.openNow;
  var hoy = hoyISO();
  var deHoy = estado.admin.entries.filter(function (e) { return aInputLocal(e.startAt).slice(0, 10) === hoy; });
  var msHoy = deHoy.reduce(function (a, e) { return a + duracionMs(e); }, 0);

  cont.appendChild(h('div', { class: 'resumen' },
    h('div', { class: 'dato' }, h('b', { text: String(abiertos.length) }), h('span', { text: 'dentro ahora' })),
    h('div', { class: 'dato' }, h('b', { text: String(deHoy.length) }), h('span', { text: 'partes hoy' })),
    h('div', { class: 'dato' }, h('b', { text: horasBonito(msHoy) }), h('span', { text: 'trabajado hoy' }))
  ));

  cont.appendChild(h('h3', { style: 'margin:16px 4px 10px', text: 'Quién está trabajando ahora' }));
  if (abiertos.length === 0) {
    cont.appendChild(h('div', { class: 'vacio', text: 'Ahora mismo no hay nadie fichado.' }));
  } else {
    abiertos.forEach(function (e) { cont.appendChild(tarjetaParte(e, true)); });
  }

  cont.appendChild(h('h3', { style: 'margin:24px 4px 10px', text: 'Partes de hoy' }));
  var cerradosHoy = deHoy.filter(function (e) { return e.endAt; });
  if (cerradosHoy.length === 0) {
    cont.appendChild(h('div', { class: 'vacio', text: 'Todavía no hay partes cerrados hoy.' }));
  } else {
    cerradosHoy.forEach(function (e) { cont.appendChild(tarjetaParte(e, true)); });
  }

  cont.appendChild(h('div', { style: 'height:10px' }));
  cont.appendChild(h('button', {
    class: 'ancho secundario', text: '↻ Actualizar',
    onclick: function () { cargarAdmin().catch(function (err) { avisar(err.message, true); }); }
  }));
}

/* ---------------- partes con filtros ---------------- */

function pestanaPartes(cont) {
  var f = estado.filtros;

  var desde = h('input', { type: 'date', value: f.from });
  var hasta = h('input', { type: 'date', value: f.to });

  var quien = h('select');
  quien.appendChild(h('option', { value: '', text: 'Todos los trabajadores' }));
  estado.admin.users.forEach(function (u) {
    quien.appendChild(h('option', { value: u.id, text: u.name, selected: f.userId === u.id }));
  });

  var hotel = h('select');
  hotel.appendChild(h('option', { value: '', text: 'Los dos hoteles' }));
  estado.hotels.forEach(function (nombre) {
    hotel.appendChild(h('option', { value: nombre, text: nombre, selected: f.hotel === nombre }));
  });

  function aplicar() {
    estado.filtros = { from: desde.value, to: hasta.value, userId: quien.value, hotel: hotel.value };
    cargarAdmin().catch(function (err) { avisar(err.message, true); });
  }

  cont.appendChild(h('div', { class: 'tarjeta' },
    h('h3', { text: 'Filtrar partes' }),
    h('div', { class: 'fila' },
      h('div', null, h('label', { text: 'Desde' }), desde),
      h('div', null, h('label', { text: 'Hasta' }), hasta)
    ),
    h('div', { class: 'fila', style: 'margin-top:12px' },
      h('div', null, h('label', { text: 'Trabajador' }), quien),
      h('div', null, h('label', { text: 'Hotel' }), hotel)
    ),
    h('div', { class: 'fila', style: 'margin-top:16px' },
      h('button', { text: 'Aplicar', onclick: aplicar }),
      h('button', {
        class: 'secundario', text: 'Este mes',
        onclick: function () {
          var d = new Date();
          desde.value = aInputLocal(new Date(d.getFullYear(), d.getMonth(), 1).toISOString()).slice(0, 10);
          hasta.value = hoyISO();
          aplicar();
        }
      }),
      h('button', {
        class: 'secundario', text: 'Limpiar',
        onclick: function () {
          desde.value = ''; hasta.value = ''; quien.value = ''; hotel.value = '';
          aplicar();
        }
      })
    )
  ));

  var lista = estado.admin.entries;
  var total = lista.reduce(function (a, e) { return a + duracionMs(e); }, 0);

  /* Totales por trabajador */
  var porPersona = {};
  lista.forEach(function (e) {
    if (!porPersona[e.userName]) porPersona[e.userName] = { ms: 0, n: 0 };
    porPersona[e.userName].ms += duracionMs(e);
    porPersona[e.userName].n += 1;
  });

  cont.appendChild(h('div', { class: 'resumen' },
    h('div', { class: 'dato' }, h('b', { text: String(lista.length) }), h('span', { text: 'partes' })),
    h('div', { class: 'dato' }, h('b', { text: horasBonito(total) }), h('span', { text: 'tiempo total' }))
  ));

  var nombres = Object.keys(porPersona).sort();
  if (nombres.length > 1) {
    var tabla = h('div', { class: 'tarjeta' }, h('h3', { text: 'Total por trabajador' }));
    nombres.forEach(function (n) {
      tabla.appendChild(h('div', { style: 'display:flex;gap:10px;padding:7px 0;border-top:1px solid var(--borde)' },
        h('span', { class: 'crece', style: 'flex:1', text: n }),
        h('span', { style: 'color:var(--suave)', text: porPersona[n].n + ' partes' }),
        h('b', { style: 'font-variant-numeric:tabular-nums', text: horasBonito(porPersona[n].ms) })
      ));
    });
    cont.appendChild(tabla);
  }

  cont.appendChild(h('div', { class: 'fila', style: 'margin-bottom:14px' },
    h('button', { class: 'secundario', text: '⬇ Descargar Excel (CSV)', onclick: function () { descargarCsv(lista); } }),
    h('button', { class: 'secundario', text: '+ Añadir parte a mano', onclick: function () { modalParteManual(null); } })
  ));

  if (lista.length === 0) {
    cont.appendChild(h('div', { class: 'vacio', text: 'No hay partes con esos filtros.' }));
  } else {
    lista.forEach(function (e) { cont.appendChild(tarjetaParte(e, true)); });
  }
}

function descargarCsv(lista) {
  var cabeceras = ['Trabajador', 'Hotel', 'Fecha', 'Entrada', 'Salida', 'Horas', 'Tareas', 'Zona', 'Descripción'];
  var filas = lista.map(function (e) {
    return [
      e.userName,
      e.hotel,
      fFecha(e.startAt),
      fHora(e.startAt),
      e.endAt ? fHora(e.endAt) : 'SIN CERRAR',
      e.endAt ? horasDecimal(duracionMs(e)) : '',
      (e.tasks || []).join(' / '),
      e.location || '',
      (e.notes || '').replace(/\r?\n/g, ' '),
    ];
  });
  var esc = function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; };
  var csv = [cabeceras].concat(filas).map(function (f) { return f.map(esc).join(';'); }).join('\r\n');

  var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  var url = URL.createObjectURL(blob);
  var a = h('a', { href: url, download: 'mantenimiento-' + hoyISO() + '.csv' });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
}

/* ---------------- equipo ---------------- */

function pestanaEquipo(cont) {
  cont.appendChild(h('button', {
    class: 'ancho', text: '+ Nuevo trabajador',
    onclick: function () { modalUsuario(null); }
  }));
  cont.appendChild(h('div', { style: 'height:16px' }));

  var usuarios = estado.admin.users.slice().sort(function (a, b) {
    if ((a.active !== false) !== (b.active !== false)) return a.active === false ? 1 : -1;
    return a.name.localeCompare(b.name, 'es');
  });

  usuarios.forEach(function (u) {
    var msTotal = estado.admin.entries
      .filter(function (e) { return e.userId === u.id; })
      .reduce(function (a, e) { return a + duracionMs(e); }, 0);

    cont.appendChild(h('div', { class: 'usuario' + (u.active === false ? ' inactivo' : '') },
      h('div', { class: 'crece' },
        h('div', { class: 'nom' }, u.name, ' ', u.role === 'admin' ? h('span', { class: 'insignia admin', text: 'admin' }) : null),
        h('div', { class: 'det', text: '@' + u.username + (u.active === false ? ' · desactivado' : '') + ' · ' + horasBonito(msTotal) + ' en el filtro actual' })
      ),
      h('button', { class: 'mini secundario', text: 'Editar', onclick: function () { modalUsuario(u); } })
    ));
  });
}

function modalUsuario(usuario) {
  var esNuevo = !usuario;
  var nombre = h('input', { type: 'text', value: usuario ? usuario.name : '', placeholder: 'Nombre y apellidos' });
  var login = h('input', {
    type: 'text', value: usuario ? usuario.username : '', autocapitalize: 'none',
    placeholder: 'p. ej. juan', disabled: !esNuevo
  });
  var pin = h('input', {
    type: 'text', class: 'pin', inputmode: 'numeric', maxlength: '6',
    placeholder: esNuevo ? '4 dígitos' : 'dejar vacío = sin cambios'
  });
  var rol = h('select', null,
    h('option', { value: 'worker', text: 'Trabajador', selected: !usuario || usuario.role !== 'admin' }),
    h('option', { value: 'admin', text: 'Administrador', selected: usuario && usuario.role === 'admin' })
  );
  var activo = h('select', null,
    h('option', { value: 'si', text: 'Activo (puede fichar)', selected: !usuario || usuario.active !== false }),
    h('option', { value: 'no', text: 'Desactivado (no puede entrar)', selected: usuario && usuario.active === false })
  );
  var error = h('div', { class: 'error-linea', hidden: true });
  var guardar = h('button', { class: 'ancho', text: esNuevo ? 'Crear trabajador' : 'Guardar cambios' });

  guardar.addEventListener('click', function () {
    error.hidden = true;
    guardar.disabled = true;
    var cuerpo = { name: nombre.value.trim(), role: rol.value, active: activo.value === 'si' };
    var peticion;
    if (esNuevo) {
      cuerpo.username = login.value.trim().toLowerCase();
      cuerpo.pin = pin.value.trim();
      peticion = api('admin/users', { method: 'POST', body: cuerpo });
    } else {
      if (pin.value.trim()) cuerpo.pin = pin.value.trim();
      peticion = api('admin/users/' + usuario.id, { method: 'PATCH', body: cuerpo });
    }
    peticion.then(function () {
      cerrarModal();
      avisar(esNuevo ? 'Trabajador creado.' : 'Cambios guardados.');
      return cargarAdmin();
    }).catch(function (err) {
      error.textContent = err.message;
      error.hidden = false;
      guardar.disabled = false;
    });
  });

  abrirModal(h('div', null,
    h('h2', { text: esNuevo ? 'Nuevo trabajador' : 'Editar trabajador' }),
    h('p', { class: 'sub', text: esNuevo ? 'Apúntale el usuario y el PIN; con eso entra desde su móvil.' : 'El usuario no se puede cambiar.' }),
    error,
    h('label', { text: 'Nombre' }), nombre,
    h('label', { text: 'Usuario (sin espacios ni acentos)' }), login,
    h('label', { text: esNuevo ? 'PIN de acceso' : 'Nuevo PIN' }), pin,
    h('label', { text: 'Permisos' }), rol,
    h('label', { text: 'Estado' }), activo,
    h('div', { style: 'height:18px' }),
    guardar,
    h('div', { style: 'height:8px' }),
    h('button', { class: 'ancho secundario', text: 'Cancelar', onclick: cerrarModal })
  ));
}

/* ---------------- ajustes ---------------- */

function pestanaAjustes(cont) {
  var hoteles = h('textarea', { style: 'min-height:90px', value: estado.hotels.join('\n') });
  var tareas = h('textarea', { style: 'min-height:180px', value: estado.taskTypes.join('\n') });
  var guardar = h('button', { class: 'ancho', text: 'Guardar ajustes' });

  guardar.addEventListener('click', function () {
    guardar.disabled = true;
    api('admin/settings', {
      method: 'PUT',
      body: {
        hotels: hoteles.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
        taskTypes: tareas.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
      }
    }).then(function () {
      avisar('Ajustes guardados.');
      return cargarAdmin();
    }).catch(function (err) {
      avisar(err.message, true);
      guardar.disabled = false;
    });
  });

  cont.appendChild(h('div', { class: 'tarjeta' },
    h('h3', { text: 'Hoteles y tipos de tarea' }),
    h('p', { class: 'sub', text: 'Uno por línea. Es lo que verán los chicos en el móvil.' }),
    h('label', { text: 'Hoteles' }), hoteles,
    h('label', { text: 'Tipos de tarea' }), tareas,
    h('div', { style: 'height:16px' }),
    guardar
  ));

  /* Cambiar mi PIN */
  var actual = h('input', { type: 'password', class: 'pin', inputmode: 'numeric', maxlength: '6' });
  var nuevo = h('input', { type: 'password', class: 'pin', inputmode: 'numeric', maxlength: '6' });
  var cambiar = h('button', { class: 'ancho secundario', text: 'Cambiar mi PIN' });
  cambiar.addEventListener('click', function () {
    cambiar.disabled = true;
    api('pin', { method: 'POST', body: { actual: actual.value.trim(), nuevo: nuevo.value.trim() } })
      .then(function () {
        actual.value = ''; nuevo.value = '';
        avisar('PIN cambiado.');
        cambiar.disabled = false;
      })
      .catch(function (err) { avisar(err.message, true); cambiar.disabled = false; });
  });

  cont.appendChild(h('div', { class: 'tarjeta' },
    h('h3', { text: 'Mi PIN' }),
    h('label', { text: 'PIN actual' }), actual,
    h('label', { text: 'PIN nuevo (4 a 6 dígitos)' }), nuevo,
    h('div', { style: 'height:16px' }),
    cambiar
  ));

  cont.appendChild(h('p', { class: 'pie', text: 'Los partes se guardan en el servidor. Descárgalos en CSV de vez en cuando como copia de seguridad.' }));
}

/* ---------------- tarjeta de un parte ---------------- */

function tarjetaParte(entrada, modoAdmin) {
  var abierto = !entrada.endAt;
  var caja = h('div', { class: 'parte' + (abierto ? ' abierto' : '') });

  var dur = h('span', { class: 'dur', text: abierto ? reloj(duracionMs(entrada)) : horasBonito(duracionMs(entrada)) });
  if (abierto) {
    var t = setInterval(function () {
      if (!document.body.contains(dur)) { clearInterval(t); return; }
      dur.textContent = reloj(duracionMs(entrada));
    }, 1000);
  }

  caja.appendChild(h('div', { class: 'parte-cab' },
    modoAdmin ? h('span', { class: 'quien', text: entrada.userName }) : null,
    h('span', { style: 'font-weight:600', text: entrada.hotel }),
    dur
  ));

  caja.appendChild(h('div', { class: 'meta',
    text: fFecha(entrada.startAt) + ' · ' + fHora(entrada.startAt) + ' → ' + (entrada.endAt ? fHora(entrada.endAt) : 'en curso') +
      (entrada.location ? ' · ' + entrada.location : '') + (entrada.manual ? ' · añadido a mano' : '')
  }));

  if (entrada.tasks && entrada.tasks.length) {
    caja.appendChild(h('div', { class: 'etiquetas' }, entrada.tasks.map(function (t) {
      return h('span', { class: 'etiqueta', text: t });
    })));
  }

  if (entrada.notes) caja.appendChild(h('div', { class: 'notas', text: entrada.notes }));

  if (modoAdmin) {
    caja.appendChild(h('div', { class: 'acciones' },
      h('button', { class: 'mini secundario', text: abierto ? 'Cerrar a mano' : 'Editar', onclick: function () { modalParteManual(entrada); } }),
      h('button', {
        class: 'mini peligro', text: 'Borrar',
        onclick: function () {
          if (!confirm('¿Borrar este parte de ' + entrada.userName + '? No se puede deshacer.')) return;
          api('admin/entries/' + entrada.id, { method: 'DELETE' })
            .then(function () { avisar('Parte borrado.'); return cargarAdmin(); })
            .catch(function (err) { avisar(err.message, true); });
        }
      })
    ));
  }

  return caja;
}

/* ---------------- modal: parte manual / edicion ---------------- */

function modalParteManual(entrada) {
  var esNuevo = !entrada;

  var quien = h('select');
  estado.admin.users.filter(function (u) { return u.active !== false; }).forEach(function (u) {
    quien.appendChild(h('option', { value: u.id, text: u.name, selected: entrada && entrada.userId === u.id }));
  });

  var hotel = h('select');
  estado.hotels.forEach(function (nombre) {
    hotel.appendChild(h('option', { value: nombre, text: nombre, selected: entrada && entrada.hotel === nombre }));
  });

  var inicio = h('input', { type: 'datetime-local', value: aInputLocal(entrada ? entrada.startAt : null) });
  var fin = h('input', { type: 'datetime-local', value: entrada && entrada.endAt ? aInputLocal(entrada.endAt) : aInputLocal(null) });

  var seleccionadas = entrada && entrada.tasks ? entrada.tasks.slice() : [];
  var chips = h('div', { class: 'chips' });
  estado.taskTypes.forEach(function (t) {
    var c = h('button', {
      type: 'button', class: 'chip', text: t,
      'aria-pressed': seleccionadas.indexOf(t) === -1 ? 'false' : 'true',
      onclick: function () {
        var i = seleccionadas.indexOf(t);
        if (i === -1) { seleccionadas.push(t); c.setAttribute('aria-pressed', 'true'); }
        else { seleccionadas.splice(i, 1); c.setAttribute('aria-pressed', 'false'); }
      }
    });
    chips.appendChild(c);
  });

  var lugar = h('input', { type: 'text', value: entrada ? (entrada.location || '') : '', placeholder: 'Habitación o zona' });
  var notas = h('textarea', { value: entrada ? (entrada.notes || '') : '', placeholder: 'Trabajo realizado' });
  var error = h('div', { class: 'error-linea', hidden: true });
  var guardar = h('button', { class: 'ancho', text: esNuevo ? 'Crear parte' : 'Guardar cambios' });

  guardar.addEventListener('click', function () {
    var cuerpo = {
      hotel: hotel.value,
      startAt: deInputLocal(inicio.value),
      endAt: deInputLocal(fin.value),
      tasks: seleccionadas,
      location: lugar.value.trim(),
      notes: notas.value.trim(),
    };
    if (!cuerpo.startAt || !cuerpo.endAt) {
      error.textContent = 'Indica la hora de entrada y la de salida.';
      error.hidden = false;
      return;
    }
    error.hidden = true;
    guardar.disabled = true;
    var peticion;
    if (esNuevo) {
      cuerpo.userId = quien.value;
      peticion = api('admin/entries', { method: 'POST', body: cuerpo });
    } else {
      peticion = api('admin/entries/' + entrada.id, { method: 'PATCH', body: cuerpo });
    }
    peticion.then(function () {
      cerrarModal();
      avisar(esNuevo ? 'Parte creado.' : 'Parte actualizado.');
      return cargarAdmin();
    }).catch(function (err) {
      error.textContent = err.message;
      error.hidden = false;
      guardar.disabled = false;
    });
  });

  abrirModal(h('div', null,
    h('h2', { text: esNuevo ? 'Añadir parte a mano' : 'Editar parte' }),
    h('p', { class: 'sub', text: esNuevo ? 'Para cuando alguien olvidó fichar.' : 'Corrige horas o texto si hace falta.' }),
    error,
    esNuevo ? h('label', { text: 'Trabajador' }) : null,
    esNuevo ? quien : null,
    h('label', { text: 'Hotel' }), hotel,
    h('label', { text: 'Entrada' }), inicio,
    h('label', { text: 'Salida' }), fin,
    h('label', { text: 'Tareas' }), chips,
    h('label', { text: 'Habitación o zona' }), lugar,
    h('label', { text: 'Trabajo realizado' }), notas,
    h('div', { style: 'height:18px' }),
    guardar,
    h('div', { style: 'height:8px' }),
    h('button', { class: 'ancho secundario', text: 'Cancelar', onclick: cerrarModal })
  ));
}

/* ================================================================
   Modal generico
   ================================================================ */

function abrirModal(contenido) {
  cerrarModal();
  var velo = h('div', {
    class: 'velo', id: 'velo',
    onclick: function (ev) { if (ev.target === velo) cerrarModal(); }
  }, h('div', { class: 'modal' }, contenido));
  document.body.appendChild(velo);
  document.body.style.overflow = 'hidden';
}

function cerrarModal() {
  var v = document.getElementById('velo');
  if (v) v.remove();
  document.body.style.overflow = '';
}

/* ================================================================
   Pintado general
   ================================================================ */

function pintar() {
  app.className = '';
  app.textContent = '';

  if (!estado.user) {
    app.appendChild(vistaLogin());
    return;
  }

  var esAdmin = estado.user.role === 'admin';

  var fila = h('div', { class: 'barra-fila' },
    h('div', { class: 'crece' },
      h('div', { class: 'barra-titulo', text: estado.vista === 'admin' ? 'Panel de control' : 'Mi trabajo' }),
      h('div', { class: 'barra-sub', text: estado.user.name })
    ),
    esAdmin ? h('button', {
      class: 'mini secundario',
      text: estado.vista === 'admin' ? 'Fichar' : 'Panel',
      onclick: function () {
        estado.vista = estado.vista === 'admin' ? 'trabajador' : 'admin';
        localStorage.setItem('vista', estado.vista);
        if (estado.vista === 'trabajador') {
          api('bootstrap').then(function (d) {
            estado.activeEntry = d.activeEntry;
            estado.myEntries = d.myEntries;
            pintar();
          }).catch(function () { pintar(); });
        } else pintar();
      }
    }) : null,
    h('button', { class: 'mini secundario', text: 'Salir', onclick: salir })
  );

  var barra = h('header', { class: 'barra' }, fila);

  if (esAdmin && estado.vista === 'admin') {
    var pestanas = h('nav', { class: 'pestanas' });
    [['curso', 'Ahora'], ['partes', 'Partes'], ['equipo', 'Equipo'], ['ajustes', 'Ajustes']].forEach(function (p) {
      pestanas.appendChild(h('button', {
        text: p[1],
        'aria-selected': estado.pestana === p[0] ? 'true' : 'false',
        onclick: function () { estado.pestana = p[0]; pintar(); }
      }));
    });
    barra.appendChild(pestanas);
  }

  app.appendChild(barra);
  app.appendChild(estado.vista === 'admin' && esAdmin ? vistaAdmin() : vistaTrabajador());
}

/* ================================================================
   Arranque
   ================================================================ */

if (estado.token) {
  cargarInicio().catch(function () { cerrarSesionLocal(); });
} else {
  pintar();
}

/* Al volver a la pestaña, refrescamos para no mostrar datos viejos. */
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState !== 'visible' || !estado.user) return;
  if (document.getElementById('velo')) return;
  if (estado.vista === 'admin') cargarAdmin().catch(function () {});
  else cargarInicio().catch(function () {});
});
