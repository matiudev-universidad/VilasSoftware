"""
Lectura de horómetro por QR para equipos sin telemetría.

1. El operador escanea el adhesivo del equipo (URL con un token aleatorio, no con el código).
2. Se identifica con su RUT: debe estar en la lista de operadores autorizados y activo.
3. Envía el horómetro y una foto → queda una SolicitudLectura pendiente.
4. La Encargada de Planificación (o el administrador) la revisa: acepta, modifica o rechaza.
   Al aceptar, el sistema comprueba que el valor sea coherente con lo anterior y recién entonces
   la registra con las mismas reglas que una lectura manual (registrar_lectura con origen "QR").
"""
import math

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from .errores import ErrorNegocio
from .logica import _num as _a_numero, auditar, obtener_equipo, registrar_lectura, requiere
from .models import Dispositivo, Equipo, Operador, SolicitudLectura, nuevo_token_qr
from .reglas import FOTO_MAX_MB, avance_maximo, fmt, normalizar_rut, rut_valido

# Firmas de los formatos de imagen aceptados (la foto se comprime a JPEG en el teléfono)
FIRMAS = {b"\xff\xd8\xff": "jpg", b"\x89PNG": "png"}
TIPOS = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}


class NoEncontrado(ErrorNegocio):
    status_code = 404


class DemasiadosIntentos(ErrorNegocio):
    status_code = 429
    default_detail = "Demasiados intentos. Espera unos minutos y vuelve a intentarlo."


def _num(v):
    """Número finito o None (descarta 'nan', 'inf' y textos)."""
    n = _a_numero(v)
    return n if n is not None and math.isfinite(n) else None


# ---------------- Protección del formulario público ----------------
def limitar(clave, maximo, segundos):
    """Cuenta intentos por clave en una ventana de tiempo; si se pasa del máximo lanza 429."""
    clave = "qr:" + clave
    if cache.add(clave, 1, segundos):
        return
    try:
        n = cache.incr(clave)
    except ValueError:  # la clave venció justo entre add e incr
        cache.set(clave, 1, segundos)
        return
    if n > maximo:
        raise DemasiadosIntentos()


def ip_de(request):
    """IP del cliente (PythonAnywhere entrega la real en X-Real-IP)."""
    return request.META.get("HTTP_X_REAL_IP") or request.META.get("REMOTE_ADDR")


def tipo_de_foto(foto):
    """Valida tamaño y formato leyendo los primeros bytes (no se confía en la extensión)."""
    if not foto:
        raise ErrorNegocio("Adjunta una foto del horómetro.")
    if foto.size > FOTO_MAX_MB * 1024 * 1024:
        raise ErrorNegocio(f"La foto pesa más de {FOTO_MAX_MB} MB.")
    inicio = foto.read(12)
    foto.seek(0)
    if inicio[:4] == b"RIFF" and inicio[8:12] == b"WEBP":
        return "webp"
    for firma, ext in FIRMAS.items():
        if inicio.startswith(firma):
            return ext
    raise ErrorNegocio("La foto debe ser una imagen JPG, PNG o WEBP.")


# ---------------- Equipo y operador ----------------
def equipo_por_token(token):
    eq = Equipo.objects.filter(qr_token=str(token or ""), activo=True).select_related("categoria").first()
    if not eq:
        raise NoEncontrado("Este código QR no corresponde a ningún equipo activo. Avisa a Planificación.")
    return eq


def telemetria_en_linea(eq):
    """El equipo ya informa su horómetro solo: tiene un dispositivo vinculado y con señal."""
    return Dispositivo.objects.filter(equipo=eq, estado=Dispositivo.Estado.ONLINE).exists()


def con_dispositivo(eq):
    return Dispositivo.objects.filter(equipo=eq).exclude(estado=Dispositivo.Estado.BAJA).exists()


def datos_publicos(token):
    """Lo que ve el operador al escanear: solo datos básicos de la máquina."""
    eq = equipo_por_token(token)
    bloqueado = telemetria_en_linea(eq)
    return {
        "codigo": eq.codigo,
        "nombre": eq.nombre,
        "tipo": eq.tipo,
        "patente": eq.patente,
        "unidad": eq.unidad,
        "horometro": eq.horometro,
        "bloqueado": bloqueado,
        "mensaje": "Este equipo registra su horómetro automáticamente con telemetría. No es necesario enviar la lectura."
        if bloqueado else "",
    }


