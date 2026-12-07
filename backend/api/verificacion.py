"""
Códigos de 6 dígitos enviados al correo, para dos cosas:
- Verificación en dos pasos: después de la contraseña se pide el código para abrir la sesión.
- Recuperar la contraseña: el código demuestra que la persona tiene acceso al correo; recién
  entonces se permite escribir una contraseña nueva (sin abrir sesión: luego se entra por el login).

SIMULACIÓN: el proyecto no tiene un servicio de correo. El "correo" se envía con el backend de
consola de Django (aparece en la terminal de runserver) y, además, el código vuelve en la respuesta
de la API para que la interfaz lo muestre como un correo simulado. Con un servicio real (SMTP)
bastaría con configurar MAILERS en settings.py y quitar "codigoSimulado" de la respuesta.
"""
import secrets
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from . import logica
from .errores import ErrorNegocio, ReiniciarLogin
from .models import CodigoVerificacion
from .reglas import CODIGO_DIGITOS, CODIGO_MAX_INTENTOS, CODIGO_REENVIO_SEGUNDOS, CODIGO_VIGENCIA_MINUTOS

# id del CodigoVerificacion en espera, según para qué es
CLAVES = {
    CodigoVerificacion.Proposito.LOGIN: "verificacion_pendiente",
    CodigoVerificacion.Proposito.RECUPERAR: "recuperacion_pendiente",
}
CLAVE_SESION = CLAVES[CodigoVerificacion.Proposito.LOGIN]
CLAVE_AUTORIZADA = "recuperacion_autorizada"  # {usuario, hasta}: código correcto, falta la contraseña nueva
AUTORIZACION_MINUTOS = 10  # tiempo para escribir la contraseña nueva después de validar el código

TEXTOS = {
    CodigoVerificacion.Proposito.LOGIN: ("Código de verificación", "para iniciar sesión"),
    CodigoVerificacion.Proposito.RECUPERAR: ("Recuperar contraseña", "para restablecer tu contraseña"),
}


def _hash(codigo):
    return salted_hmac("api.verificacion", codigo).hexdigest()


def correo_oculto(email):
    """james@vilasmotors.cl → j****@vilasmotors.cl"""
    nombre, _, dominio = email.partition("@")
    return f"{nombre[:1]}{'*' * max(3, len(nombre) - 1)}@{dominio}"


def enviar_codigo(request, usuario, proposito=CodigoVerificacion.Proposito.LOGIN):
    """Crea un código nuevo (anula los anteriores del mismo propósito), lo "envía" y lo deja pendiente en la sesión."""
    ahora = timezone.now()
    CodigoVerificacion.objects.filter(usuario=usuario, proposito=proposito, usado=False).update(usado=True)
    codigo = f"{secrets.randbelow(10 ** CODIGO_DIGITOS):0{CODIGO_DIGITOS}d}"  # aleatorio criptográficamente seguro
    registro = CodigoVerificacion.objects.create(
        usuario=usuario, proposito=proposito, codigo_hash=_hash(codigo), creado=ahora,
        expira=ahora + timedelta(minutes=CODIGO_VIGENCIA_MINUTOS),
    )
    request.session[CLAVES[proposito]] = registro.id

    asunto, para = TEXTOS[proposito]
    send_mail(
        f"Vila's Motor · {asunto}",
        f"Hola {logica.nombre_de(usuario)}:\n\nTu código {para} es {codigo}.\n"
        f"Vence en {CODIGO_VIGENCIA_MINUTOS} minutos. Si no fuiste tú, ignora este correo.",
        None, [usuario.email], fail_silently=True,
    )
    return {
        "requiereCodigo": True,
        "correo": correo_oculto(usuario.email),
        "codigoSimulado": codigo,  # SIMULACIÓN: un sistema real no devuelve el código
        "venceEn": CODIGO_VIGENCIA_MINUTOS * 60,
        "reenviarEn": CODIGO_REENVIO_SEGUNDOS,
    }


REINICIO = {
    CodigoVerificacion.Proposito.LOGIN: "No hay un inicio de sesión en curso. Ingresa tu correo y contraseña de nuevo.",
    CodigoVerificacion.Proposito.RECUPERAR: "La recuperación de contraseña no está en curso. Ingresa tu correo de nuevo.",
}


def pendiente(request, proposito=CodigoVerificacion.Proposito.LOGIN):
    """Código en espera de esta sesión (o error si no hay un inicio de sesión / recuperación en curso)."""
    clave = CLAVES[proposito]
    registro = (
        CodigoVerificacion.objects.select_related("usuario__perfil")
        .filter(pk=request.session.get(clave), proposito=proposito).first()
    )
    if registro is None or registro.usado:
        request.session.pop(clave, None)
        raise ReiniciarLogin(REINICIO[proposito])
    return registro


