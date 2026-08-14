# Control de mantenimiento · Hotel Liria y Hotel Puerta de la Serranía

Aplicación web para que el equipo de mantenimiento fiche la entrada y la salida
y deje escrito el trabajo realizado. Tú lo ves todo desde un único panel.

---

## Qué hace

**Para los chicos (móvil):**
1. Entran con su usuario y su PIN (la sesión les dura 60 días, no tienen que
   escribirlo cada día).
2. Eligen hotel y pulsan **ENTRAR**. Se ve un cronómetro en marcha.
3. Al terminar pulsan **FINALIZAR**: marcan el tipo de tarea (televisión,
   cerraduras, microondas, baños, filtros…), la habitación o zona, y escriben
   qué han hecho. Sin ese texto no se guarda el parte.
4. Ven su historial de partes.

**Para ti (panel de administración):**
- **Ahora**: quién está dentro en este momento, con el cronómetro en marcha, y
  los partes cerrados hoy.
- **Partes**: filtro por fechas, trabajador y hotel; total de horas por persona;
  descarga a Excel (CSV); añadir un parte a mano si alguien olvidó fichar;
  editar horas o texto; borrar.
- **Equipo**: crear trabajadores, cambiarles el nombre o el PIN, hacerlos
  administradores, desactivar al que se va (deja de poder entrar pero sus
  partes se conservan).
- **Ajustes**: cambiar la lista de hoteles y de tipos de tarea, y tu propio PIN.

---

## Primer arranque en tu ordenador

1. Doble clic en **`iniciar.bat`**.
2. Abre el navegador en <http://localhost:3000>

No hay que instalar nada: la carpeta `node/` ya trae el motor que necesita
(Node.js 22 oficial, versión portable). Si algún día borras esa carpeta, la
aplicación usará el Node que tengas instalado en el ordenador; si no tienes
ninguno, se descarga gratis en <https://nodejs.org>.

La primera vez se crea el usuario administrador:

```
usuario: admin
PIN:     1234
```

**Cámbialo en cuanto entres** (pestaña Ajustes → Mi PIN).

Los datos se guardan en `data/data.json`, dentro de esta misma carpeta.

### Probarlo desde el móvil estando en casa o en el hotel

Al arrancar, la ventana negra muestra una línea del tipo `En red:
http://192.168.1.40:3000`. Con el móvil conectado al **mismo wifi**, abre esa
dirección. Sirve para probar, pero solo funciona dentro de esa red.

---

## Publicarlo en internet (lo que necesitas de verdad)

Para que los chicos entren desde cualquier sitio con datos del móvil hace falta
subirlo a un servidor. La opción más sencilla y gratuita:

1. Crea una cuenta en <https://github.com> y sube esta carpeta a un repositorio
   (puede ser privado).
2. Crea una cuenta en <https://render.com> y elige **New → Blueprint**,
   apuntando a ese repositorio. El fichero `render.yaml` ya está preparado: crea
   la web y una base de datos PostgreSQL gratuita y las enlaza sola.
3. En las variables de entorno del servicio, pon `ADMIN_PIN` con el PIN inicial
   que quieras (4 a 6 dígitos).
4. Render te da una dirección tipo `https://mantenimiento-hoteles.onrender.com`.
   Esa es la que les pasas por WhatsApp.

En el móvil, con la web abierta, "Añadir a pantalla de inicio" la deja como si
fuera una app con su icono.

> **Importante sobre el plan gratuito de Render:** el servicio se duerme tras 15
> minutos sin uso, así que la primera apertura del día puede tardar unos 30
> segundos. Los datos **no** se pierden (están en PostgreSQL). Si esa espera te
> molesta, el plan de pago más barato (unos 7 $/mes) lo mantiene siempre
> despierto.

Vale cualquier otro hosting con Node (Railway, Fly.io, un VPS…). Si el servidor
tiene disco propio y permanente, no hace falta base de datos: sin la variable
`DATABASE_URL` la app guarda en `data/data.json`.

---

## Ficheros

| Fichero | Para qué es |
|---|---|
| `server.js` | Servidor y API. Sin dependencias obligatorias. |
| `store.js` | Guardado de datos: fichero JSON o PostgreSQL. |
| `public/` | Lo que se ve en el móvil (HTML, CSS y JavaScript). |
| `iniciar.bat` | Arrancar con doble clic en Windows. |
| `node/` | Node.js portable, para no tener que instalar nada. No hace falta subirlo al hosting. |
| `render.yaml` | Receta de despliegue para Render. |
| `data/data.json` | Tus datos (se crea solo). **Haz copia de vez en cuando.** |

---

## Detalles que conviene saber

- **Si alguien olvida cerrar el turno**, el parte se queda "en curso" y lo verás
  en rojo en el panel. Puedes cerrarlo tú con la hora correcta desde
  *Editar → Cerrar a mano*.
- **Sin cobertura no se puede fichar.** La app avisa con un mensaje claro y el
  botón se puede volver a pulsar cuando vuelva la señal. En sótanos o cuartos
  de máquinas conviene fichar en la puerta.
- **Los PIN se guardan cifrados** (scrypt), no en claro. Si alguien lo olvida,
  tú le pones uno nuevo desde Equipo → Editar.
- **Copia de seguridad**: descarga el CSV desde la pestaña Partes cada cierto
  tiempo, o copia el fichero `data/data.json`.
- Zona horaria y formato de fecha: los del móvil o el ordenador que abre la web.