def operador_autorizado(rut_texto):
    rut = normalizar_rut(rut_texto)
    if not rut or not rut_valido(rut):
        raise ErrorNegocio("El RUT no es válido. Revisa el número y el dígito verificador.")
    op = Operador.objects.filter(rut=rut).first()
    if not op or not op.activo:
        raise ErrorNegocio("Tu RUT no está autorizado para enviar lecturas. Pide a Planificación que te habilite.")
    return op


def identificar(token, rut, ip):
    """El operador escribe su RUT y el sistema le muestra su nombre para que confirme."""
    limitar(f"rut:{ip}", 20, 600)
    equipo_por_token(token)
    op = operador_autorizado(rut)
    return {"rut": op.rut, "nombre": op.nombre}


@transaction.atomic
def crear_solicitud(token, rut, valor, foto, ip):
    limitar(f"envio:{ip}", 6, 600)
    eq = equipo_por_token(token)
    if telemetria_en_linea(eq):
        raise ErrorNegocio("Este equipo registra su horómetro automáticamente con telemetría.")
    op = operador_autorizado(rut)
    limitar(f"envio-rut:{op.rut}", 10, 3600)
    valor = _num(valor)
    if valor is None or valor < 0 or valor > 9_999_999:
        raise ErrorNegocio("Ingresa la lectura del horómetro como un número válido.")
    ext = tipo_de_foto(foto)
    foto.name = f"foto.{ext}"

    s = SolicitudLectura.objects.create(
        equipo=eq, operador=op, valor=valor, valor_anterior=eq.horometro, foto=foto,
        fecha=timezone.now(), ip=ip, con_telemetria=con_dispositivo(eq),
    )
    auditar(None, "Solicitud de lectura QR",
            f"{eq.codigo}: {op.nombre} ({op.rut}) informó {fmt(valor)} {eq.unidad} (sistema: {fmt(eq.horometro)}) · pendiente de revisión")
    return {"ok": True, "id": s.id}


# ---------------- Revisión (Encargada de Planificación / administrador) ----------------
def obtener_solicitud(solicitud_id, bloquear=False):
    qs = SolicitudLectura.objects.select_related("equipo", "operador")
    if bloquear:
        qs = qs.select_for_update()
    s = qs.filter(pk=solicitud_id).first()
    if not s:
        raise NoEncontrado("Solicitud no encontrada.")
    return s


def _pendiente(s):
    if s.estado != SolicitudLectura.Estado.PENDIENTE:
        raise ErrorNegocio(f"La solicitud ya fue {s.get_estado_display().lower()}.")


def coherencia(s, valor):
    """Compara el valor con el horómetro actual del sistema y el tiempo transcurrido desde la última lectura.
    Devuelve un mensaje si no es coherente (o None si está bien). Las lecturas menores no se revisan aquí:
    pasan como corrección con motivo (igual que una lectura manual)."""
    eq = s.equipo
    ultima = eq.lecturas.order_by("-fecha", "-id").first()
    if ultima and ultima.fecha > s.fecha:
        return (f"Después de esta solicitud se registró otra lectura ({fmt(ultima.valor)} {eq.unidad} el "
                f"{timezone.localtime(ultima.fecha):%d-%m-%Y %H:%M}). Esta solicitud quedó desactualizada: recházala.")
    if ultima and valor > eq.horometro:
        horas = (s.fecha - ultima.fecha).total_seconds() / 3600
        maximo = avance_maximo(eq.unidad, horas)
        avance = valor - eq.horometro
        if avance > maximo:
            tiempo = f"{horas:.0f} h" if horas < 48 else f"{horas / 24:.0f} días"
            return (f"El avance de +{fmt(round(avance, 1))} {eq.unidad} no es posible en {tiempo} desde la última lectura "
                    f"(máximo {fmt(round(maximo))} {eq.unidad}). Revisa la foto: modifica el valor o rechaza la solicitud.")
    return None


