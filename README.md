# VilasSoftware · Sistema de Control de Mantenciones

Sistema web para controlar las mantenciones preventivas de la flota de **Vila's Motor (base Iquique)**:
horómetros, alertas por semáforo, registro de mantenciones e insumos, dispositivos IoT (ESP32 / GPS),
telemetría, reportes y auditoría.

- **Frontend:** React 19 + Vite
- **Backend:** Django 6 + Django REST Framework
- **Base de datos:** SQLite (se crea sola, no hay que instalar nada)

---

## 1. Requisitos

Instala esto antes de empezar:

| Programa | Versión | Para qué | Cómo comprobarlo |
|---|---|---|---|
| [Python](https://www.python.org/downloads/) | **3.12 o superior** | Backend (Django) | `python --version` |
| [Node.js](https://nodejs.org/) | **20 o superior** (trae `npm`) | Frontend (React) | `node --version` |
| [Git](https://git-scm.com/) | cualquiera | Descargar el proyecto | `git --version` |

> **Windows:** al instalar Python marca la casilla **"Add Python to PATH"**.
> **macOS / Linux:** si `python` no existe, usa `python3` en todos los comandos.

---

## 2. Descargar el proyecto

```bash
git clone https://github.com/matiudev-universidad/VilasSoftware.git
cd VilasSoftware
```

El sistema necesita **dos terminales abiertas al mismo tiempo**: una para el backend y otra para el frontend.

---

## 3. Backend (Django) · Terminal 1

Todos los comandos se ejecutan dentro de la carpeta `backend`.

**3.1. Entrar a la carpeta**

```bash
cd backend
```

**3.2. Crear el entorno virtual** (solo la primera vez)

```bash
python -m venv .venv
```

**3.3. Activar el entorno virtual** (cada vez que abras una terminal nueva)

| Sistema | Comando |
|---|---|
| Windows (PowerShell) | `.venv\Scripts\Activate.ps1` |
| Windows (CMD) | `.venv\Scripts\activate.bat` |
| macOS / Linux | `source .venv/bin/activate` |

Cuando está activo, la terminal muestra `(.venv)` al inicio de la línea.

> Si PowerShell dice que *la ejecución de scripts está deshabilitada*, ejecuta una vez
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` y vuelve a intentar.

**3.4. Instalar dependencias** (solo la primera vez)

```bash
pip install -r requirements.txt
```

**3.5. Crear el archivo de configuración `.env`** (solo la primera vez)

| Sistema | Comando |
|---|---|
| Windows | `copy .env.example .env` |
| macOS / Linux | `cp .env.example .env` |

Los valores por defecto sirven para probar el sistema en el computador local; no hay que cambiar nada.

**3.6. Crear la base de datos** (solo la primera vez)

```bash
python manage.py migrate
```

Crea el archivo `db.sqlite3` con todas las tablas.

**3.7. Cargar los datos iniciales** (solo la primera vez)

```bash
python manage.py cargar_datos
```

Carga los usuarios de prueba, las categorías, los destinos, los insumos de bodega y la flota real de Iquique.
Debe terminar con un mensaje como:

```
Datos cargados: 384 equipos, 390 mantenciones, 377 lecturas, 208 dispositivos, 5 usuarios.
```

> ⚠️ **Sin este paso la base queda vacía y no se puede iniciar sesión.**

**3.8. Levantar el servidor**

```bash
python manage.py runserver
```

El backend queda en **http://127.0.0.1:8000**. Deja esta terminal abierta.
Para comprobarlo, abre http://127.0.0.1:8000/api/health/; debe responder `{"status": "ok", ...}`.

---

## 4. Frontend (React) · Terminal 2

Abre **otra** terminal en la carpeta del proyecto.

**4.1. Entrar a la carpeta e instalar dependencias** (solo la primera vez)

```bash
cd frontend
npm install
```

**4.2. Levantar el frontend**

```bash
npm run dev
```

Abre **http://localhost:5173** en el navegador.

En desarrollo, Vite redirige todas las peticiones a `/api` hacia Django (`http://127.0.0.1:8000`),
así que no hay que configurar CORS ni URLs.

---

## 5. Cómo entrar al sistema

Inicia sesión en http://localhost:5173 con el **correo** de uno de estos usuarios de prueba.

> 🔑 **La contraseña de los usuarios de prueba se entrega en el informe final del proyecto**
> (no se publica en el repositorio por seguridad).

| Usuario | Correo | Rol | Qué puede hacer |
|---|---|---|---|
| Rodrigo Soto | `admin@vilasmotors.cl` | Administrador del sistema (TI) | Todo: equipos, lecturas, solicitudes de lectura por QR, operadores, mantenciones, alertas, reportes, dispositivos, auditoría y restablecer datos |
| James Ramírez | `james@vilasmotors.cl` | Encargada de Planificación | Equipos (crear, editar, dar de baja), lecturas, revisar solicitudes de lectura por QR, operadores autorizados, mantenciones, alertas, reportes y ver dispositivos |
| Camila Rojas | `asistente@vilasmotors.cl` | Asistente de Planificación | Registrar y corregir lecturas, registrar mantenciones, ver insumos, ver las solicitudes de lectura por QR (sin aceptarlas ni rechazarlas) y ver e imprimir el adhesivo QR (sin generar uno nuevo) |
| Diego Muñoz | `practicante@vilasmotors.cl` | Practicante | Solo lectura (incluye ver las solicitudes de lectura por QR) |

Recomendamos entrar primero como **administrador** para recorrer todos los módulos. El administrador es también
el encargado de TI (dispositivos IoT y auditoría): ya no existe un rol TI aparte.

**Verificación en dos pasos (código al correo)**

1. Ingresa el correo y la contraseña y presiona **Ingresar**.
2. Se abre la ventana **"Verificación en dos pasos"**. Como el proyecto no tiene un servicio de correo,
   el correo que llegaría se **simula dentro de la misma ventana** ("Correo simulado") y muestra el código.
3. Escribe ese código de 6 dígitos (se verifica solo al completar los 6) y entras al sistema.

Reglas del código:

- Es **aleatorio y distinto en cada inicio de sesión**; en la base de datos solo se guarda cifrado.
- **Vence en 5 minutos** y sirve **una sola vez**.
- Con **5 códigos incorrectos** se anula y hay que volver a ingresar la contraseña.
- **"Reenviar código"** genera uno nuevo (anula el anterior) y se habilita después de 30 segundos.
- El "correo" también aparece en la terminal donde corre `python manage.py runserver`.

**Seguridad del inicio de sesión**

- Tras **5 intentos fallidos** la cuenta se bloquea **5 minutos**.
- Al cambiar la contraseña (botón del candado 🔒 junto al nombre del usuario, abajo en el menú lateral) se exigen **12 caracteres o más y al menos un carácter especial**.
- Las contraseñas se guardan cifradas (PBKDF2-SHA256), nunca en texto plano.

**¿Olvidaste tu contraseña?**

Funciona igual que la verificación en dos pasos (código simulado en pantalla, no hay servicio de correo):

1. En el login presiona **"¿Olvidaste tu contraseña?"** e ingresa tu correo.
2. Aparece el **correo simulado** con un código de 6 dígitos. Escríbelo.
3. Si coincide, se habilitan los campos de **contraseña nueva** (misma política: 12 caracteres y un carácter especial).
   Tienes 10 minutos para cambiarla. Luego vuelves al login y entras con la nueva.

**Estados de los equipos (alertas)**

Cada equipo está en **un solo** estado, así los totales siempre cuadran:
**Operativa** · **Por vencer** (dentro del aviso) · **Crítica** (mitad del aviso o menos) · **Vencida** (pasó la
lectura programada) · **Sin lectura** (nunca se le registró una lectura, o la última es inconsistente).

**Mantenciones preventivas y correctivas**

Cada mantención guarda la **lectura programada** (a la que tocaba). Si se hizo **antes o justo en esa lectura es
Preventiva**; si se hizo **pasada, es Correctiva** (ej.: pauta de 1.000 h programada a las 15.000 h y hecha a las
15.023 h → Correctiva, pasada por 23 h). Al registrar una mantención el sistema la clasifica solo.

**Stock de insumos**

Cada insumo tiene un **stock completo** (bodega llena). **Sin stock** = 0 · **Stock crítico** = se consumió más de
1/3 del stock completo (de 100 quedan 65) · **Disponible** = el resto. Litros y unidades se manejan por separado
(por defecto 200 L y 10 un); el administrador y la encargada pueden ajustar el stock completo de cada insumo.

**Lectura de horómetro por QR (equipos sin telemetría)**

1. En la **ficha del equipo**, el botón **Adhesivo QR** muestra el código QR del equipo y permite **imprimirlo** para
   pegarlo junto al horómetro. El QR lleva un **token aleatorio**, no el código del equipo; si el adhesivo se pierde,
   **Generar QR nuevo** invalida el anterior.
2. El operador escanea el QR con su celular y se abre un formulario **sin iniciar sesión** con el código, nombre,
   tipo y patente de la máquina. Escribe su **RUT** y el sistema muestra su nombre (debe estar en
   **Operadores autorizados** y habilitado). Luego informa el horómetro y toma una **foto**.
   Si el equipo tiene un dispositivo de telemetría **en línea**, el formulario no se habilita (ya se mide solo).
3. La lectura queda **pendiente** en **Solicitudes de lectura** (menú lateral, con contador). La lista y el contador
   **se actualizan solos** (se revisa cada 10 segundos) y aparece un aviso cuando llega una nueva: no hace falta
   recargar la página. La Encargada de Planificación o el administrador comparan la foto con el valor y pueden
   **aceptar**, **modificar** el valor (con motivo) o **rechazar** (con motivo); cada decisión se **confirma una
   segunda vez**. La asistente y la practicante pueden ver las solicitudes, pero no decidir sobre ellas.
4. Al aceptar, el sistema comprueba que el valor sea **coherente**: no puede haber avanzado más de lo posible en el
   tiempo transcurrido desde la última lectura (1 h por hora en horómetros, 120 km por hora en odómetros), ni ser
   más antiguo que otra lectura ya registrada. Un valor **menor** al actual se acepta solo como **corrección con
   motivo**. Recién entonces se actualiza el horómetro, con la **hora en que el operador la envió**.

RUT de prueba habilitados: `15.234.876-2`, `17.892.345-5`, `12.765.432-8`, `18.456.789-K`
(`16.543.210-K` está deshabilitado). Las fotos se guardan en `backend/media/` y **solo se ven con sesión iniciada**.

> En desarrollo el QR apunta a `http://localhost:5173`, así que solo abre en el mismo computador. Para probarlo
> desde un celular usa la URL publicada en PythonAnywhere.

**Patentes**

Los equipos que no tenían patente recibieron una **patente simulada** con el formato chileno (4 consonantes y 2
dígitos, ej. `RCSZ-64`), todas distintas. Se cargan al aplicar las migraciones y también al restablecer datos.

**Panel de administración de Django**

El administrador también puede entrar a **http://127.0.0.1:8000/admin/** con las mismas credenciales
para revisar o corregir datos directamente en las tablas.

---

## 6. Uso diario (después de la primera vez)

Solo hay que levantar los dos servidores:

**Terminal 1 (backend):**

```bash
cd backend
```

Activa el entorno virtual (paso 3.3) y luego:

```bash
python manage.py runserver
```

**Terminal 2 (frontend):**

```bash
cd frontend
npm run dev
```

---

## 7. Volver a los datos iniciales

- **Desde el sistema:** como administrador, botón **"Restablecer datos"** en la barra superior.
- **Desde la terminal** (backend con el entorno virtual activo):

```bash
python manage.py cargar_datos --reset
```

Después de hacer `git pull`, ejecuta `python manage.py migrate` por si llegaron cambios en la base de datos.

---

## 8. Problemas frecuentes

| Problema | Solución |
|---|---|
| `python` no se reconoce | Reinstala Python marcando *Add Python to PATH*, o usa `py` (Windows) / `python3` (macOS/Linux). |
| `No module named django` | El entorno virtual no está activo: repite el paso 3.3. |
| No puedo iniciar sesión / "Correo o contraseña incorrectos" | Revisa que hayas ejecutado `python manage.py cargar_datos` (paso 3.7) y que uses el correo completo. |
| "Cuenta bloqueada temporalmente" | Hubo 5 intentos fallidos: espera 5 minutos. |
| "El código venció" o "Demasiados códigos incorrectos" | Usa **Reenviar código** o vuelve a ingresar correo y contraseña. |
| La página carga pero no muestra datos o da error de red | El backend no está corriendo: revisa la Terminal 1 (`python manage.py runserver`). |
| `Port 8000 is already in use` | Ya hay un servidor abierto. Ciérralo, o usa `python manage.py runserver 8001` y cambia el puerto en `frontend/vite.config.js`. |
| `no such table` | Falta crear la base: `python manage.py migrate`. |

---

## 9. Otros comandos

| Dónde | Comando | Qué hace |
|---|---|---|
| `backend` | `python manage.py test` | Ejecuta las pruebas del backend |
| `frontend` | `npm run build` | Genera la versión de producción en `frontend/dist` |
| `frontend` | `npm run lint` | Revisa el código del frontend |
| `frontend` | `npm run preview` | Sirve la versión de producción generada |

Para publicar el sistema en internet, ver la sección **10. Despliegue en PythonAnywhere**.

---

## 10. Despliegue en PythonAnywhere (producción gratuita)

En producción **Django sirve todo**: la API, el panel `/admin` y el frontend React ya compilado
(carpeta `backend/web`). Así el sistema queda en una sola dirección, `https://TUUSUARIO.pythonanywhere.com`.
La base de datos sigue siendo SQLite: en PythonAnywhere el disco es permanente y los datos no se pierden.

> En todos los pasos reemplaza **`TUUSUARIO`** por tu nombre de usuario de PythonAnywhere.

### 10.1. Descargar el proyecto (consola Bash de PythonAnywhere)

En el panel: **Consoles → Bash**.

```bash
git clone https://github.com/matiudev-universidad/VilasSoftware.git
cd VilasSoftware/backend
```

### 10.2. Crear el entorno virtual e instalar dependencias

El proyecto necesita **Python 3.12 o superior**. Revisa cuáles hay con `ls /usr/bin/python3.1*`
y usa la más nueva (ejemplo con 3.13):

```bash
python3.13 -m venv ~/.venvs/vilas
source ~/.venvs/vilas/bin/activate
pip install -r requirements.txt
```

### 10.3. Configurar el archivo `.env` de producción

Genera una clave secreta y cópiala:

```bash
python -c "import secrets; print(secrets.token_urlsafe(50))"
```

Crea el archivo con `nano .env` y pega esto (con tu clave y tu usuario):

```
DJANGO_DEBUG=False
DJANGO_SECRET_KEY=LA_CLAVE_QUE_GENERASTE
DJANGO_ALLOWED_HOSTS=TUUSUARIO.pythonanywhere.com
CSRF_TRUSTED_ORIGINS=https://TUUSUARIO.pythonanywhere.com
```

Guarda con `Ctrl+O`, `Enter` y sal con `Ctrl+X`.

### 10.4. Crear la base de datos, cargar los datos y preparar los estáticos

```bash
python manage.py migrate
python manage.py cargar_datos
python manage.py collectstatic --noinput
```

### 10.5. Crear la aplicación web

1. Pestaña **Web → Add a new web app → Next**.
2. Elige **Manual configuration** (no "Django") y la **misma versión de Python** del paso 10.2.
3. En la sección **Virtualenv** escribe: `/home/TUUSUARIO/.venvs/vilas`
4. En **Code**: *Source code* y *Working directory* = `/home/TUUSUARIO/VilasSoftware/backend`
5. Haz clic en el enlace del **WSGI configuration file**, borra todo su contenido y pega:

```python
import os
import sys

path = "/home/TUUSUARIO/VilasSoftware/backend"
if path not in sys.path:
    sys.path.insert(0, path)

os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings"

from django.core.wsgi import get_wsgi_application
application = get_wsgi_application()
```

   Guarda con el botón **Save**.
6. En la sección **Security** activa **Force HTTPS**.
   **No** agregues `/media/` en **Static files**: las fotos de los horómetros deben pasar por la API, que exige sesión.
7. Arriba de la pestaña **Web**, presiona el botón verde **Reload**.

Abre `https://TUUSUARIO.pythonanywhere.com` y entra como en la sección 5.

### 10.6. Actualizar después de cambios

Antes de subir cambios del **frontend**, compílalo para Django y súbelo al repositorio:

```bash
cd frontend
npm run build:django
```

(Esto regenera `backend/web`; no se edita a mano.) Luego, en la consola Bash de PythonAnywhere:

```bash
cd ~/VilasSoftware && git pull
cd backend && source ~/.venvs/vilas/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py collectstatic --noinput
```

y presiona **Reload** en la pestaña **Web**.

### 10.7. Mantenerlo activo (plan gratuito)

- La aplicación **no se duerme**, pero el plan gratuito la **desactiva cada 3 meses**: entra a la pestaña
  **Web** y presiona **"Run until 3 months from today"** (PythonAnywhere avisa por correo antes).
- Hazlo unos días antes de la presentación, y el día anterior prueba el ingreso con cada rol.
- Respaldo de los datos: descarga `backend/db.sqlite3` desde la pestaña **Files**.
- Si algo falla, revisa el **Error log** en la pestaña **Web**. El "correo" con el código de
  verificación aparece en el **Server log**.

---

## 11. Estructura del proyecto

```
VilasSoftware/
├── backend/                     # Django + Django REST Framework
│   ├── config/                  # settings.py, urls.py, wsgi/asgi
│   ├── api/                     # App principal
│   │   ├── models.py            # Modelos de la base de datos
│   │   ├── views.py             # Endpoints de la API REST (/api/...)
│   │   ├── urls.py              # Rutas de la API
│   │   ├── logica.py            # Reglas de negocio con base de datos (permisos, auditoría)
│   │   ├── reglas.py            # Reglas puras: roles y permisos, semáforo, aviso anticipado
│   │   ├── serial.py            # Conversión de modelos a JSON
│   │   ├── migrations/          # Historial de cambios de la base de datos
│   │   ├── datos/               # Datos iniciales (semilla.py y flota.json)
│   │   └── management/commands/cargar_datos.py
│   ├── web/                     # Frontend compilado que Django sirve en producción (generado)
│   ├── manage.py
│   ├── requirements.txt
│   └── .env.example
└── frontend/                    # React + Vite
    ├── src/
    │   ├── pages/               # Pantallas (Dashboard, Equipos, Mantenciones, Alertas…)
    │   ├── components/          # Componentes reutilizables (ui/, modales por módulo)
    │   ├── services/            # Llamadas a la API (http.js y un archivo por módulo)
    │   ├── auth/                # Sesión y permisos del usuario
    │   ├── layout/              # Menú lateral y barra superior
    │   └── main.jsx, App.jsx
    ├── vite.config.js           # Proxy /api → Django en desarrollo
    ├── package.json
    └── .env.example
```