def reenviar(request, proposito=CodigoVerificacion.Proposito.LOGIN):
    registro = pendiente(request, proposito)
    espera = CODIGO_REENVIO_SEGUNDOS - (timezone.now() - registro.creado).total_seconds()
    if espera > 0:
        raise ErrorNegocio(f"Espera {int(espera) + 1} s para pedir otro código.")
    return enviar_codigo(request, registro.usuario, proposito)


def verificar(request, codigo, proposito=CodigoVerificacion.Proposito.LOGIN):
    """Devuelve el usuario si el código es correcto. Errores claros si venció o se agotaron los intentos."""
    clave = CLAVES[proposito]
    registro = pendiente(request, proposito)
    codigo = "".join(c for c in str(codigo or "") if c.isdigit())

    if timezone.now() > registro.expira:
        registro.usado = True
        registro.save(update_fields=["usado"])
        raise ErrorNegocio("El código venció. Pide uno nuevo con «Reenviar código».")

    if len(codigo) != CODIGO_DIGITOS or not constant_time_compare(_hash(codigo), registro.codigo_hash):
        registro.intentos += 1
        if registro.intentos >= CODIGO_MAX_INTENTOS:
            registro.usado = True
            registro.save(update_fields=["intentos", "usado"])
            request.session.pop(clave, None)
            logica.auditar(None, "Verificación fallida",
                           f"{registro.usuario.email}: {CODIGO_MAX_INTENTOS} códigos incorrectos, se anuló el código"
                           + (" (recuperar contraseña)" if proposito == CodigoVerificacion.Proposito.RECUPERAR else ""))
            raise ReiniciarLogin("Demasiados códigos incorrectos. " + (
                "Vuelve a ingresar tu correo." if proposito == CodigoVerificacion.Proposito.RECUPERAR
                else "Vuelve a ingresar tu correo y contraseña."))
        registro.save(update_fields=["intentos"])
        quedan = CODIGO_MAX_INTENTOS - registro.intentos
        raise ErrorNegocio(f"Código incorrecto. Te {'queda 1 intento' if quedan == 1 else f'quedan {quedan} intentos'}.")

    registro.usado = True
    registro.save(update_fields=["usado"])
    request.session.pop(clave, None)
    return registro.usuario


# ---------------- Recuperar contraseña ----------------
def iniciar_recuperacion(request, email):
    request.session.pop(CLAVE_AUTORIZADA, None)
    email = str(email or "").strip().lower()
    if not email:
        raise ErrorNegocio("Ingresa tu correo.")
    usuario = get_user_model().objects.filter(email__iexact=email, is_active=True, perfil__isnull=False).first()
    if usuario is None:
        # SIMULACIÓN: como el código se muestra en pantalla, hay que avisar si el correo no existe.
        # Con un servicio de correo real se respondería siempre lo mismo para no revelar qué cuentas existen.
        raise ErrorNegocio("No hay una cuenta registrada con ese correo.")
    return enviar_codigo(request, usuario, CodigoVerificacion.Proposito.RECUPERAR)


def autorizar_recuperacion(request, codigo):
    """Código correcto: queda autorizado (por unos minutos) a escribir la contraseña nueva."""
    usuario = verificar(request, codigo, CodigoVerificacion.Proposito.RECUPERAR)
    hasta = timezone.now() + timedelta(minutes=AUTORIZACION_MINUTOS)
    request.session[CLAVE_AUTORIZADA] = {"usuario": usuario.id, "hasta": hasta.timestamp()}
    return {"correo": correo_oculto(usuario.email), "venceEn": AUTORIZACION_MINUTOS * 60}


def usuario_autorizado(request):
    """Usuario que validó el código de recuperación (o error si no lo hizo o ya pasó el tiempo)."""
    datos = request.session.get(CLAVE_AUTORIZADA) or {}
    if not datos or timezone.now().timestamp() > datos.get("hasta", 0):
        request.session.pop(CLAVE_AUTORIZADA, None)
        raise ReiniciarLogin("Se acabó el tiempo para cambiar la contraseña. Pide un código nuevo.")
    usuario = get_user_model().objects.filter(pk=datos.get("usuario")).first()
    if usuario is None:
        request.session.pop(CLAVE_AUTORIZADA, None)
        raise ReiniciarLogin("La recuperación de contraseña no está en curso. Ingresa tu correo de nuevo.")
    return usuario


def terminar_recuperacion(request):
    request.session.pop(CLAVE_AUTORIZADA, None)