@transaction.atomic
def aceptar(usuario, solicitud_id, valor=None, motivo=""):
    """valor: si la Encargada lo modifica (exige motivo). Devuelve {ok, estado} o, sin registrar nada,
    {ok: False, requiereMotivo, anterior} | {ok: False, incoherente: True, mensaje}."""
    requiere(usuario, "revisarSolicitudes")
    s = obtener_solicitud(solicitud_id, bloquear=True)
    _pendiente(s)
    motivo = (motivo or "").strip()
    final = s.valor if valor in (None, "") else _num(valor)
    if final is None or final < 0:
        raise ErrorNegocio("Ingresa un valor numérico válido.")
    modificada = final != s.valor
    if modificada and not motivo:
        return {"ok": False, "requiereMotivo": True, "modificada": True, "anterior": s.equipo.horometro}

    problema = coherencia(s, final)
    if problema:
        return {"ok": False, "incoherente": True, "mensaje": problema}

    r = registrar_lectura(usuario, s.equipo_id, final, origen="QR", motivo=motivo, fecha=s.fecha, solicitud=s)
    if not r["ok"]:
        return r
    s.estado = SolicitudLectura.Estado.ACEPTADA
    s.valor_aprobado = final
    s.motivo = motivo
    s.revisado_por = usuario
    s.fecha_revision = timezone.now()
    s.save()
    eq = s.equipo
    auditar(usuario, "Solicitud de lectura QR aceptada",
            f"{eq.codigo}: lectura de {s.operador.nombre} ({s.operador.rut}) "
            + (f"modificada de {fmt(s.valor)} a {fmt(final)} {eq.unidad} · Motivo: {motivo}" if modificada
               else f"{fmt(final)} {eq.unidad}"))
    return r


@transaction.atomic
def rechazar(usuario, solicitud_id, motivo):
    requiere(usuario, "revisarSolicitudes")
    s = obtener_solicitud(solicitud_id, bloquear=True)
    _pendiente(s)
    motivo = (motivo or "").strip()
    if not motivo:
        raise ErrorNegocio("Indica el motivo del rechazo.")
    s.estado = SolicitudLectura.Estado.RECHAZADA
    s.motivo = motivo
    s.revisado_por = usuario
    s.fecha_revision = timezone.now()
    s.save()
    auditar(usuario, "Solicitud de lectura QR rechazada",
            f"{s.equipo.codigo}: {fmt(s.valor)} {s.equipo.unidad} de {s.operador.nombre} ({s.operador.rut}) · Motivo: {motivo}")


# ---------------- Operadores autorizados ----------------
def _datos_operador(d, actual=None):
    rut = normalizar_rut(d.get("rut")) if actual is None else actual.rut
    if not rut or not rut_valido(rut):
        raise ErrorNegocio("El RUT no es válido. Revisa el número y el dígito verificador.")
    nombre = " ".join(str(d.get("nombre") or "").split())
    if len(nombre) < 3:
        raise ErrorNegocio("Ingresa el nombre completo del operador.")
    return rut, nombre


def crear_operador(usuario, d):
    requiere(usuario, "gestionarOperadores")
    rut, nombre = _datos_operador(d)
    if Operador.objects.filter(rut=rut).exists():
        raise ErrorNegocio("Ya existe un operador con ese RUT.")
    op = Operador.objects.create(rut=rut, nombre=nombre, activo=d.get("activo", True) is not False)
    auditar(usuario, "Operador autorizado", f"{nombre} ({rut}) puede enviar lecturas por QR")
    return op


def editar_operador(usuario, operador_id, d):
    """El RUT no se cambia (identifica sus solicitudes): solo nombre y si está activo."""
    requiere(usuario, "gestionarOperadores")
    op = Operador.objects.filter(pk=operador_id).first()
    if not op:
        raise NoEncontrado("Operador no encontrado.")
    _, nombre = _datos_operador({**d, "nombre": d.get("nombre", op.nombre)}, actual=op)
    activo = bool(d.get("activo", op.activo))
    cambios = []
    if nombre != op.nombre:
        cambios.append(f"nombre: {op.nombre} → {nombre}")
    if activo != op.activo:
        cambios.append("habilitado" if activo else "deshabilitado")
    op.nombre, op.activo = nombre, activo
    op.save()
    if cambios:
        auditar(usuario, "Edición de operador", f"{op.rut}: " + ", ".join(cambios))
    return op


# ---------------- Adhesivo QR del equipo ----------------
def token_qr(usuario, equipo_id, regenerar=False):
    """Ver e imprimir: verQR (incluye a la asistente). Generar uno nuevo: solo quien administra equipos."""
    requiere(usuario, "crudEquipos" if regenerar else "verQR")
    eq = obtener_equipo(equipo_id)
    if regenerar:
        eq.qr_token = nuevo_token_qr()
        eq.save(update_fields=["qr_token"])
        auditar(usuario, "QR regenerado", f"{eq.codigo}: el adhesivo anterior dejó de funcionar")
    return {"token": eq.qr_token}
